import { test } from 'node:test'
import assert from 'node:assert/strict'
import { roadTraffic } from '../src/core/config.ts'
import {
  motorModel,
  signalModel,
  platformModel,
  robot,
  vehicleBody,
  bodyStyles,
} from '../src/render/motor-models.ts'

test('fleet wheels turn about their own axles and touch road level', () => {
  for (const kind of [...Object.keys(roadTraffic.fleet), ...bodyStyles]) {
    const mesh = motorModel(kind)
    const { position, joint, label } = mesh.attributes
    const axles = new Map()
    for (let i = 0; i < position.count; i++) {
      if (joint.getX(i) !== 7) continue
      const r = label.getX(i),
        z = label.getY(i)
      assert.ok(r > 0, kind)
      const radius = Math.hypot(position.getY(i) - r, position.getZ(i) - z)
      assert.ok(radius <= r + 1e-6, kind)
      axles.set(z, Math.min(axles.get(z) ?? Infinity, r - radius))
    }
    assert.equal(axles.size, kind === 'monowheel' ? 1 : kind === 'freight' ? 3 : 2, kind)
    for (const gap of axles.values()) assert.ok(Math.abs(gap) < 1e-6, kind)
  }
  const delivery = robot()
  delivery.computeBoundingBox()
  assert.ok(Math.abs(delivery.boundingBox.min.y) < 1e-6)
})

test('the bus front tyre clears the closed boarding doors', () => {
  const { position, joint, label } = motorModel('bus').attributes
  let front = -Infinity,
    step = Infinity
  for (let i = 0; i < position.count; i++) {
    if (joint.getX(i) === 7) front = Math.max(front, label.getY(i) + label.getX(i))
    if (Math.abs(joint.getX(i)) === 8) step = Math.min(step, position.getZ(i))
  }
  assert.ok(front > 0 && Number.isFinite(step) && front < step)
})

test('parked, street and motorway traffic reuse stable body styles', () => {
  const cars = new Set(),
    vans = new Set()
  for (let id = -40; id < 40; id++) {
    if (id % 4) cars.add(vehicleBody('coupe', id))
    else vans.add(vehicleBody('van', id))
    for (const kind of ['bus', 'rescue', 'bike', 'taxi', 'freight', 'sweeper'])
      assert.equal(vehicleBody(kind, id), kind)
  }
  assert.deepEqual(cars, new Set(['coupe', 'classic', 'brake', 'rally']))
  assert.deepEqual(vans, new Set(['van', 'market']))
  for (const style of bodyStyles) {
    const model = motorModel(style)
    model.computeBoundingBox()
    const [length, width, height] = roadTraffic.fleet[style === 'market' ? 'van' : 'coupe']
    const { min, max } = model.boundingBox
    assert.ok(max.y <= height + 0.01 && Math.abs(min.y) < 0.001, style)
    // Allow external mirrors and bumper lamps beyond the chassis.
    assert.ok(max.x - min.x <= width + 0.36 && max.z - min.z <= length + 0.21, style)
    for (const joint of [1, 2, 3, 4, 5, 7, 9, 12])
      assert.ok(model.attributes.joint.array.includes(joint), style)
  }
})

test('vehicle glass spans the sill and roof with cabin lighting confined to bus side panes', () => {
  for (const kind of [...Object.keys(roadTraffic.fleet), ...bodyStyles]) {
    if (['bike', 'superbike', 'monowheel'].includes(kind)) continue
    const { label, joint } = motorModel(kind).attributes
    const heights = new Set()
    let busSides = false
    for (let i = 0; i < joint.count; i++) {
      if (joint.getX(i) !== 2) continue
      heights.add(label.getY(i))
      if (label.getX(i) === 1) busSides = true
    }
    assert.deepEqual(heights, new Set([0, 1]), kind)
    assert.equal(busSides, kind === 'bus')
  }
})

test('signal joints cover three distinct domed lenses with radial coordinates', () => {
  const { joint, position, label } = signalModel().attributes
  let above = Infinity
  for (const id of [20, 21, 22]) {
    let top = -Infinity,
      bottom = Infinity,
      centre = -Infinity,
      rim = Infinity
    for (let i = 0; i < joint.count; i++) {
      if (joint.getX(i) !== id) continue
      const radius = Math.hypot(label.getX(i), label.getY(i))
      assert.ok(radius <= 1.00001)
      if (radius < 0.001) centre = Math.max(centre, position.getZ(i))
      if (radius > 0.999) rim = Math.min(rim, position.getZ(i))
      top = Math.max(top, position.getY(i))
      bottom = Math.min(bottom, position.getY(i))
    }
    assert.ok(centre > rim && top < above && top > bottom)
    above = bottom
  }
})
test('shelter seats and supports stay behind the boarding lane', () => {
  for (const air of [false, true]) {
    const { position } = platformModel(air).attributes
    for (let i = 0; i < position.count; i++) {
      const y = position.getY(i)
      if (y > 0.05 && y < 2.05) assert.ok(position.getX(i) < 0)
    }
  }
})

test('fleet and shelter panels use intact artwork on both sides without sharing moving joints', async () => {
  const { panels, firstPanel } = await import('../src/render/textures/fleet.ts')
  const pairs = [
    ['van', 'dispatch'],
    ['market', 'farm'],
    ['taxi', 'taxi'],
    ['rescue', 'rescue'],
    ['sweeper', 'city'],
    ['freight', 'cargo'],
    ['bus', 'bus'],
    ['rally', 'racing'],
  ]
  function check(mesh, name, sides) {
    const { joint, label, normal } = mesh.attributes
    const tag = firstPanel - panels.indexOf(name)
    const ends = new Set()
    const coords = new Set()
    for (let i = 0; i < joint.count; i++) {
      if (joint.getX(i) !== tag) continue
      ends.add(Math.sign(normal.getX(i)))
      coords.add(label.getX(i) + ',' + label.getY(i))
    }
    assert.deepEqual(ends, new Set(sides), name)
    assert.deepEqual(coords, new Set(['0,0', '0,1', '1,0', '1,1']), name)
  }
  for (const [body, name] of pairs) check(motorModel(body), name, [-1, 1])
  for (const air of [false, true]) {
    const stop = platformModel(air)
    for (const name of ['ticket', 'transfer', 'stop']) check(stop, name, [1])
  }
})
