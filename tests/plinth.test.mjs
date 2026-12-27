// Masonry fit and active sliding-door clearances at street level.
import assert from 'node:assert/strict'
import test from 'node:test'
import { sidewalkTop } from '../src/core/crosswalks.ts'
import { streetElevation } from '../src/core/street-elevation.ts'
import {
  copingDepth,
  frameHalfWidth,
  indexDoors,
  sameDoors,
  plinthRuns,
} from '../src/render/plinth.ts'

test('stone footings step uphill and cover the full exposed wall between entrance frames', () => {
  for (const [side, wall, sign, start] of [
    [true, 231, 1, 458],
    [false, 320, -1, 194],
    [false, 0, 1, -6],
  ]) {
    const doors = [start + 2.3, start + 8.8]
    const height = (u, d) =>
      side ? streetElevation(wall + sign * d, u) : streetElevation(u, wall + sign * d)
    const floor = height(start + 6, 0)
    let length = 0,
      steps = new Set()
    plinthRuns(side, wall, sign, start, start + 12, floor, doors, (u, w, low, top) => {
      length += w
      steps.add(top)
      for (const door of doors) assert.ok(Math.abs(door - u) >= w / 2 + frameHalfWidth - 1e-6)
      for (let i = 0; i <= 40; i++)
        for (const d of [0, copingDepth]) {
          const ground = sidewalkTop + height(u + w * (i / 40 - 0.5), d)
          assert.ok(low < ground && top > ground)
        }
    })
    assert.ok(Math.abs(length - (12 - 4 * frameHalfWidth)) < 1e-6)
    if (wall === 0) assert.equal(steps.size, 1)
    else assert.ok(steps.size > 1)
  }
})

test('streamed openings select the correct face, sorted independently of waypoint order', () => {
  const block = { box: { min: { x: -16, z: 9 }, max: { x: 0, z: 21 } } }
  const stops = [
    [0, 13, -Math.PI / 2],
    [-16, 11, Math.PI / 2],
    [-8, 21, Math.PI],
    [-3, 9, 0],
    [-13, 9, 0],
    [0, 30, -Math.PI / 2],
  ].map(([x, z, face]) => ({ door: { x, z }, face }))
  const doors = indexDoors(stops)(block)
  assert.deepEqual(doors, [[13], [11], [-8], [-13, -3]])
  assert.ok(sameDoors(doors, indexDoors(stops.reverse())(block)))
  assert.ok(!sameDoors(doors, indexDoors([])(block)))
})
