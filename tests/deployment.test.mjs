// Live Blue Hour at the actual city seed, including clearance on both legs.
import { opening } from '../src/core/contracts.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector3 } from 'three'
import { sweptContact } from '../src/core/ballistics.ts'
import { Game } from '../src/core/game.ts'
import { blacklist, blueHour, validateBlueHour } from '../src/core/config.ts'

const dt = 1 / 60
function deploy() {
  const game = new Game(0)
  game.startDeployment(opening())
  return game
}

function aim(game, point) {
  const offset = point.clone().sub(game.eye)
  game.yaw = Math.atan2(-offset.x, -offset.z)
  game.pitch = Math.asin(offset.y / offset.length())
}

test('jump leaves the rooftop and lands without auto-repeating', () => {
  const game = deploy()
  const start = game.position.y
  game.key('Space')
  game.tick(dt)
  assert.ok(!game.ground && game.position.y > start)
  for (let i = 0; i < 120; i++) game.tick(dt)
  assert.ok(game.ground)
  assert.equal(game.position.y, start)
})

test('holding jump powers a limited jetpack and each deployment starts fully charged', () => {
  const game = deploy()
  const full = game.energy
  game.key('Space')
  game.keys.add('Space')
  game.tick(dt)
  const launch = game.velocity.y
  for (let i = 0; i < 15; i++) game.tick(dt)
  assert.ok(game.velocity.y > launch && game.thrustTime > 0)
  assert.ok(game.energy < full && !game.flight)
  game.keys.delete('Space')
  const remaining = game.energy
  game.tick(dt)
  assert.equal(game.thrustTime, 0)
  assert.ok(game.energy > remaining)
  game.energy = 0
  game.keys.add('Space')
  const speed = game.velocity.y
  game.tick(dt)
  assert.ok(game.velocity.y < speed)
  assert.equal(game.energy, 0)
  game.startDeployment()
  assert.equal(game.energy, full)
})

test('running off a roof allows a fall and restart resets position and inputs', () => {
  const g = deploy()
  g.keys.add('ShiftLeft')
  g.keys.add('KeyW')
  for (let i = 0; i < 120; i++) g.tick(dt)
  assert.ok(g.position.y < blueHour.deployment.start_m[1])
  assert.equal(g.range.deployment.phase, 'active')
  g.key('KeyR')
  assert.deepEqual(g.position.toArray(), blueHour.deployment.start_m)
  assert.equal(g.keys.size, 0)
})

function shoot(game, subject) {
  const point = subject.position.clone()
  point.y += 1.2
  aim(game, point)
  game.click()
  const launch = game.range.velocity.clone()
  for (let i = 0; i < 600 && game.range.state === 'flight'; i++) game.tick(dt)
  const run = game.range.deployment
  assert.equal(run.struck, subject)
  assert.equal(run.phase, 'active')
  assert.equal(subject.present, false)
  assert.equal(run.escaping, subject === run.watch.principal)
  if (!run.escaping) return launch
  assert.equal(run.points, 0)
  assert.equal(game.range.scoped, false)
  assert.ok(Math.abs(game.range.travelled - game.eye.distanceTo(game.range.impact)) < 0.01)
  assert.equal(game.range.tracking, false)
  return launch
}

test('escape banks independent discretion and target-only bonuses once, retaining impact evidence', () => {
  const { target, clean, unseen } = blueHour.points
  for (const exposed of [false, true])
    for (const collateral of [false, true]) {
      const g = deploy()
      const run = g.range.deployment
      const origin = run.watch.principal.position.clone()
      origin.y += 1
      origin.z += 2
      run.overwatch.down = collateral
      if (exposed) run.security.patrol.notice('flash', g.eye, g.time, 'engaged')
      assert.ok(run.contact(origin, new Vector3(0, 0, -3), 1) <= 1)
      run.confirm()
      assert.equal(run.phase, 'active')
      assert.equal(run.points, 0)
      g.position.set(-301, 0, 305)
      for (let i = 0; i < 420; i++) g.tick(dt)
      assert.equal(run.phase, 'success')
      assert.equal(g.score, run.points)
      assert.equal(!!run.compromise, exposed)
      assert.equal(run.points, target + (collateral ? 0 : clean) + (exposed ? 0 : unseen))
    }
})

