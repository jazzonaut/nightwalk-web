// Collect the same core plans used by the game into a portable, metre-based audit.
import { structureAudit } from './structure-audit.mjs'
import { Vector3 } from 'three'
import { generate } from '../src/core/buildings.ts'
import { gradeStep, streetElevation } from '../src/core/street-elevation.ts'
import { upland } from '../src/core/uplands.ts'
import { incline } from '../src/core/incline.ts'
import { validateAudit, wallFindings } from '../src/core/city-audit.ts'
import { roadTraffic, worldgen } from '../src/core/config.ts'
import { directions, Network } from '../src/core/lanes.ts'
import { railLanding, stationCenter } from '../src/core/night-lines.ts'
import { quarter, quarters } from '../src/core/places.ts'
import { boulevardSpacing as avenue, lineAt, trainSpacing } from '../src/core/rail.ts'
import { chunkSize, roadsBetween, nextRoad } from '../src/core/roads.ts'
import { plotPlans } from '../src/core/regional-plan.ts'
import { passages } from '../src/core/passages.ts'
import { frontage } from '../src/core/frontage.ts'
import { streetRole, centreSpace } from '../src/core/neighbourhoods.ts'
import { dryJunction } from '../src/core/street-plan.ts'
import { marketLot } from '../src/core/viaduct.ts'
import { spaces } from '../src/core/places.ts'
import { Transit, busPlatform } from '../src/core/transit.ts'
import { banksAt, pairAt } from '../src/core/waterways.ts'

function channels({ left, right, top, bottom }) {
  const step = worldgen.waterways.sample_step
  const polygons = []
  for (let id = pairAt(top) - 2; id <= pairAt(bottom) + 3; id++) {
    const low = [],
      high = []
    for (let x = Math.floor(left / step) * step; x <= Math.ceil(right / step) * step; x += step) {
      const bank = banksAt(id, x)
      low.push([x, bank.low])
      high.push([x, bank.high])
    }
    polygons.push(low.concat(high.reverse()))
  }
  return polygons
}

function rail({ left, right, top, bottom }, findings) {
  const tracks = [],
    stations = []
  for (let x = lineAt(left); x < right; x += 2 * avenue) {
    if (x < left) continue
    tracks.push(x)
    const first = Math.ceil((top - stationCenter(x, 0)) / trainSpacing())
    for (let i = first; stationCenter(x, i) < bottom; i++) {
      const z = stationCenter(x, i)
      const station = railLanding(x, z)
      const landing = station?.p
      stations.push({
        x,
        z,
        platformZ: station?.platformZ,
        landing: landing ? [landing.x, landing.z] : null,
      })
      if (!landing) findings.push({ rule: 'missing-landing', ids: ['R03/' + x + '/' + i], x, z })
    }
  }
  return { tracks, stations }
}

function streets({ left, right, top, bottom }, findings, centres) {
  const walking = [],
    nearby = []
  const network = new Network(),
    roads = [],
    shuttles = new Map()
  const cols = roadsBetween(left - avenue, right + avenue),
    rows = roadsBetween(top - avenue, bottom + avenue)
  for (const { position: x } of cols)
    for (const { position: z } of rows) {
      const a = network.node(x, z)
      for (const d of [0, 1]) {
        const X = d === 0 ? nextRoad(x, 1) : x,
          Z = d === 1 ? nextRoad(z, 1) : z
        if (dryJunction(a.col, a.row) & directions[d]) walking.push([x, z, X, Z])
        if (X < left || Z < top || x >= right || z >= bottom) continue
        const b = network.node(X, Z)
        const forward = !!(a.mask & directions[d]),
          back = !!(b.mask & directions[d + 2])
        if (forward !== back)
          findings.push({
            rule: 'broken-link',
            ids: [a.key, b.key],
            x: (x + X) / 2,
            z: (z + Z) / 2,
          })
        const major = (d === 0 ? z : x) % avenue === 0

        if (dryJunction(a.col, a.row) & directions[d])
          roads.push([x, z, X, Z, major, streetRole(a.col, a.row, d === 0)])
      }
    }

  // Scan overlapping traffic windows and count each potential shuttle once.
  const transit = new Transit(),
    stride = roadTraffic.radius
  if (!(stride >= avenue)) throw new RangeError('Traffic window must cover one avenue interval')
  for (let x = left; x < right + stride; x += stride)
    for (let z = top; z < bottom + stride; z += stride) {
      transit.rebuild(network, new Vector3(x, 0, z), 0)
      for (const shuttle of transit.shuttles) {
        const [a, b] = shuttle.stops
        const u = Math.floor(a.lane.a.x / avenue) * avenue,
          v = a.lane.a.z
        if (u >= left && u < right && v >= top && v < bottom)
          shuttles.set(shuttle.id, [a.kerb.x, a.kerb.z, b.kerb.x, b.kerb.z])
      }
    }
  let spans = 0,
    connected = 0
  for (let x = Math.ceil(left / avenue) * avenue; x < right; x += avenue)
    for (let z = Math.ceil(top / avenue) * avenue; z < bottom; z += avenue) {
      spans++
      let node = network.node(x, z)
      while (node && node.x < x + avenue) node = network.lane(node, 0)?.b
      if (node?.x === x + avenue) connected++
    }
  const stops = [],
    routes = []

  for (const lane of network.lanes.values()) {
    const { a, b, coach, corridor } = lane
    if (
      lane.direction === 0 &&
      corridor &&
      a.x >= left &&
      a.x < right &&
      a.z >= top &&
      a.z < bottom
    )
      routes.push([a.x, a.z, b.x, b.z, corridor])
    if (!coach) continue
    const { kerb, id, heading } = busPlatform(lane)
    // Clip by the link centre so the audit never splits opposite platforms.
    const x = (a.x + b.x) / 2,
      z = (a.z + b.z) / 2
    const stop = {
      id,
      line: coach,
      heading,
      x: kerb.x,
      z: kerb.z,
      ends: [
        [a.x, a.z],
        [b.x, b.z],
      ],
    }
    nearby.push(stop)
    if (x >= left && x < right && z >= top && z < bottom) stops.push(stop)
  }
  busWalks(walking, nearby, centres)
  return { roads, shuttles: [...shuttles.values()], spans, connected, stops, routes }
}

