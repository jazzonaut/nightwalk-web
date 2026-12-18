// Searchlight geometry, physical observation and delayed reports in the seeded club district.
import test from 'node:test'
import { opening } from '../src/core/contracts.ts'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { Game } from '../src/core/game.ts'
import { blueHour, validateBlueHour } from '../src/core/config.ts'
import { beamSlope } from '../src/core/search-drone.ts'

const cfg = blueHour.drone
const dt = 1 / 60

function setup() {
  const game = new Game(0, 'deployment', { fixed: opening() })
  const run = game.range.deployment
  return { game, run, drone: run.drone }
}

function until(game, condition) {
  for (let i = 0; i < Math.ceil(cfg.orbit_s / dt) && !condition(); i++) game.tick(dt)
  assert.ok(condition())
}

function fire(game, point) {
  const offset = point.clone().sub(game.eye)
  game.yaw = Math.atan2(-offset.x, -offset.z)
  game.pitch = Math.asin(offset.y / offset.length())
  game.click(true)
  game.click()
  until(game, () => game.range.state === 'complete')
}

test('direct and guided rifle shots destroy the moving drone independently of the contract', () => {
  for (const guided of [false, true]) {
    const { game, run, drone } = setup()
    const events = []
    game.range.events.subscribe((event) => events.push(event))
    if (guided) game.key('KeyF')
    const centre = drone.origin.clone()
    centre.y += cfg.hull_y_m
    fire(game, centre)
    assert.equal(events.at(-1).kind, 'hit')
    assert.equal(events.at(-1).actor, 'drone')
    assert.equal(run.victim, 'drone')
    assert.equal(game.range.contactEffect.kind, 'drone')
    assert.equal(game.range.contactEffect.floor, undefined)
    assert.equal(game.range.tracking, false)
    assert.ok(drone.down)
    assert.ok(run.clean && !run.rivalHit && run.watch.principal.present)
    assert.equal(run.phase, 'active')
    assert.equal(run.points, 0)
    const hit = drone.origin.clone()
    for (let i = 0; i < 30; i++) game.tick(dt)
    assert.ok(!drone.crashed && drone.origin.y < hit.y)
    assert.equal(drone.contact(drone.origin, new Vector3(0, 1, 0), 1), Infinity)
    until(game, () => drone.crashed)
    game.key('KeyR')
    assert.equal(game.range.deployment.drone.down, false)
    assert.equal(game.range.deployment.victim, undefined)
  }
})

test('a shot through the lamp interrupts a queued report and leaves the searchlight dark', () => {
  const { game, run, drone } = setup()
  until(game, () => drone.progress === 1)
  fire(game, drone.origin)
  assert.ok(drone.down)
  assert.equal(drone.illuminates(game, game.eye), false)
  assert.equal(drone.lit, false)
  assert.equal(drone.progress, 0)
  for (let i = 0; i < Math.ceil(blueHour.reply_delay_s / dt); i++) game.tick(dt)
  assert.notEqual(run.security.patrol.lead?.source, 'drone')
  assert.notEqual(run.security.escort.lead?.source, 'drone')
})

test('either fan can be struck, empty air and intervening walls cannot destroy the drone', () => {
  const { game, drone } = setup()
  const yaw = Math.atan2(drone.direction.x, drone.direction.z)
  const up = new Vector3(0, 1, 0)
  const delta = new Vector3(0, 4, 0)
  for (const side of [-1, 1]) {
    const start = new Vector3(side * cfg.fan_offset_m, -2, 0)
      .applyAxisAngle(up, yaw)
      .add(drone.origin)
    assert.ok(drone.contact(start, delta, 1) <= 1)
    start.addScaledVector(up, 4)
    assert.ok(drone.contact(start, delta, 1) > 1)
  }
  game.world.hit = (origin, axis) => origin.clone().addScaledVector(axis, 1)
  fire(game, drone.origin)
  assert.equal(game.range.hit, false)
  assert.equal(drone.down, false)
})

