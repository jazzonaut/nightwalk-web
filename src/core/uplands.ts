// Dry neighbourhood ridges, their street galleries and the shared walkable surface.
import { Box3, MathUtils, Ray, Triangle, Vector3 } from 'three'
import { fitRidge, reserved, ridgeCuts } from './ridge-cuts.ts'
import { worldgen } from './config.ts'
import { chunkSize, nearestRoad, roadsBetween } from './roads.ts'
import { hash, Rng } from './seed.ts'
import { streetElevation } from './street-elevation.ts'
import { dryLot } from './waterways.ts'
import { motorwayCell } from './motorways.ts'
import type { Landform } from './terrain.ts'

const cfg = worldgen.uplands
const span = worldgen.roads.major_spacing
const { radius_m: r, sample_m: step, clearance_m: ceiling } = cfg

/** Height of the stone rim in metres, above the ceiling of the road gallery. */
export const rimHeight = ceiling + worldgen.waterways.deck_thickness

/** Require dry setbacks, room for street lamps and a bounded integral mesh. */
export function validateUplands(c = cfg) {
  const n = (2 * c.radius_m) / c.sample_m
  if (
    !Object.values(c).flat().every(Number.isFinite) ||
    c.chance < 0 ||
    c.chance > 1 ||
    c.lift_speed_mps < 0.1 ||
    c.lift_speed_mps > 30 ||
    c.dwell_s < 1 ||
    c.dwell_s > 120 ||
    c.clearance_m > span / 2 ||
    c.radius_m > span / 2 - worldgen.roads.major_width / 2 - 2 * worldgen.roads.sidewalk_width ||
    !Number.isInteger(n) ||
    n < 16 ||
    n > 48 ||
    c.clearance_m <= worldgen.street_lights.light_height + 1 ||
    c.rise_m.length !== 2 ||
    c.rise_m[0] <= 0 ||
    c.rise_m[1] < c.rise_m[0] ||
    c.rise_m[1] > 2 * c.radius_m ||
    c.house_width_m < worldgen.buildings.massing.min_wing_span ||
    c.house_width_m > c.radius_m / 3
  )
    throw RangeError('Invalid upland mesh, height or street clearance')
}
validateUplands()

// Uncut profile used to choose roof heights before the city reserves each plot.
type RidgeSite = Landform & {
  x: number
  z: number
  pathZ: number
  cuts: NonNullable<ReturnType<typeof ridgeCuts>>
  profile: (x: number, z: number) => number
  contains: (x: number, z: number) => boolean
  shrubs: Vector3[]
}

/** Fitted ridge in metres. Top triangles precede the retaining faces and vault. */
export type Upland = RidgeSite & {
  portals: number[]
  topCount: number
  vaultStart: number
  height: (x: number, z: number) => number
}

