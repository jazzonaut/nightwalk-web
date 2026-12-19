// Surveyed venues and reproducible Blacklist draws. Never consume city generation randomness.
import { Box3, Vector3 } from 'three'
import { blacklist, blueHour, contracts as cfg, duel, physics } from './config.ts'
import { shoreDistance } from './waterways.ts'
import { chunkSize } from './roads.ts'
import { generate } from './world.ts'
import { solidDistance, venueCover } from './mission-cover.ts'
import { barricade } from './rival-rifle.ts'
import { hash, Rng } from './seed.ts'
import type { Game } from './game.ts'

type Site = (typeof cfg.sites)[number]
type Profile = (typeof cfg.profiles)[number]

/** One immutable draw. All locations are world XYZ metres, posts are sniper feet. */
export interface Contract {
  objective: 'standard' | 'impostor'
  site: Site
  profile: Profile
  seed: number
  guards: number
  posts: number[][]
  drone: boolean
  streak: number
  escape: 'shadow' | 'cordon'
  arrival_s: number
  bonus: 'identify' | 'unhurt' | 'relocate'
}

const first = blueHour.deployment

/** Fixed Blue Hour scenario for surveillance training and the fallback venue. */
export function opening(): Contract {
  const posts = [blueHour.overwatch.post_m]
  return {
    objective: 'standard',
    site: {
      name: 'Blue Hour',
      type: 'roof',
      deck_m: blueHour.terrace_m,
      start_m: first.start_m,
      exit_m: first.search_m[0],
      posts_m: posts,
    },
    profile: cfg.profiles[0],
    seed: 12345,
    guards: 2,
    posts,
    drone: true,
    streak: 1,
    escape: 'cordon',
    arrival_s: 0,
    bonus: 'identify',
  }
}

/** Reject malformed routes, unbounded roster sizes and invalid probabilities before drawing. */
export function validateContracts(data = cfg) {
  const probability = (n: number) => n >= 0 && n <= 1
  if (
    !Number.isFinite(data.report_s) ||
    data.report_s < data.replay_s ||
    !Number.isSafeInteger(data.escape_penalty) ||
    data.escape_penalty <= 0 ||
    data.cabinet_size_m.length !== 3 ||
    !data.cabinet_size_m.every((n) => n > 0 && Number.isFinite(n)) ||
    data.sites.length < 3 ||
    data.profiles.length < 3 ||
    data.tiers[0]?.from !== 1 ||
    !(
      data.shadow_m > first.escape_radius_m &&
      data.cordon_m > data.shadow_m &&
      data.cordon_m <= blacklist.range_m
    ) ||
    ![data.drone_altitude_m, data.replay_s, data.streak_step, data.streak_cap].every(
      (n) => Number.isFinite(n) && n > 0,
    ) ||
    data.streak_cap < 1 ||
    !Number.isSafeInteger(data.leaderboard_size) ||
    data.leaderboard_size < 1 ||
    new Set(data.sites.map((s) => s.name)).size !== data.sites.length ||
    new Set(data.profiles.map((p) => p.role)).size !== data.profiles.length
  )
    throw RangeError('Invalid contract pool')
  for (const names of [data.given_names, data.surnames]) {
    if (
      names.length < 2 ||
      new Set(names).size !== names.length ||
      names.some((name) => !name.trim())
    )
      throw RangeError('Invalid target names')
  }
  if (data.surnames.includes(data.profiles[0].name.split(' ').at(-1)!))
    throw RangeError('Opening target must be unique')
  for (const site of data.sites) {
    if (
      !site.name ||
      (site.cabinet_m !== undefined &&
        (site.cabinet_m.length !== 3 || !site.cabinet_m.every(Number.isFinite))) ||
      !['roof', 'street', 'island'].includes(site.type) ||
      ![site.deck_m, site.start_m, site.exit_m, ...site.posts_m].every(
        (p) => p.length === 3 && p.every(Number.isFinite),
      ) ||
      new Vector3().fromArray(site.start_m).distanceTo(new Vector3().fromArray(site.exit_m)) <=
        first.escape_radius_m
    )
      throw RangeError('Invalid venue route')
  }
  for (const profile of data.profiles)
    if (
      !profile.name ||
      !profile.role ||
      !['meeting', 'express', 'vigilant'].includes(profile.routine) ||
      !/^#[0-9a-f]{6}$/i.test(profile.tint) ||
      !probability(profile.window_chance) ||
      ![profile.pace, profile.pause].every((n) => Number.isFinite(n) && n > 0)
    )
      throw RangeError('Invalid target routine')
  let previous = 0
  for (const t of data.tiers) {
    if (
      ![t.from, t.guards_min, t.guards_max, t.snipers_min, t.snipers_max].every(
        Number.isSafeInteger,
      ) ||
      t.from <= previous ||
      t.guards_min < 1 ||
      t.guards_max > 3 ||
      t.guards_min > t.guards_max ||
      t.snipers_min < 0 ||
      t.snipers_max > 2 ||
      t.snipers_min > t.snipers_max ||
      !probability(t.drone_chance)
    )
      throw RangeError('Invalid security tier')
    previous = t.from
  }
}
validateContracts()

