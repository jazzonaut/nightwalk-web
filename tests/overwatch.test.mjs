// Live contract geometry, incomplete radio evidence and the shared rifle's commitment window.
import { opening } from '../src/core/contracts.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector3 } from 'three'
import { blueHour, duel, validateBlueHour } from '../src/core/config.ts'
import { Game } from '../src/core/game.ts'

const cfg = blueHour.overwatch
const dt = 1 / 60

function deploy() {
  const game = new Game(0, 'deployment', { fixed: opening() })
  const run = game.range.deployment
  return { game, run, rival: run.overwatch }
}

function advance(game, seconds) {
  for (let i = 0; i < Math.ceil(seconds / dt); i++) game.tick(dt)
}

function until(game, condition) {
  for (let i = 0; i < 600 && !condition(); i++) game.tick(dt)
  assert.ok(condition())
}

test('the occupied roof supports the post and its cover', () => {
  const { game, run, rival } = deploy()
  const post = new Vector3().fromArray(cfg.post_m)
  const roof = game.world.near.find((b) => b.id === cfg.roof_id && b.box.containsPoint(post))
  assert.equal(roof.box.max.y, post.y)
  for (const box of rival.cover) {
    assert.ok(box.min.x >= roof.box.min.x && box.max.x <= roof.box.max.x)
    assert.ok(box.min.z >= roof.box.min.z && box.max.z <= roof.box.max.z)
  }
})

test('binoculars stay safe, and a hidden rifle supplies no position through a vent', () => {
  const { game, rival } = deploy()
  game.tool = 'Binoculars'
  game.click(true)
  until(game, () => rival.mind.action === 'scanning')
  advance(game, 0.25)
  assert.equal(rival.mind.lastSeen, undefined)
  const mask = rival.cover[1]
  mask.min.x -= duel.lane_m
  mask.max.x += duel.lane_m
  game.tool = 'Rifle'
  advance(game, duel.aim_s)
  assert.equal(rival.mind.lastSeen, undefined)
  assert.equal(rival.mind.shots, 0)
})

test('a delayed guard report can send the rival to an empty sector without granting a shot', () => {
  const { game, run, rival } = deploy()
  const decoy = run.watch.patrol.position.clone().add(new Vector3(-10, 0, 5))
  const start = rival.home.clone()
  run.lure(decoy, game.time)
  advance(game, blueHour.security.notice_s + blueHour.reply_delay_s)
  assert.deepEqual(rival.home, start)
  advance(game, cfg.report_turn_s + 4 * dt)
  assert.deepEqual(rival.home, decoy)
  assert.equal(rival.reason, 'Checking a noise')
  game.yaw += Math.PI / 2 // Keep the scope reflection off the terrace.
  game.click(true)
  advance(game, duel.opening_s + duel.aim_s)
  assert.equal(rival.mind.lastSeen, undefined)
  assert.equal(rival.mind.shots, 0)
})

test('an unseen rifle report arrives late and directs a search without a visual lock', () => {
  const { game, run, rival } = deploy()
  const west = new Vector3().fromArray(blueHour.deployment.search_m[1])
  const point = west.clone().add(new Vector3(0.6, 1.2, 0.2))
  game.range.events.publish({
    kind: 'gunshot',
    source: 'player',
    position: point,
    time: game.time,
    shot: 1,
  })
  advance(game, cfg.report_turn_s)
  assert.deepEqual(rival.home, game.position)
  advance(game, point.distanceTo(rival.muzzle) / duel.sound_mps + dt)
  assert.deepEqual(rival.home, west)
  assert.equal(rival.mind.lastSeen, undefined)
  assert.equal(rival.mind.shots, 0)
})