function plan(i: number, j: number, site?: RidgeSite): RidgeSite | undefined {
  const rng = new Rng(hash(worldgen.seed, i, j, 8731))
  const x = (i + 0.5) * span,
    z = (j + 0.5) * span
  if (rng.double() >= cfg.chance || Math.abs(z) < span) return
  // A road at either end would leave the entrance cantilevered over a
  // junction. Reserve the pavement, lift landing and station transition.
  function trim(side: number) {
    if (!site) return 0
    const end = x + side * r
    const road = nearestRoad(end)
    const margin = road.half + sidewalk_width + pierWidth
    if (Math.abs(road.position - end) >= margin) return 0
    return Math.max(0, Math.ceil(((end - road.position) * side + margin + 2 * step) / step))
  }
  const west = trim(-1),
    east = trim(1)
  const subdivisions = site ? 4 : 1
  const pitch = step / subdivisions
  const cells = ((2 * r) / step - west - east) * subdivisions
  if (cells < 4) return
  const left = x - r + west * step,
    right = left + cells * pitch,
    front = z - r
  if (!site) {
    const lot = dryLot(left, front, x + r, z + r)
    if (!lot || lot.min !== front || lot.max !== z + r) return
    for (let a = Math.floor(left / chunkSize); a * chunkSize <= x + r; a++)
      for (let b = Math.floor(front / chunkSize); b * chunkSize <= z + r; b++)
        if (motorwayCell(a, b).length) return
  }
  const rise = rng.range(cfg.rise_m[0], cfg.rise_m[1])
  const angle = rng.double() * Math.PI,
    c = Math.cos(angle),
    s = Math.sin(angle)
  const phase = rng.double() * Math.PI * 2
  const cliff = rng.range(0.45, 1.9)
  const trees: Vector3[] = [],
    trail: Vector3[] = [],
    faces: Triangle[] = [],
    bounds = new Box3()
  const pathZ = nearestRoad(z).position
  if (Math.abs(pathZ - z) > r - step) return
  const columns = site ? 24 : cells
  const pathColumn = site ? columns / 2 : Math.round((pathZ - front) / step)
  // Pull the soil back gradually on the approach to a skywalk.
  function shoulder(px: number, side: number, width: number) {
    if (site)
      for (const cut of site.cuts) {
        const offset = side * ((side > 0 ? cut.front : cut.back) - pathZ)
        if (offset <= 0 || offset >= width) continue
        const gap = Math.max(cut.left - px, px - cut.right, 0)
        width = Math.min(
          width,
          offset + (width - offset) * MathUtils.smoothstep(gap, step, 3 * step),
        )
      }
    return pathZ + side * width
  }
  const rows: Vector3[][] = []
  for (let a = 0; a <= cells; a++) {
    const row: Vector3[] = []
    const u = (2 * a) / cells - 1
    // Two independently eroded flanks narrow at the ends of the spine.
    const taper = 0.12 + 0.88 * Math.sqrt(1 - u * u)
    const north = site
      ? shoulder(left + a * pitch, -1, galleryHalf - 0.3 * Math.sin(7 * u + phase))
      : pathZ -
        (pathZ - front) * taper * (0.88 + 0.08 * Math.sin(6 * u + phase) + 0.04 * Math.sin(15 * u))
    const south = site
      ? shoulder(left + a * pitch, 1, galleryHalf + 0.3 * Math.cos(9 * u - phase))
      : pathZ + (z + r - pathZ) * taper * (0.88 + 0.12 * Math.cos(8 * u - phase))
    const walk =
      pathZ +
      Math.min(step * (site ? 0.23 : 0.44), (pathZ - north) * 0.45, (south - pathZ) * 0.45) *
        Math.sin(7 * u + phase) *
        (1 - u * u)
    for (let b = 0; b <= columns; b++) {
      const rowZ =
        b <= pathColumn
          ? MathUtils.lerp(north, walk, b / pathColumn)
          : MathUtils.lerp(walk, south, (b - pathColumn) / (columns - pathColumn))
      const v = (rowZ - z) / r
      // A folded spine with asymmetric shoulders, erosion gullies and a weathered scarp.
      const along = c * u + s * v,
        across = c * v - s * u + 0.15 * Math.sin(4 * along + phase)
      const edge = MathUtils.smoothstep(
        1 - Math.max(Math.abs(u), Math.abs((2 * b) / columns - 1)),
        0,
        0.52,
      )
      const ridge = Math.max(0, 1 - 0.74 * along ** 2 - 1.6 * across ** 2)
      const folds =
        0.83 +
        0.12 * Math.sin(6 * along + phase) +
        0.05 * Math.cos(13 * across + along * 4) +
        0.025 * Math.sin(22 * u + 9 * v)
      // Limit soil depth to the width of the supported planting bed. Blend to
      // the stone coping before the edge, including both street entrances.
      const relief = rise * edge * (0.09 + 0.91 * ridge ** cliff) * folds
      let h = rimHeight + (site ? (relief * galleryHalf) / (r * 0.72) : relief)
      if (site) {
        // Keep erosion away from the trail, cable corridor and stone coping.
        const lateral = rowZ - pathZ
        const flank = MathUtils.smoothstep(Math.abs(lateral), 2.7, 4.65)
        const px = left + a * pitch
        const warp = 0.46 * Math.sin(px * 0.52 + phase) + 0.28 * Math.sin(rowZ * 1.7)
        const strata = Math.sin(0.74 * px + 1.23 * lateral + warp + phase)
        const gully = Math.abs(Math.sin(0.41 * px - 0.73 * lateral + warp))
        const rock = Math.sin(2.35 * px + warp) * Math.cos(3.1 * lateral + phase)
        h +=
          flank *
          Math.min(1, edge * 2) *
          (0.48 * strata + 0.28 * rock - 0.74 * (1 - gully) ** 3 + 0.16)
      }
      const p = new Vector3(left + a * pitch, h, rowZ)
      row.push(p)
      bounds.expandByPoint(p)
      if (b === pathColumn && a % subdivisions === 0) trail.push(p)

      if (a && b) {
        const prev = rows[a - 1]
        faces.push(
          new Triangle(prev[b - 1], prev[b], row[b - 1]),
          new Triangle(row[b - 1], prev[b], p),
        )
      }
    }
    rows.push(row)
  }
  const cuts = site?.cuts ?? ridgeCuts(bounds, pathZ)
  if (!cuts) return
  bounds.min.y = ceiling
  function contains(px: number, pz: number) {
    if (px < left || px > right) return false
    const u = (px - left) / pitch,
      a = Math.min(cells - 1, Math.floor(u))
    return (
      pz >= MathUtils.lerp(rows[a][0].z, rows[a + 1][0].z, u - a) &&
      pz <= MathUtils.lerp(rows[a][columns].z, rows[a + 1][columns].z, u - a)
    )
  }
  // Locate the warped strip, then interpolate on either side of its diagonal.
  function height(px: number, pz: number) {
    if (!contains(px, pz)) return rimHeight
    const u = (px - left) / pitch,
      a = Math.min(cells - 1, Math.floor(u)),
      du = u - a
    const l = rows[a],
      h = rows[a + 1]
    let b = 0
    while (b < columns - 1 && pz > MathUtils.lerp(l[b + 1].z, h[b + 1].z, du)) b++
    const A = l[b],
      B = h[b],
      C = l[b + 1],
      D = h[b + 1]
    const diagonal = MathUtils.lerp(C.z, B.z, du)
    if (pz <= diagonal) {
      const v = (pz - MathUtils.lerp(A.z, B.z, du)) / (C.z - A.z)
      return MathUtils.lerp(A.y, B.y, du) + v * (C.y - A.y)
    }
    return MathUtils.lerp(C.y, B.y, du) + ((pz - diagonal) / (D.z - B.z)) * (D.y - B.y)
  }
  // Sample groves by projected area. Exposed rock breaks up the canopy,
  // with low silverleaf colonies occupying steeper gaps between the trees.
  const shrubs: Vector3[] = []
  const normal = new Vector3()
  for (let i = 0; site && i < faces.length; i++) {
    const face = faces[i]
    face.getNormal(normal)
    const cover = (face.getArea() * normal.y) / (step * step)
    if (normal.y < 0.25 || rng.double() > 2 * cover) continue
    const p = face.a
      .clone()
      .lerp(face.b, rng.double())
      .lerp(face.c, 1 - Math.sqrt(rng.double()))
    if (Math.abs(p.z - pathZ) < step) continue
    const grove = 0.55 + 0.3 * Math.cos(0.17 * p.x + phase) + 0.15 * Math.sin(0.28 * p.z)
    if (
      normal.y > 0.46 &&
      rng.double() < grove &&
      !trees.some((q) => q.distanceToSquared(p) < step * step * 0.25)
    )
      trees.push(p)
    else shrubs.push(p)
  }
  // Wind-pruned groves form on the break of slope above steep faces.
  // Keep the understory clear of the cable and large crowns away from facades.
  if (site)
    for (const side of [-1, 1]) {
      for (let px = left + step; px < right - step; px += step) {
        const x = px + rng.range(-step * 0.45, step * 0.45)
        const z = pathZ + side * step * rng.range(1, 1.3)
        if (!contains(x, z) || reserved(cuts, x, z, step / 2) || rng.double() > 0.42) continue
        const root = new Vector3(x, height(x, z), z)
        if (trees.every((p) => p.distanceToSquared(root) > step * step * 0.64)) trees.push(root)
      }
    }
  // Low plants can occupy the outer lip where tree crowns would hit balconies.
  if (site)
    for (const side of [-1, 1]) {
      for (let px = left; px < right; px += step / 3) {
        const pz = pathZ + side * rng.range(galleryHalf * 0.62, galleryHalf * 0.94)
        if (contains(px, pz) && !reserved(cuts, px, pz, curb_width))
          shrubs.push(new Vector3(px, height(px, pz), pz))
      }
    }
  return {
    contains,
    cuts,
    shrubs,
    x,
    z,
    pathZ,
    faces,
    bounds,
    hill: bounds,
    trail,
    trees,
    deck: undefined,
    deckFaces: 0,
    profile: height,
  }
}

