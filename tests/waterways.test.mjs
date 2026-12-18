import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { bridgeStyle, quayInterval, paintBridgeSide, paintPortals } from '../src/render/bridges.ts'
import { Batch } from '../src/render/batch.ts'
import { BoxGeometry, Scene } from 'three'
import { worldgen } from '../src/core/config.ts'
import { Game } from '../src/core/game.ts'
import { eyeHeight } from '../src/core/player-camera.ts'
import { move } from '../src/core/movement.ts'
import { destinations } from '../src/core/destinations.ts'
import { generate } from '../src/core/buildings.ts'
import { chunkSize } from '../src/core/roads.ts'
import { World } from '../src/core/world.ts'
import {
  banksAt,
  bankSample,
  pairAt,
  junctionOffset,
  shoreDistance,
  channelKind,
  touchesChannel,
  validateWaterways,
} from '../src/core/waterways.ts'

import { landform, groundHeight, waterDepth, deckProfile } from '../src/core/terrain.ts'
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
      assert.ok(
        banks.high - banks.low >= lo &&
          banks.high - banks.low <= hi + (channelKind(id) === 'canal' ? w.junction_flare : 0),
      )
      for (const side of ['low', 'high']) {
        assert.equal(pairAt(banks[side]), 2 * Math.floor(id / 2))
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
    { junction_interval_roads: 2 },
    { junction_overlap: 90 },
    { junction_flare: 100 },
    { junction_jitter_roads: 4 },
    { junction_half_length: 0 },
    { island_height: [0, 2] },
    { island_width_fraction: [0.2, 1.2] },
    { island_clearance: 100 },
    { deck_grade: 0 },
    { deck_thickness: 10 },
    { river_width: [30, 20] },
    { branch_width: [12] },
    { canal_width: [0, 7] },
    { water_drop_m: 0 },
    { water_drop_m: eyeHeight },
    { wading_depth: eyeHeight },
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
      const cell = generate(i, j, true)
      const remote = generate(i, j)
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
      const x = (i + 0.5) * chunkSize,
        z = (j + 0.5) * chunkSize
      if (waterDepth(x, z) > 0) {
        clipped++
        probe ??= new Vector3(x, 0, z)
      }
      if (!touchesChannel(i * chunkSize, j * chunkSize, (i + 1) * chunkSize, (j + 1) * chunkSize))
        retained += cell.blocks.length
    }
  assert.ok(clipped > 0 && retained > 0 && probe)
  const origin = probe.clone().add(new Vector3(0, 5, 0))
  const down = new Vector3(0, -1, 0)
  assert.equal(new World().hit(origin, down, origin.y + w.water_drop_m + 1).y, -w.water_drop_m)
})
test('a beam from water level meets the bank but crosses an open canal mouth', () => {
  const world = new World()
  const y = -w.water_drop_m / 2
  const x = 80
  const bank = banksAt(1, x)
  const north = new Vector3(0, 0, -1)
  const normal = new Vector3()
  const hit = world.hit(new Vector3(x, y, bank.low + 3), north, 6, normal)
  assert.ok(Math.abs(hit.z - bank.low) < 1e-6)
  assert.ok(normal.z > 0)
  const mouth = junctionOffset(0)
  const z = banksAt(0, mouth).high
  const start = new Vector3(mouth, y, z + 1)
  assert.equal(world.hit(start, north, 2).z, z - 1)
})