// Multi-source walking distances on the sampled dry graph. Include closed
// motor streets and bridge decks. A one-avenue margin includes stops past the sample edge.
function busWalks(roads, stops, centres) {
  const edges = new Map(),
    best = new Map(),
    queue = []
  function link(a, b, length) {
    if (!edges.has(a)) edges.set(a, [])
    edges.get(a).push([b, length])
  }
  for (const [x, z, X, Z] of roads) {
    const a = x + ',' + z,
      b = X + ',' + Z,
      length = X - x + Z - z
    link(a, b, length)
    link(b, a, length)
  }
  function offer(key, distance, stop, path) {
    if (distance >= (best.get(key)?.distance ?? Infinity)) return
    const visit = { key, distance, stop, path }
    best.set(key, visit)
    queue.push(visit)
  }
  for (const stop of stops)
    for (const [x, z] of stop.ends) {
      const along =
        stop.ends[0][0] === stop.ends[1][0] ? Math.abs(z - stop.z) : Math.abs(x - stop.x)
      offer(x + ',' + z, along, stop.id, [
        [stop.x, stop.z],
        [x, z],
      ])
    }
  for (const visit of queue) {
    if (best.get(visit.key) !== visit) continue
    for (const [next, length] of edges.get(visit.key) ?? [])
      offer(next, visit.distance + length, visit.stop, [...visit.path, next.split(',').map(Number)])
  }
  for (const c of centres) {
    for (const x of [c.left, c.right])
      for (const z of [c.top, c.bottom]) {
        const found = best.get(x + ',' + z)
        if (found && found.distance < (c.walk?.distance ?? Infinity)) c.walk = found
      }
  }
}

// Contour the same triangle pairs as collision. A half-open edge rule avoids
// duplicate segments where a contour runs exactly through a mesh vertex.
function contour(contours, a, b, c) {
  const interval = 10
  const low = Math.min(a.y, b.y, c.y),
    high = Math.max(a.y, b.y, c.y)
  for (let level = Math.ceil(low / interval) * interval; level < high; level += interval) {
    const segment = []
    for (const [p, q] of [
      [a, b],
      [b, c],
      [c, a],
    ]) {
      if (p.y > level === q.y > level) continue
      const t = (level - p.y) / (q.y - p.y)
      segment.push(+(p.x + t * (q.x - p.x)).toFixed(2), +(p.z + t * (q.z - p.z)).toFixed(2))
    }
    contours.push(segment)
  }
}

function streetContours({ left, right, top, bottom }) {
  const contours = []
  const knot = (x, z) => ({ x, z, y: streetElevation(x, z) })
  for (let x = left; x < right; x += gradeStep) {
    let a = knot(x, top),
      b = knot(x + gradeStep, top)
    for (let z = top; z < bottom; z += gradeStep) {
      const c = knot(x, z + gradeStep),
        d = knot(x + gradeStep, z + gradeStep)
      contour(contours, a, b, c)
      contour(contours, b, c, d)
      a = c
      b = d
    }
  }
  return contours
}

