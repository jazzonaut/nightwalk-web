// Ground detail for river islands: smoothed terrain normals and trail offsets
// for the island shader, the shared outcrop rock mesh, and seeded placement of
// shoreline stones, scattered rocks and grass tufts on each landform.

import * as T from 'three'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'

import { scenery, sceneryEditor, worldgen } from '../core/config.ts'
import { hash, Rng } from '../core/seed.ts'
import type { Landform } from '../core/terrain.ts'

const settings = scenery.islands
const V = T.Vector3

/** Most grass samples placed on a single face, bounding work on the widest rivers. */
const maxPatchesPerFace = 48

/** Lowest height above the waterline (metres) where ground cover may grow. */
const coverClearance = 0.18

/** Below this landform height (metres) every sample becomes a stone instead of grass. */
const stoneBelowY = 0.42

/**
 * Check the island ground cover, lake planting count and deck board width. Throws a RangeError when grass
 * density, shore rock spacing (metres) or trail width (metres) would stall
 * scattering or let the trail swallow a whole terrain sample step.
 */
export function validateIslandDetail(islandSettings = settings) {
  const [minGroves, maxGroves] = sceneryEditor.ranges.lake_groves
  const [minBoard, maxBoard] = sceneryEditor.ranges.lake_plank_width_m
  if (!(
    islandSettings.grass_patches_per_m2 >= 0 &&
    islandSettings.grass_patches_per_m2 <= 1 &&
    Number.isInteger(islandSettings.lake_groves) &&
    islandSettings.lake_groves >= minGroves &&
    islandSettings.lake_groves <= maxGroves &&
    islandSettings.lake_plank_width_m >= minBoard &&
    islandSettings.lake_plank_width_m <= maxBoard &&
    islandSettings.shore_rock_spacing_m >= 0.5 &&
    Number.isFinite(islandSettings.shore_rock_spacing_m) &&
    islandSettings.trail_width_m > 0 &&
    islandSettings.trail_width_m < worldgen.waterways.sample_step
  ))
    throw new RangeError('Invalid island or lake garden detail settings')
}

validateIslandDetail()

/** Derived per-landform surface data, built once and cached by landform identity. */
type IslandSurface = ReturnType<typeof buildSurface>

const surfaces = new WeakMap<Landform, IslandSurface>()

/**
 * Smoothed vertex normals, trail lamps keyed by x, tree vertices and a signed
 * trail-offset function for a landform. Cached per landform object.
 */
export function islandSurface(land: Landform) {
  let surface = surfaces.get(land)
  if (!surface) {
    surface = buildSurface(land)
    surfaces.set(land, surface)
  }
  return surface
}

// The triangle vertices are shared along the strips. Accumulate by identity
// to soften the shading without changing a single collision surface.
function buildSurface(land: Landform) {
  const slopes = new Map<T.Vector3, T.Vector3>()
  const faceNormal = new V()
  for (let i = land.deckFaces; i < land.faces.length; i++) {
    const face = land.faces[i]
    face.getNormal(faceNormal)
    for (const vertex of [face.a, face.b, face.c]) {
      const sum = slopes.get(vertex)
      if (sum) sum.add(faceNormal)
      else slopes.set(vertex, faceNormal.clone())
    }
  }
  for (const normal of slopes.values()) normal.normalize()

  // Trail lamps sit on terrain sample columns, so x identifies the column.
  const path = new Map(land.trail.map((lamp) => [lamp.x, lamp]))
  // New columns cut into the grid inherit a continuous trail offset. Actual
  // lantern positions still follow the original lamp spacing.
  if ('topCount' in land && typeof land.topCount === 'number') {
    for (let i = 0; i < land.topCount; i++) {
      const { a, b, c } = land.faces[i]
      for (const { x } of [a, b, c]) {
        if (path.has(x)) continue
        const u = (x - land.trail[0].x) / worldgen.uplands.sample_m
        const k = T.MathUtils.clamp(Math.floor(u), 0, land.trail.length - 2)
        path.set(x, land.trail[k].clone().lerp(land.trail[k + 1], u - k))
      }
    }
  }
  const middle = (land.hill.min.z + land.hill.max.z) * 0.5
  // -1 when the trail runs on the low-z half of the hill, so it shifts inland.
  const side =
    land.trail.length && land.trail[Math.floor(land.trail.length / 2)].z < middle ? -1 : 1
  const canopy = new Set(land.trees)

  // Measure across the slope (metres) and put the path inland of its lamps.
  // Zero on columns without a lamp.
  const offset = (vertex: T.Vector3) => {
    const lamp = path.get(vertex.x)
    if (!lamp) return 0
    const dz = vertex.z - lamp.z
    return Math.sign(dz) * Math.hypot(dz, vertex.y - lamp.y) + side * settings.trail_width_m * 0.43
  }

  return { slopes, path, canopy, offset }
}

