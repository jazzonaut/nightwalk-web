// Live Blue Hour perception, reported evidence and interruptible social routines.
import { opening } from '../src/core/contracts.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector3 } from 'three'
import { Game } from '../src/core/game.ts'
import { blueHour, validateBlueHour, duel } from '../src/core/config.ts'

const cfg = blueHour.security
const dt = 1 / 60

function deploy() {
  const game = new Game(0, 'deployment', { fixed: opening() })
  const { security, watch } = game.range.deployment
  return { game, security, watch }
}

function advance(game, seconds) {
  for (let i = 0; i < Math.ceil(seconds / dt); i++) game.tick(dt)
}

function look(game, person) {
  const axis = person.position.clone().sub(game.eye)
  axis.y += blueHour.height_m[person.index]
  game.pitch = Math.asin(axis.y / axis.length())
  game.yaw = Math.atan2(-axis.x, -axis.z)
  person.yaw = Math.atan2(-axis.x, -axis.z)
}

function emit(game, kind, position, actor) {
  game.range.events.publish({
    kind,
    position,
    actor,
    time: game.time,
    source: 'player',
    shot: 1,
    surface: 'solid',
  })
}

test('a brief reflection is private, sustained glint is reported after a delay and stale leads expire', () => {
  const { game, security, watch } = deploy()
  look(game, watch.patrol)
  game.click(true)
  advance(game, cfg.notice_s / 2)
  assert.equal(security.patrol.lead.confidence, 'curious')
  assert.equal(security.escort.lead, undefined)
  advance(game, cfg.notice_s / 2 + dt)
  assert.equal(security.patrol.lead.confidence, 'suspicious')
  assert.equal(security.escort.lead, undefined)
  const reported = security.patrol.outgoing.point.clone()
  game.click(true)
  // Clear the reported patch before the airborne observer arrives.
  game.position.x -= 3.7
  game.position.z -= 3.5
  advance(game, blueHour.reply_delay_s + dt)
  assert.equal(security.escort.lead.source, watch.patrol)
  assert.equal(security.patrol.state, 'searching')
  assert.deepEqual(security.escort.lead.point, reported)
  assert.match(security.radio, /Reflection/)
  assert.equal(watch.principal.gesture, 'listen')
  advance(game, 2)
  assert.equal(watch.escort.gesture, 'shield')
  assert.ok(watch.escort.position.distanceTo(watch.principal.position) > 0.7)
  // Move again while the drone is checking that corner.
  game.position.x += 7.4
  game.position.z += 7
  advance(game, cfg.search_s + 3)
  assert.equal(security.patrol.lead, undefined)
  assert.equal(security.escort.lead, undefined)
  assert.equal(security.radio, '')
  assert.equal(watch.stop, 'meeting')
})

test('a gunshot reaches each witness at sound speed and gives an approximate sector only', () => {
  const { game, security, watch } = deploy()
  const shot = game.eye
  const delay = shot.distanceTo(watch.patrol.position) / duel.sound_mps
  emit(game, 'gunshot', shot)
  advance(game, delay - 2 * dt)
  assert.equal(security.patrol.lead, undefined)
  advance(game, 3 * dt)
  assert.equal(security.patrol.lead.cause, 'gunshot')
  assert.ok(security.patrol.lead.point.distanceTo(shot) > 1)
  advance(game, cfg.search_s + 1)
  assert.equal(game.range.deployment.phase, 'active')
  assert.equal(security.patrol.lead, undefined)
})

test('a flash behind the doors is hidden, and binoculars cannot produce a rifle reflection', () => {
  const { game, security, watch } = deploy()
  const behind = watch.patrol.position.clone().add(new Vector3(0, 1, -10))
  watch.patrol.yaw = Math.PI
  emit(game, 'flash', behind)
  assert.equal(security.patrol.lead, undefined)
  look(game, watch.patrol)
  game.tool = 'Binoculars'
  game.click(true)
  advance(game, cfg.confirm_s)
  assert.equal(security.patrol.lead, undefined)
  look(game, watch.patrol)
  emit(game, 'flash', game.eye)
  assert.equal(security.patrol.lead.confidence, 'engaged')
})

test('light and exposed cable travel are suspicious but do not order evacuation', () => {
  const { game, security, watch } = deploy()
  look(game, watch.patrol)
  game.tool = 'Spotlight'
  advance(game, cfg.notice_s + dt)
  assert.equal(security.patrol.lead.cause, 'light')
  game.key('KeyR')
  const run = game.range.deployment
  game.cables.push([game.eye, game.eye.add(new Vector3(0, 0, -10))])
  look(game, run.watch.patrol)
  advance(game, 1)
  assert.equal(run.security.patrol.lead.cause, 'cable')
  assert.equal(run.phase, 'active')
})

