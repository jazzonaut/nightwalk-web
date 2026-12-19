// Police observations, dispatch, body and vehicle cover, escalation and extraction.
import assert from 'node:assert/strict'
import test from 'node:test'
import { Box3, Vector3 } from 'three'
import { Game, timestep } from '../src/core/game.ts'
import { blueHour, police, roadTraffic } from '../src/core/config.ts'
import { opening } from '../src/core/contracts.ts'
import { PoliceHelicopter } from '../src/core/police-helicopter.ts'
import { validatePolice } from '../src/core/police-response.ts'

function scene(level = 0) {
  const game = new Game(level)
  game.startDeployment({ ...opening(), posts: [], guards: 1, drone: false })
  const run = game.range.deployment
  run.watch.escort.fall(0)
  run.fired(game.position)
  run.candidate = run.watch.principal
  run.confirm()
  return { game, run, response: run.police }
}

test('invalid response thresholds and unsafe aircraft settings are rejected', () => {
  for (const change of [
    { deploy_m: police.spawn_m },
    { spawn_m: roadTraffic.fade_start },
    { dispatch_s: 0 },
    { winch_mps: 0 },
    { cooldown_s: Infinity },
    { air_after_s: police.cordon_after_s },
    { beam_range_m: police.orbit_m },
    { clearance_m: police.hull_radius_m },
    { siren_gain: 1.1 },
  ]) {
    assert.throws(() => validatePolice({ ...police, ...change }), RangeError)
  }
})

test('dispatch follows delayed snapshots and stops extrapolating stale positions', () => {
  const { game, response, run } = scene()
  const initial = run.watch.principal.position.clone()
  assert.deepEqual(response.focus, initial)
  const seen = game.eye
  response.tick(game, timestep, true)
  game.position.x += 10
  game.time += blueHour.reply_delay_s / 2
  response.tick(game, timestep, false)
  assert.deepEqual(response.focus, initial)
  game.time += blueHour.reply_delay_s
  response.tick(game, timestep, true)
  assert.deepEqual(response.focus, seen)
  const next = game.eye
  game.position.z += 50
  game.time += blueHour.reply_delay_s + timestep
  response.tick(game, timestep, false)
  assert.deepEqual(response.focus, next)
  assert.ok(response.velocity.x > 0)
  assert.equal(response.velocity.z, 0)
  game.time += police.cooldown_s + timestep
  response.tick(game, timestep, false)
  assert.equal(response.velocity.length(), 0)
  assert.deepEqual(response.focus, next)
  assert.ok(response.searching)
})

test('live vehicles use ordinary lanes, audible decoys and damage without leaking priority across retries', () => {
  const { game, run, response } = scene()
  for (let i = 0; i < Math.ceil(police.dispatch_s / timestep) + 2; i++) game.tick(timestep)
  const unit = response.units[0]
  const car = unit.car
  assert.ok(game.street.traffic.cars.includes(car))
  assert.ok(car.emergency && !car.turn)
  assert.ok(game.street.traffic.network.exits(car.lane).some((l) => l.key === car.next.key))
  const untouched = response.focus.clone()
  run.lure(new Vector3(2000, 2000, 2000), game.time)
  assert.deepEqual(response.focus, untouched)
  const lure = car.p.clone().addScalar(1)
  run.lure(lure, game.time)
  assert.deepEqual(response.focus, lure)
  assert.equal(run.contactReason, '')
  response.tick(game, timestep, true)
  run.lure(car.p, game.time)
  assert.deepEqual(response.focus, lure)
  car.strike(0, 1)
  game.tick(timestep)
  assert.equal(unit.car, undefined)
  assert.equal(car.response, undefined)
  game.startDeployment(game.assignment)
  assert.equal(game.range.deployment.police.level, 0)
  assert.equal(game.range.deployment.police.units.length, 0)
})