/**
 * A unit-radius weathered boulder: a subdivided icosahedron with welded
 * vertices, layered sine displacement and a flattened, tilted top ridge.
 */
export function outcrop() {
  const raw = new T.IcosahedronGeometry(1, 2)
  raw.deleteAttribute('uv')
  raw.deleteAttribute('normal')
  const shape = mergeVertices(raw)
  const positions = shape.getAttribute('position')
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i),
      y = positions.getY(i),
      z = positions.getZ(i)
    const split =
      0.09 * Math.sin(5 * x + 2 * y) * Math.cos(4 * z - y) + 0.04 * Math.sin(7 * z + 3 * x)
    const ridge = Math.min(y, 0.72 + 0.18 * x - 0.11 * z)
    positions.setXYZ(i, x * (1 + split) + 0.16 * ridge, ridge + split, z * (1 + split))
  }
  shape.computeVertexNormals()
  return shape
}

/**
 * Receives one scattered instance: landform-space position (the vector is
 * reused, so copy it), size in metres, yaw in radians and a colour multiplier.
 */
type Scatter = (
  p: T.Vector3,
  width: number,
  height: number,
  depth: number,
  yaw: number,
  brightness: number,
) => void

/**
 * Scatter stones along the shoreline and rocks and grass across the slopes
 * of one landform, identified by river pair and major road index.
 *
 * Samples the actual faces. Each landform owns independent decoration
 * streams, so clipping a batch cannot move the next island's plants.
 */
export function scatterIsland(
  land: Landform,
  pairId: number,
  roadIndex: number,
  stones: Scatter,
  grass: Scatter,
  faceCount = land.faces.length,
) {
  const { path, offset } = islandSurface(land)
  const shoreRng = new Rng(hash(worldgen.seed, pairId, roadIndex, 149))
  const rng = new Rng(hash(worldgen.seed, pairId, roadIndex, 150))
  const waterline = -worldgen.waterways.water_drop_m
  const point = new V(),
    tuft = new V()
  const yaw = () => rng.double() * Math.PI * 2

  for (let i = land.deckFaces; i < faceCount; i++) {
    const face = land.faces[i]
    // Cut facets can be tiny. Measure the horizontal catchment for hillside growth.
    const { a, b, c } = face
    const area =
      faceCount === land.faces.length
        ? face.getArea()
        : Math.abs((b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z)) / 2
    if (!area) continue
    const corners = [face.a, face.b, face.c]

    // Shoreline: a face with exactly two corners on the waterline has a rim edge.
    const rim = corners.filter((vertex) => vertex.y === waterline)
    if (rim.length === 2) {
      const [from, to] = rim
      const count = Math.ceil(from.distanceTo(to) / settings.shore_rock_spacing_m)
      for (let j = 0; j < count; j++) {
        point.lerpVectors(from, to, (j + shoreRng.double()) / count)
        const size = shoreRng.range(0.4, 1.48)
        point.y += shoreRng.range(-0.18, 0.28)
        stones(
          point,
          size,
          shoreRng.range(0.46, 1.18) * size,
          size * shoreRng.range(0.6, 1.22),
          shoreRng.double() * Math.PI * 2,
          shoreRng.range(0.55, 1.3),
        )
      }
    }

    // Ground cover: uniform barycentric samples, skipping the trail.
    const [offsetA, offsetB, offsetC] = corners.map(offset)
    const count = Math.min(
      maxPatchesPerFace,
      Math.floor(area * settings.grass_patches_per_m2 + rng.double()),
    )
    for (let j = 0; j < count; j++) {
      const u = Math.sqrt(rng.double()),
        v = u * rng.double()
      const trail = (1 - u) * offsetA + (u - v) * offsetB + v * offsetC
      if (path.size && Math.abs(trail) < settings.trail_width_m * 0.65) continue
      point
        .copy(face.a)
        .multiplyScalar(1 - u)
        .addScaledVector(face.b, u - v)
        .addScaledVector(face.c, v)
      if (point.y < waterline + coverClearance) continue
      const size = rng.range(0.4, 1.28)
      if (point.y < stoneBelowY || rng.double() < 0.065) {
        stones(
          point,
          size * 0.92,
          size * rng.range(0.25, 0.67),
          size * 0.68,
          yaw(),
          rng.range(0.55, 1.35),
        )
      } else {
        // Three tufts per patch, each pulled a little towards one corner.
        const patch = rng.range(0.24, 0.69)
        for (let k = 0; k < 3; k++) {
          const shift = rng.range(0, 0.14)
          if (
            path.size &&
            Math.abs(trail * (1 - shift) + offset(corners[k]) * shift) <
              settings.trail_width_m * 0.56
          )
            continue
          tuft.copy(point).lerp(corners[k], shift)
          grass(tuft, size, patch * rng.range(0.58, 1.15), size, yaw(), rng.range(0.62, 1.53))
        }
      }
    }
  }
}
