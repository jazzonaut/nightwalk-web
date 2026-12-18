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
    { shadow_m: blueHour.deployment.escape_radius_m },
    { cordon_m: contracts.shadow_m },
    { cordon_m: Infinity },
    { tiers: [] },
    { profiles: [] },
    { surnames: ['Mercer', 'Vale'] },
    { given_names: ['Luca', 'Luca'] },
    { streak_step: 0 },
    { replay_s: NaN },
    { report_s: contracts.replay_s / 2 },
    { escape_penalty: -1 },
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
    assert.notEqual(draw[0].escape, draw[1].escape)
    assert.notEqual(draw[0].bonus, draw[1].bonus)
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
    g.startDeployment(g.assignment)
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
    for (
      let i = 0;
      i < 180 && run.remainingMetres > run.escapeRadius - blueHour.deployment.escape_radius_m;
      i++
    )
      g.tick(timestep)
    assert.ok(run.remainingMetres > 0, site.name)
    assert.ok(g.ground, site.name)
    g.keys.clear()
    for (let i = 0; i < 600 && run.phase === 'active'; i++) g.tick(timestep)
    assert.equal(run.phase, 'active', site.name)
    assert.equal(run.escapeProgress, 0)
    g.position.set(-301, 0, 305)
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

test('fresh runs avoid the last opener, join live routines and preserve a retry', () => {
  const first = new Game(0, 'deployment')
  const second = new Game(0, 'deployment', { lastSite: first.assignment.site.name })
  assert.notEqual(second.assignment.site.name, first.assignment.site.name)
  assert.ok(contracts.sites.includes(first.assignment.site))
  const job = second.assignment
  second.key('KeyE')
  const position = second.range.watch.principal.position.clone()
  second.tick(timestep)
  second.startDeployment()
  assert.equal(second.assignment, job)
  assert.deepEqual(second.range.watch.principal.position, position)
  assert.equal(second.range.watch.elapsed, 0)
  const roles = new Set(),
    teams = new Set(),
    venues = new Set()
  for (let i = 0; i < 16; i++) {
    const [job] = offers(first, undefined, 1, i * 997)
    roles.add(job.profile.role)
    venues.add(job.site.name)
    teams.add([job.guards, job.posts.length, job.drone].join())
  }
  assert.ok(roles.size >= 3 && teams.size >= 3 && venues.size >= 3)
})

test('taking the first offer rotates through the entire pool before repeating a venue', () => {
  const g = new Game(0, 'deployment')
  g.key('KeyE')
  let current = g.assignment
  for (let n = 2; n <= contracts.sites.length; n++) {
    const [next] = offers(g, current, n, 7209)
    assert.ok(!g.visits.has(next.site.name))
    g.visits.set(next.site.name, n)
    current = next
  }
  assert.equal(g.visits.size, contracts.sites.length)
})
test('all seven districts have a playable getaway beyond the local roof cover', () => {
  // Survey bearings in 30 degree steps, with zero pointing north. These are
  // example routes for the test only. The game has no prescribed exit.
  const routes = {
    'Tide House': 8,
    Zenith: 5,
    'Glass Halo': 6,
    'Low Signal': 5,
    Afterglow: 8,
    'Night Market': 6,
    'Twin Spires': 6,
  }
  for (const site of contracts.sites) {
    const job = { ...opening(), site, posts: [], drone: false, guards: 1 }
    const g = new Game(0, 'deployment', { fixed: job })
    const run = g.range.deployment
    const target = run.watch.principal.position.clone()
    target.y += 1.2
    const axis = target.sub(g.eye)
    g.yaw = Math.atan2(-axis.x, -axis.z)
    g.pitch = Math.asin(axis.y / axis.length())
    g.click(true)
    g.click()
    for (let i = 0; i < 120 && !run.escaping; i++) g.tick(timestep)
    assert.ok(run.escaping, site.name)
    g.yaw = (routes[site.name] * Math.PI) / 6
    g.keys.add('ShiftLeft')
    g.keys.add('KeyW')
    for (let i = 0; i < 1200 && run.phase === 'active'; i++) {
      if (!run.remainingMetres) g.keys.delete('KeyW')
      if (g.velocity.y < -18) g.keys.add('Space')
      if (g.velocity.y > -9) g.keys.delete('Space')
      g.tick(timestep)
    }
    assert.equal(run.phase, 'success', site.name)
  }
})

