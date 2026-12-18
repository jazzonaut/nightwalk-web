// Deterministic observations and real paired rooftop exchanges.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Game } from '../src/core/game.ts'
import { CounterSniper } from '../src/core/counter-sniper.ts'
import { blacklist, duel, validateDuel } from '../src/core/config.ts'

function match() {
  const game = new Game(0)
  game.startRange(true)
  return game
}

function advance(game, frames) {
  for (let i = 0; i < frames; i++) game.tick(1 / 60)
}

function until(game, predicate) {
  for (let i = 0; i < 900; i++) {
    if (predicate()) return
    game.tick(1 / 60)
  }
  assert.fail('Duel timed out in ' + game.range.duel.mind.action)
}

test('duel rejects impossible cover, sight intervals and timing', () => {
  for (const change of [
    { start_station: 90 },
    { wall_height_m: 2 },
    { vent_width_m: 3 },
    { sight_interval_s: 1 },
    { memory_s: 0 },
    { timing_variation: 1 },
    { probe_chance: 2 },
    { focus_s: Infinity },
  ]) {
    assert.throws(() => validateDuel({ ...duel, ...change }), RangeError)
  }
})

test('staying exposed loses on all three roofs, with a warning before the shot', () => {
  const g = match()
  for (const station of [0, 1, 2]) {
    g.range.reset(g, station)
    const d = g.range.duel
    until(g, () => d.mind.action === 'committed')
    assert.equal(d.mind.aimProgress, 1)
    assert.equal(d.mind.glint, 1)
    assert.equal(d.shotTime, 0)
    until(g, () => d.shotTime > 0)
    assert.ok(!d.defeated)
    until(g, () => d.defeated)
    assert.ok(g.cues.includes('Down'))
  }
})

test('changing sides behind the parapet gives no new sightings and memory expires', () => {
  const g = match()
  const d = g.range.duel
  until(g, () => d.visible)
  g.keys.add('KeyS')
  advance(g, 20)
  assert.equal(d.visible, false)
  assert.equal(d.mind.action, 'holding')
  g.keys.add('KeyD')
  advance(g, 80)
  assert.equal(d.mind.lastSeen, 0)
  assert.equal(d.mind.aimProgress, 0)
  assert.ok(d.playerOffset > 2)
  assert.ok(g.position.x > d.home.x + 2)
  advance(g, 60 * duel.memory_s)
  assert.equal(d.mind.lastSeen, undefined)
  assert.equal(d.mind.shots, 0)
  assert.equal(d.defeated, false)
})

test('the rival commits to a point and misses a late duck, then changes position', () => {
  const g = match()
  const d = g.range.duel
  until(g, () => d.mind.action === 'committed')
  const from = d.mind.x,
    lock = d.mind.aim
  g.keys.add('KeyS')
  until(g, () => d.shotTime > 0)
  assert.equal(d.incomingThreat, true)
  assert.equal(lock, d.mind.aim)
  until(g, () => d.shotTime === 0)
  assert.equal(d.defeated, false)
  assert.equal(d.incomingThreat, false)
  assert.ok(g.cues.includes('Whiz'))
  until(g, () => Math.abs(d.mind.x - from) > 1)
  assert.equal(d.mind.stance, 0)
})

test('a rifle report arrives late and records the firing sector, never a hidden destination', () => {
  const g = match()
  const d = g.range.duel
  g.keys.add('KeyS')
  advance(g, 15)
  g.click()
  g.keys.add('KeyD')
  advance(g, 25)
  assert.equal(d.mind.lastHeard, undefined)
  assert.equal(g.range.state, 'complete')
  assert.ok(g.range.flight < 0.005)
  advance(g, 26)
  assert.equal(d.mind.lastHeard, 0)
  assert.equal(d.mind.lastSeen, undefined)
  assert.ok(g.position.x > d.home.x + 2)
})