test('a full drone orbit clears buildings, respects gimbal speed and keeps the lamp normalised', () => {
  const { game, drone } = setup()
  const previous = drone.direction.clone()
  for (let i = 0; i < Math.ceil(cfg.orbit_s / dt); i++) {
    drone.tick(game, [], dt)
    assert.ok(previous.angleTo(drone.direction) <= cfg.slew_rad_s * dt + 1e-6)
    assert.ok(Math.abs(drone.direction.length() - 1) < 1e-6)
    previous.copy(drone.direction)
    if (i % 30 === 0)
      for (const block of game.world.near) assert.ok(block.box.distanceToPoint(drone.origin) > 2)
  }
})

test('the core detects a clear point, rejecting shadow, penumbra and the backwards cone', () => {
  const { game, drone } = setup()
  drone.direction.set(0, 1, 0)
  const point = drone.origin.clone()
  point.y += 10
  point.x += 10 * beamSlope * cfg.core_fraction * 0.95
  assert.equal(drone.illuminates(game, point), true)
  point.x = drone.origin.x + (10 * beamSlope * (1 + cfg.core_fraction)) / 2
  assert.equal(drone.illuminates(game, point), false)
  point.copy(drone.origin)
  point.y -= 5
  assert.equal(drone.illuminates(game, point), false)
  point.y = drone.origin.y + cfg.range_m + 1
  assert.equal(drone.illuminates(game, point), false)
  drone.direction.subVectors(game.position, drone.origin).normalize()
  assert.equal(
    drone.illuminates(game, game.position.clone().addScaledVector(drone.direction, 3)),
    false,
  )
})

test('a glimpse is lost behind cover', () => {
  const { game, drone } = setup()
  drone.tick(game, [], dt)
  assert.equal(drone.lit, false)
  drone.direction.subVectors(game.eye, drone.origin).normalize()
  drone.tick(game, [], dt)
  assert.ok(drone.progress > 0 && drone.progress < 1)
  game.world.hit = (origin, axis) => origin.clone().addScaledVector(axis, 1)
  drone.tick(game, [], dt)
  assert.equal(drone.progress, 0)
})

test('sustained contact delivers the observed snapshot after radio delay and resets on restart', () => {
  const { game, run, drone } = setup()
  until(game, () => drone.progress === 1)
  const observed = game.eye
  assert.equal(run.security.patrol.lead, undefined)
  game.position.x -= 3
  for (let i = 0; i < Math.floor(blueHour.reply_delay_s / dt) - 1; i++) game.tick(dt)
  assert.equal(run.security.patrol.lead, undefined)
  until(game, () => run.security.patrol.lead?.source === 'drone')
  assert.deepEqual(run.security.patrol.lead.point, observed)
  assert.equal(run.security.escort.lead.source, 'drone')
  assert.match(run.security.radio, /DRONE/)
  assert.match(run.overwatch.reason, /drone/)
  assert.equal(run.phase, 'active')
  until(game, () => !drone.lit)
  assert.equal(drone.progress, 0)
  game.key('KeyR')
  assert.equal(game.range.deployment.drone.progress, 0)
  assert.equal(game.range.deployment.security.radio, '')
  game.startSurveillance()
  assert.equal(game.range.deployment, undefined)
})

test('an abandoned portable cable reveals only its illuminated anchor', () => {
  const { game, drone } = setup()
  const from = drone.origin.clone().addScaledVector(drone.direction, 10)
  const line = [from, game.position.clone()]
  let report
  for (let i = 0; i < 120 && !report; i++) report = drone.tick(game, [line], dt)
  assert.equal(report.cause, 'cable')
  assert.deepEqual(report.point, from)
})

test('invalid cone geometry, shader budgets and exposure timing are rejected', () => {
  for (const change of [
    { fan_rim_m: cfg.fan_radius_m },
    { hull_rx_m: 0 },
    { lamp_length_m: NaN },
    { core_fraction: 1 },
    { half_angle_rad: 0 },
    { identify_s: cfg.dwell_s },
    { beam_samples: 33 },
    { beam_samples: 4.5 },
    { range_m: NaN },
    { shadow_size: 0 },
    { tint: 'unknown' },
    { orbit_s: 0 },
  ]) {
    assert.throws(() => validateBlueHour({ ...blueHour, drone: { ...cfg, ...change } }), /drone/)
  }
})