// Inspect only intersecting cells. An offer must never stream the player away from the live roof.
function clearBox(game: Game, bounds: Box3) {
  for (let x = Math.floor(bounds.min.x / chunkSize); x <= Math.floor(bounds.max.x / chunkSize); x++)
    for (
      let z = Math.floor(bounds.min.z / chunkSize);
      z <= Math.floor(bounds.max.z / chunkSize);
      z++
    ) {
      const cell = game.world.cells.get(x + ',' + z) ?? generate(x, z, true)
      for (const group of [cell.blocks, game.world.contacts(cell)])
        if (group.some((contact) => bounds.intersectsBox(contact.box))) return false
    }
  return true
}

/** Optional rooftop equipment box. Site coordinates identify the base centre in metres. */
export function cabinet(site: Site) {
  if (!site.cabinet_m) return
  const size = new Vector3().fromArray(cfg.cabinet_size_m)
  const centre = new Vector3().fromArray(site.cabinet_m)
  centre.y += size.y / 2
  return new Box3().setFromCenterAndSize(centre, size)
}

/** Check a continuous walkable roof strip and all three exposure windows against actual solids. */
export function playable(game: Game, site: Site) {
  const start = new Vector3().fromArray(site.start_m)
  const exit = new Vector3().fromArray(site.exit_m)
  const deck = new Vector3().fromArray(site.deck_m)
  const eye = start.clone().setY(start.y + game.eyeHeight)
  const detail = venueCover(site.deck_m)
  const unit = cabinet(site)
  if (unit) detail.push(unit)
  const span = start.distanceTo(exit)
  if (span <= first.escape_radius_m || span > blacklist.range_m || exit.y !== start.y) return false
  const path = new Box3().setFromPoints([start, exit]).expandByScalar(physics.body.radius)
  path.min.y = start.y + 1e-5
  path.max.y = start.y + physics.body.height
  const venue = detail[0].clone().union(detail[3]).union(detail[4])
  venue.min.y = deck.y
  if (!clearBox(game, path) || !clearBox(game, venue)) return false
  const down = new Vector3(0, -1, 0)
  const floor = game.world.hit(deck, down, blacklist.range_m).y
  if (site.type === 'island') {
    if (floor <= 0 || shoreDistance(deck.x, deck.z) >= 0) return false
  } else if (
    floor < detail[0].min.y ||
    floor >= deck.y ||
    (site.type === 'street') !== (floor === 0)
  )
    return false
  const foot = new Vector3()
  for (let i = 0, steps = Math.ceil(span / physics.body.radius); i <= steps; i++) {
    foot.lerpVectors(start, exit, i / steps).y += physics.body.height
    if (Math.abs(game.world.hit(foot, down, physics.body.height + 1).y - start.y) > 1e-5)
      return false
  }
  for (const p of site.posts_m) {
    const post = new Vector3().fromArray(p)
    const rail = barricade(post, 1)
    if (detail.some((box) => box.intersectsBox(rail[0]))) return false
    let openings = 0
    detail.push(...rail)
    for (const x of [-duel.lane_m, 0, duel.lane_m]) {
      foot.copy(post)
      foot.x += x
      foot.y += blacklist.height_m
      if (Math.abs(game.world.hit(foot, down, blacklist.height_m + 1).y - post.y) > 1e-5)
        return false
      foot.y -= blacklist.height_m * 0.14
      const axis = foot.clone().sub(eye)
      const distance = axis.length()
      if (
        distance <= blueHour.security.sight_m &&
        solidDistance(game, eye, axis.normalize(), distance, detail) >= distance - 1e-5
      )
        openings++
    }
    if (!openings) return false
  }
  if (detail.some((box) => box.intersectsBox(path))) return false

  // Confirm actual concealment from the meeting and patrol stations. Mobile threats
  // can still follow the player, so timing or disabling the drone may be necessary.
  const sheltered = exit.clone().setY(exit.y + game.eyeHeight)
  for (const [x, z] of [blueHour.meeting_m, ...blueHour.patrol_m]) {
    const axis = new Vector3(x, Math.max(...blueHour.height_m), z).add(deck).sub(sheltered)
    const distance = axis.length()
    if (solidDistance(game, sheltered, axis.normalize(), distance, detail) >= distance - 1e-5)
      return false
  }
  for (const [x, z] of [blueHour.meeting_m, blueHour.rail_m, blueHour.window_m]) {
    const axis = new Vector3(x, blueHour.height_m[0] / 2, z).add(deck).sub(eye)
    const distance = axis.length()
    if (
      distance > blacklist.range_m ||
      distance <= 0 ||
      solidDistance(game, eye, axis.normalize(), distance, detail) < distance - 1e-5
    )
      return false
  }
  return true
}