const cache = new Map<string, RidgeSite | null>()
// Site planning needs the original shoulder height before the building cut.
function ridgeSite(i: number, j: number) {
  const key = worldgen.seed + ':' + i + ',' + j
  let value = cache.get(key)
  if (value === undefined) {
    value = plan(i, j) ?? null
    if (cache.size >= 256) cache.delete(cache.keys().next().value!)
    cache.set(key, value)
  }
  return value
}

/** Natural profile before excavation, used to step building heights along a ridge. */
export function ridgeSiteAt(x: number, z: number) {
  const i = Math.floor(x / span),
    j = Math.floor(z / span)
  if (Math.abs(x - (i + 0.5) * span) > r || Math.abs(z - (j + 0.5) * span) > r) return
  const land = ridgeSite(i, j)
  return land?.contains(x, z) ? land : undefined
}

const { minor_width, sidewalk_width, curb_width } = worldgen.roads
/** Half width of the planting bed in metres, measured from the road centre. */
export const galleryHalf = (minor_width + sidewalk_width) / 2
/** Square pier width and offset in metres, wholly behind the kerb. */
export const pierWidth = sidewalk_width / 4
/** Lateral distance from the road centre to a pier axis in metres. */
export const pierAxis = minor_width / 2 + curb_width + pierWidth / 2

