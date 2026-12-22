// Stream the elevated street grid by signed boulevard address. Each block owns
// both directional journeys and, where present, its starting intersection.
import { Vector3 as V, MathUtils } from 'three'
import { worldgen } from './config.ts'
import {
  accessAt,
  slipHeight,
  taper,
  accessContacts,
  slipPath,
  type SkyAccess,
} from './skyway-access.ts'
import { corner, junction } from './skyway-layout.ts'
import { hash } from './seed.ts'
import { courtAt, courtKit, type Court } from './sky-courts.ts'
import { wayKit, axis } from './skyway.ts'
import { boxContact, type Contact } from './viaduct.ts'
import { foundingDeckEnd, type Edge } from './motorways.ts'
import { overhead, gradeLimit } from './skyway-grade.ts'

const { sky_courts: cfg, roads, motorway } = worldgen
const span = roads.major_spacing,
  pitch = 2 * span
const { lane, edge } = wayKit
const signs = [-1, 1]
const level = motorway.height_m
/** An exposed strip between two portals, or a full east-west link. */
export type RoadStrip = { points: V[]; across: boolean }
/** One section of two-way street, with optional central station and crossing. */
export type WayBlock = {
  access?: SkyAccess
  x: number
  z: number
  across: boolean
  court?: Court
  strips: RoadStrip[]
  edges: Edge[]
  crossing: boolean
  contacts: Contact[]
}

function anchor(p: V, d: number) {
  return 'S30/' + Math.round(p.x * 100) + '/' + Math.round(p.z * 100) + '/' + d
}
function line(b: WayBlock, path: V[], start: number, end = start, turn = 0, crossing = false) {
  let length = 0
  const last = path.at(-1)!
  const nodeZ = Math.round(last.z / span)
  const node =
    !crossing && Math.abs(last.x - Math.round(last.x / pitch) * pitch) <= corner && junction(nodeZ)
      ? { x: Math.round(last.x / pitch) * pitch, z: nodeZ * span, signal: true as const }
      : undefined
  const points = path.map((p, i) => {
    if (i) length += p.distanceTo(path[i - 1])
    const tangent = path[Math.min(path.length - 1, i + 1)].clone().sub(path[Math.max(0, i - 1)])
    return { p, s: length, half: edge, normal: new V(-tangent.z, 0, tangent.x).normalize() }
  })
  const route: Edge = {
    kind: 'sky',
    from: anchor(path[0], start),
    to: anchor(path[path.length - 1], end),
    length,
    points,
    streetS: 0,
    flatLength: 0,
    seed: hash(worldgen.seed, b.x, b.z, +b.across, start, end),
    sky: { turn, crossing, node, direction: start },
  }
  b.edges.push(route)
  return route
}
const dx = [1, 0, -1, 0],
  dz = [0, 1, 0, -1]
function intersection(b: WayBlock) {
  const { x, z } = b
  b.contacts.push(boxContact(x, level - 0.57, z, 2 * corner, 1.14, 2 * corner, true))
  for (let d = 0; d < 4; d++) {
    const point = (direction: number, s: number) =>
      new V(
        x + s * dx[direction] - lane * dz[direction],
        level,
        z + s * dz[direction] + lane * dx[direction],
      )
    const a = point(d, -corner)
    for (const turn of [-1, 0, 1]) {
      const out = (d + turn + 4) % 4
      const end = point(out, corner)
      const path = []
      // A tangent quarter circle joins the two lane centres at equal setback.
      const r = corner - turn * lane
      for (let k = 0; k <= 12; k++) {
        const t = k / 12,
          angle = (t * Math.PI) / 2
        const p = turn
          ? a
              .clone()
              .addScaledVector(new V(dx[d], 0, dz[d]), r * Math.sin(angle))
              .addScaledVector(new V(dx[out], 0, dz[out]), r * (1 - Math.cos(angle)))
          : a.clone().lerp(end, t)
        path.push(p)
      }
      line(b, path, d, out, turn, true)
    }
  }
  for (const i of signs)
    for (const j of signs)
      for (const side of [false, true]) {
        const mid = (corner + edge) / 2
        b.contacts.push(
          boxContact(
            x + i * (side ? corner : mid),
            level + 0.48,
            z + j * (side ? mid : corner),
            side ? 0.16 : corner - edge,
            0.96,
            side ? corner - edge : 0.16,
          ),
        )
      }
}

