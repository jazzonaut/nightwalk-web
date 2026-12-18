// Contract 001 at the real seed. Sightings are earned through the optics.
import assert from 'node:assert/strict'
import test from 'node:test'
import { clubStructure } from '../src/core/mission-cover.ts'
import { Game } from '../src/core/game.ts'
import { blueHour, validateBlueHour } from '../src/core/config.ts'

function start() {
  const game = new Game(0)
  game.startSurveillance()
  return game
}

function look(game, person) {
  const offset = person.position.clone().sub(game.eye)
  offset.y += 1.18
  game.yaw = Math.atan2(-offset.x, -offset.z)
  game.pitch = Math.asin(offset.y / offset.length())
}

test('Blue Hour rejects impossible routes, pace, zoom and handoff times', () => {
  for (const settings of [
    { height_m: [1, 2] },
    { patrol_m: [] },
    { pause_variation: 1 },
    { initial_zoom: 0 },
    { walk_mps: [0, 1, 1] },
    { observer_m: [0, NaN, 1] },
    { reply_delay_s: 5 },
    { check_s: 10 },
    { gesture_response: 0 },
  ])
    assert.throws(() => validateBlueHour({ ...blueHour, ...settings }), RangeError)
})

test('the club sits on the reserved roof and all three subjects can be logged without firing', () => {
  const g = start()
  const watch = g.range.surveillance
  const roofs = [...g.world.cells.values()]
    .flatMap((c) => c.blocks)
    .filter((b) => b.id === blueHour.roof_id)
  const roof = roofs.at(-1).box
  assert.ok(Math.abs(roof.max.y - blueHour.terrace_m[1]) < 0.6)
  for (const person of watch.subjects) {
    look(g, person)
    g.click()
    assert.ok(person.identified)
  }
  assert.equal(watch.complete, false)
  for (let i = 0; i < 1500 && watch.principal.gesture !== 'phone'; i++) g.tick(1 / 60)
  assert.equal(watch.principal.gesture, 'phone')
  look(g, watch.principal)
  g.click()
  assert.equal(watch.complete, true)
  assert.equal(g.range.state, 'ready')
  assert.equal(g.range.tracking, false)
  assert.equal(g.cues.includes('Rifle'), false)
  g.key('KeyR')
  assert.equal(g.range.surveillance.complete, false)
  assert.equal(g.range.surveillance.elapsed, 0)
})

test('the nearest body or a solid obstruction masks a sighting', () => {
  const g = start()
  const w = g.range.surveillance
  look(g, w.principal)
  w.escort.position.copy(w.principal.position).lerp(g.eye, 0.1)
  g.click()
  assert.equal(w.focused, w.escort)
  assert.equal(w.principal.identified, false)
  g.world.hit = (origin, dir) => origin.clone().addScaledVector(dir, 1)
  g.click()
  assert.equal(w.focused, undefined)
})

test('five minutes of conversation, movement and guard exchanges keep the routes clear', () => {
  const g = start()
  const w = g.range.surveillance
  const stops = new Set()
  let calls = 0,
    received = false,
    reply = false
  for (let i = 0; i < 60 * 300; i++) {
    const before = w.stop
    w.tick(g, 1 / 60)
    if (before !== 'call' && w.stop === 'call') {
      calls++
      stops.add(Math.round(w.principal.x))
      assert.equal(w.escort.speed, 0)
    }
    if (w.escort.gesture === 'radio') {
      assert.equal(w.patrol.gesture, 'listen')
      received = true
    }
    if (w.patrol.gesture === 'radio') reply = received
    for (const person of w.subjects) {
      assert.ok(Math.abs(person.x) < 6 && Math.abs(person.z) < 4)
      for (const other of w.subjects)
        if (person !== other) assert.ok(person.position.distanceTo(other.position) > 0.65)
    }
  }
  assert.ok(calls > 4 && reply)
  assert.equal(stops.size, 2)
})

test('the same rail blocks a sighting at rail height and leaves the upper body visible', () => {
  const game = start()
  const watch = game.range.watch
  const [, height, z] = clubStructure.rail
  game.position.copy(watch.principal.position)
  game.position.z = blueHour.terrace_m[2] + z + 1
  game.position.y += height - game.eyeHeight
  game.yaw = game.pitch = 0
  game.click()
  assert.equal(watch.focused, undefined)
  game.position.y += 0.3
  game.click()
  assert.equal(watch.focused, watch.principal)
})