test('street approach, scoped hit, escape, failed job and next acceptance share one night', () => {
  const game = new Game(0, 'deployment')
  // Seed 2 draws Night Market, with a clear street angle on the main road.
  game.runSeed = 2
  game.range.inbox = offers(game, undefined, 1, game.runSeed)
  const health = game.range.health
  health.land(game, 25)
  assert.ok(health.hp < 100)
  const walk = (x, z) => {
    game.keys.add('KeyW')
    game.keys.add('ShiftLeft')
    for (let frame = 0; frame < 1800; frame++) {
      const dx = x - game.position.x,
        dz = z - game.position.z
      if (Math.hypot(dx, dz) < 2) break
      game.yaw = Math.atan2(-dx, -dz)
      game.tick(timestep)
    }
    game.keys.clear()
    for (let i = 0; i < 40; i++) game.tick(timestep)
    assert.ok(Math.hypot(x - game.position.x, z - game.position.z) < 2)
  }
  assert.ok(game.range.roaming)
  assert.equal(game.range.deployment, undefined)
  const accept = () => {
    const origin = game.position.clone()
    const velocity = game.velocity.clone()
    const yaw = game.yaw
    const fuel = game.energy
    const tool = game.tool
    game.key('KeyE')
    assert.equal(game.range.deployment.phase, 'active')
    assert.deepEqual(game.position, origin)
    assert.deepEqual(game.velocity, velocity)
    assert.equal(game.yaw, yaw)
    assert.equal(game.energy, fuel)
    assert.equal(game.tool, tool)
    assert.equal(game.range.health, health)
    return game.range.deployment
  }
  const first = accept()
  walk(0, 160)
  walk(240, 160)
  const point = first.watch.principal.position.clone()
  point.y += 1.2
  const d = point.sub(game.eye)
  game.yaw = Math.atan2(-d.x, -d.z)
  game.pitch = Math.asin(d.y / d.length())
  game.click(true)
  game.click()
  for (let i = 0; i < 60 && !first.escaping; i++) game.tick(timestep)
  assert.ok(first.escaping)
  walk(160, 160)
  for (let i = 0; i < 1200 && !game.range.roaming; i++) game.tick(timestep)
  assert.equal(game.score, first.points)
  assert.ok(game.score > 0 && game.range.roaming)
  assert.equal(game.cleared, 1)
  assert.equal(game.streak, 1)
  const banked = game.score
  game.tool = 'Zipline'
  const line = [new Vector3(0, 10, 0), new Vector3(20, 10, 0)]
  game.cables.push(line)
  game.energy = 10
  const second = accept()
  assert.ok(game.cables.includes(line))
  const alarm = () =>
    game.range.events.publish({
      kind: 'near-pass',
      source: 'player',
      time: game.time,
      shot: 1,
      actor: 0,
      position: second.watch.principal.position,
    })
  alarm()
  for (let i = 0; i < 1200 && !second.security.lastChance; i++) game.tick(timestep)
  for (let i = 0; i < 120; i++) game.tick(timestep)
  alarm()
  for (let i = 0; i < 1200 && !game.range.roaming; i++) game.tick(timestep)
  assert.equal(second.phase, 'failure')
  assert.equal(
    game.score,
    banked - Math.round(contracts.escape_penalty * game.contractLevel.blacklist.score_scale),
  )
  assert.equal(game.cleared, 1)
  assert.equal(game.streak, 0)
  assert.ok(game.range.roaming)
  game.key('KeyR')
  const third = accept()
  assert.equal(game.contract, 3)
  assert.equal(third.watch.contract.streak, 1)
  assert.ok(game.cables.includes(line))
  health.land(game, 100)
  game.tick(timestep)
  assert.equal(third.phase, 'failure')
  assert.equal(third.next, undefined)
  game.key('KeyR')
  assert.equal(game.range.health.hp, 100)
  assert.equal(game.score, 0)
  assert.ok(game.range.roaming)
})
