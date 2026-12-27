// Shared surface, undercroft and lift invariants across signed owner cells.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Ray, Vector3 } from 'three'
import { actions } from '../src/core/actions.ts'
import { worldgen } from '../src/core/config.ts'
import { move } from '../src/core/movement.ts'
import { Game } from '../src/core/game.ts'
import { cabinAt, incline } from '../src/core/incline.ts'
import { localFloor, terrainHit } from '../src/core/terrain.ts'
import { nearestRoad } from '../src/core/roads.ts'
import {
  pierWidth,
  pierAxis,
  galleryHalf,
  upland,
  uplandAt,
  validateUplands,
  valleyView,
} from '../src/core/uplands.ts'
import { dryLot } from '../src/core/waterways.ts'
import { generate } from '../src/core/buildings.ts'
import { ridgeStone } from '../src/render/textures/ridge-stone.ts'
import { ridgeFern } from '../src/render/models/ridge-fern.ts'
import { silverleaf } from '../src/render/models/silverleaf.ts'

const settings = worldgen.uplands

test('reject unbounded sampling, flooded clearances and stalled lifts', () => {
  for (const patch of [
    { sample_m: 0 },
    { sample_m: 0.001 },
    { sample_m: 7.5 },
    { rise_m: [45, 10] },
    { radius_m: 78 },
    { chance: 1.5 },
    { clearance_m: 8 },
    { dwell_s: 0 },
    { lift_speed_mps: NaN },
  ]) {
    assert.throws(() => validateUplands({ ...settings, ...patch }), RangeError)
  }
})

test('upper and lower floors share the rendered facets after streaming', () => {
  const land = upland(-1, -5)
  assert.ok(land)
  const normal = new Vector3()
  for (const f of land.faces.slice(0, land.topCount).filter((_, i) => i % 41 === 0)) {
    const p = f.getMidpoint(new Vector3())
    assert.ok(Math.abs(localFloor(p.x, p.z, false, false, p.y) - p.y) < 1e-6)
    assert.equal(localFloor(p.x, p.z), 0)
    const ray = new Ray(new Vector3(p.x, 200, p.z), new Vector3(0, -1, 0))
    assert.ok(Math.abs(terrainHit(ray, 220, normal) - (200 - p.y)) < 1e-6)
    assert.ok(normal.y > 0)
    ray.origin.y = 0
    ray.direction.y = 1
    assert.ok(Math.abs(terrainHit(ray, 200, normal) - settings.clearance_m) < 1e-6)
    assert.ok(normal.y < 0)
  }
  for (let i = 0; i < 300; i++) upland(i, 2)
  assert.deepEqual(uplandAt(land.x, land.z).trail, land.trail)
})

test('signed hill districts keep the quays dry, lift cabins clear and rooftops accessible', () => {
  let count = 0
  for (let i = -6; i <= 6; i++)
    for (let j = -6; j <= 6; j++) {
      const h = upland(i, j)
      if (!h) continue
      count++
      const { min, max } = h.bounds
      assert.deepEqual(dryLot(min.x, min.z, max.x, max.z), { min: min.z, max: max.z })
      const line = incline(h),
        p = new Vector3()
      for (let k = 0; k <= 96; k++) {
        cabinAt(line, settings.dwell_s + ((line.length / settings.lift_speed_mps) * k) / 96, p)
        if (p.x >= min.x) assert.ok(p.y >= h.height(p.x, p.z))
      }
      const size = worldgen.chunks.size
      for (let a = Math.floor(min.x / size) - 1; a * size <= max.x + size; a++)
        for (let b = Math.floor(min.z / size) - 1; b * size <= max.z + size; b++) {
          for (const { p, id } of generate(a, b).sites)
            if (p.y && h.bounds.containsPoint(p)) assert.ok(p.y >= h.height(p.x, p.z), id)
        }
    }
  assert.ok(count > 5)
})

test('ride from the pavement to a ridge across chunks, then leave at the upper stop', () => {
  const game = new Game(0)
  const line = incline(upland(-1, -5))
  game.position.copy(line.points[0])
  game.world.update(game.position)
  game.ground = true
  game.key(actions.rest)
  assert.ok(game.incline)
  game.time = settings.dwell_s + line.length / settings.lift_speed_mps / 2
  game.tick(1 / 60)
  assert.ok(game.position.y > settings.clearance_m)
  game.key(actions.rest)
  assert.ok(game.resting)
  game.time = settings.dwell_s + line.length / settings.lift_speed_mps + 1
  game.tick(1 / 60)
  assert.ok(game.position.distanceTo(line.points.at(-1)) < 0.001)
  game.key(actions.rest)
  assert.equal(game.incline, undefined)
  assert.equal(game.resting, undefined)
})

test('silverleaf fronds have finite texture coordinates and valid indices', () => {
  const mesh = silverleaf()
  for (const a of Object.values(mesh.attributes)) assert.ok(a.array.every(Number.isFinite))
  assert.ok(mesh.index.array.every((i) => i < mesh.attributes.position.count))
})