// Divide each uninterrupted pavement separately so the last bay never
// lands in a junction. The two outer frames carry the entrance cornices.
function portalPositions({ bounds, pathZ, cuts, contains }: RidgeSite) {
  const result: number[] = []
  const inset = pierWidth
  let start = bounds.min.x + inset
  function fits(x: number) {
    return [-1, 1].every(
      (side) =>
        contains(x, pathZ + side * (pierAxis + pierWidth / 2)) &&
        !reserved(cuts, x, pathZ + side * pierAxis, pierWidth / 2),
    )
  }
  function bays(end: number) {
    while (start <= end && !fits(start)) start += pierWidth
    while (end >= start && !fits(end)) end -= pierWidth
    if (end < start) return
    if (end - start < pierWidth) {
      result.push((start + end) / 2)
      return
    }
    const count = Math.ceil((end - start) / cfg.clearance_m)
    for (let i = 0; i <= count; i++) {
      const x = MathUtils.lerp(start, end, i / count)
      if (fits(x)) result.push(x)
    }
  }
  for (const road of roadsBetween(bounds.min.x - span, bounds.max.x + span)) {
    const margin = road.half + sidewalk_width + inset
    if (road.position + margin <= start || road.position - margin >= bounds.max.x) continue
    bays(road.position - margin)
    start = road.position + margin
  }
  bays(bounds.max.x - inset)
  return result
}