function take<T>(rng: Rng, pool: T[]) {
  return pool.splice(rng.int(pool.length), 1)[0]
}

// Reserve two identities per job. A full pass through surnames shifts the first
// names by one, so all pairs are used before any repeat. Keep the roster RNG independent.
function identity(seed: number, number: number, choice: number) {
  const slot = 2 * (number - 1) + choice
  const family = (slot + hash(seed)) % cfg.surnames.length
  const pass = Math.floor(slot / cfg.surnames.length)
  const given = (family + pass + hash(seed, 1)) % cfg.given_names.length
  return cfg.given_names[given] + ' ' + cfg.surnames[family]
}

/** Draw a single opener or two surveyed alternatives after a clear. Distances are in metres. */
export function offers(
  game: Game,
  previous: Contract | undefined,
  number: number,
  seed: number,
  lastSite = '',
  streak = number - 1,
) {
  const rng = new Rng(hash(seed, number, previous?.seed ?? 0))
  const pool = cfg.sites.filter((site) => site.name !== (previous?.site.name ?? lastSite))
  const profiles = cfg.profiles.filter((profile) => profile.role !== previous?.profile.role)
  // Prefer the least recently played districts, including when the player always
  // picks the first card. Ties are shuffled by the run seed.
  const variety = new Rng(hash(seed, number))
  const bonuses: Contract['bonus'][] = ['identify', 'unhurt', 'relocate']
  const firstEscape = variety.int(2)
  const tier = cfg.tiers.findLast((t) => t.from <= number)!
  const draw = (min: number, max: number) => min + rng.int(max - min + 1)
  const result: Contract[] = []
  while (pool.length && result.length < (previous ? 2 : 1)) {
    const oldest = Math.min(...pool.map((site) => game.visits.get(site.name) ?? 0))
    const site = take(
      rng,
      pool.filter((site) => (game.visits.get(site.name) ?? 0) === oldest),
    )
    pool.splice(pool.indexOf(site), 1)
    if (!playable(game, site)) continue
    const posts: number[][] = []
    const available = site.posts_m.slice()
    const count = draw(tier.snipers_min, tier.snipers_max)
    while (available.length && posts.length < count) posts.push(take(rng, available))
    result.push({
      // Keep one standard option and leave the existing venue and roster streams unchanged.
      objective: previous && result.length === 1 ? 'impostor' : 'standard',
      site,
      escape: result.length === firstEscape ? 'shadow' : 'cordon',
      bonus: take(variety, bonuses),
      arrival_s: variety.range(
        0,
        blueHour.meet_s + blueHour.check_s + blueHour.call_s + blueHour.watch_s,
      ),
      profile: { ...take(rng, profiles), name: identity(seed, number, result.length) },
      seed: rng.next() >>> 0,
      guards: Math.min(
        tier.guards_max,
        draw(tier.guards_min, tier.guards_max) + count - posts.length,
      ),
      posts,
      drone: rng.double() < tier.drone_chance || tier.drone_chance === 1,
      streak: Math.min(cfg.streak_cap, 1 + streak * cfg.streak_step),
    })
  }
  if (!result.length)
    result.push({
      ...opening(),
      profile: { ...take(rng, profiles), name: identity(seed, number, 0) },
    })
  return result
}