test('the player starts dry, can wade and return to a crossing', () => {
  const game = new Game(1)
  assert.equal(waterDepth(game.position.x, game.position.z), 0)
  assert.deepEqual([game.position.x, game.position.z, game.yaw, game.pitch], w.spawn)
  const x = worldgen.roads.major_width / 2 + 3
  const { low, high } = banksAt(0, x)
  game.position.set(x, 0, (low + high) / 2)
  game.world.update(game.position)
  for (let i = 0; i < 120; i++) move(game, 1 / 60)
  assert.equal(game.position.y, -w.water_drop_m - w.wading_depth)
  assert.ok(Math.abs(waterDepth(game.position.x, game.position.z) - w.wading_depth) < 1e-6)
  game.yaw = 0
  game.keys.add('KeyA')
  for (let i = 0; i < 240; i++) move(game, 1 / 60)
  assert.ok(game.position.y === 0 && game.ground)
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
        if (style === 'suspension') paintPortals(batch, id, x, half)
        for (const px of [x - half, x + half]) {
          const { low, high } = banksAt(id, px)
          paintBridgeSide(batch, style, px, low, high)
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

test('canals join and split again, leaving a dry district between successive mouths', () => {
  for (const id of [-202, -4, 0, 2, 48])
    for (const i of [-82, -1, 0, 73]) {
      const mouth = junctionOffset(id, i)
      const next = junctionOffset(id, i + 1)
      assert.ok(next - mouth > 2 * w.junction_approach)
      for (const x of [mouth, next]) {
        const a = banksAt(id, x),
          b = banksAt(id + 1, x)
        assert.ok(b.low < a.high && b.high > a.high)
        assert.ok(shoreDistance(x, a.high) < 0)
        assert.ok(!touchesChannel(x, a.low - w.quay_width - 1))
      }
      const mid = (mouth + next) / 2
      const z = (banksAt(id, mid).high + banksAt(id + 1, mid).low) / 2
      assert.ok(!touchesChannel(mid, z))
      assert.ok(shoreDistance(mid, z) > 0)
    }
})

test('river ridges and headlands match their triangles after eviction and remote ray casts', () => {
  const world = new World()
  for (const [id, n] of [
    [0, 1],
    [-2, -1],
    [2, -1],
    [4, 0],
  ]) {
    const hill = landform(id, n)
    assert.ok(hill.faces.length > hill.deckFaces)
    const face = hill.faces.slice(hill.deckFaces).find((f) => f.getMidpoint(new Vector3()).y > 2)
    const p = face.getMidpoint(new Vector3())
    assert.ok(Math.abs(groundHeight(p.x, p.z) - p.y) < 1e-6)
    assert.equal(waterDepth(p.x, p.z), 0)
    const hit = world.hit(p.clone().add(new Vector3(0, 40, 0)), new Vector3(0, -1, 0), 60)
    assert.ok(hit.distanceTo(p) < 1e-6)
    for (let i = 0; i < 140; i++) landform(id, i + 1000)
    assert.deepEqual(landform(id, n).faces, hill.faces)
    assert.deepEqual(landform(id, n).trees, hill.trees)
  }
})

test('the raised road can be crossed on foot and passed underneath', () => {
  const x = worldgen.roads.major_spacing,
    deck = deckProfile(0, 1)
  assert.equal(deckProfile(0, 0), undefined)
  const game = new Game(0)
  game.position.set(x, 0, deck.low - 2)
  game.yaw = Math.PI
  game.keys.add('KeyW')
  let peak = 0
  for (let i = 0; i < 1800 && game.position.z < deck.high + 1; i++) {
    move(game, 1 / 60)
    peak = Math.max(peak, game.position.y)
    assert.ok(Math.abs(game.position.y - deck.height(game.position.z)) < 1e-6)
  }
  assert.ok(game.position.z > deck.high)
  assert.equal(peak, deck.rise)
  game.position.set(x - 16, -w.water_drop_m - w.wading_depth, (deck.low + deck.high) / 2)
  game.velocity.setScalar(0)
  game.yaw = -Math.PI / 2
  for (let i = 0; i < 800; i++) {
    move(game, 1 / 60)
    assert.ok(game.position.y < 0)
  }
  assert.ok(game.position.x > x + 12)
  const origin = new Vector3(x, 1, game.position.z)
  assert.ok(
    Math.abs(game.world.hit(origin, new Vector3(0, 1, 0), 20).y - (deck.rise - w.deck_thickness)) <
      1e-6,
  )
})