test('direct and guided scoped shots share one zero, with guard hits leaving the contract active', () => {
  const g = deploy()
  g.click(true)
  const launch = shoot(g, g.range.deployment.watch.principal)
  assert.equal(g.range.contactEffect.kind, 'blood')
  assert.equal(g.range.contactEffect.floor, g.range.deployment.watch.principal.position.y)
  g.key('KeyR')
  g.click(true)
  g.key('KeyF')
  assert.deepEqual(shoot(g, g.range.deployment.watch.principal), launch)
  g.key('KeyR')
  g.click(true)
  shoot(g, g.range.deployment.watch.escort)
  assert.equal(g.range.contactEffect.kind, 'blood')
  g.click()
  assert.equal(g.range.deployment.shots, 1)
})

test('waiting on the firing roof draws the drone and repeated physical hits, never a timed loss', () => {
  const g = deploy()
  const run = g.range.deployment
  const hits = []
  g.range.events.subscribe((event) => {
    if (event.kind === 'hit' && event.actor === 'player') hits.push(event)
  })
  g.click(true)
  shoot(g, run.watch.principal)
  assert.match(run.security.radio, /MERCER DOWN/)
  const gap = run.watch.escort.position.distanceTo(run.watch.principal.position)
  let illuminated = false
  for (let i = 0; i < 900 && run.phase === 'active'; i++) {
    g.tick(dt)
    illuminated ||= run.drone.lit
    assert.equal(run.escapeProgress, 0)
    assert.equal(run.security.alarm, undefined)
  }
  assert.ok(run.watch.escort.position.distanceTo(run.watch.principal.position) < gap)
  assert.ok(illuminated)
  assert.equal(run.phase, 'failure')
  assert.ok(hits.length > 1)
  assert.ok(hits.some((hit) => hit.source === 'rival'))
  assert.ok(hits.some((hit) => hit.source === 'escort'))
  assert.ok(hits.some((hit) => hit.source === 'patrol'))
  assert.equal(g.range.health.hp, 0)
  assert.equal(g.range.health.source, hits.at(-1).source)
  assert.equal(g.score, 0)
  g.key('KeyR')
  assert.equal(g.contract, 1)
  assert.ok(g.range.roaming)
  g.key('KeyE')
  assert.ok(g.range.deployment.watch.principal.present)
})

test('returning to the shot resets a partial getaway and taking cover restores progress', () => {
  const g = deploy()
  const run = g.range.deployment
  const start = g.position.clone()
  g.click(true)
  shoot(g, run.watch.principal)
  assert.equal(g.range.tension, 1)
  g.tool = 'Zipline'
  assert.equal(g.tool, 'Zipline')
  g.position.set(-301, 0, 305)
  for (let i = 0; i < 90; i++) g.tick(dt)
  assert.ok(run.escapeProgress > 0 && run.escapeProgress < 1)
  assert.ok(g.range.tension < 1)
  g.position.copy(start)
  g.tick(dt)
  assert.equal(run.escapeProgress, 0)
  assert.equal(run.remainingMetres, run.escapeRadius)
  g.position.set(-301, 0, 305)
  for (let i = 0; i < 420; i++) g.tick(dt)
  assert.equal(run.phase, 'success')
  assert.equal(g.range.tension, 0)
})