test('sustained sightings send an interceptor, a cross street unit and air support, then cool behind cover', () => {
  const { game, response } = scene()
  game.street.traffic.stream(game.position)
  for (let i = 0; i < Math.ceil(police.cordon_after_s / timestep) + 4; i++) {
    game.time += timestep
    game.position.x += timestep
    response.tick(game, timestep, true)
  }
  assert.equal(response.level, 3)
  assert.equal(response.units.length, 3)
  assert.ok(response.helicopter)
  const [first, second, third] = response.units
  assert.ok(second.goal.x > first.goal.x)
  assert.ok(third.goal.z < first.goal.z)
  assert.equal(new Set(response.units.map((u) => u.car?.id)).size, 3)
  game.position.set(500, 0, 500)
  for (let i = 0; i < (police.cooldown_s + police.cordon_after_s + 1) / timestep; i++) {
    game.time += timestep
    response.tick(game, timestep, false)
  }
  assert.equal(response.level, 1)
  assert.equal(response.contact, '')
  assert.ok(!response.helicopter || response.helicopter.retiring)
  assert.equal(second.car, undefined)
  assert.equal(third.car, undefined)
})

test('searchlight follows illuminated positions only and a damaged aircraft withdraws', () => {
  const { game, response, run } = scene()
  const focus = new Vector3(0, 400, 0)
  game.position.copy(focus)
  game.world.update(focus)
  const air = (response.helicopter = new PoliceHelicopter(game, focus))
  air.position.copy(focus)
  air.position.y += police.clearance_m
  air.tick(game, focus, game.eye, timestep)
  assert.ok(air.lit)
  const roof = new Box3(new Vector3(-30, 405, -30), new Vector3(30, 406, 30))
  run.solids.push(roof)
  air.tick(game, focus, game.eye, timestep)
  assert.equal(air.lit, false)
  assert.equal(air.progress, 0)
  assert.ok(air.length < police.clearance_m)
  const origin = air.position.clone()
  origin.y += 5
  const delta = new Vector3(0, -10, 0)
  assert.ok(run.contact(origin, delta, 1) < 1)
  run.confirm()
  assert.equal(run.victim, 'helicopter')
  assert.ok(air.retiring)
  assert.equal(air.contact(origin, delta, 1), Infinity)
  const y = air.position.y
  air.tick(game, focus, game.eye, timestep)
  assert.ok(air.position.y > y && !air.lit)
})

test('disembarked officers lose sight through solid cover and cannot transmit or fire after falling', () => {
  const { game, run, response } = scene()
  game.street.traffic.stream(game.position)
  game.time = police.dispatch_s + timestep
  run.tick(game, timestep)
  const unit = response.units[0]
  unit.car.response.holding = true
  unit.car.speed = 0
  game.time += timestep
  run.tick(game, timestep)
  assert.ok(unit.person.present)
  assert.ok(run.guards.includes(unit.weapon))
  game.position.set(0, 400, 0)
  unit.person.position.set(0, 400, -12)
  unit.person.yaw = 0
  for (let i = 0; i < 60; i++) {
    game.time += timestep
    run.tick(game, timestep)
  }
  assert.equal(run.contactReason, 'Officer')
  assert.ok(unit.weapon.progress > 0)
  run.solids.push(new Box3(new Vector3(-10, 399, -6), new Vector3(10, 405, -5)))
  game.time += timestep
  run.tick(game, timestep)
  assert.equal(unit.weapon.progress, 0)
  assert.equal(run.contactReason, '')
  const origin = unit.person.position.clone()
  origin.y += 4
  assert.ok(run.contact(origin, new Vector3(0, -5, 0), 1) < 1)
  run.confirm()
  assert.equal(run.struck, unit.person)
  assert.equal(run.clean, false)
  game.time += timestep
  run.tick(game, timestep)
  assert.equal(response.level, 3)
  assert.ok(!unit.person.present && !unit.watching)
})

