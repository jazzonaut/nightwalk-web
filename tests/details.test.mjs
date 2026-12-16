import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { touchesChannel } from '../src/core/waterways.ts'
import fixtures from './fixtures/godot-details.json' with { type: 'json' }
import { generate, World } from '../src/core/world.ts'
import { beacons, worldgen } from '../src/core/config.ts'

test('Godot neon, intersection corners and manholes agree within 1 mm', () => {
  const kinds = new Set()
  for (const { i, j, lamps, covers, lights } of fixtures) {
    const { neons, street, plots } = generate(i, j, true, false)
    for (const [key, original] of Object.entries({ lamps, covers })) {
      const list = original.filter(([x, z]) => !touchesChannel(x, z))
      assert.equal(street[key].length, list.length)
      for (const [k, [x, z]] of list.entries()) {
        const p = street[key][k]
        assert.ok(Math.hypot(p.x - x, p.z - z) < 0.001)
        if (key === 'covers') assert.equal(p.smoke, true)
      }
    }
    // Compare only signs that remain on a dry building plot.
    const retained = lights.filter((light) =>
      plots.some(([x, z, X, Z]) => light.x >= x && light.x <= X && light.z >= z && light.z <= Z),
    )
    assert.equal(neons.length, retained.length)
    for (const [k, expected] of retained.entries()) {
      kinds.add(expected.kind)
      for (const [field, value] of Object.entries(expected)) {
        const actual = neons[k][field]
        if (typeof value === 'number')
          assert.ok(
            Math.abs(actual - value) < 0.001,
            `${i},${j} neon ${k} ${field} expected ${value}, got ${actual}`,
          )
        else assert.equal(actual, value)
      }
    }
  }
  assert.equal(kinds.size, 9)
})

test('rooftop frequencies use the first free channel and retain crowded beacons', () => {
  const world = new World()
  world.update(new Vector3(-82, 0, -134))
  const { frequencies, min_same_frequency_distance: distance } = beacons.beacon
  const assigned = []
  let crowded = 0
  // Replay the initial stream order and check against every preceding roof.
  const radius = worldgen.chunks.load_radius
  for (let r = 0; r <= radius; r++)
    for (let dx = -r; dx <= r; dx++)
      for (let dz = -r; dz <= r; dz++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue
        const i = world.center.x + dx,
          j = world.center.z + dz
        const cell = world.cells.get(i + ',' + j)
        for (const q of generate(i, j).sites) {
          if (q.frequency < 0) continue
          const actual = cell.sites.find((s) => s.id === q.id)
          const occupied = new Set(
            assigned
              .filter((s) => Math.hypot(s.p.x - q.p.x, s.p.z - q.p.z) < distance)
              .map((s) => s.frequency),
          )
          const free = frequencies
            .map((_, k) => (q.frequency + k) % frequencies.length)
            .find((n) => !occupied.has(n))
          if (free === undefined) crowded++
          assert.equal(actual.frequency, free ?? q.frequency, q.id)
          assert.deepEqual(actual.p, q.p)
          assigned.push(actual)
        }
      }
  assert.ok(crowded > 0)
})

test('Godot beacon candidates use the top section, rooftop feature and spatial channel', () => {
  for (const [i, j, k, x, y, z, channel] of [
    [0, -1, 1, 33.875, 148.9883, -59.75, 6],
    [-3, -5, 0, -178.75, 150.36279, -301.25, 4],
  ]) {
    const sites = generate(i, j).sites.filter((q) => q.frequency >= 0)
    assert.equal(sites.length, 1)
    assert.equal(sites[0].id, [i, j, k].join('/'))
    assert.ok(sites[0].p.distanceTo(new Vector3(x, y, z)) < 0.001)
    assert.equal(sites[0].frequency, channel)
  }
})
