import { worldgen } from './config.ts'
import { Rng } from './seed.ts'
const b = worldgen.buildings,
  c = b.clusters,
  g = c.generation,
  o = c.origin
const size = c.super_chunk_size,
  f = Math.fround
type Cluster = {
  x: number
  z: number
  radius: number
  height: number
  curve: string
  scale: number
}
const origin: Cluster = {
  x: 0,
  z: 0,
  radius: o.radius,
  height: o.height_multiplier,
  curve: o.falloff,
  scale: new Rng(worldgen.seed).range(g.multiplier_min, g.multiplier_max),
}
const cache = new Map<string, Cluster[]>()
const weights = Object.entries(g.falloff_weights)
const total = weights.reduce((sum, [, v]) => sum + v, 0)
function falloff(curve: string, t: number) {
  const x = f(1 - t)
  switch (curve) {
    case 'linear':
      return x
    case 'exponential':
      return f((f(Math.exp(f(-3 * t))) - f(Math.exp(-3))) / (1 - f(Math.exp(-3))))
    case 'inverse_square':
      return f((f(1 / f(1 + f(4 * t * t))) - f(0.2)) / f(0.8))
    default:
      return f(f(x * x) * f(3 - 2 * x))
  }
}
function squared(q: Cluster, x: number, z: number) {
  return f(f(f(q.x - x) ** 2) + f(f(q.z - z) ** 2))
}
function populate(i: number, j: number) {
  const rng = new Rng(Math.imul(Math.imul(worldgen.seed, 31) + i, 31) + j)
  let count = 0,
    product = 1
  const stop = Math.exp(-c.average_clusters_per_super_chunk)
  while ((product *= rng.double()) > stop) count++
  const neighbors: Cluster[] = o.enabled ? [origin] : []
  const reach = Math.ceil(c.minimum_spacing / size)
  for (let x = i - reach; x <= i + reach; x++)
    for (let z = j - reach; z <= j + reach; z++) neighbors.push(...(cache.get(x + ',' + z) ?? []))
  const result: Cluster[] = []
  for (let k = 0; k < count; k++) {
    const x = f(i * size + rng.range(0, size)),
      z = f(j * size + rng.range(0, size))
    if (neighbors.some((q) => squared(q, x, z) < c.minimum_spacing ** 2)) continue
    const radius = rng.range(g.radius_min, g.radius_max),
      height = rng.range(g.height_multiplier_min, g.height_multiplier_max)
    let roll = rng.range(0, total)
    const curve = weights.find(([, w]) => (roll = f(roll - w)) < 0)?.[0] ?? 'inverse_square'
    const cluster = {
      x,
      z,
      radius,
      height,
      curve,
      scale: rng.range(g.multiplier_min, g.multiplier_max),
    }
    result.push(cluster)
    neighbors.push(cluster)
  }
  cache.set(i + ',' + j, result)
}
// Earlier super-chunks get priority for minimum spacing. Complete each
// Chebyshev ring in X/Z order before generating the next one.
let ready = -1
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
if (c.enabled) ensure(c.pre_warm_radius)
export function influence(x: number, z: number) {
  const distance = Math.hypot(x, z)
  if (!c.enabled)
    return {
      height:
        1 + Math.max(0, 1 - distance / b.downtown_radius) * (b.downtown_height_multiplier - 1),
      scale: 1,
      originWeight: 0,
    }
  const i = Math.floor(x / size),
    j = Math.floor(z / size)
  const reach = Math.ceil(Math.max(o.radius, g.radius_max) / size)
  ensure(Math.max(Math.abs(i), Math.abs(j)) + reach)
  let bonus = 0,
    sum = 0,
    weighted = 0,
    originWeight = 0
  function add(q: Cluster) {
    const d2 = squared(q, x, z)
    if (d2 >= q.radius * q.radius) return
    const weight = falloff(q.curve, f(f(Math.sqrt(d2)) / q.radius))
    bonus = f(bonus + f(weight * f(q.height - 1)))
    weighted += weight * q.scale
    sum += weight
    if (q === origin) originWeight = weight * q.scale
  }
  for (let a = i - reach; a <= i + reach; a++)
    for (let b = j - reach; b <= j + reach; b++) for (const q of cache.get(a + ',' + b)!) add(q)
  if (o.enabled) add(origin)
  return {
    height: f(1 + bonus),
    scale: sum ? weighted / sum : 1,
    originWeight: sum ? originWeight / sum : 0,
  }
}
