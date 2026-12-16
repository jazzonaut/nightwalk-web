import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { bridgeStyle, quayInterval, bridgeSide, portals } from '../src/render/crossings.ts'
import { Batch } from '../src/render/batch.ts'
import { BoxGeometry, Scene } from 'three'
import { worldgen } from '../src/core/config.ts'
import { Game } from '../src/core/game.ts'
import { move } from '../src/core/movement.ts'
import { destinations } from '../src/core/destinations.ts'
import { generate } from '../src/core/buildings.ts'
import { chunkSize } from '../src/core/roads.ts'
import { World } from '../src/core/world.ts'
import {
  banksAt,
  bankSample,
  channelAt,
  channelKind,
  touchesChannel,
  validateWaterways,
  waterDepth,
} from '../src/core/waterways.ts'

const w = worldgen.waterways
test('channel banks join from either direction across distant signed chunk boundaries', () => {
  const edges = [-9302, -23, -1, 0, 1, 54, 9003].map((i) => i * chunkSize)
  for (const id of [-923, -6, -1, 0, 1, 2, 4, 601]) {
    const [lo, hi] = w[channelKind(id) + '_width']
    const samples = edges.map((x) => banksAt(id, x))
    assert.deepEqual(
      edges
        .slice()
        .reverse()
        .map((x) => banksAt(id, x))
        .reverse(),
      samples,
    )
    for (const x of edges) {
      const banks = banksAt(id, x)
      assert.deepEqual(banks, bankSample(id, x / w.sample_step))
      assert.ok(banks.high - banks.low >= lo && banks.high - banks.low <= hi)
      for (const side of ['low', 'high']) {
        assert.equal(channelAt(banks[side]), id)
        assert.ok(Math.abs(banksAt(id, x - 1e-6)[side] - banksAt(id, x + 1e-6)[side]) < 1e-4)
      }
    }
  }
})
test('invalid sampling, clearance and wading parameters fail early', () => {
  for (const patch of [
    { sample_step: 0 },
    { sample_step: 3 },
    { sample_step: chunkSize },
    { bend_scale: 0 },
    { spacing: 20 },
    { river_width: [30, 20] },
    { branch_width: [12] },
    { canal_width: [0, 7] },
    { wading_depth: 10 },
    { wading_speed_fraction: -1 },
    { first_center: NaN },
    { spawn: [1] },
  ]) {
    assert.throws(() => validateWaterways({ ...w, ...patch }), RangeError)
  }
})
test('streamed geometry, remote queries and street furniture agree on the dry land', () => {
  let clipped = 0,
    retained = 0,
    probe
  for (let i = -3; i <= 3; i++)
    for (let j = -13; j <= 12; j++) {
      const classic = generate(i, j)
      const cell = generate(i, j, true, true)
      const remote = generate(i, j, false, true)
      assert.deepEqual(cell.sites, remote.sites)
      for (const { point } of destinations(cell).roads) assert.ok(!touchesChannel(point.x, point.z))
      assert.deepEqual(
        cell.blocks.map((b) => b.box),
        remote.blocks.map((b) => b.box),
      )
      for (const {
        box: { min, max },
      } of cell.blocks)
        assert.ok(!touchesChannel(min.x, min.z, max.x, max.z, 0))
      for (const { p } of cell.sites) assert.ok(!touchesChannel(p.x, p.z))
      for (const { x, z } of [...cell.street.lamps, ...cell.street.covers])
        assert.ok(!touchesChannel(x, z))
      if (classic.blocks.length > cell.blocks.length) clipped++
      if (!touchesChannel(i * chunkSize, j * chunkSize, (i + 1) * chunkSize, (j + 1) * chunkSize)) {
        assert.deepEqual(classic.blocks, remote.blocks)
        retained += classic.blocks.length
      }
      probe ??= classic.sites.find(({ p }) => p.y > 0 && waterDepth(p.x, p.z) > 0)
    }
  assert.ok(clipped > 0 && retained > 0 && probe)
  const origin = probe.p.clone().add(new Vector3(0, 5, 0))
  const down = new Vector3(0, -1, 0)
  assert.equal(new World(true).hit(origin, down, origin.y + 1).y, 0)
  assert.ok(new World().hit(origin, down, origin.y + 1).y > 0)
})
test('the player starts dry, can wade and return to a crossing', () => {
  const game = new Game(1, false, true)
  assert.equal(waterDepth(game.p.x, game.p.z), 0)
  assert.equal(new Game().world.geographyV2, false)
  const x = worldgen.roads.major_width / 2 + 3
  const { low, high } = banksAt(0, x)
  game.p.set(x, 0, (low + high) / 2)
  game.world.update(game.p)
  for (let i = 0; i < 120; i++) move(game, 1 / 60)
  assert.equal(game.p.y, -w.wading_depth)
  game.yaw = 0
  game.keys.add('KeyA')
  for (let i = 0; i < 240; i++) move(game, 1 / 60)
  assert.ok(game.p.y === 0 && game.ground)
})

test('the raised walk meets the edge of each road without covering the crossing', () => {
  const { major_width, major_spacing } = worldgen.roads
  for (const n of [-1952, -1, 0, 1, 888]) {
    const start = n * major_spacing + major_width / 2
    const end = (n + 1) * major_spacing - major_width / 2
    let next = start
    for (
      let k = Math.floor((n * major_spacing) / w.sample_step);
      k < ((n + 1) * major_spacing) / w.sample_step;
      k++
    ) {
      const interval = quayInterval(k)
      if (!interval) continue
      assert.equal(interval.left, next)
      assert.ok(interval.right > interval.left)
      next = interval.right
    }
    assert.equal(next, end)
  }
})
test('bridge families vary between adjacent spans and produce stable geometry on both banks', () => {
  const seen = new Set()
  const batch = new Batch(new Scene(), new BoxGeometry())
  const half = worldgen.roads.major_width / 2 - 0.28
  for (const id of [-5, -2, 0, 1, 2, 420]) {
    for (let n = -4; n <= 4; n++) {
      const style = bridgeStyle(id, n)
      assert.notEqual(style, bridgeStyle(id, n - 1))
      seen.add(style)
      const x = n * worldgen.roads.major_spacing
      const draw = () => {
        batch.count = 0
        if (style === 'suspension') portals(batch, id, x, half)
        for (const px of [x - half, x + half]) {
          const { low, high } = banksAt(id, px)
          bridgeSide(batch, style, px, low, high)
        }
        assert.ok(batch.count > 0 && batch.count < batch.instanceMatrix.count)
        const matrices = batch.instanceMatrix.array.slice(0, batch.count * 16)
        assert.ok(matrices.every(Number.isFinite))
        return matrices
      }
      assert.deepEqual(draw(), draw())
    }
  }
  assert.deepEqual(seen, new Set(['fan', 'suspension', 'arch', 'truss']))
})
