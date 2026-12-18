// Blacklist generation, real roof contact, trace playback and local score isolation.
import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector3 } from 'three'
import { Game, timestep } from '../src/core/game.ts'
import { contracts, blueHour } from '../src/core/config.ts'
import { offers, opening, playable, validateContracts } from '../src/core/contracts.ts'
import { bank, standings } from '../src/ui/records.ts'

test('venue checks reject unsupported roofs, blocked targets and invalid draws', () => {
  const game = new Game()
  const site = contracts.sites[0]
  assert.ok(!playable(game, { ...site, start_m: site.exit_m }))
  assert.ok(!playable(game, { ...site, posts_m: [site.posts_m[0], site.posts_m[0]] }))
  assert.ok(!playable(game, { ...site, deck_m: [site.deck_m[0], 50, site.deck_m[2]] }))
  assert.ok(!playable(game, { ...site, deck_m: site.start_m.map((v, i) => (i === 1 ? v - 5 : v)) }))
  for (const change of [
    { sites: [] },
    { tiers: [] },
    { profiles: [] },
    { surnames: ['Mercer', 'Vale'] },
    { given_names: ['Luca', 'Luca'] },
    { streak_step: 0 },
    { replay_s: NaN },
    { leaderboard_size: -1 },
    { tiers: [{ ...contracts.tiers[0], guards_max: 4 }] },
    { tiers: [{ ...contracts.tiers[0], drone_chance: 2 }] },
  ])
    assert.throws(() => validateContracts({ ...contracts, ...change }), RangeError)
})

test('seeded alternatives vary rosters, targets and districts without changing the streamed city', () => {
  const g = new Game(0, 'deployment')
  const before = g.world.center.clone()
  const seen = new Set(),
    rosters = new Set()
  for (const n of [2, 3, 6, 11, 30]) {
    const draw = offers(g, opening(), n, 42)
    assert.deepEqual(draw, offers(g, opening(), n, 42))
    assert.equal(draw.length, 2)
    for (const job of draw) {
      seen.add(job.site.name)
      rosters.add([job.guards, job.posts.length, job.drone].join())
      assert.ok(job.streak <= contracts.streak_cap)
      assert.ok(job.posts.length <= job.site.posts_m.length)
      if (n >= 11) assert.ok(job.drone && job.guards === 3)
    }
  }
  assert.ok(seen.size >= 3 && rosters.size >= 3)
  assert.deepEqual(g.world.center, before)
})

test('both offers get fresh identities across consecutive jobs and surname rollover', () => {
  const game = new Game(0, 'deployment')
  let last = opening()
  const seen = new Set([last.profile.name])
  for (let n = 2; n <= contracts.surnames.length + 2; n++) {
    const choices = offers(game, last, n, 515568602)
    for (const job of choices) {
      assert.ok(!seen.has(job.profile.name), job.profile.name)
      assert.notEqual(job.profile.role, last.profile.role)
      seen.add(job.profile.name)
    }
    last = choices[n % 2]
  }
})

test('every venue supports real scoped hits, independent guards, a clear drone orbit and a running exit', () => {
  for (const site of contracts.sites) {
    const g = new Game(0, 'deployment')
    assert.ok(playable(g, site), site.name)
    g.assignment = {
      ...opening(),
      site,
      posts: site.posts_m.slice(0, 2),
      guards: 3,
      profile: contracts.profiles[1],
    }
    g.startDeployment()
    const run = g.range.deployment
    assert.equal(run.guards.length, 3)
    assert.equal(run.snipers.length, g.assignment.posts.length)
    assert.equal(run.watch.subjects.length, 4)
    for (let i = 0; i < 360; i++) {
      run.drone.tick(g, [], blueHour.drone.orbit_s / 360)
      for (const { box } of g.world.near)
        assert.ok(
          box.distanceToPoint(run.drone.origin) >
            blueHour.drone.fan_offset_m + blueHour.drone.fan_radius_m,
          site.name,
        )
    }
    // Isolate roof cover from the moving searchlight. Drone kills have their own swept tests.
    run.drone.destroy()
    const target = run.watch.principal.position.clone()
    target.y += 1.2
    const axis = target.sub(g.eye)
    g.yaw = Math.atan2(-axis.x, -axis.z)
    g.pitch = Math.asin(axis.y / axis.length())
    g.click(true)
    g.click()
    for (let i = 0; i < 120 && !run.escaping; i++) g.tick(timestep)
    assert.ok(run.escaping, site.name)
    assert.ok(run.replay.distance > 0)
    const end = g.range.impact.clone()
    const direction = new Vector3().fromArray(site.exit_m).sub(g.position)
    g.yaw = Math.atan2(-direction.x, -direction.z)
    g.keys.add('KeyW')
    g.keys.add('ShiftLeft')
    for (let i = 0; i < 180 && run.remainingMetres; i++) g.tick(timestep)
    assert.equal(run.remainingMetres, 0, site.name)
    assert.ok(g.ground, site.name)
    g.keys.clear()
    for (let i = 0; i < 600 && run.phase === 'active'; i++) g.tick(timestep)
    assert.equal(run.phase, 'success', site.name)
    run.replay.advance(contracts.replay_s)
    assert.ok(run.replay.projectile.distanceTo(end) < 1e-5)
    assert.equal(run.replay.playing, false)
  }
})

test('a run occupies one leaderboard slot and only on its starting difficulty', () => {
  const storage = new Map()
  const prior = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (k) => storage.get(k), setItem: (k, v) => storage.set(k, v) },
  })
  try {
    for (let i = 1; i < 8; i++) bank('Observer', { seed: i, score: i * 100, jobs: i })
    assert.equal(standings('Observer').length, contracts.leaderboard_size)
    assert.ok(bank('Observer', { seed: 7, score: 800, jobs: 8 }).record)
    assert.deepEqual(
      standings('Observer').map((e) => e.score),
      [800, 600, 500, 400, 300],
    )
    assert.deepEqual(standings('Architect'), [])
    const write = localStorage.setItem
    localStorage.setItem = () => {
      throw new Error('Storage full')
    }
    bank('Architect', { seed: 1, score: 100, jobs: 1 })
    localStorage.setItem = write
    bank('Architect', { seed: 1, score: 200, jobs: 2 })
    assert.equal(standings('Architect')[0].score, 200)
  } finally {
    if (prior) Object.defineProperty(globalThis, 'localStorage', prior)
    else delete globalThis.localStorage
  }
})