test('the HUD countdown restarts on a new shot and banks on the last clear tick', () => {
  const g = deploy()
  const run = g.range.deployment
  g.click(true)
  shoot(g, run.watch.principal)
  g.position.set(-301, 0, 305)
  for (let i = 0; i < 90; i++) g.tick(dt)
  assert.equal(run.escapeStep, 'clear')
  const remaining = run.escapeSecondsLeft
  assert.ok(remaining > 0)
  run.fired(g.position)
  assert.equal(run.escapeStep, 'move')
  assert.equal(run.remainingMetres, run.escapeRadius)
  assert.ok(run.escapeSecondsLeft > remaining)
  assert.equal(run.escapeProgress, 0)
  g.position.set(-301, 0, 405)
  const ticks = Math.round(run.escapeSecondsLeft / dt)
  for (let i = 0; i < ticks - 1; i++) g.tick(dt)
  assert.equal(run.phase, 'active')
  assert.ok(Math.abs(run.escapeSecondsLeft - dt) < 1e-9)
  g.tick(dt)
  assert.equal(run.phase, 'success')
  assert.equal(run.escapeSecondsLeft, 0)
  assert.equal(g.cleared, 1)
})

test('four consecutive extractions accept seeded offers and bank only once per job', () => {
  const g = deploy()
  let total = 0
  g.runSeed = 12345
  let expected = g.assignment
  for (let i = 0; i < 4; i++) {
    assert.equal(g.assignment, expected)
    const start = expected.site.start_m
    assert.equal(g.contract, i + 1)
    assert.equal(g.score, total)
    if (i) {
      assert.deepEqual(g.position.toArray(), [-301, 0, 305])
      // Place each shot on a surveyed roof after checking the live handoff.
      g.position.fromArray(start)
      g.world.update(g.position)
    } else assert.deepEqual(g.position.toArray(), start)
    assert.equal(g.range.deployment.shots, 0)
    assert.equal(g.range.health.hp, blacklist.max_hp)
    assert.equal(g.cables.length, 0)
    assert.equal(g.range.deployment.compromise, '')
    assert.equal(
      g.contractLevel.blacklist.score_scale,
      Object.values(blacklist.levels)[i].score_scale,
    )
    const run = g.range.deployment
    for (let j = 0; j < 10; j++) g.tick(dt)
    assert.ok(!run.drone?.lit)
    g.click(true)
    shoot(g, run.watch.principal)
    g.position.set(-301, 0, 305)
    for (let j = 0; j < 420; j++) g.tick(dt)
    assert.equal(run.phase, 'success')
    assert.equal(run.choices.length, 2)
    const initial = run.next
    g.wheel(1)
    expected = run.next
    assert.notEqual(expected.site.name, initial.site.name)
    assert.notEqual(expected.profile.name, initial.profile.name)
    assert.ok(run.replay.distance > 0)
    total += run.points
    assert.equal(g.score, total)
    g.key('KeyE')
  }
  assert.equal(g.contract, 5)
  assert.equal(g.contractLevel.blacklist, blacklist.levels.architect)
  g.key('KeyR')
  assert.equal(g.contract, 5)
  assert.equal(g.score, total)
  assert.equal(g.assignment, expected)
  g.range.health.land(g, 100)
  g.tick(dt)
  assert.equal(g.range.deployment.phase, 'failure')
  assert.equal(g.score, total)
  g.key('KeyR')
  assert.equal(g.contract, 1)
  assert.equal(g.score, 0)
})

test('a miss allows a follow-up and the solid club rail clips a round', () => {
  const g = deploy(),
    run = g.range.deployment
  const log = []
  g.range.events.subscribe((event) => {
    if (event.source === 'player') log.push(event)
  })
  const rail = new Vector3().fromArray(blueHour.terrace_m).add(new Vector3(0, 0.99, 4.18))
  g.click(true)
  aim(g, rail)
  g.click()
  for (let i = 0; i < 90; i++) g.tick(dt)
  assert.equal(g.range.hit, false)
  assert.equal(run.phase, 'active')
  assert.ok(g.range.impact.distanceTo(rail) < 0.05)
  shoot(g, run.watch.principal)
  assert.equal(run.shots, 2)
  assert.deepEqual(
    log.filter((event) => event.kind !== 'near-pass').map((event) => event.kind),
    ['flash', 'gunshot', 'impact', 'flash', 'gunshot', 'impact', 'hit'],
  )
  assert.equal(log[2].surface, 'solid')
  assert.equal(log.at(-1).actor, run.watch.principal.index)
  assert.equal(log.at(-1).shot, 2)
  const count = log.length
  g.key('KeyR')
  assert.equal(g.range.deployment.phase, 'active')
  g.click()
  assert.equal(log.length, count)
})