test('a tall vehicle breaks police sight and absorbs a committed round', () => {
  const { game, response, run } = scene()
  game.street.traffic.stream(game.position)
  game.time = police.dispatch_s + timestep
  run.tick(game, timestep)
  const unit = response.units[0]
  const car = unit.car
  car.response.holding = true
  car.speed = 0
  game.time += timestep
  run.tick(game, timestep)
  game.position.set(0, 400, 0)
  unit.person.position.set(0, 400, -12)
  unit.person.yaw = 0
  game.ground = false
  for (let i = 0; i < 240 && !unit.weapon.incomingThreat; i++) {
    game.time += timestep
    run.tick(game, timestep)
  }
  assert.ok(unit.weapon.incomingThreat)
  car.height = roadTraffic.fleet.van[2]
  car.p.set(0, 400, -6)
  car.prev.copy(car.p)
  for (let i = 0; i < 4; i++) {
    game.time += timestep
    run.tick(game, timestep)
  }
  assert.ok(!unit.watching && !unit.weapon.incomingThreat)
  assert.ok(unit.weapon.strikeTime > 0)
  assert.equal(game.range.health.hp, run.initialHP)
})

test('a hidden player can leave a hot search and bank once without leaving stalled patrol cars', () => {
  const { run, game, response } = scene()
  game.street.traffic.stream(game.position)
  game.time = police.dispatch_s + timestep
  run.tick(game, timestep)
  const car = response.units[0].car
  assert.ok(car?.response)
  response.escalate()
  game.position.set(-301, 0, 305)
  for (let i = 0; i < 600 && run.phase === 'active'; i++) game.tick(timestep)
  assert.equal(run.phase, 'success')
  assert.equal(response.level, 0)
  assert.equal(game.score, run.points)
  assert.equal(game.cleared, 1)
  assert.equal(car.response, undefined)
  assert.ok(!game.street.traffic.cars.some((v) => v.response))
})

test('two fast sightings keep the lead cruiser moving while backup blocks the projected route', () => {
  const { game, response } = scene()
  game.street.traffic.stream(game.position)
  for (let frame = 0; frame < 240; frame++) {
    game.time += timestep
    game.position.x += roadTraffic.speed_mps * timestep
    response.tick(game, timestep, true)
  }
  const [lead, interceptor] = response.units
  assert.ok(response.velocity.x > roadTraffic.local_mps)
  assert.ok(interceptor.goal.x > lead.goal.x)
  for (const unit of [lead, interceptor]) {
    unit.car.p.copy(unit.goal)
    unit.car.speed = 0
  }
  game.time += timestep
  response.tick(game, timestep, true)
  assert.equal(lead.car.response.holding, false)
  assert.equal(interceptor.car.response.holding, true)
  assert.ok(interceptor.person.present)
})

function deployed() {
  const sceneState = scene()
  const { game, response } = sceneState
  game.street.traffic.stream(game.position)
  game.time = police.dispatch_s + timestep
  response.tick(game, timestep, false)
  const unit = response.units[0]
  unit.car.response.holding = true
  unit.car.speed = 0
  response.tick(game, timestep, false)
  return { ...sceneState, unit }
}

test('ground teams stay outside, only an identified rooftop gets a helicopter insertion', () => {
  const { game, response, unit } = deployed()
  response.focus.copy(game.eye)
  unit.person.position.set(-301, 0, 196)
  let descent = false
  for (let i = 0; i < 16 / timestep; i++) {
    const airCrew = response.units[3]
    const before = airCrew?.person.position.clone()
    game.time += timestep
    response.tick(game, timestep, true)
    assert.ok(unit.person.position.y < 1)
    if (!airCrew) continue
    assert.ok(airCrew.person.position.distanceTo(before) <= police.winch_mps * timestep + 1e-5)
    if (airCrew.route.cable) {
      descent = true
      assert.ok(response.helicopter.hovering)
      assert.equal(airCrew.person.x, response.helicopter.position.x)
      assert.equal(airCrew.person.z, response.helicopter.position.z)
      assert.ok(!airCrew.observer.watching)
    }
  }
  const officer = response.units[3]
  assert.ok(descent && officer.watching)
  assert.equal(officer.person.position.y, game.position.y)
  assert.ok(!response.helicopter.hovering)
  assert.equal(response.units.length, 4)
})

