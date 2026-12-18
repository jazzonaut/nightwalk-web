// Seeded height clusters that raise districts of taller towers, ported from the C# cluster
// generator in float32. Super-chunks are populated ring by ring outwards from the origin.

import { worldgen } from './config.ts'
import { Rng } from './seed.ts'

const buildingSettings = worldgen.buildings,
  clusterSettings = buildingSettings.clusters,
  generation = clusterSettings.generation,
  originSettings = clusterSettings.origin

/** Super-chunk size in metres. */
const size = clusterSettings.super_chunk_size

const fround = Math.fround

/**
 * A height cluster centred at (`x`, `z`) with `radius` in metres. `height` multiplies tower
 * height at the centre, fading out along `curve`; `scale` weights density multipliers.
 */
type Cluster = {
  x: number
  z: number
  radius: number
  height: number
  curve: string
  scale: number
}

/** The downtown cluster at the world origin. */
const origin: Cluster = {
  x: 0,
  z: 0,
  radius: originSettings.radius,
  height: originSettings.height_multiplier,
  curve: originSettings.falloff,
  scale: new Rng(worldgen.seed).range(generation.multiplier_min, generation.multiplier_max),
}

/** Generated clusters per super-chunk key. */
const cache = new Map<string, Cluster[]>()

const weights = Object.entries(generation.falloff_weights)
const totalWeight = weights.reduce((sum, [, weight]) => sum + weight, 0)

/** Falloff from 1 at the centre to 0 at the edge for normalised distance `t` in [0, 1]. */
function falloff(curve: string, t: number) {
  const x = fround(1 - t)
  switch (curve) {
    case 'linear':
      return x
    case 'exponential':
      return fround(
        (fround(Math.exp(fround(-3 * t))) - fround(Math.exp(-3))) / (1 - fround(Math.exp(-3))),
      )
    case 'inverse_square':
      return fround((fround(1 / fround(1 + fround(4 * t * t))) - fround(0.2)) / fround(0.8))
    default:
      // Smoothstep.
      return fround(fround(x * x) * fround(3 - 2 * x))
  }
}

/** Squared distance in float32 from a cluster centre to (x, z). */
function squared(cluster: Cluster, x: number, z: number) {
  return fround(fround(fround(cluster.x - x) ** 2) + fround(fround(cluster.z - z) ** 2))
}

/**
 * Generates the clusters of super-chunk (i, j). The count is Poisson distributed (Knuth's
 * product method) and candidates too close to known clusters are rejected after their draw.
 */
function populate(i: number, j: number) {
  const rng = new Rng(Math.imul(Math.imul(worldgen.seed, 31) + i, 31) + j)
  let count = 0,
    product = 1
  const stop = Math.exp(-clusterSettings.average_clusters_per_super_chunk)
  while ((product *= rng.double()) > stop) count++

  const neighbours: Cluster[] = originSettings.enabled ? [origin] : []
  const reach = Math.ceil(clusterSettings.minimum_spacing / size)
  for (let x = i - reach; x <= i + reach; x++)
    for (let z = j - reach; z <= j + reach; z++) neighbours.push(...(cache.get(x + ',' + z) ?? []))

  const result: Cluster[] = []
  for (let k = 0; k < count; k++) {
    const x = fround(i * size + rng.range(0, size)),
      z = fround(j * size + rng.range(0, size))
    if (
      neighbours.some(
        (neighbour) => squared(neighbour, x, z) < clusterSettings.minimum_spacing ** 2,
      )
    )
      continue
    const radius = rng.range(generation.radius_min, generation.radius_max),
      height = rng.range(generation.height_multiplier_min, generation.height_multiplier_max)
    // Weighted choice of falloff curve.
    let roll = rng.range(0, totalWeight)
    const curve =
      weights.find(([, weight]) => (roll = fround(roll - weight)) < 0)?.[0] ?? 'inverse_square'
    const cluster = {
      x,
      z,
      radius,
      height,
      curve,
      scale: rng.range(generation.multiplier_min, generation.multiplier_max),
    }
    result.push(cluster)
    neighbours.push(cluster)
  }
  cache.set(i + ',' + j, result)
}

/** Largest Chebyshev ring of super-chunks already populated. */
let ready = -1

/**
 * Populates super-chunks out to Chebyshev `radius`. Earlier super-chunks get priority for
 * minimum spacing. Complete each Chebyshev ring in X/Z order before generating the next one.
 */
function ensure(radius: number) {
  while (ready < radius) {
    const ring = ++ready
    for (let i = -ring; i <= ring; i++) {
      if (Math.abs(i) === ring) for (let j = -ring; j <= ring; j++) populate(i, j)
      else {
        populate(i, -ring)
        populate(i, ring)
      }
    }
  }
}

if (clusterSettings.enabled) ensure(clusterSettings.pre_warm_radius)

/**
 * Cluster influence at world point (x, z): `height` multiplies tower height, `scale` is the
 * weighted density scale and `originWeight` the downtown cluster's share of it. Without
 * clusters, height falls off linearly from downtown.
 */
export function influence(x: number, z: number) {
  const distance = Math.hypot(x, z)
  if (!clusterSettings.enabled)
    return {
      height:
        1 +
        Math.max(0, 1 - distance / buildingSettings.downtown_radius) *
          (buildingSettings.downtown_height_multiplier - 1),
      scale: 1,
      originWeight: 0,
    }
  const i = Math.floor(x / size),
    j = Math.floor(z / size)
  const reach = Math.ceil(Math.max(originSettings.radius, generation.radius_max) / size)
  ensure(Math.max(Math.abs(i), Math.abs(j)) + reach)

  let bonus = 0,
    sum = 0,
    weighted = 0,
    originWeight = 0
  function add(cluster: Cluster) {
    const distanceSq = squared(cluster, x, z)
    if (distanceSq >= cluster.radius * cluster.radius) return
    const weight = falloff(cluster.curve, fround(fround(Math.sqrt(distanceSq)) / cluster.radius))
    bonus = fround(bonus + fround(weight * fround(cluster.height - 1)))
    weighted += weight * cluster.scale
    sum += weight
    if (cluster === origin) originWeight = weight * cluster.scale
  }
  for (let u = i - reach; u <= i + reach; u++)
    for (let v = j - reach; v <= j + reach; v++)
      for (const cluster of cache.get(u + ',' + v)!) add(cluster)
  if (originSettings.enabled) add(origin)

  return {
    height: fround(1 + bonus),
    scale: sum ? weighted / sum : 1,
    originWeight: sum ? originWeight / sum : 0,
  }
}
