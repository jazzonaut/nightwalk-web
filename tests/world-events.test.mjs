// Events at the simulation boundary, independent of render frames and audio.
import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector3 } from 'three'
import { Game } from '../src/core/game.ts'
import { blacklist, validateBlacklist } from '../src/core/config.ts'
import { RifleEvents, WorldEvents } from '../src/core/world-events.ts'

test('a clipped segment cannot pass a listener beyond cover, and each shot only passes once', () => {
  const events = new WorldEvents()
  const rifle = new RifleEvents(events, 'player')
  const origin = new Vector3(0, 1, 0)
  const axis = new Vector3(0, 0, -1)
  const feet = new Vector3(1, 0, -5)
  const log = []
  const unsubscribe = events.subscribe((event) => log.push(event))
  rifle.launch(1, origin)
  rifle.pass(2, origin, axis, 4, 0, feet, 2)
  rifle.pass(2, origin, axis, 6, 1, new Vector3(blacklist.near_pass_m + 1, 0, -5), 2)
  assert.deepEqual(
    log.map((e) => e.kind),
    ['flash', 'gunshot'],
  )
  rifle.pass(2, origin, axis, 6, 0, feet, 2)
  rifle.pass(2, origin, axis, 6, 0, feet, 2)
  assert.equal(log.length, 3)
  assert.equal(log[2].kind, 'near-pass')
  assert.deepEqual(log[2].position, { x: 0, y: 1, z: -5 })
  rifle.launch(3, origin)
  rifle.pass(4, origin, axis, 6, 0, feet, 2)
  assert.equal(log.at(-1).shot, 2)
  unsubscribe()
  rifle.impact(5, origin)
  origin.setScalar(99)
  assert.equal(log.length, 6)
  assert.ok(Object.isFrozen(log[0].position))
  assert.deepEqual(log[0].position, { x: 0, y: 1, z: 0 })
  assert.throws(() => validateBlacklist({ ...blacklist, near_pass_m: 0 }), RangeError)
})

test('a rival round reports a body impact before the player hit, with no self-hearing', () => {
  const game = new Game(0)
  game.startRange(true)
  const log = []
  game.range.events.subscribe((event) => log.push(event))
  for (let i = 0; i < 900 && !game.range.health.loss; i++) game.tick(1 / 60)
  assert.deepEqual(
    log.map((e) => e.kind),
    ['flash', 'gunshot', 'impact', 'hit'],
  )
  assert.ok(log.every((event) => event.source === 'rival' && event.shot === 1))
  assert.equal(log[2].surface, 'body')
  assert.equal(log[3].actor, 'player')
  assert.ok(log[0].time < log[3].time)
  assert.equal(game.range.duel.mind.lastHeard, undefined)
})