test('the ridge tapers away from its trail and groves stay rooted off the path', () => {
  const h = upland(-1, -5)
  assert.equal(uplandAt(h.bounds.min.x, h.bounds.min.z), undefined)
  assert.ok(h.trees.length && h.shrubs.length)
  for (const p of [...h.trees, ...h.shrubs]) {
    assert.ok(Math.abs(h.height(p.x, p.z) - p.y) < 1e-6)
    assert.ok(Math.abs(p.z - h.pathZ) >= settings.sample_m)
  }
  assert.ok(valleyView(h.x, h.z + settings.radius_m / 2))
  assert.ok(!valleyView(h.x, h.z - settings.radius_m / 2))
})

test('entire building sections and station decks clear the excavated mesh', () => {
  const game = new Game(0)
  let n = 0,
    stations = 0
  for (const [i, j] of [
    [-1, -5],
    [-4, 2],
    [2, 2],
  ]) {
    const h = upland(i, j)
    assert.ok(h)
    game.position.set(h.x, 0, h.z)
    game.world.update(game.position)
    const check = (box, label) => {
      if (!h.bounds.intersectsBox(box)) return false
      assert.ok(!h.faces.some((f) => box.intersectsTriangle(f)), label)
      const p = box.getCenter(new Vector3())
      assert.ok(!h.contains(p.x, p.z), label)
      return true
    }
    for (const cell of game.world.cells.values())
      for (const { box, id } of cell.blocks) {
        if (check(box, id)) n++
      }
    for (const station of game.world.skywalks)
      for (const { box } of station.parts) {
        if (check(box, station.id)) stations++
      }
  }
  assert.ok(n > 0 && stations > 0)
})

test('the retaining wall stops flight out of a cut without lifting the player', () => {
  const game = new Game(0)
  game.position.set(-82, settings.clearance_m + 0.25, -727.6)
  game.world.update(game.position)
  game.flight = true
  game.ground = false
  game.yaw = Math.PI
  game.pitch = 0
  game.keys.add(actions.forward)
  const hit = terrainHit(new Ray(game.position.clone(), new Vector3(0, 0, 1)), 4)
  assert.ok(hit > 0 && hit < 1)
  const start = game.position.z
  for (let i = 0; i < 30; i++) move(game, 1 / 60)
  assert.ok(game.position.z > start && game.position.z <= start + hit)
  assert.ok(game.position.y < settings.clearance_m + 1)
  assert.equal(uplandAt(game.position.x, game.position.z), undefined)
})

test('planted galleries follow the curb and every pier clears crossing pavements', () => {
  const game = new Game(0)
  for (const [i, j] of [
    [-1, -5],
    [-4, 2],
    [2, 2],
    [-14, -3],
  ]) {
    const land = upland(i, j)
    game.position.set(land.x, 0, land.pathZ)
    game.world.update(game.position)
    assert.ok(land.portals.length >= 2)
    assert.ok(land.portals[0] - land.hill.min.x <= settings.sample_m)
    assert.ok(land.hill.max.x - land.portals.at(-1) <= settings.sample_m)
    for (const face of land.faces)
      for (const p of [face.a, face.b, face.c])
        assert.ok(Math.abs(p.z - land.pathZ) < galleryHalf + 1)
    for (const x of land.portals) {
      const road = nearestRoad(x)
      assert.ok(
        Math.abs(x - road.position) - pierWidth / 2 >= road.half + worldgen.roads.sidewalk_width,
      )
      for (const side of [-1, 1]) {
        const z = land.pathZ + side * pierAxis
        assert.ok(pierAxis - pierWidth / 2 >= worldgen.roads.minor_width / 2)
        assert.ok(land.contains(x, z))
        assert.ok(
          game.world.obstacles.some(
            ({ box }) =>
              box.containsPoint(new Vector3(x, 1, z)) && box.max.y === settings.clearance_m,
          ),
        )
      }
    }
  }
})

test('dense ridge sampling keeps the original lamp spacing and walkable facets', () => {
  const land = upland(-1, -5)
  const { min, max } = land.hill
  const length = max.x - min.x
  assert.equal(land.trail.length, 1 + length / settings.sample_m)
  assert.ok(land.topCount >= length * 2 * 24)
  for (const point of land.trail)
    assert.ok(Math.abs(land.height(point.x, point.z) - point.y) < 1e-6)
  for (let i = 0; i < land.topCount; i++) {
    const p = land.faces[i].getMidpoint(new Vector3())
    assert.ok(Math.abs(land.height(p.x, p.z) - p.y) < 1e-6)
  }
})

test('ridge detail maps and folded fronds are reproducible and complete', () => {
  const fern = ridgeFern()
  for (const a of Object.values(fern.attributes)) assert.ok(a.array.every(Number.isFinite))
  assert.ok(fern.index.array.every((i) => i < fern.attributes.position.count))
  const tile = ridgeStone()
  assert.deepEqual(tile.image.data, ridgeStone().image.data)
  assert.ok(tile.generateMipmaps)
  for (let channel = 0; channel < 4; channel++) {
    const values = tile.image.data.filter((_, k) => k % 4 === channel)
    assert.ok(values.some((x) => x < 96) && values.some((x) => x > 160))
  }
})