test('losing the spotlight aborts an approach and solid overhead cover denies a landing', () => {
  const { game, run, response } = deployed()
  response.focus.copy(game.eye)
  for (let i = 0; i < 14 / timestep && !response.helicopter?.approach; i++) {
    game.time += timestep
    response.tick(game, timestep, true)
  }
  assert.ok(response.helicopter.approach)
  const { x, y, z } = game.position
  run.solids.push(new Box3(new Vector3(x - 12, y + 3, z - 12), new Vector3(x + 12, y + 4, z + 12)))
  for (let i = 0; i < 6 / timestep; i++) {
    game.time += timestep
    response.tick(game, timestep, false)
  }
  assert.equal(response.helicopter.approach, undefined)
  assert.equal(response.units.length, 3)
})

test('officers investigate an open entrance and leave by the same door when the trail moves', async () => {
  const { updateRoom } = await import('../src/core/interior.ts')
  const { solidDistance } = await import('../src/core/mission-cover.ts')
  const { game, response, unit } = deployed()
  game.position.set(11.1, 0, 17.59349)
  game.world.update(game.position)
  game.street.traffic.stream(game.position)
  updateRoom(game, 1)
  const room = game.room
  assert.ok(room?.passable)
  room.world(0, 0, 4, game.position)
  updateRoom(game, timestep)
  const p = unit.person.position
  room.world(3, 0, -4, p)
  p.y = 0
  response.focus.copy(room.world(0, 1, -1))
  const eye = room.world(0, 1, -2)
  const direction = room.world(0, 1, 3).sub(eye).normalize()
  room.opening = 0
  assert.ok(solidDistance(game, eye, direction, 5) < 3)
  room.opening = 1
  assert.ok(solidDistance(game, eye, direction, 5) > 4.99)
  assert.ok(solidDistance(game, room.world(1, 1, -2), direction, 5) < 3)
  const counter = room.fittings[0]
  assert.ok(solidDistance(game, room.world(counter.x, 0.5, counter.z - 1), direction, 2) < 1)
  for (let i = 0; i < 6 / timestep && (!unit.watching || room.inward(p) < 1); i++) {
    game.time += timestep
    response.tick(game, timestep, false)
    if (Math.abs(room.inward(p)) < 0.2) assert.ok(Math.abs(room.across(p)) < 0.3)
    assert.ok(!room.contacts.some((c) => c.box.containsPoint(p)))
  }
  assert.ok(unit.watching)
  assert.ok(room.inward(p) > 0.3)
  game.room = undefined
  game.position.set(0, 0, 0)
  for (let i = 0; i < 6 / timestep && room.inward(p) > -1; i++) {
    game.time += timestep
    response.report({ point: game.eye, time: game.time, confidence: 'alert' })
    response.tick(game, timestep, false)
  }
  assert.ok(room.inward(p) < -1)
})

test('a lead officer returns through the driver door after a fast getaway', () => {
  const { game, unit } = deployed()
  const car = unit.car
  const door = unit.person.position.clone()
  unit.person.position.x += Math.sin(car.yaw) * 5
  unit.person.position.z += Math.cos(car.yaw) * 5
  unit.goal.copy(door)
  unit.goal.z += police.spawn_m
  const aim = new Vector3(0, 0, 1)
  for (let i = 0; i < 4 / timestep && unit.person.present; i++) {
    game.time += timestep
    unit.tick(game, game.eye, aim, timestep, true)
  }
  assert.ok(unit.person.position.distanceTo(door) <= blueHour.escort_gap_m)
  assert.equal(unit.person.present, false)
  assert.equal(car.response.holding, false)
})

test('backup guards the exit while a single officer searches and takes over if the lead falls', async () => {
  const { updateRoom } = await import('../src/core/interior.ts')
  const { game, response, unit } = deployed()
  game.position.set(11.1, 0, 17.59349)
  game.world.update(game.position)
  game.street.traffic.stream(game.position)
  updateRoom(game, 1)
  const room = game.room
  room.world(0, 0, 4, game.position)
  room.world(0, 0, -3, unit.person.position)
  response.focus.copy(room.world(0, 1, -1))
  response.escalate()
  response.tick(game, timestep, false)
  response.tick(game, timestep, false)
  const [, left, right] = response.units
  for (const backup of [left, right]) {
    assert.ok(backup.covering && room.inward(backup.goal) < 0)
    backup.release()
    backup.person.sheltered = false
    backup.person.position.copy(backup.goal)
  }
  assert.ok(room.across(left.goal) * room.across(right.goal) < 0)
  unit.person.fall(0)
  response.tick(game, timestep, false)
  assert.ok(!left.covering && right.covering)
  assert.deepEqual(left.goal, response.focus)
})