test('the patrol investigates a lure and the escort moves Mercer back from the rail', () => {
  const { game, watch, security } = deploy()
  advance(game, 16)
  assert.ok(watch.principal.z > blueHour.meeting_m[1])
  const point = watch.patrol.position.clone().add(new Vector3(-10, 0, 1))
  game.range.deployment.lure(point, game.time)
  advance(game, cfg.notice_s + blueHour.reply_delay_s + 3 * dt)
  assert.equal(security.escort.lead.cause, 'decoy')
  const x = watch.patrol.x
  advance(game, 4)
  assert.ok(watch.patrol.x < x)
  assert.ok(watch.principal.z <= blueHour.meeting_m[1] + 1e-5)
  assert.equal(game.range.deployment.phase, 'active')
})

test('a targeted near pass prompts a delayed warning, temporary cover, a return and clean restart', () => {
  const { game, watch, security } = deploy()
  emit(game, 'near-pass', watch.patrol.position, watch.patrol.index)
  advance(game, blueHour.reply_delay_s / 2)
  assert.equal(security.escort.lead, undefined)
  assert.equal(watch.principal.gesture, 'speak')
  advance(game, blueHour.reply_delay_s / 2 + dt)
  assert.equal(watch.principal.gesture, 'brace')
  assert.match(security.radio, /doors/)
  advance(game, 6)
  assert.equal(game.range.deployment.phase, 'active')
  assert.ok(watch.principal.sheltered)
  assert.equal(game.range.deployment.struck, undefined)
  const elapsed = watch.elapsed
  advance(game, cfg.search_s)
  assert.ok(watch.elapsed > elapsed)
  assert.ok(watch.principal.present)
  assert.equal(security.alarm, undefined)
  game.key('KeyR')
  assert.equal(game.range.deployment.phase, 'active')
  assert.equal(game.range.deployment.security.patrol.lead, undefined)
  assert.equal(game.range.deployment.security.radio, '')
})

test('a nearby impact ends the routine while distant impacts leave it alone', () => {
  const { game, watch } = deploy()
  emit(game, 'impact', game.eye)
  advance(game, 1)
  assert.equal(watch.principal.gesture, 'speak')
  emit(game, 'impact', watch.escort.position)
  game.tick(dt)
  assert.equal(watch.principal.gesture, 'brace')
  advance(game, 6)
  assert.ok(watch.principal.sheltered)
})

test('a second confirmed alarm gives a final shot until Mercer reaches the doors', () => {
  const { game, watch, security } = deploy()
  const run = game.range.deployment
  const miss = () => emit(game, 'near-pass', watch.principal.position, watch.principal.index)
  miss()
  advance(game, 6 + cfg.search_s)
  assert.ok(security.lastChance && watch.principal.present)
  miss()
  game.tick(dt)
  assert.equal(security.alarm, 'near-pass')
  assert.equal(run.phase, 'active')
  advance(game, 8)
  assert.ok(security.escaped)
  assert.equal(run.phase, 'failure')
  assert.equal(run.points, 0)
  assert.equal(run.overwatch.defeated, false)
})

test('a sustained glint confirms danger but a blocked lens cannot refresh it', () => {
  const { game, watch, security } = deploy()
  look(game, watch.patrol)
  game.click(true)
  advance(game, cfg.confirm_s + dt)
  assert.equal(security.patrol.state, 'engaged')
  const seen = security.patrol.lead.time
  game.world.hit = (origin, axis) => origin.clone().addScaledVector(axis, 1)
  advance(game, dt)
  assert.equal(watch.patrol.seesGlint, false)
  assert.equal(security.patrol.lead.time, seen)
})

test('a near miss on Mercer interrupts him even if neither guard saw the shooter', () => {
  const { game, watch, security } = deploy()
  emit(game, 'near-pass', watch.principal.position, watch.principal.index)
  game.tick(dt)
  assert.equal(watch.principal.gesture, 'brace')
  assert.equal(security.patrol.lead, undefined)
  advance(game, blueHour.reply_delay_s)
  assert.equal(security.patrol.lead.cause, 'near-pass')
})

test('reject invalid sight limits, timing, exit and bearing intervals', () => {
  for (const change of [
    { notice_s: 0 },
    { exit_z_m: 3 },
    { confirm_s: cfg.notice_s },
    { movement_m: cfg.sight_m + 1 },
    { sector_rad: Infinity },
    { search_s: blueHour.reply_delay_s },
  ]) {
    assert.throws(
      () => validateBlueHour({ ...blueHour, security: { ...cfg, ...change } }),
      /security/,
    )
  }
})
