// Geometry checks for the joins between avenue footways and the plots behind them.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Matrix4, Scene, ShaderMaterial, Texture } from 'three'
import { worldgen } from '../src/core/config.ts'
import { laneHalf } from '../src/core/street-plan.ts'
import { Pavement } from '../src/render/pavement.ts'

test('the opening junction has a continuous outer kerb and no kerb inside the pavement', () => {
  const pavement = new Pavement(new Scene(), new ShaderMaterial(), { load: () => new Texture() })
  const matrix = new Matrix4()
  const boundary = worldgen.roads.major_width / 2
  const { tiles } = pavement
  const flags = tiles.geometry.attributes.roadEdges
  function edgesAt(x, z) {
    const found = []
    for (let i = 0; i < tiles.count; i++) {
      tiles.getMatrixAt(i, matrix)
      const m = matrix.elements
      if (Math.abs(x - m[12]) < m[0] / 2 && Math.abs(z - m[14]) < m[10] / 2)
        found.push([flags.getX(i), flags.getY(i), flags.getZ(i), flags.getW(i) % 2])
    }
    assert.equal(found.length, 1)
    return found[0]
  }
  for (const camera of [0, worldgen.chunks.size, -worldgen.chunks.size]) {
    pavement.update({ cells: new Map() }, camera, 0)
    for (const side of [-1, 1])
      for (const approach of [-1, 1]) {
        const z = approach * (boundary + 1)
        const strip = edgesAt((side * (laneHalf + boundary)) / 2, z)
        const plot = edgesAt(side * (boundary + 1), z)
        const street = side > 0 ? 0 : 1
        const end = approach > 0 ? 2 : 3
        assert.equal(strip[street], 1)
        assert.equal(strip[1 - street], 0)
        assert.equal(plot[street], 0)
        assert.equal(strip[end], 1)
        assert.equal(plot[end], 1)
      }
  }
})