test('difficulty shortens escalation and identification without synchronising police volleys', () => {
  let previous = Infinity
  for (let level = 0; level < 4; level++) {
    const { game, response } = scene(level)
    const profile = game.contractLevel.blacklist
    game.street.traffic.stream(game.position)
    // Isolate the three officers from terrain, traffic and terrace security.
    game.position.set(0, 400, 0)
    game.ground = false
    let airAt
    while (response.units.length < 3 && game.time < police.cordon_after_s + 1) {
      game.time += timestep
      response.tick(game, timestep, true)
      if (response.level >= 2) airAt ??= game.time
    }
    assert.ok(Math.abs(airAt - police.air_after_s / profile.patrol_speed_scale) < 2 * timestep)
    assert.ok(
      Math.abs(game.time - police.cordon_after_s / profile.patrol_speed_scale) < 3 * timestep,
    )
    assert.ok(game.time < previous)
    previous = game.time
    for (const [i, unit] of response.units.entries()) {
      unit.release()
      unit.person.sheltered = false
      unit.person.position.set((i - 1) * 5, 400, -12)
      unit.person.yaw = Math.atan2(-unit.person.x, 12)
    }
    const start = game.time
    const hits = []
    while (game.time - start < 5 && hits.length < 3) {
      game.time += timestep
      response.tick(game, timestep, false)
      for (const unit of response.units) {
        const hp = game.range.health.hp
        unit.weapon.tick(game, timestep)
        if (game.time - start < blueHour.security.notice_s * profile.detection_time_scale)
          assert.equal(unit.weapon.progress, 0)
        if (game.range.health.hp < hp) hits.push(game.time - start)
      }
    }
    assert.equal(hits.length, 3)
    const first =
      blueHour.security.notice_s * profile.detection_time_scale +
      blueHour.security.guard_aim_s * profile.aim_time_scale
    assert.ok(Math.abs(hits[0] - first) < 3 * timestep)
    for (let i = 1; i < hits.length; i++)
      assert.ok(hits[i] - hits[i - 1] >= blueHour.reply_delay_s - timestep)
    assert.equal(game.range.health.hp, 100 - 3 * profile.guard_damage)
  }
})

test('a brief helicopter sweep pauses escape, cover resumes it and identification resets it', () => {
  const { game, response, run } = scene()
  game.position.set(-301, 0, 305)
  const tick = () => {
    game.time += timestep
    run.tick(game, timestep)
  }
  for (let i = 0; i < 30; i++) tick()
  const progress = run.escapeProgress
  assert.ok(progress > 0)
  response.focus.copy(game.eye)
  const air = (response.helicopter = new PoliceHelicopter(game, game.eye))
  air.position.copy(game.eye)
  air.position.y += police.clearance_m
  tick()
  assert.equal(run.escapeStep, 'beam')
  assert.equal(run.escapeProgress, progress)
  assert.equal(run.compromise, '')
  const { x, z } = game.position
  run.solids.push(new Box3(new Vector3(x - 5, 5, z - 5), new Vector3(x + 5, 6, z + 5)))
  tick()
  assert.equal(run.escapeStep, 'clear')
  assert.ok(run.escapeProgress > progress)
  run.solids.pop()
  for (let i = 0; i < 120 && !run.compromise; i++) tick()
  assert.equal(run.compromise, 'Helicopter')
  assert.equal(run.escapeStep, 'seen')
  assert.equal(run.escapeProgress, 0)
  assert.equal(run.escapeSecondsLeft, blueHour.security.search_s)
})