test('reject invalid starting roof and security search points', () => {
  const cfg = blueHour.deployment
  for (const change of [
    { escape_radius_m: 0 },
    { escape_radius_m: Infinity },
    { hub_id: '' },
    { start_m: [NaN, 0, 0] },
    { search_m: [] },
    { search_m: [[1, 2]] },
  ]) {
    assert.throws(
      () => validateBlueHour({ ...blueHour, deployment: { ...cfg, ...change } }),
      RangeError,
    )
  }
})

test('a crossing guard intercepts a round between ticks, including a shortened final step', () => {
  const eye = new Vector3(0, 1, 0)
  const before = new Vector3(-1, 0, -5)
  const after = new Vector3(1, 0, -5)
  const round = new Vector3(0, 0, -10)
  assert.ok(sweptContact(eye, round, before, after, 1, 1.8) < 0.5)
  assert.ok(sweptContact(eye, round.clone().multiplyScalar(0.6), before, after, 0.6, 1.8) < 1)
  assert.ok(sweptContact(eye, round, before, after, 0.5, 1.8) > 1)
})

test('vertical drops and airborne travel cannot bank a hit, even out of contact', () => {
  const g = deploy()
  const run = g.range.deployment
  g.click(true)
  shoot(g, run.watch.principal)
  g.position.set(-301, 0, 205)
  for (let i = 0; i < 420; i++) g.tick(dt)
  assert.equal(run.phase, 'active')
  assert.equal(run.escapeProgress, 0)
  assert.ok(run.remainingMetres > run.escapeRadius - 1)
  for (let i = 0; i < 420; i++) {
    g.position.set(-301, 15, 305)
    g.velocity.setScalar(0)
    g.tick(dt)
  }
  assert.equal(run.remainingMetres, 0)
  assert.equal(run.escapeProgress, 0)
  assert.equal(g.score, 0)
})

test('each optional condition rewards only a qualifying extraction', () => {
  for (const bonus of ['identify', 'unhurt', 'relocate'])
    for (const earned of [false, true]) {
      const g = new Game(0, 'deployment', { fixed: { ...opening(), bonus } })
      const run = g.range.deployment
      if (bonus === 'identify' && earned) run.watch.principal.identified = true
      if (bonus === 'unhurt' && !earned) g.range.health.land(g, 25)
      if (bonus === 'relocate' && earned) g.position.x += blueHour.deployment.escape_radius_m
      run.fired(g.position)
      const origin = run.watch.principal.position.clone()
      origin.y += 1
      origin.z += 2
      assert.ok(run.contact(origin, new Vector3(0, 0, -3), 1) <= 1)
      run.confirm()
      assert.equal(run.points, 0)
      g.position.set(-301, 0, 305)
      for (let i = 0; i < 420; i++) g.tick(dt)
      assert.equal(run.phase, 'success')
      assert.equal(run.bonusEarned, earned)
      assert.equal(
        g.score,
        run.awards.target + run.awards.clean + run.awards.unseen + (earned ? run.awards.bonus : 0),
      )
    }
})
test('a covered escape needs an actual sight break even with no surviving spotter', () => {
  const g = new Game(0, 'deployment', {
    fixed: { ...opening(), escape: 'shadow', drone: false, posts: [], guards: 1 },
  })
  const run = g.range.deployment
  g.click(true)
  shoot(g, run.watch.principal)
  run.watch.escort.fall(run.watch.elapsed)
  g.position.set(-339.4, 98.9444580078125, 208)
  g.tick(dt)
  assert.equal(run.remainingMetres, 0)
  assert.equal(run.contactReason, '')
  assert.ok(run.needsCover)
  assert.equal(run.escapeProgress, 0)
  g.position.set(-301, 0, 305)
  for (let i = 0; i < 420; i++) g.tick(dt)
  assert.ok(!run.needsCover)
  assert.equal(run.phase, 'success')
})