test('repeating a timing pattern draws a speculative shot even if the player stays hidden', () => {
  const mind = new CounterSniper(11)
  function wait(n) {
    for (let i = 0; i < n; i++) mind.tick(1 / 60, 0.3)
  }
  wait(150)
  for (let peek = 0; peek < 3; peek++) {
    mind.observe({ x: -2.75, scoped: true, flash: false })
    wait(6)
    mind.observe(undefined)
    if (peek < 2) wait(60)
  }
  assert.equal(mind.repeats, 2)
  assert.equal(mind.timingPeek, true)
  wait(31)
  assert.equal(mind.action, 'committed')
  assert.equal(mind.timingPeek, true)
  assert.match(mind.reason, /rhythm/)
  assert.ok(Math.abs(mind.aim + 2.75) <= duel.shot_error_m)
  wait(16)
  assert.equal(mind.shots, 1)
})

test('learned movement leads a crossing, but a changed lane breaks repeat recognition', () => {
  const mind = new CounterSniper(42)
  for (let i = 0; i < 150; i++) mind.tick(1 / 60, 0.3)
  mind.observe({ x: 0, scoped: false, flash: false })
  mind.tick(0.1, 0.3)
  mind.observe({ x: 0.22, scoped: false, flash: false })
  mind.tick(0.1, 0.3)
  assert.ok(mind.estimate > 0.22)
  mind.observe(undefined)
  mind.tick(0.4, 0.3)
  mind.observe({ x: -2.8, scoped: false, flash: false })
  assert.equal(mind.repeats, 0)
  assert.equal(mind.velocity, 0)
})

test('a centred visible hit can win, and rematch clears projectiles and evidence', () => {
  const g = match()
  const range = g.range,
    d = range.duel
  until(g, () => d.visible)
  const aim = d.muzzle.clone().sub(g.eye)
  g.yaw = Math.atan2(-aim.x, -aim.z)
  g.pitch = Math.asin(aim.y / aim.length())
  g.click()
  until(g, () => range.state === 'complete')
  assert.equal(range.hit, true)
  advance(g, 120)
  assert.equal(d.defeated, false)
  g.key('KeyR')
  assert.notEqual(range.duel, d)
  assert.equal(range.duel.mind.lastSeen, undefined)
  assert.equal(range.duel.shotTime, 0)
  assert.equal(range.hit, false)
})

test('a visible flash triggers a delayed dodge at long range while cover stops the shot', () => {
  const game = match()
  const range = game.range
  range.reset(game, 2)
  const duel = range.duel
  until(game, () => duel.visible)
  const aim = duel.muzzle.clone().sub(game.eye)
  game.yaw = Math.atan2(-aim.x, -aim.z)
  game.pitch = Math.asin(aim.y / aim.length())
  game.click()
  advance(game, 7)
  assert.equal(duel.mind.stance, 1)
  until(game, () => duel.mind.action === 'ducking')
  assert.equal(range.state, 'flight')
  until(game, () => range.state === 'complete')
  assert.equal(range.hit, false)
})

test('a lateral dodge is swept from the start of the frame and rounds stop at expiry', () => {
  for (const expiresEarly of [false, true]) {
    const game = match()
    const rival = game.range.duel
    const aim = game.eye
    // The round reaches the player's edge before the strafe can clear it.
    aim.x += blacklist.width_m / 2 - duel.strafe_mps / 120
    rival.muzzle.copy(aim)
    rival.muzzle.z -= 2
    rival.fireAt(game, aim)
    if (expiresEarly) rival.shotTime = 1 / blacklist.speed_mps
    else game.keys.add('KeyA')
    advance(game, 1)
    assert.equal(game.range.health.loss > 0, !expiresEarly)
    assert.equal(rival.shotTime, 0)
  }
})

test('duel focus drains in real time and recharges under cover without changing practice', () => {
  const game = match()
  const range = game.range
  game.key('KeyQ')
  advance(game, Math.ceil(duel.focus_s * 60) + 1)
  assert.equal(range.overclock, false)
  assert.equal(range.duel.charge, 0)
  game.keys.add('KeyS')
  advance(game, 60)
  assert.ok(range.duel.charge > 0)
  assert.equal(range.aiming, false)
  game.keys.delete('KeyS')
  advance(game, 20)
  assert.equal(range.aiming, true)
  assert.equal(range.power, duel.initial_zoom)
})
