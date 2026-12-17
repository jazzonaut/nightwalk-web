import * as T from 'three'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { scenery, worldgen } from '../core/config.ts'
import { hash, Rng } from '../core/seed.ts'
import type { Landform } from '../core/terrain.ts'

const settings = scenery.islands
const V = T.Vector3
export function validateIslandDetail(s = settings) {
  if (!(
    s.grass_patches_per_m2 >= 0 &&
    s.grass_patches_per_m2 <= 1 &&
    s.shore_rock_spacing_m >= 0.5 &&
    Number.isFinite(s.shore_rock_spacing_m) &&
    s.trail_width_m > 0 &&
    s.trail_width_m < worldgen.waterways.sample_step
  ))
    throw new RangeError('Invalid island ground cover, rock spacing or trail width')
}
validateIslandDetail()

// The triangle vertices are shared along the strips. Accumulate by identity
// to soften the shading without changing a single collision surface.
const surfaces = new WeakMap<Landform, ReturnType<typeof buildSurface>>()
export function islandSurface(land: Landform) {
  let surface = surfaces.get(land)
  if (!surface) {
    surface = buildSurface(land)
    surfaces.set(land, surface)
  }
  return surface
}
function buildSurface(land: Landform) {
  const slopes = new Map<T.Vector3, T.Vector3>()
  const faceNormal = new V()
  for (let i = land.deckFaces; i < land.faces.length; i++) {
    const f = land.faces[i]
    f.getNormal(faceNormal)
    for (const v of [f.a, f.b, f.c]) {
      const sum = slopes.get(v)
      if (sum) sum.add(faceNormal)
      else slopes.set(v, faceNormal.clone())
    }
  }
  for (const n of slopes.values()) n.normalize()
  const path = new Map(land.trail.map((p) => [p.x, p]))
  const middle = (land.hill.min.z + land.hill.max.z) * 0.5
  const side =
    land.trail.length && land.trail[Math.floor(land.trail.length / 2)].z < middle ? -1 : 1
  const canopy = new Set(land.trees)
  // Measure across the slope and put the path inland of its lamps.
  const offset = (v: T.Vector3) => {
    const lamp = path.get(v.x)
    if (!lamp) return 0
    const dz = v.z - lamp.z
    return Math.sign(dz) * Math.hypot(dz, v.y - lamp.y) + side * settings.trail_width_m * 0.43
  }
  return { slopes, path, canopy, offset }
}
export function outcrop() {
  const raw = new T.IcosahedronGeometry(1, 2)
  raw.deleteAttribute('uv')
  raw.deleteAttribute('normal')
  const shape = mergeVertices(raw)
  const pos = shape.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      y = pos.getY(i),
      z = pos.getZ(i)
    const split =
      0.09 * Math.sin(5 * x + 2 * y) * Math.cos(4 * z - y) + 0.04 * Math.sin(7 * z + 3 * x)
    const ridge = Math.min(y, 0.72 + 0.18 * x - 0.11 * z)
    pos.setXYZ(i, x * (1 + split) + 0.16 * ridge, ridge + split, z * (1 + split))
  }
  shape.computeVertexNormals()
  return shape
}
type Scatter = (
  p: T.Vector3,
  width: number,
  height: number,
  depth: number,
  yaw: number,
  brightness: number,
) => void
// Sample the actual faces. Each landform owns an independent decoration
// stream, so clipping a batch cannot move the next island's plants.
export function scatterIsland(
  land: Landform,
  id: number,
  n: number,
  stones: Scatter,
  grass: Scatter,
) {
  const { path, offset } = islandSurface(land)
  const shore = new Rng(hash(worldgen.seed, id, n, 149))
  const rng = new Rng(hash(worldgen.seed, id, n, 150))
  const level = -worldgen.waterways.water_drop_m
  const p = new V(),
    q = new V()
  const yaw = () => rng.double() * Math.PI * 2

  for (let i = land.deckFaces; i < land.faces.length; i++) {
    const f = land.faces[i]
    const area = f.getArea()
    if (!area) continue
    const corners = [f.a, f.b, f.c]
    const rim = corners.filter((v) => v.y === level)
    if (rim.length === 2) {
      const [a, b] = rim
      const count = Math.ceil(a.distanceTo(b) / settings.shore_rock_spacing_m)
      for (let j = 0; j < count; j++) {
        p.lerpVectors(a, b, (j + shore.double()) / count)
        const size = shore.range(0.4, 1.48)
        p.y += shore.range(-0.18, 0.28)
        stones(
          p,
          size,
          shore.range(0.46, 1.18) * size,
          size * shore.range(0.6, 1.22),
          shore.double() * Math.PI * 2,
          shore.range(0.55, 1.3),
        )
      }
    }
    const [da, db, dc] = corners.map(offset)
    // Bound per-face work on the widest rivers.
    const count = Math.min(48, Math.floor(area * settings.grass_patches_per_m2 + rng.double()))
    for (let j = 0; j < count; j++) {
      const a = Math.sqrt(rng.double()),
        b = a * rng.double()
      const trail = (1 - a) * da + (a - b) * db + b * dc
      if (path.size && Math.abs(trail) < settings.trail_width_m * 0.65) continue
      p.copy(f.a)
        .multiplyScalar(1 - a)
        .addScaledVector(f.b, a - b)
        .addScaledVector(f.c, b)
      if (p.y < level + 0.18) continue
      const size = rng.range(0.4, 1.28)
      if (p.y < 0.42 || rng.double() < 0.065) {
        stones(
          p,
          size * 0.92,
          size * rng.range(0.25, 0.67),
          size * 0.68,
          yaw(),
          rng.range(0.55, 1.35),
        )
      } else {
        const patch = rng.range(0.24, 0.69)
        for (let k = 0; k < 3; k++) {
          const shift = rng.range(0, 0.14)
          if (
            path.size &&
            Math.abs(trail * (1 - shift) + offset(corners[k]) * shift) <
              settings.trail_width_m * 0.56
          )
            continue
          q.copy(p).lerp(corners[k], shift)

          grass(q, size, patch * rng.range(0.58, 1.15), size, yaw(), rng.range(0.62, 1.53))
        }
      }
    }
  }
}