function deck(b: WayBlock, start: number, end: number, gateStart: boolean, gateEnd: boolean) {
  const { x, z, across, court } = b
  const constraints = across ? [] : overhead(x, start, end)
  // A low station constrains both approaches at a shared block boundary.
  if (!across) {
    for (const u of [start, end]) {
      if (!Number.isInteger(u / span) || junction(u / span)) continue
      for (const j of [u / span - 1, u / span]) {
        const neighbour = courtAt(x / pitch, j)
        if (!neighbour) continue
        const distance = Math.abs(neighbour.z - u) - neighbour.reach - courtKit.half
        const anchor = neighbour.way.floor + 0.19 * distance
        if (anchor < level) constraints.push({ a: u, b: u, y: anchor })
      }
    }
  }
  const points: V[] = []
  const count = Math.ceil((end - start) / 2)
  for (let i = 0; i <= count; i++) {
    const u = MathUtils.lerp(start, end, i / count)
    let y = gradeLimit(constraints, u)
    if (court && (gateStart || gateEnd)) {
      const distance = gateStart ? u - start : end - u
      const endpoint = gradeLimit(constraints, gateStart ? end : start)
      // Join the station at its own elevation, keeping both independently
      // generated block ends exactly on the same datum.
      y = Math.min(y, MathUtils.lerp(court.way.floor, endpoint, distance / (end - start)))
    }
    // Leave a clear vertical approach for low fliers in the median.
    // The return to centre is tangent at both ends of a vacant span.
    const shift =
      !court && !across && Math.abs(x) < foundingDeckEnd && end === 0
        ? -4.4 * MathUtils.smoothstep(end - u, 0, 24) * MathUtils.smoothstep(u - start, 0, 62)
        : 0
    points.push(across ? new V(u, y, z) : new V(x + shift, y, u))
  }
  b.strips.push({ points, across })
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      q = points[i],
      mid = a.clone().lerp(q, 0.5)
    const rise = Math.abs(a.y - q.y),
      run = across ? q.x - a.x : q.z - a.z
    const w = 2 * edge
    b.contacts.push(
      boxContact(mid.x, mid.y - 0.57, mid.z, across ? run : w, 1.14 + rise, across ? w : run, true),
    )
    for (const s of signs) {
      if (b.access && mid.x - x > taper.join && mid.x - x < taper.fork) continue
      const offset = s * (edge - wayKit.lip / 2)
      b.contacts.push(
        boxContact(
          mid.x + (across ? 0 : offset),
          mid.y + 0.45,
          mid.z + (across ? offset : 0),
          across ? run : wayKit.lip,
          0.94 + rise,
          across ? wayKit.lip : run,
        ),
      )
    }
  }
  return points
}

