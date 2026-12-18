// Physical player damage and return fire in live Blacklist sessions.
import { opening } from '../src/core/contracts.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { Game } from '../src/core/game.ts'
import { damageLabel } from '../src/ui/health.ts'
import {
  blacklist,
  blueHour,
  contracts,
  difficulties,
  validateBlacklist,
  validateBlueHour,
} from '../src/core/config.ts'

const dt = 1 / 60

function until(game, done) {
  for (let i = 0; i < 1200 && !done(); i++) game.tick(dt)
  assert.ok(done())
}

test('sniper hits use selected difficulty and a duel rematch restores health', () => {
  for (const [index, level] of difficulties.entries()) {
    const g = new Game(index, 'duel')
    const range = g.range
    until(g, () => range.health.loss)
    assert.equal(range.health.hp, blacklist.max_hp - level.blacklist.sniper_damage)
    assert.equal(range.health.source, 'rival')
    assert.equal(range.resolved, level.name === 'Architect')
    g.key('KeyR')
    assert.equal(range.health.hp, blacklist.max_hp)
    assert.equal(range.health.source, undefined)
  }
})

test('jumps are safe, a hard landing hurts once and a fatal fall ends a contract', () => {
  const g = new Game(0, 'deployment', { fixed: opening() })
  const health = g.range.health
  g.key('Space')
  g.tick(dt)
  until(g, () => g.ground)
  assert.equal(health.hp, blacklist.max_hp)
  g.keys.add('KeyW')
  until(g, () => !g.ground)
  g.keys.clear()
  until(g, () => g.ground)
  assert.equal(health.source, 'fall')
  assert.ok(health.hp > 0 && health.hp < blacklist.max_hp)
  const hp = health.hp
  for (let i = 0; i < 120; i++) g.tick(dt)
  assert.equal(health.hp, hp)
  assert.equal(g.range.deployment.phase, 'active')
  g.position.y += 40
  g.ground = false
  until(g, () => g.ground)
  assert.equal(health.hp, 0)
  assert.equal(g.range.deployment.phase, 'failure')
  assert.equal(g.range.deployment.overwatch.defeated, false)
  assert.equal(g.score, 0)
})

function drawFire() {
  const g = new Game(0, 'deployment', { fixed: opening() })
  const run = g.range.deployment
  const direction = run.watch.principal.position.clone().sub(g.eye)
  direction.y += 1.2
  g.yaw = Math.atan2(-direction.x, -direction.z)
  g.pitch = Math.asin(direction.y / direction.length())
  g.click(true)
  g.click()
  until(g, () => run.escaping)
  return g
}

test('guards warn before firing and lose the shot when the player breaks contact', () => {
  const g = drawFire()
  const run = g.range.deployment
  const shots = []
  g.range.events.subscribe((e) => {
    if (e.kind === 'gunshot') shots.push(e)
  })
  until(g, () => run.guardThreat?.progress > 0.5)
  assert.equal(shots.length, 0)
  g.position.set(-301, 0, 205)
  for (let i = 0; i < 150; i++) g.tick(dt)
  assert.equal(run.guardThreat, undefined)
  assert.equal(shots.length, 0)
  assert.equal(g.range.health.hp, blacklist.max_hp)
})

test('a committed guard round remains live after the shooter falls', () => {
  const g = drawFire()
  const range = g.range
  const run = range.deployment
  until(g, () => run.guardThreat?.incomingThreat)
  const guard = run.guardThreat
  run.security.guardDown(guard.observer.person)
  until(g, () => range.health.loss)
  assert.equal(range.health.source, guard.name.toLowerCase())
  assert.equal(range.health.loss, g.difficulty.blacklist.guard_damage)
  assert.equal(run.phase, 'active')
  assert.ok(range.health.loss < g.difficulty.blacklist.sniper_damage)
})

test('a sentry holds a clear sightline through rounding error and gets credit for the hit', () => {
  const game = new Game(0, 'deployment', { fixed: opening() })
  const site = contracts.sites.find((site) => site.name === 'Low Signal')
  game.assignment = { ...game.assignment, site, guards: 3, posts: [], drone: false }
  game.startDeployment(game.assignment)
  const run = game.range.deployment
  run.security.principalDown()
  const sentry = run.guards[2]
  const guard = sentry.observer.person
  // A clear ray here reconstructs an endpoint about 1e-14 m short of the aim point.
  game.position.x += 0.08
  guard.yaw = Math.atan2(game.position.x - guard.position.x, game.position.z - guard.position.z)
  const hits = []
  game.range.events.subscribe((event) => {
    if (event.kind === 'hit') hits.push(event.source)
  })
  for (let i = 0; i < 130; i++) {
    game.time += dt
    sentry.observer.tick(game, dt, game.eye, game.dir, false)
    sentry.tick(game, dt)
  }
  assert.deepEqual(hits, ['sentry'])
  assert.equal(damageLabel(game.range), sentry.name)
  assert.equal(game.range.health.loss, game.difficulty.blacklist.guard_damage)
})

test('invalid health, damage and guard firing intervals are rejected', () => {
  for (const change of [{ max_hp: 0 }, { damage_notice_s: -1 }])
    assert.throws(() => validateBlacklist({ ...blacklist, ...change }), RangeError)
  for (const change of [
    { guard_damage: 0 },
    { guard_damage: 90 },
    { sniper_damage: 101 },
    { fall_hp_per_mps: NaN },
  ])
    assert.throws(
      () =>
        validateBlacklist({
          ...blacklist,
          levels: { ...blacklist.levels, observer: { ...blacklist.levels.observer, ...change } },
        }),
      RangeError,
    )
  for (const change of [
    { guard_range_m: Infinity },
    { guard_aim_s: 0.01 },
    { guard_recovery_s: 0.05 },
  ])
    assert.throws(
      () => validateBlueHour({ ...blueHour, security: { ...blueHour.security, ...change } }),
      RangeError,
    )
})
