import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { Game } from '../src/core/game.ts'
import { core, scenery, worldgen } from '../src/core/config.ts'
import { weatherAt } from '../src/render/weather.ts'
import { places, walkAt, courierAt } from '../src/render/places.ts'

test('weather clears after the fog, retains wet pavement and loops smoothly', () => {
  const cycle = core.weather.cycle_seconds
  const at = (t) => weatherAt(t * cycle, 0, 0)
  assert.ok(at(0.16).rain > at(0).rain)
  assert.ok(at(0.35).fog > at(0).fog)
  assert.ok(at(0.6).wet > at(0.75).wet)
  assert.equal(at(0.65).rain, 0)
  assert.equal(at(0.65).lightning, 0)
  assert.ok(at(0.65).fog < at(0).fog)
  assert.deepEqual(at(0), at(1))
  try {
    core.weather.cycle_seconds = 0
    assert.deepEqual(at(0.5), { rain: 1, fog: 1, wet: 1, lightning: 1 })
  } finally {
    core.weather.cycle_seconds = cycle
  }
})

test('a courier completes the drop before returning empty', () => {
  const route = { left: 1, right: 14, y: 16, z: 44, offset: 0 }
  const cycle = scenery.blocks.delivery_seconds
  const at = (t) => courierAt(route, t * cycle)
  assert.equal(at(0.25).load, 1)
  assert.equal(at(0.25).lift, 1)
  assert.equal(at(0.45).x, route.right)
  assert.equal(at(0.45).lift, 0)
  assert.equal(at(0.45).load, 1)
  assert.equal(at(0.53).load, 0)
  assert.equal(at(0.75).load, 0)
  assert.deepEqual(at(1), at(0))
  try {
    scenery.blocks.delivery_seconds = 0
    assert.throws(() => at(0.5), RangeError)
  } finally {
    scenery.blocks.delivery_seconds = cycle
  }
})

test('commuters, couriers and gardens retain their locations after streaming', () => {
  const g = new Game(0)
  const camera = new Vector3(0, 2, 0)
  const scan = () => places(g.world, camera, 125)
  g.world.update(camera)
  const before = scan()
  for (const list of Object.values(before)) assert.ok(list.length)
  assert.ok(before.walks.some((w) => w.raised) && before.walks.some((w) => !w.raised))
  for (const w of before.walks) {
    const p = { ...w, offset: 0 }
    const crossing = ((w.half + 1.4) * 2) / scenery.street.walking_speed
    assert.equal(
      walkAt(p, crossing / 2).y,
      w.raised
        ? worldgen.roads.sidewalk_height + worldgen.roads.curb_height
        : worldgen.roads.road_height,
    )
    assert.ok(walkAt(p, crossing + 1).y > worldgen.roads.road_height)
  }
  g.world.update(new Vector3(1600, 50, 0))
  g.world.update(camera)
  assert.deepEqual(scan(), before)
})
