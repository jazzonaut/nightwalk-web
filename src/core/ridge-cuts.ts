// Cut the walkable ridge and tunnel ceiling around occupied blocks.
// Each clipped top edge without a neighbour becomes a retaining wall.
import { Box3, Triangle, Vector3 } from 'three'
import { worldgen } from './config.ts'
import { balconyReach } from './massing.ts'
import { firstOwner, lastOwner, plotPlans, parkPlot, type Parcel } from './regional-plan.ts'
import { localLinks } from './street-plan.ts'
import { Rng } from './seed.ts'

/** Reserved frontage rectangles in metres. Return null if a bridge would sever the trail. */
export function ridgeCuts(bounds: Box3, pathZ: number) {
  const cuts: Parcel[] = []
  for (let i = firstOwner(bounds.min.x); i <= lastOwner(bounds.max.x); i++)
    for (let j = firstOwner(bounds.min.z); j <= lastOwner(bounds.max.z); j++)
      for (const { x, z, regional } of plotPlans(i, j)) {
        if (
          !regional.parcels.length ||
          x.to + balconyReach <= bounds.min.x ||
          x.from - balconyReach >= bounds.max.x ||
          z.to + balconyReach <= bounds.min.z ||
          z.from - balconyReach >= bounds.max.z
        )
          continue
        if (parkPlot((x.min + x.max) / 2, (z.min + z.max) / 2, new Rng(regional.seed).double()))
          continue
        cuts.push({
          left: x.from - balconyReach,
          right: x.to + balconyReach,
          front: z.from - balconyReach,
          back: z.to + balconyReach,
        })
      }
  // Reserve the entire street between the two facing facades for potential
  // lift halls. Link consecutive halls across junctions as planSkywalks does.
  const { roads, skywalks } = worldgen
  const face = roads.minor_width / 2 + roads.sidewalk_width
  const x = (bounds.min.x + bounds.max.x) / 2,
    z = (bounds.min.z + bounds.max.z) / 2
  const reach = worldgen.uplands.radius_m + roads.minor_spacing
  let previous: Parcel | undefined
  let last = -Infinity
  for (const link of localLinks(x, z, reach)) {
    if (
      link.span ||
      link.across ||
      link.end - link.start < skywalks.minimum_street_m ||
      link.axis + face <= bounds.min.x ||
      link.axis - face >= bounds.max.x
    )
      continue
    const centre = (link.start + link.end) / 2
    const left = link.axis - face
    if (previous && previous.left === left && centre - last <= roads.minor_spacing + 0.01) {
      previous.back = link.end
    } else {
      previous = { left, right: link.axis + face, front: link.start, back: link.end }
      cuts.push(previous)
    }
    last = centre
    // A cross-bridge would sever the trail and lift. Leave this block open.
    if (previous.front <= pathZ && previous.back >= pathZ) return null
  }
  return cuts
}

/** True inside a building reservation. Its edge belongs to the retaining wall. */
export function reserved(cuts: Parcel[], x: number, z: number, padding = 0) {
  for (const cut of cuts)
    if (
      x > cut.left - padding &&
      x < cut.right + padding &&
      z > cut.front - padding &&
      z < cut.back + padding
    )
      return true
  return false
}

// Split across the entire mesh, so each shared edge has the same vertices on
// both sides even after the street grade is applied in the vertex shader.
function split(polygons: Vector3[][], axis: 'x' | 'z', plane: number) {
  const intersections = new Map<Vector3, Map<Vector3, Vector3>>()
  const count = polygons.length
  for (let k = 0; k < count; k++) {
    const poly = polygons[k]
    let below = false,
      above = false
    for (const p of poly) {
      below ||= p[axis] < plane
      above ||= p[axis] > plane
    }
    if (!above || !below) continue
    const low: Vector3[] = [],
      high: Vector3[] = []
    let prev = poly.at(-1)!
    for (const p of poly) {
      if ((p[axis] - plane) * (prev[axis] - plane) < 0) {
        const a = p[axis] < plane ? p : prev,
          b = a === p ? prev : p
        let row = intersections.get(a)
        if (!row) intersections.set(a, (row = new Map()))
        let q = row.get(b)
        if (!q) {
          q = a.clone().lerp(b, (plane - a[axis]) / (b[axis] - a[axis]))
          q[axis] = plane
          row.set(b, q)
        }
        low.push(q)
        high.push(q)
      }
      if (p[axis] <= plane) low.push(p)
      if (p[axis] >= plane) high.push(p)
      prev = p
    }
    polygons[k] = low
    polygons.push(high)
  }
}

/** Close the cut mesh with vertical rock faces and a downward-facing soffit.
 * The face order is top, walls, vault, with exclusive range ends. */
export function fitRidge(raw: Triangle[], cuts: Parcel[]) {
  const polygons = raw.map((f) => [f.a, f.b, f.c])
  for (const x of new Set(cuts.flatMap((c) => [c.left, c.right]))) split(polygons, 'x', x)
  for (const z of new Set(cuts.flatMap((c) => [c.front, c.back]))) split(polygons, 'z', z)
  const faces: Triangle[] = []
  const edges = new Map<Vector3, Set<Vector3>>()
  const center = new Vector3()
  for (const poly of polygons) {
    center.setScalar(0)
    for (const p of poly) center.add(p)
    center.divideScalar(poly.length)
    if (reserved(cuts, center.x, center.z)) continue
    for (let k = 2; k < poly.length; k++) faces.push(new Triangle(poly[0], poly[k - 1], poly[k]))
    let a = poly.at(-1)!
    for (const b of poly) {
      if (!edges.get(b)?.delete(a)) {
        let row = edges.get(a)
        if (!row) edges.set(a, (row = new Set()))
        row.add(b)
      }
      a = b
    }
  }
  const topCount = faces.length
  const vault = new Map<Vector3, Vector3>()
  function foot(p: Vector3) {
    let q = vault.get(p)
    if (!q) vault.set(p, (q = new Vector3(p.x, worldgen.uplands.clearance_m, p.z)))
    return q
  }
  for (const [a, row] of edges)
    for (const b of row) {
      // Hard edges prevent retaining walls from inheriting the grassy top normals.
      const u = a.clone(),
        v = b.clone(),
        base = foot(a).clone(),
        end = foot(b).clone()
      faces.push(new Triangle(u, base, v), new Triangle(base, end, v))
    }
  const vaultStart = faces.length
  for (let i = 0; i < topCount; i++) {
    const { a, b, c } = faces[i]
    faces.push(new Triangle(foot(a), foot(c), foot(b)))
  }
  return { faces, topCount, vaultStart }
}