const fitted = new WeakMap<RidgeSite, Upland>()
/** Resolve the excavated, walkable mesh in an arterial block, independently of load order. */
export function upland(i: number, j: number) {
  const site = ridgeSite(i, j)
  if (!site) return null
  const cached = fitted.get(site)
  if (cached) return cached
  const garden = plan(i, j, site)
  if (!garden) return null
  const cuts = site.cuts
  const contains = (x: number, z: number) => garden.contains(x, z) && !reserved(cuts, x, z)
  const clear = (p: Vector3) => !reserved(cuts, p.x, p.z, step / 2)
  const land = {
    ...garden,
    ...fitRidge(
      garden.faces,
      cuts.filter(
        (c) =>
          c.right > garden.hill.min.x &&
          c.left < garden.hill.max.x &&
          c.back > garden.hill.min.z &&
          c.front < garden.hill.max.z,
      ),
    ),
    portals: portalPositions(garden),
    // Keep the full planning envelope for neighbourhood queries.
    bounds: new Box3(
      new Vector3(garden.bounds.min.x, ceiling, Math.min(site.bounds.min.z, garden.bounds.min.z)),
      new Vector3(
        garden.bounds.max.x,
        Math.max(site.bounds.max.y, garden.bounds.max.y),
        Math.max(site.bounds.max.z, garden.bounds.max.z),
      ),
    ),
    contains,
    height: (x: number, z: number) => (reserved(cuts, x, z) ? 0 : garden.profile(x, z)),
    trees: garden.trees.filter(clear),
    shrubs: garden.shrubs.filter((p) => !reserved(cuts, p.x, p.z, curb_width)),
  }
  fitted.set(site, land)
  return land
}

/** Ridge material above or below a world position in metres, excluding building cuts. */
export function uplandAt(x: number, z: number) {
  if (
    Math.abs(x - (Math.floor(x / span) + 0.5) * span) > r ||
    Math.abs(z - (Math.floor(z / span) + 0.5) * span) > r
  )
    return
  const land = upland(Math.floor(x / span), Math.floor(z / span))
  return land?.contains(x, z) ? land : undefined
}

/** Keep an open wedge down the lower flank of a high park. Stop at
 * the perimeter avenue so neighbouring blocks retain their own skyline. */
export function valleyView(x: number, z: number) {
  const h = ridgeSite(Math.floor(x / span), Math.floor(z / span))
  if (!h) return false
  const dz = z - h.z
  if (
    Math.abs(dz) < cfg.house_width_m ||
    Math.abs(x - h.x) > cfg.house_width_m + Math.abs(dz) * 0.5
  )
    return false
  const north = streetElevation(h.x, h.z - span),
    south = streetElevation(h.x, h.z + span)
  // Protect the view from the elevated trail. The road in the tunnel can
  // be much lower and only determines which side opens towards the valley.
  const approach = streetElevation(h.x, h.pathZ)
  const valley = Math.min(north, south)
  // Only step buildings down where the near flank loses a full storey
  // by the perimeter avenue. A distant dip alone is no reason to clear a skyline.
  const perimeter = streetElevation(h.x, h.z + (Math.sign(dz) * span) / 2)
  return (
    dz * (north - south) > 0 &&
    approach - perimeter >= worldgen.facades.floor_height &&
    approach + h.profile(h.x, h.pathZ) - valley >= cfg.rise_m[0]
  )
}

/** Nearest terrain triangle hit in metres, including the underside from street level. */
export function uplandHit(ray: Ray, range: number, normal?: Vector3) {
  const end = ray.at(range, new Vector3()),
    p = new Vector3()
  if (Math.max(end.y, ray.origin.y) < ceiling) return range
  for (
    let i = Math.floor(Math.min(ray.origin.x, end.x) / span);
    i <= Math.floor(Math.max(ray.origin.x, end.x) / span);
    i++
  )
    for (
      let j = Math.floor(Math.min(ray.origin.z, end.z) / span);
      j <= Math.floor(Math.max(ray.origin.z, end.z) / span);
      j++
    ) {
      const land = upland(i, j)
      if (!land || !ray.intersectsBox(land.bounds)) continue
      for (const f of land.faces) {
        if (!ray.intersectTriangle(f.a, f.b, f.c, false, p)) continue
        const distance = ray.origin.distanceTo(p)
        if (distance >= range) continue
        range = distance
        if (normal) f.getNormal(normal)
      }
    }
  return range
}