function plan(i: number, j: number, across: boolean) {
  const x = i * pitch,
    z = j * span,
    crossing = !across && junction(j)
  const court = across ? undefined : courtAt(i, j)
  const b: WayBlock = { x, z, across, court, crossing, strips: [], contacts: [], edges: [] }
  if (across) b.access = accessAt(x, z)
  if (b.access) accessContacts(b.access, x, z, b.contacts)
  const start = across ? x + corner : z + (crossing ? corner : 0)
  const end = across ? x + pitch - corner : z + span - (junction(j + 1) ? corner : 0)
  const path: V[] = []
  if (court) {
    const r = court.reach + courtKit.half
    path.push(...deck(b, start, court.z - r, false, true))
    const steps = Math.ceil(2 * r)
    for (let k = 1; k < steps; k++) {
      const u = ((2 * k) / steps - 1) * r
      path.push(new V(x + axis(court.way, u), court.way.floor, court.z + u))
    }
    path.push(...deck(b, court.z + r, end, true, false))
  } else path.push(...deck(b, start, end, false, false))
  for (const s of signs) {
    const points = path.map(
      (p) => new V(p.x - (across ? 0 : s * lane), p.y, p.z + (across ? s * lane : 0)),
    )
    const direction = (across ? 0 : 1) + (s > 0 ? 0 : 2)
    if (s < 0) points.reverse()
    if (b.access) {
      const k = points.findIndex((p) => Math.abs(p.x - x - taper.fork) < 0.01)
      if (k < 1) throw RangeError('Elevated fork must coincide with a road sample')
      line(b, points.slice(0, k + 1), direction)
      line(b, points.slice(k), direction)
      const slip = line(b, slipPath(b.access, x, z, s), direction)
      slip.kind = s > 0 ? 'entry' : 'exit'
      slip.street = s > 0 ? b.access.entry : b.access.exit
      slip.streetS = s > 0 ? 2.5 : slip.street.length - 2.5
      slip.flatLength = 12
    } else line(b, points, direction)
  }
  if (crossing) intersection(b)
  return b
}
const cache = new Map<string, WayBlock>()
function block(i: number, j: number, across = false) {
  const key = worldgen.seed + '/' + i + '/' + j + '/' + Number(across)
  let b = cache.get(key)
  if (!b) {
    b = plan(i, j, across)
    if (cache.size >= 192) cache.delete(cache.keys().next().value!)
    cache.set(key, b)
  }
  return b
}
/** Return each block touching the streaming square exactly once, including junction setbacks. */
export function waysNear(x: number, z: number, r: number) {
  const result: WayBlock[] = []
  if (!cfg.enabled) return result
  const lo = Math.floor((x - r - corner) / pitch),
    hi = Math.floor((x + r + corner) / pitch)
  for (let j = Math.floor((z - r - corner) / span); j <= Math.floor((z + r + corner) / span); j++) {
    for (let i = lo; i <= hi; i++) {
      if (Math.abs(x - i * pitch) <= r + corner) result.push(block(i, j))
      if (junction(j) && Math.abs(z - j * span) <= r + corner) result.push(block(i, j, true))
    }
  }
  return result
}
/** Highest reachable elevated lane in metres. Interpolate the exact two deck vertices used by the renderer. */
export function wayHeight(x: number, z: number, below: number) {
  if (!cfg.enabled) return -Infinity
  const i = Math.round(x / pitch),
    j = Math.round(z / span)
  const lateral = Math.abs(z - j * span)
  const across = junction(j) && lateral <= corner
  if (lateral > edge && lateral <= roads.major_width / 2 + 1 && junction(j)) {
    const col = Math.floor(x / pitch)
    const access = block(col, j, true).access
    if (access) {
      const support = slipHeight(access, x - col * pitch, lateral)
      if (support <= below && support !== -Infinity) return support
    }
  }
  if (below < 20) return -Infinity
  if (across && Math.abs(x - i * pitch) <= corner) return below >= level ? level : -Infinity
  if (across ? Math.abs(z - j * span) > edge : Math.abs(x - i * pitch) > corner + edge)
    return -Infinity
  const b = across ? block(Math.floor(x / pitch), j, true) : block(i, Math.floor(z / span))
  const c = b.court
  if (c && Math.abs(z - c.z) <= c.reach + courtKit.half) {
    const u = z - c.z
    return below >= c.way.floor &&
      Math.abs(x - c.x - axis(c.way, u)) <= (Math.abs(u) > c.way.gap ? wayKit.apron : edge)
      ? c.way.floor
      : -Infinity
  }

  const points = b.strips[c && z > c.z ? 1 : 0].points
  const key = across ? 'x' : 'z',
    u = across ? x : z
  const last = points.length - 1
  const f = ((u - points[0][key]) * last) / (points[last][key] - points[0][key])
  const k = MathUtils.clamp(Math.floor(f), 0, last - 1)
  if (!across && Math.abs(x - MathUtils.lerp(points[k].x, points[k + 1].x, f - k)) > edge)
    return -Infinity
  const y = MathUtils.lerp(points[k].y, points[k + 1].y, f - k)
  return below >= y ? y : -Infinity
}