test('a sighted cable sends overwatch to the report, an unseen ride stays private', () => {
  const { game, run, rival } = deploy()
  const line = {
    from: game.position.clone().add(new Vector3(0, 0, -4)),
    to: new Vector3().fromArray(blueHour.observer_m),
  }
  game.cables.push([line.from, line.to])
  advance(game, cfg.report_turn_s + dt)
  assert.deepEqual(rival.home, game.position)
  const crossing = line.from.clone().lerp(line.to, 0.35)
  rival.report({
    source: run.watch.patrol,
    cause: 'cable',
    point: crossing,
    time: game.time,
    confidence: 'suspicious',
  })
  advance(game, cfg.report_turn_s + dt)
  assert.deepEqual(rival.home, crossing)
  const later = line.from.clone().lerp(line.to, 0.8)
  rival.report({
    source: run.watch.escort,
    cause: 'cable',
    point: later,
    time: game.time,
    confidence: 'suspicious',
  })
  advance(game, cfg.report_turn_s + dt)
  assert.ok(rival.home.distanceTo(later) <= cfg.sector_m + 1e-6)
  assert.equal(rival.mind.lastSeen, undefined)
})

test('lowering the rifle breaks tracking and a repeated peek is recognised', () => {
  const { game, rival } = deploy()
  game.click(true)
  until(game, () => rival.mind.aimProgress > 0)
  game.click(true)
  advance(game, duel.reaction_s)
  assert.equal(rival.mind.action, 'holding')
  assert.equal(rival.mind.aimProgress, 0)
  game.click(true)
  until(game, () => rival.mind.action === 'tracking')
  assert.equal(rival.mind.repeats, 1)
})

test('commitment freezes the world point, lowering and moving can evade the shot', () => {
  const { game, rival, run } = deploy()
  const events = []
  game.range.events.subscribe((event) => events.push(event))
  game.pitch += 0.4 // Isolate the rifle exchange from the patrol's glint report.
  game.click(true)
  until(game, () => rival.mind.action === 'committed')
  const locked = rival.lock.clone()
  const opening = rival.mind.x
  game.click(true)
  game.keys.add('KeyD')
  until(game, () => rival.incomingThreat)
  assert.deepEqual(rival.lock, locked)
  until(game, () => !rival.shotTime)
  assert.ok(events.some((e) => e.source === 'rival' && e.kind === 'gunshot'))
  assert.equal(run.phase, 'active')
  assert.equal(run.security.escort.lead, undefined)
  until(game, () => Math.abs(rival.mind.x - opening) > 1)
  assert.equal(rival.mind.stance, 0)
})

test('staying exposed produces a warned, physical player hit and restart clears it', () => {
  const { game, run, rival } = deploy()
  const events = []
  game.range.events.subscribe((event) => events.push(event))
  game.click(true)
  until(game, () => rival.mind.aimProgress > 0)
  until(game, () => rival.incomingThreat)
  assert.equal(run.phase, 'active')
  until(game, () => events.some((e) => e.kind === 'hit' && e.source === 'rival'))
  assert.equal(rival.defeated, false)
  assert.equal(run.phase, 'active')
  assert.equal(game.range.health.hp, 100 - game.difficulty.blacklist.sniper_damage)
  assert.equal(run.shots, 0)
  game.key('KeyR')
  assert.equal(game.range.deployment.overwatch.mind.lastSeen, undefined)
  assert.equal(game.range.deployment.overwatch.defeated, false)
  assert.equal(game.range.health.hp, 100)
  assert.equal(game.range.deployment.phase, 'active')
})

test('hitting overwatch removes the threat without resolving the contract', () => {
  const { game, run, rival } = deploy()
  until(game, () => rival.mind.action === 'scanning')
  const axis = rival.muzzle.clone().sub(game.eye)
  game.yaw = Math.atan2(-axis.x, -axis.z)
  game.pitch = Math.asin(axis.y / axis.length())
  const events = []
  game.range.events.subscribe((event) => events.push(event))
  game.click(true)
  game.click()
  until(game, () => run.rivalHit)
  assert.equal(run.phase, 'active')
  assert.equal(run.rivalHit, true)
  assert.equal(events.at(-1).actor, 'rival')
})

test('overwatch needs a distinct roof, a finite post and a usable search window', () => {
  for (const change of [
    { roof_id: blueHour.roof_id },
    { post_m: [0, 0, NaN] },
    { sector_m: 0 },
    { report_turn_s: duel.memory_s },
  ]) {
    assert.throws(
      () => validateBlueHour({ ...blueHour, overwatch: { ...cfg, ...change } }),
      /overwatch/,
    )
  }
})
