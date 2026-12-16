import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  garden,
  dock,
  stopClock,
  courier,
  parcel,
  tableware,
  commuter,
} from '../src/render/nightModels.ts'

// A luminous strip flush with its backing can flicker without exceeding the HDR limit.
// Find axis-aligned rectangular faces in the merged, indexed models.
function panels(mesh) {
  const { position, normal, color } = mesh.attributes
  const indices = mesh.index.array
  const faces = []
  for (let i = 0; i < indices.length; i += 3) {
    const ids = new Set(indices.subarray(i, i + 6))
    if (ids.size !== 4) continue
    const a = indices[i]
    const axis = [0, 1, 2].find((k) => Math.abs(normal.getComponent(a, k)) === 1)
    if (axis === undefined) continue
    const side = normal.getComponent(a, axis)
    const plane = position.getComponent(a, axis)
    const vertices = [...ids]
    if (
      !vertices.every(
        (id) => normal.getComponent(id, axis) === side && position.getComponent(id, axis) === plane,
      )
    )
      continue
    const bounds = [(axis + 1) % 3, (axis + 2) % 3].map((k) =>
      vertices.map((id) => position.getComponent(id, k)),
    )
    if (!bounds.every((coords) => new Set(coords).size === 2)) continue
    faces.push({
      axis,
      side,
      plane,
      lit: [0, 1, 2].some((k) => color.getComponent(a, k) > 1),
      bounds: bounds.map((coords) => [Math.min(...coords), Math.max(...coords)]),
    })
    i += 3
  }
  return faces
}
for (const make of [garden, dock, stopClock, courier, parcel, tableware, commuter]) {
  test(make.name + ' light panels clear their backing', () => {
    const faces = panels(make())
    assert.ok(faces.length)
    for (const a of faces.filter((f) => f.lit)) {
      const clash = faces.find(
        (b) =>
          !b.lit &&
          a.axis === b.axis &&
          a.side === b.side &&
          Math.abs(a.plane - b.plane) < 0.0001 &&
          a.bounds.every(
            ([lo, hi], i) => Math.min(hi, b.bounds[i][1]) - Math.max(lo, b.bounds[i][0]) > 0.0001,
          ),
      )
      assert.ok(!clash, JSON.stringify({ a, clash }))
    }
  })
}