function ridgePlans({ left, right, top, bottom }) {
  const plans = []
  for (let i = Math.floor(left / avenue); i * avenue < right; i++) {
    for (let j = Math.floor(top / avenue); j * avenue < bottom; j++) {
      const h = upland(i, j)
      if (
        !h ||
        h.bounds.min.x >= right ||
        h.bounds.max.x <= left ||
        h.bounds.min.z >= bottom ||
        h.bounds.max.z <= top
      )
        continue
      const contours = []
      let peak = 0
      const elevated = (p) => ({ x: p.x, z: p.z, y: p.y + streetElevation(p.x, p.z) })
      for (const f of h.faces.slice(0, h.topCount)) {
        const a = elevated(f.a),
          b = elevated(f.b),
          c = elevated(f.c)
        peak = Math.max(peak, a.y, b.y, c.y)
        contour(contours, a, b, c)
      }
      plans.push({
        contours,
        peak: Math.round(peak),
        lift: incline(h).points.map((p) => [p.x, p.z]),
      })
    }
  }
  return plans
}

/** Scan a square of whole chunks around a signed chunk intersection. Bounds exclude right and bottom. */
export function auditCity(i, j, radius) {
  validateAudit(radius)
  if (![i, j].every((v) => Number.isSafeInteger(v) && Math.abs(v) + radius < 2 ** 31))
    throw new RangeError('Expected signed 32-bit chunk coordinates')
  const bounds = {
    left: (i - radius) * chunkSize,
    right: (i + radius) * chunkSize,
    top: (j - radius) * chunkSize,
    bottom: (j + radius) * chunkSize,
  }
  const boxes = [],
    envelopes = new Map()
  const parcels = [],
    alleys = []
  const centres = [],
    uses = new Map()
  let footprint = 0
  for (let u = i - radius; u < i + radius; u++)
    for (let v = j - radius; v < j + radius; v++) {
      for (const { regional, x, z } of plotPlans(u, v)) {
        if (regional.landUse.use === 'square') {
          const centre = regional.landUse.centre
          const market = marketLot(x.min, z.min, x.max, z.max)
          centres.push({
            ...centre,
            quarter: quarters[centre.quarter],
            space: spaces[centreSpace(centre, market)],
          })
        }
        for (const [index, parcel] of regional.parcels.entries())
          parcels.push({ ...parcel, id: [u, v, regional.address, index].join('/') })
      }
      const { blocks } = generate(u, v)

      for (const lane of passages(blocks)) {
        if (Math.abs(lane.width - worldgen.planner.alley_m) > 0.001) continue
        const { across, line, start, end } = lane
        alleys.push(across ? [start, line, end, line] : [line, start, line, end])
      }
      for (const block of blocks) {
        const { min, max } = block.box
        if (min.y === 0 && block.landUse) {
          const { use, centre, distance, quarter } = block.landUse
          uses.set(block.id, {
            use,
            centre: centre?.id,
            distance,
            quarter: quarters[quarter],
            apartments: frontage(block).apartments,
            anchorTile: frontage(block).anchorTile,
          })
        }
        if (min.y === 0) footprint += (max.x - min.x) * (max.z - min.z)
        boxes.push(block)
        if (envelopes.has(block.id)) envelopes.get(block.id).union(block.box)
        else envelopes.set(block.id, block.box.clone())
      }
    }
  const buildings = [...envelopes].map(([id, { min, max }]) => ({
    id,
    x: min.x,
    z: min.z,
    right: max.x,
    bottom: max.z,
    height: max.y,
    quarter: quarters[quarter((min.x + max.x) / 2, (min.z + max.z) / 2)],
    ...uses.get(id),
  }))
  const findings = wallFindings(boxes).concat(structureAudit(boxes, bounds))
  const { tracks, stations } = rail(bounds, findings)
  const { roads, shuttles, spans, connected, stops, routes } = streets(bounds, findings, centres)

  const count = (rule) => findings.filter((f) => f.rule === rule).length
  const summary = {
    buildings: buildings.length,
    sections: boxes.length,
    overlaps: count('overlap'),
    clearanceFailures: count('structure-clearance'),
    gapBuildings: new Set(findings.filter((f) => f.rule === 'chunk-gap').flatMap((f) => f.ids))
      .size,
    gapPairs: count('chunk-gap'),
    brokenLinks: count('broken-link'),
    scheduled: stations.length,
    missingLandings: count('missing-landing'),
    avenueSpans: spans,
    connectedEastbound: connected,
    potentialShuttles: shuttles.length,
  }
  return {
    seed: worldgen.seed,

    regionSize: worldgen.planner.region_m,
    parcels,
    centres,
    alleys,
    alleyWidth: worldgen.planner.alley_m,
    footprintM2: footprint,
    bounds,
    chunkSize,
    gap: worldgen.planner.alley_m,
    facingWidth: worldgen.audit.facing_width_m,
    facingHeight: worldgen.audit.facing_height_m,
    summary,
    findings,
    buildings,
    roads,
    tracks,
    stops,
    routes,
    stations,
    shuttles,
    water: channels(bounds),
    ridges: ridgePlans(bounds),
    streetContours: streetContours(bounds),
  }
}
