// Pair inhabited boulevard frontages into dry, double-ended transit districts.
import {
  planWay,
  axis,
  frontage,
  galleryBack,
  gallerySpan,
  archSpring,
  verge,
  wayKit,
  type Skyway,
} from './skyway.ts'
import { approachGrade } from './skyway-grade.ts'
import { Vector3 } from 'three'
import { planBuildings, type Block } from './building-plan.ts'
import { gameplay, worldgen } from './config.ts'
import { shelterAt, sidewalkTop } from './crosswalks.ts'
import { ceiling } from './motorways.ts'
import {
  cabin,
  carX,
  carY,
  floorX,
  carProgress,
  expressLength,
  type PortLine,
} from './port-transit.ts'
import { chunkSize } from './roads.ts'
import { ownerPadding } from './regional-plan.ts'
import { hash } from './seed.ts'
import { boxContact, fixtures, type Contact } from './viaduct.ts'
import { touchesChannel } from './waterways.ts'

const { sky_courts: cfg, roads, moonport: service } = worldgen
const span = roads.major_spacing,
  storey = worldgen.facades.floor_height
/** Platform and shaft dimensions in metres. Car floors butt into the outer edge. */
export const courtKit = {
  half: 6,
  edge: 13,
  lift: 11.2,
  width: 2.6,
  depth: 3.6,
  walk: 6.25,
  lane: 4,
  teaBay: 6,
  teaPost: -8.65,
  teaPotOffset: 1.95,
  terraceRear: -13.54,
  marketTerraceRise: 6.04,
}
const { half, lift, depth, width, walk, lane, edge } = courtKit
/** Centre of the fluted pots along the tram parapet in court-local metres. */
export const teaPotX = -walk + lane / 2 - 0.37
const signs = [-1, 1]
/** Continuous underside profile above the road. The lowest spring is above the taxi lanes. */
export function vaultHeight(c: Court, u: number) {
  const sag = c.name === 'The Underpass' ? 5.1 : c.name === 'Sky Court' ? 3.74 : 2.9
  return c.market - 1.42 - sag * (1 - Math.sqrt(Math.max(0, 1 - (u / 9.3) ** 2)))
}
/** Angles along a longitudinal station rib, measured from vertical in radians. */
export const crescentAngles = Array.from(
  { length: 48 },
  (_, k) => ((k + 0.5) * Math.PI * 1.18) / 48 - 0.09 * Math.PI,
)
/** Check deck separation, the clear street undercroft and terminal capacity. */
export function validateCourts(c = cfg) {
  if (
    ![c.traffic_speed_mps, c.traffic_spacing_m, c.turn_speed_mps].every(Number.isFinite) ||
    c.traffic_speed_mps < 5 ||
    c.traffic_speed_mps > 10 ||
    c.turn_speed_mps < 3 ||
    c.turn_speed_mps > 5 ||
    c.traffic_spacing_m < 24 ||
    c.traffic_spacing_m > 52 ||
    !(c.comet_bend_m >= 0 && c.comet_bend_m <= 1.4) ||
    !(c.comet_climb_m >= 0 && c.comet_climb_m <= 2) ||
    !Number.isInteger(c.liner_spans) ||
    c.liner_spans < 1 ||
    c.liner_spans > 12 ||
    ![c.liner_speed_mps, c.liner_climb_mps].every((v) => Number.isFinite(v) && v >= 1 && v <= 48) ||
    !Number.isInteger(c.tea_bays) ||
    c.tea_bays < 1 ||
    c.tea_bays > 12 ||
    typeof c.enabled !== 'boolean' ||
    !Number.isInteger(c.market_floor) ||
    c.market_floor * storey < 30 ||
    !c.upper_floors.length ||
    !c.upper_floors.every(
      (n) => Number.isInteger(n) && n <= 48 && (n - c.market_floor) * storey >= 32,
    ) ||
    !Number.isFinite(c.minimum_run_m) ||
    c.minimum_run_m < 20 ||
    c.minimum_run_m + expressLength + 4 * half + 2 * depth >= span
  )
    throw new RangeError('Invalid sky court levels or tram run')
}
validateCourts()

/** Solid parts carry their architectural role into the renderer. Coordinates are world metres. */
export type CourtPart = Contact & {
  role:
    | 'teaPot'
    | 'teaPost'
    | 'teaBar'
    | 'teaRoom'
    | 'teaHouse'
    | 'teaRoof'
    | 'deck'
    | 'oculus'
    | 'penthouse'
    | 'wing'
    | 'rail'
    | 'beam'
    | 'post'
    | 'stall'
    | 'platformRoof'
    | 'winterRoof'
    | 'winterPost'
    | 'teaTable'
    | 'garden'
    | 'awning'
    | 'bench'
    | 'arch'
    | 'pier'
    | 'shops'
    | 'terrace'
    | 'arcade'
    | 'block'
    | 'guide'
    | 'counter'
    | 'doorpost'
    | 'canopy'
    | 'vault'
    | 'fanVault'
    | 'crescent'
    | 'bearing'
    | 'galleryLink'
    | 'promenade'
    | 'galleryRail'
    | 'garage'
    | 'way'
    | 'headhouse'
    | 'kerb'
    | 'gallery'
    | 'spandrel'
}
/** Two opposed terminals and their shared north-south corridor. */
export type Court = {
  name: string
  seed: number
  x: number
  z: number
  reach: number
  middle?: number
  market: number
  upper: number
  top: number
  lines: PortLine[]
  contacts: CourtPart[]
  anchors: string[]
  way: Skyway
}

type Role = CourtPart['role']
type Put = (role: Role, u: number, y: number, v: number, w: number, h: number, d: number) => void

// All three crossings share the outer lift alignment. Keep the inner edge
// open only at an actual walking connection or car threshold.
function station(c: Court, put: Put, s: number, y: number) {
  const v = s * c.reach
  if (y === c.market) {
    put('platformRoof', 0, y + 6.05, v - s * 3.58, 6.14, 0.18, 4.76)
    put('platformRoof', 0, y + 5.75, v + s * 0.2, 9.8, 0.22, 4.14)
  }
  const rail = (a: number, b: number, side: number) => {
    if (b > a) put('rail', (a + b) / 2, y + 0.56, v + s * side * (half - 0.08), b - a, 1.12, 0.14)
  }
  put('deck', 0, y - 0.51, v, edge * 2, 1.02, 2 * half)
  for (const a of signs) put('rail', a * (edge - 0.08), y + 0.56, v, 0.14, 1.12, 2 * half)
  const west = y === c.market || c.middle !== undefined
  const east = y !== c.middle
  if (y === c.upper) {
    rail(west ? -lift + width / 2 : -edge, walk - lane / 2, 1)
    rail(walk + lane / 2, lift - width / 2, 1)
  } else rail(west ? -lift + width / 2 : -edge, east ? lift - width / 2 : edge, 1)
  if (west) rail(-edge, -lift - width / 2, 1)
  if (east) rail(lift + width / 2, edge, 1)

  if (y === c.market) {
    put('stall', 0, y + 1.23, v + s * 4.74, 7.8, 2.46, 2.1)
    put('awning', 0, y + 3.26, v + s * 4.1, 9.3, 0.34, 3.8)
    rail(-edge, -walk - lane / 2, -1)
    rail(-walk + lane / 2, -service.car_width_m / 2, -1)
    const incline = c.middle !== undefined && s < 0
    rail(service.car_width_m / 2, incline ? walk - width / 2 : edge, -1)
    if (incline) rail(walk + width / 2, edge, -1)
  } else if (y === c.middle) {
    rail(-edge, -8.25, -1)
    rail(-2, s > 0 ? walk - width / 2 : edge, -1)
    if (s > 0) rail(walk + width / 2, edge, -1)
    put('bench', 0, y + 0.28, v + s * 4, 5, 0.56, 0.75)
  } else {
    put('garden', -1, y + 0.32, v + s * 3.68, 8.6, 0.64, 3.8)
    put('bench', -6.7, y + 0.28, v + s * 4, 2.2, 0.56, 0.75)
    rail(-edge, walk - lane / 2, -1)
    rail(walk + lane / 2, edge, -1)
  }
}

// A strip of apartments and two-storey shopfronts runs along the west
// side of the intermediate street. A clear eastern bypass runs its full length.
function highStreet(c: Court, put: Put, y: number) {
  atrium(c, put, y)
  const gap = c.reach - half
  put('deck', -5.125, y - 0.37, 0, 6.25, 0.74, 2 * gap)
  put('rail', -2.08, y + 0.56, 0, 0.14, 1.12, 2 * gap)
  const frontage = 18
  for (const a of signs)
    put('rail', -8.17, y + 0.56, (a * (gap + frontage)) / 2, 0.14, 1.12, gap - frontage)
  put('block', -10.825, y - 4.9, 0, 5.15, 9.8, frontage * 2)
  put('block', -10.82, y + 10.56, 0, 5.16, 12, frontage * 2)
  // Six walk-in bays share the lower slab. Keep the counter recessed behind
  // the colonnade, with a clear strip across all the shop entrances.
  put('shops', -13.08, y + 1.71, 0, 0.64, 3.42, frontage * 2 - 0.06)
  put('canopy', -10.12, y + 3.99, 0, 6.54, 1.14, frontage * 2)
  for (let k = -3; k <= 3; k++) {
    put('doorpost', -8.44, y + 1.71, k * 6, 0.32, 3.42, 0.34)
    if (Math.abs(k) === 3) put('shops', -10.68, y + 1.71, k * 5.96, 4.24, 3.42, 0.24)
    if (k < 3) put('counter', -11.87, y + 0.59, k * 6 + 3, 1.66, 1.18, 5.32)
  }
}

// The homes behind the market support Lantern Row. The recess leaves the
// existing west rail and its lamp columns outside the shop windows.
function atrium(c: Court, put: Put, y: number) {
  const base = c.market - 5.8
  const cap = y - 9.8
  put('arcade', -11.52, (base + cap) / 2, 0, 4.24, cap - base, 36)
  for (const level of terraceLevels(c)) {
    // The balcony has quarter-round returns. Bound them in short strips
    // so that flight can approach the outside corners.
    const { front, top, halfLength } = level
    const rear = courtKit.terraceRear
    const band = (end: number, length: number, edge: number) =>
      put('terrace', (edge + rear) / 2, top - 0.52, end, edge - rear, 1.04, length)
    const straight = halfLength - terraceRadius
    band(0, 2 * straight, front)
    for (const s of signs)
      for (let k = 0; k < 6; k++) {
        const f = (k + 0.5) / 6
        band(
          s * (straight + terraceRadius * f),
          terraceRadius / 6,
          front - terraceRadius * (1 - Math.sqrt(1 - f * f)),
        )
      }
  }
}

/** Radius in metres of the stone balcony returns around the west apartment stack. */
export const terraceRadius = 3.4

/** Planter top heights and local edges in metres. Only triple-deck courts have a west stack. */
export function terraceLevels(c: Court) {
  const y = c.middle
  if (!y) return []
  const levels = [
    { planted: false, top: c.market - 0.18, front: -7.9, halfLength: 19.8 },
    { planted: true, top: c.market + courtKit.marketTerraceRise, front: -4.38, halfLength: 20.8 },
    { planted: false, top: y - 0.84, front: -6.6, halfLength: 19.5 },
    { planted: true, top: y + 5.72, front: -6.05, halfLength: 20.2 },
    { planted: true, top: y + 13.5, front: -6.76, halfLength: 19.4 },
    { planted: true, top: y + 17.27, front: -5.94, halfLength: 20.4 },
  ]
  const count = Math.floor((y - c.market - 6) / 8.4)
  for (let i = 1; i < count; i++) {
    const varied = hash(c.seed, 474, i) % 3
    levels.push({
      planted: true,
      top: c.market + courtKit.marketTerraceRise + i * 8.4,
      front: -6.08 - varied * 0.78,
      halfLength: 19.2 + 0.65 * varied,
    })
  }
  return levels
}

/** One inhabited bridge per paired station. Dimensions in metres, relative to the upper landing. */
export const oculus = { radius: 6.84, halfWidth: 8.6, halfHeight: 9, depth: 10, centre: 15 }

/** Signed station end. The other end retains a low approach for aircraft. */
export function bridgeSide(c: Court) {
  return c.seed % 2 ? 1 : -1
}

/** Match the hollow bore with horizontal collision chords. */
function crownBridge(c: Court, put: Put, z: number) {
  const { radius, halfWidth, halfHeight, depth, centre } = oculus
  const y = c.upper + centre
  for (const sign of signs) {
    put(
      'oculus',
      0,
      y + (sign * (radius + halfHeight)) / 2,
      z,
      2 * halfWidth,
      halfHeight - radius,
      depth,
    )
  }
  const steps = 48
  for (let i = 0; i < steps; i++) {
    const a = Math.PI * (i / steps - 0.5),
      b = a + Math.PI / steps
    const lo = radius * Math.sin(a),
      hi = radius * Math.sin(b)
    const inner = radius * Math.cos((a + b) / 2)
    for (const side of signs)
      put(
        'oculus',
        (side * (halfWidth + inner)) / 2,
        y + (lo + hi) / 2,
        z,
        halfWidth - inner,
        hi - lo,
        depth,
      )
  }
  // Inverted setbacks above the lintel carry a narrower penthouse.
  const levels = 2 + (hash(c.seed, 74) % 4)
  for (let i = 0; i < levels; i++) {
    const width = i === levels - 1 ? 13 : 18 + i * 2
    put(
      'penthouse',
      0,
      y + halfHeight + (i + 0.5) * storey,
      z,
      width,
      storey,
      depth + Math.min(i, 2) * 0.74,
    )
  }
  c.top = Math.max(c.top, y + halfHeight + levels * storey)
}

/** Fan Vault II section. The outward face starts past the full sweep of both lifts. */
export const fanKit = {
  face: half + depth + 0.91,
  // Sagitta as a fraction of radius. Leave the lift sweep clear of the brasswork.
  returnRatio: 0.11,
  wing: 9.44,
  radius: 4.96,
  sideRadius: 4.32,
  spring: 12,
  pier: 13.46,
  room: 3.26,
}

/** Height and radius in metres at meridian fraction t (throat 0, eave 1). */
export function fanProfile(c: Court, central: boolean, t: number) {
  const radius = central ? fanKit.radius : fanKit.sideRadius
  // Allow for the entire descending approach, its 1.14 m slab, roof trim and sample spacing.
  const projection = fanExtent(c) - c.reach - half
  const headroom = Math.min(
    14.4,
    c.way.floor - c.market - (1.14 + 0.68 + projection * approachGrade),
  )
  const floors = central && headroom >= 11.9 ? 2 : 1
  const cap = c.market + headroom - (central ? 0 : 3.04)
  const base = c.market + (central ? 0.36 : -1.84)
  const eave = cap - floors * fanKit.room
  const a = (t * Math.PI) / 2
  return {
    base,
    cap,
    floors,
    eave,
    y: base + (eave - base) * Math.sin(a),
    r: 0.82 + (radius - 0.82) * (1 - Math.cos(a)) ** 0.81,
  }
}

/** Triple-deck courts leave a climb lane beside the north reading room.
 * Reduce both adjoining radii so the towers never overlap the offset centre. */
export function fanLayout(c: Court, end: number) {
  const open = !!c.middle && end < 0
  return [
    { x: -fanKit.wing, central: false, scale: open ? 0.68 : 1 },
    { x: open ? -2.96 : 0, central: true, scale: open ? 0.66 : 1 },
    { x: fanKit.wing, central: false, scale: 1 },
  ]
}

/** Outer edge of the projecting galleries, including their roof trim, in local metres. */
export function fanExtent(c: Court) {
  return c.reach + fanKit.face + fanKit.radius + 0.42
}

/** Return arch centre in local metres between a side lantern and its bearing. */
export function fanBrace(c: Court, direction: number, t: number) {
  const { wing, pier, spring } = fanKit
  const foot = direction > 0 ? spring : c.market - 6.1
  const reach = direction > 0 ? pier - wing : 3.74
  return {
    x: wing + direction * reach * Math.cos((t * Math.PI) / 2),
    y: foot + (c.market - foot - 2.25) * Math.sin((t * Math.PI) / 2),
  }
}

function fanContacts(c: Court, put: Put, s: number) {
  const { face, wing, spring, pier } = fanKit
  const z = c.reach + face
  const slab = (x: number, bottom: number, top: number, w: number, d: number, mid: number) =>
    put('fanVault', x, (bottom + top) / 2, s * mid, w, top - bottom, d)
  // Cantilever back to the station between the two lift shafts.
  slab(
    0,
    c.market - 3.68,
    c.market + 0.38,
    18.42,
    face - half + 2.21,
    c.reach + (face + half + 2.21) / 2,
  )
  for (const { x, central, scale } of fanLayout(c, s)) {
    for (let j = 0; j < 6; j++) {
      const low = fanProfile(c, central, j / 6),
        high = fanProfile(c, central, (j + 1) / 6)
      const r = fanProfile(c, central, (j + 0.5) / 6).r * scale
      const rear = r * fanKit.returnRatio
      slab(x, low.y, high.y, 2 * r, r + rear, z + (r - rear) / 2)
    }
    const { cap, eave, r: radius } = fanProfile(c, central, 1)
    const r = radius * scale
    for (let j = -4; j <= 4; j++) {
      const d = r * Math.sqrt(1 - ((2 * j) / 9) ** 2)
      const rear = (fanKit.returnRatio * d * d) / r
      slab(x + (2 * r * j) / 9, eave, cap, (2 * r) / 9, d + rear, z + (d - rear) / 2)
    }
  }
  for (const side of signs) {
    slab(side * pier, 5, spring, 1.32, 1.41, z)
    for (const direction of signs) {
      const n = direction > 0 ? 12 : 5
      for (let j = 0; j < n; j++) {
        const a = fanBrace(c, direction, j / n),
          b = fanBrace(c, direction, (j + 1) / n)
        slab(
          (side * (a.x + b.x)) / 2,
          a.y - 0.38,
          b.y + 0.38,
          Math.abs(a.x - b.x) + 0.84,
          1,
          z + 0.34,
        )
      }
    }
    slab(
      (side * (pier + wing)) / 2,
      c.market - 2.54,
      c.market - 0.14,
      pier - wing + 1.1,
      1.45,
      z + 0.3,
    )
    for (let j = 0; j < 16; j++) {
      const a = ((j + 0.5) * Math.PI) / 32
      slab(
        side * pier * Math.cos(a),
        spring + (c.market - 4.1 - spring) * Math.sin(a) - 0.94,
        spring + (c.market - 4.1 - spring) * Math.sin(a) + 0.94,
        1.82,
        1.46,
        z,
      )
    }
  }
}

function residential(c: Court, put: Put, s: number) {
  const v = s * c.reach
  const bridge = s === bridgeSide(c)
  if (bridge) crownBridge(c, put, v)
  for (const a of signs) {
    const u = a * 11.52,
      crown = bridge
        ? c.upper + oculus.centre + oculus.halfHeight
        : c.upper + storey * (2 + (hash(c.seed, s, a) % 5))
    let low = c.market - storey - 1.02
    // Piers are inset from the original doors at the street corners.
    put('pier', a * 13.87, (low + 5) / 2, v + s * 3.72, 1.08, low - 5, 1.38)
    for (const y of c.middle ? [c.market, c.middle, c.upper] : [c.market, c.upper]) {
      put('wing', u, (low + y - 1.02) / 2, v, 5.84, y - 1.02 - low, 11.98)
      for (const t of signs) put('post', a * 8.98, y + 2.8, v + t * 4.94, 0.56, 5.6, 0.56)
      low = y + 5.6
    }
    put('wing', u, (low + crown) / 2, v, 5.84, crown - low, 11.98)
  }
  // Bound each segment of the arch, including its crown and recessed liner.
  for (let i = 0; i < 32; i++) {
    const angle = ((i + 0.5) * Math.PI) / 32
    put(
      'arch',
      8.62 * Math.cos(angle),
      c.market + (7 + 8.62 * Math.sin(angle)) * c.way.archScale,
      v,
      1.52,
      1.53 * c.way.archScale,
      11.8,
    )
  }
  // Keep the entire walk open below the arch spring at both terminals.
  if (c.name === 'Crescent Junction') {
    for (const a of signs)
      for (const angle of crescentAngles)
        put(
          'crescent',
          a * 9.38,
          c.market + 19 + 15 * Math.cos(angle),
          v - s * 15 * Math.sin(angle),
          1.39,
          1.42,
          1.48,
        )
  }
  // Carry the station across the avenue in a shallow masonry vault.
  for (let k = -15; k < 16; k++) {
    const u = k * 0.6,
      lo = vaultHeight(c, u),
      hi = c.market - 1.02
    put('vault', u, (lo + hi) / 2, v, 0.61, hi - lo, 11.93)
  }
  for (const a of signs) {
    for (let i = 0; i < 8; i++) {
      const u = (i + 0.5) * 1.04
      const lo = c.market + (7 + Math.sqrt(8.62 ** 2 - u * u)) * c.way.archScale
      const hi = c.market + 16.58 * c.way.archScale
      put('spandrel', a * u, (lo + hi) / 2, v, 1.04, hi - lo, 11.54)
    }
  }
}

// Match the ribbon with short level collision strips. Keep the two open ends
// of each hall contiguous with the carriageway and guard the shoulders.
function elevated(c: Court, put: Put) {
  const w = c.way
  const { apron, portalHalfWidth, portalRise, slab } = wayKit
  const sections = Math.ceil(w.gap / 1.5)
  const size = (2 * w.gap) / sections
  for (let j = 0; j < sections; j++) {
    const z = (j + 0.5) * size - w.gap
    const x = axis(w, z),
      r = verge(w, z)
    put('way', x, w.floor - slab / 2, z, 2 * r, slab, size)
    for (const s of signs) put('kerb', x + s * (r - 0.08), w.floor + 0.46, z, 0.16, 0.92, size)
  }
  for (const s of signs) {
    const z = s * w.hall
    const bottom = c.market + 16.58 * c.way.archScale,
      top = w.floor - slab
    put('bearing', 0, (bottom + top) / 2, z, 16.9, top - bottom, 11.46)
    put(
      'galleryRail',
      frontage(w, s * w.extent) - wayKit.walk / 2,
      w.floor + 0.51,
      s * (w.extent - 0.06),
      wayKit.walk,
      1.02,
      0.09,
    )
    const { centre, run, base, deck, long } = gallerySpan(w)
    const { linkX, linkWidth, linkDepth, linkHeight } = wayKit
    for (const y of [base, deck])
      put('galleryLink', linkX, y, s * centre, linkWidth, linkDepth, run + 0.16)
    if (long) {
      const top = deck - linkDepth / 2
      const ceiling = w.floor + linkHeight + wayKit.linkCap
      for (const end of [-1, 1]) {
        put(
          'galleryLink',
          linkX,
          (base + ceiling) / 2,
          s * (centre + end * (run / 2 - wayKit.jambInset)),
          linkWidth + 0.31,
          ceiling - base,
          wayKit.jambDepth,
        )
      }
      put(
        'galleryLink',
        linkX,
        (ceiling + deck + linkDepth / 2) / 2,
        s * centre,
        linkWidth,
        ceiling - deck - linkDepth / 2,
        run + 0.16,
      )
      // Short contact strips leave the space under the arch open to flight.
      const segments = Math.ceil(run / 0.65)
      for (let j = 0; j < segments; j++) {
        const u = (2 * j + 1) / segments - 1
        const bottom = archSpring(w, u)
        put(
          'galleryLink',
          linkX,
          (top + bottom) / 2,
          s * (centre + (u * run) / 2),
          linkWidth,
          top - bottom,
          run / segments,
        )
      }
    }
    put('garage', 0, w.floor - slab / 2, z, 2 * apron, slab, 2 * half)
    for (const a of signs)
      put(
        'garage',
        (a * (apron + portalHalfWidth)) / 2,
        w.floor + portalRise / 2,
        z,
        portalHalfWidth - apron,
        portalRise,
        2 * half - 0.06,
      )
    // Close only the shoulders of the outer mouth, leaving both through lanes open.
    for (const a of signs)
      put(
        'garage',
        (a * (apron + wayKit.edge)) / 2,
        w.floor + portalRise / 2,
        z + s * 5.82,
        apron - wayKit.edge,
        portalRise,
        0.35,
      )
    const crown = Math.min(
      (c.middle ?? c.upper) - 1.48,
      w.floor + 7.86 + (hash(c.seed, 211, s) % 3) * 3.18,
    )
    put(
      'headhouse',
      0,
      (crown + w.floor + portalRise) / 2,
      z,
      17.1,
      crown - w.floor - portalRise,
      11.86,
    )
  }
  const bays = Math.ceil(w.extent / 0.55)
  for (let j = 0; j < bays; j++) {
    const dz = (2 * w.extent) / bays,
      z = (j + 0.5) * dz - w.extent
    const front = frontage(w, z)
    const back = galleryBack(w, z)
    put('promenade', front - wayKit.walk / 2, w.floor - 0.36, z, wayKit.walk, 0.72, dz)
    put('galleryRail', front - wayKit.walk + 0.07, w.floor + 0.51, z, 0.13, 1.02, dz)
    put('gallery', (front + back) / 2, (w.high + w.low) / 2, z, back - front, w.high - w.low, dz)
  }
}

/** Whole six-metre modules only. Reserve both station arches and their landings. */
export function teaBays(c: Court) {
  if (c.name !== 'Crescent Junction') return 0
  return Math.max(0, Math.min(cfg.tea_bays, Math.floor((2 * (c.reach - 18)) / courtKit.teaBay)))
}

function teaArcade(c: Court, put: Put) {
  const count = teaBays(c)
  if (!count) return 0
  const { teaBay, teaPost, terraceRear } = courtKit
  const end = (count * teaBay) / 2,
    y = c.market
  const edge = -walk - lane / 2
  put('deck', (edge + terraceRear) / 2, y - 0.37, 0, edge - terraceRear, 0.74, 2 * end)
  for (const s of signs)
    put(
      'rail',
      (edge + terraceRear) / 2,
      y + 0.56,
      s * (end - 0.07),
      edge - terraceRear,
      1.12,
      0.14,
    )
  put('teaHouse', terraceRear + 0.32, y + 4.5, 0, 0.64, 9, 2 * end)
  put('teaRoom', -12, y + 7, 0, 1.8, 3.8, 2 * end)
  put('teaRoof', teaPost, y + 4.94, 0, 8.7, 0.28, 2 * end)
  for (let i = 0; i < count; i++) {
    const z = (i + 0.5) * teaBay - end
    for (const s of signs)
      put('teaPot', teaPotX, y + 0.25, z + s * courtKit.teaPotOffset, 0.62, 0.5, 0.62)
    put('teaBar', -12, y + 0.56, z, 1.8, 1.12, teaBay - 0.08)
    put('teaPost', teaPost, y + 2.4, z, 0.51, 4.8, 0.51)
  }
  return end
}

/** Upper garden barrel section and tea tables in court-local metres. */
export const winterGarden = {
  x: -3,
  radius: 6,
  spring: 4.6,
  rise: 3.4,
  half: 7.6,
  frames: 4,
  tableX: -8.05,
}

function conservatory(c: Court, put: Put) {
  const { x, radius, spring, rise, half, frames, tableX } = winterGarden
  const steps = 32
  for (let i = 0; i < steps; i++) {
    const a = (i * Math.PI) / steps,
      b = ((i + 1) * Math.PI) / steps
    const left = radius * Math.cos(b),
      right = radius * Math.cos(a)
    const lo = rise * Math.min(Math.sin(a), Math.sin(b)),
      hi = rise * Math.max(Math.sin(a), Math.sin(b))
    put(
      'winterRoof',
      x + (left + right) / 2,
      c.upper + spring + (hi + lo) / 2,
      0,
      right - left,
      hi - lo + 0.13,
      2 * half,
    )
  }
  for (const s of signs) {
    for (let j = 0; j <= frames; j++)
      put(
        'winterPost',
        x + s * radius,
        c.upper + spring / 2,
        half * ((2 * j) / frames - 1),
        0.23,
        spring,
        0.23,
      )
    put('winterPost', x - radius, c.upper + 1.05, s * 4.8, 0.18, 2.1, 1.92)
    put('teaTable', tableX, c.upper + 0.39, s * 4.8, 1, 0.78, 1)
  }
}

function walks(c: Court, put: Put) {
  conservatory(c, put)
  const teaEnd = teaArcade(c, put)
  const gap = c.reach - half
  for (const s of signs) {
    const y = s < 0 ? c.market : c.upper
    put('deck', s * walk, y - 0.37, 0, lane, 0.74, 2 * gap)
    for (const a of signs) {
      const u = s * walk + a * (lane / 2 - 0.08)
      if (s === -1 && a === -1 && teaEnd) {
        for (const b of signs)
          put('rail', u, y + 0.56, (b * (gap + teaEnd)) / 2, 0.14, 1.12, gap - teaEnd)
      } else if (s === 1 && a === -1) {
        for (const b of signs) put('rail', u, y + 0.56, (b * (gap + 8)) / 2, 0.14, 1.12, gap - 8)
      } else put('rail', u, y + 0.56, 0, 0.14, 1.12, 2 * gap)
    }
  }
  // A continuous eastern lane bypasses the common, with a clear route around the trees.
  const east = walk - lane / 2
  put('deck', (east - 10) / 2, c.upper - 0.37, 0, east + 10, 0.74, 16)
  for (const s of signs)
    put('rail', (east - 10) / 2, c.upper + 0.56, s * 7.92, east + 10, 1.12, 0.14)
  put('rail', -9.92, c.upper + 0.56, 0, 0.14, 1.12, 16)
  put('garden', -3, c.upper + 0.32, 0, 8.6, 0.64, 3.8)
  for (const s of signs) put('bench', -3, c.upper + 0.28, s * 2.7, 4.2, 0.56, 0.75)
}

function services(c: Court, put: Put) {
  const { x, z, market, upper, lines, reach, middle } = c
  const gap = reach - half,
    short = c.name === 'Crescent Junction'
  const length = short ? service.car_length_m : expressLength
  const leg = service.ride_s + service.dwell_s
  lines.push({
    kind: short ? 'Comet' : 'Night tram',
    length,
    x,
    y: market,
    z: z + gap - length / 2,
    rise: 0,
    run: length - 2 * gap,
    phase: 2 * leg - 1.5 * service.dwell_s,
    from: 'South arcade',
    to: 'North arcade',
  })
  const line = lines[0]
  const steps = Math.ceil(-line.run / 1.5)
  for (let i = 0; i < steps; i++) {
    const t = (i + 0.5) / steps
    put(
      'beam',
      carX(line, t) - x,
      carY(line, t) + 4.92,
      line.z - z + t * line.run,
      1.3,
      0.74,
      -line.run / steps,
    )
  }
  for (const side of signs)
    put('beam', 0, market + 4.92, side * (gap - length / 4), 1.3, 0.74, length / 2)

  for (const s of signs) {
    const stop = z + s * (reach + half + depth / 2)
    const station = s > 0 ? 'South arcade' : 'North arcade'
    const phase = s < 0 ? 0 : leg
    lines.push(
      {
        kind: 'Street lift',
        length: depth,
        width,
        x: x - lift,
        y: sidewalkTop,
        z: stop,
        run: 0,
        rise: market - sidewalkTop,
        phase,
        from: 'Boulevard',
        to: station,
      },
      {
        kind: 'Sky lift',
        length: depth,
        width,
        x: x + lift,
        y: market,
        z: stop,
        run: 0,
        rise: upper - market,
        phase: service.ride_s + phase,
        from: station,
        to: 'High gardens',
      },
    )
  }
  if (middle) {
    lines.push({
      kind: 'Incline',
      length: depth,
      width,
      x: x + walk,
      y: market,
      z: z - gap + depth / 2,
      run: 2 * gap - depth,
      rise: middle - market,
      phase: leg - service.dwell_s * 1.5,
      from: 'North arcade',
      to: 'Lantern Row',
    })
    for (const s of signs)
      lines.push({
        kind: 'Local lift',
        length: depth,
        width,
        x: x - lift,
        y: middle,
        z: z + s * (reach + half + depth / 2),
        run: 0,
        rise: upper - middle,
        phase: s > 0 ? service.ride_s : service.ride_s + leg,
        from: 'Lantern Row',
        to: 'High gardens',
      })
  }
  for (const line of lines) {
    if (line.run) continue
    for (const sign of signs)
      put(
        'guide',
        line.x - x + sign * (width / 2 + 0.24),
        line.y + (line.rise + 5.2) / 2,
        line.z - z,
        0.32,
        line.rise + 5.2,
        0.82,
      )
  }
}

function design(
  x: number,
  north: number,
  south: number,
  seed: number,
  anchors: string[],
  height: number,
): Court {
  const z = (north + south) / 2,
    reach = (south - north) / 2 - half - depth / 2
  const market = cfg.market_floor * storey
  const type = height >= 95 || hash(seed, 413) % 4 === 0 ? 0 : 1 + (hash(seed, 413) % 2)
  const upper =
    cfg.upper_floors[
      type === 0 ? cfg.upper_floors.length - 1 : hash(seed, 512) % cfg.upper_floors.length
    ] * storey
  const middle =
    type === 0 && upper - market >= 60
      ? storey * Math.round((market + upper) / (2 * storey))
      : undefined
  const name = ['Sky Court', 'Crescent Junction', 'The Underpass'][type]
  const c: Court = {
    x,
    z,
    reach,
    seed,
    name,
    lines: [],
    way: planWay(x, z, seed, market, upper, reach, half, !!middle, type === 1),
    market,
    middle,
    upper,
    top: upper + 6 * storey,
    contacts: [],
    anchors,
  }
  const put: Put = (role, u, y, v, w, h, d) => {
    c.contacts.push({
      ...boxContact(
        x + u,
        y,
        z + v,
        w,
        h,
        d,
        role === 'deck' || role === 'way' || (role === 'garage' && y < c.way.floor),
      ),
      role,
    })
  }
  for (const s of signs) {
    station(c, put, s, market)
    if (middle) station(c, put, s, middle)
    station(c, put, s, upper)
    residential(c, put, s)
    fanContacts(c, put, s)
  }
  elevated(c, put)
  walks(c, put)
  if (middle) highStreet(c, put, middle)
  services(c, put)
  return c
}
type Cell = ReturnType<typeof planBuildings>
// The two adjacent lots may belong to different chunks. Evaluate them by address,
// independent of which came into the streaming window first.
function terminal(x: number, centre: number, side: number, cells: Cell[]) {
  const faces: Block[][] = [[], []]
  const hazards: Contact[] = []
  for (const cell of cells) {
    for (const b of cell.blocks) {
      const { min, max } = b.box
      if (min.y !== 0) continue
      const face = roads.major_width / 2 + roads.sidewalk_width
      if (Math.abs(max.x - x + face) < 0.01) faces[0].push(b)
      if (Math.abs(min.x - x - face) < 0.01) faces[1].push(b)
    }
    hazards.push(...fixtures(cell))
    for (const lot of cell.plots) {
      const bay = shelterAt(...lot, cell.chunkSeed)
      if (bay) hazards.push(boxContact(bay.x, 2, bay.z, 2.2, 4, 5.6))
    }
  }
  let best: { stop: number; ids: string[]; height: number; score: number } | undefined
  for (const left of faces[0])
    for (const right of faces[1]) {
      const lo = Math.max(left.box.min.z, right.box.min.z),
        hi = Math.min(left.box.max.z, right.box.max.z)
      if (hi - lo < 9) continue
      const height = Math.max(left.box.max.y, right.box.max.y)
      // Preserve the corner shop bay and sight line across the pavement.
      const setback = Math.min(9, Math.floor(hi - lo - 6))
      for (let t = setback; t <= hi - lo - 6; t++) {
        const stop = side < 0 ? lo + t : hi - t
        const near = side * (stop - centre)
        if (near < span * 0.2 || near > span / 2 - 18) continue
        const shaft = boxContact(x - lift, 6, stop, width + 0.9, 12, depth + 4).box
        if (hazards.some((h) => shaft.intersectsBox(h.box))) continue
        const score = near + Math.min(12, hi - lo - t) + Math.min(15, height / 10)
        if (!best || best.score < score) best = { stop, height, score, ids: [left.id, right.id] }
      }
    }
  return best
}

function plan(i: number, j: number) {
  const x = (i || 0) * 2 * span,
    centre = (j + 0.5) * span
  const extent = span / 2 - 14
  if (touchesChannel(x - 15, centre - extent, x + 15, centre + extent)) return
  const cells: Cell[] = []
  const pad = ownerPadding()
  for (
    let a = Math.floor((x - 15 - pad) / chunkSize);
    a <= Math.floor((x + 15 + pad) / chunkSize);
    a++
  )
    for (
      let b = Math.floor((centre - extent - pad) / chunkSize);
      b <= Math.floor((centre + extent + pad) / chunkSize);
      b++
    ) {
      // Site the court before reserving its gallery in the final upper floors.
      const cell = planBuildings(a, b, true)
      if (Number.isFinite(ceiling(cell.corridor, x - 15, centre - extent, x + 15, centre + extent)))
        return
      cells.push(cell)
    }
  const n = terminal(x, centre, -1, cells),
    s = terminal(x, centre, 1, cells)
  if (!n || !s || s.stop - n.stop - 4 * half - depth - expressLength < cfg.minimum_run_m) return
  return design(
    x,
    n.stop,
    s.stop,
    hash(worldgen.seed, i, j, 7921),
    n.ids.concat(s.ids),
    Math.max(n.height, s.height),
  )
}
const cache = new Map<string, Court | undefined>()
/** District at a signed boulevard column and road span, or an unsuitable site. */
export function courtAt(i: number, j: number) {
  const key = worldgen.seed + '/' + i + '/' + j
  if (!cache.has(key)) {
    if (cache.size >= 192) cache.delete(cache.keys().next().value!)
    cache.set(key, plan(i, j))
  }
  return cache.get(key)
}
/** Find all districts touching a streaming square, including both terminal shafts. */
export function courtsNear(x: number, z: number, range: number) {
  const out: Court[] = []
  if (!cfg.enabled) return out
  for (
    let i = Math.ceil((x - range - 15) / (2 * span));
    i <= Math.floor((x + range + 15) / (2 * span));
    i++
  )
    for (let j = Math.floor((z - range) / span); j <= Math.floor((z + range) / span); j++) {
      const p = courtAt(i, j)
      if (p && Math.abs(z - p.z) <= range + fanExtent(p)) out.push(p)
    }
  return out
}
/** Step-free S30 entrance on the pavement, clear of the moving floor. */
export function nearestCourt(position: Vector3) {
  let best: { name: string; p: Vector3 } | undefined,
    distance = Infinity
  // The first square covering the best horizontal distance proves optimality.
  for (const range of [span, span * 3, span * 6]) {
    for (const c of courtsNear(position.x, position.z, range))
      for (const line of c.lines) {
        if (line.kind !== 'Street lift') continue
        const p = new Vector3(line.x, 0, line.z + Math.sign(line.z - c.z) * (depth / 2 + 1.5))
        const d = p.distanceToSquared(position)
        if (d < distance) {
          best = { p, name: c.name }
          distance = d
        }
      }
    if (distance <= range * range + position.y * position.y) break
  }
  return best
}

/** Reachable bench anchor in metres, facing the street or the view away from the raised bed. */
export function courtSeat(courts: readonly Court[], p: Vector3) {
  for (const c of courts) {
    if (Math.abs(p.x - c.x) > courtKit.edge || Math.abs(p.z - c.z) > c.reach + half) continue
    for (const {
      role,
      box: { min, max },
    } of c.contacts) {
      if (role !== 'bench' || Math.abs(p.y - min.y) > 0.1) continue
      const z = (min.z + max.z) / 2
      const x = Math.max(min.x + 0.36, Math.min(max.x - 0.36, p.x))
      if (Math.hypot(p.x - x, p.z - z) > gameplay.on_foot.seat_reach_m) continue
      const outward = Math.abs(z - c.z) < half
      return { seat: new Vector3(x, min.y, z), side: 1, yaw: z > c.z === outward ? Math.PI : 0 }
    }
  }
}

/** Rain occluder in world metres. Moving roofs take precedence over the public decks. */
export function courtCover(
  courts: readonly Court[],
  p: Vector3,
  time: number,
  links: readonly { lines: PortLine[] }[] = [],
) {
  for (const link of links) {
    const l = link.lines[0]
    if (Math.abs(p.x - l.x) > courtKit.lane / 2) continue
    const t = carProgress(time + l.phase, l.ride),
      z = l.z + t * l.run,
      y = l.y + t * l.rise
    if (Math.abs(p.z - z) < l.length / 2 && p.y > y && p.y < y + cabin.ceiling)
      return [l.x, z, courtKit.lane / 2, l.length / 2, y + cabin.roof]
  }
  for (const c of courts) {
    if (Math.abs(p.x - c.x) > 15 || Math.abs(p.z - c.z) > fanExtent(c)) continue
    for (const l of c.lines) {
      const w = (l.width ?? service.car_width_m) / 2

      const t = carProgress(time + l.phase),
        z = l.z + t * l.run,
        y = carY(l, t)
      const x = floorX(l, t, p.z - z)
      if (Math.abs(p.x - x) > w) continue
      if (Math.abs(p.z - z) < l.length / 2 && p.y > y && p.y < y + cabin.ceiling)
        return [x, z, w, l.length / 2, y + cabin.roof]
    }
    let nearest: CourtPart | undefined
    for (const part of c.contacts) {
      if (
        part.role !== 'platformRoof' &&
        part.role !== 'winterRoof' &&
        part.role !== 'teaRoof' &&
        part.role !== 'fanVault' &&
        part.role !== 'vault' &&
        part.role !== 'penthouse' &&
        part.role !== 'oculus' &&
        part.role !== 'wing' &&
        part.role !== 'way' &&
        part.role !== 'bearing' &&
        part.role !== 'galleryLink' &&
        part.role !== 'garage' &&
        part.role !== 'headhouse' &&
        part.role !== 'gallery' &&
        part.role !== 'promenade' &&
        part.role !== 'arcade' &&
        part.role !== 'terrace' &&
        part.role !== 'deck' &&
        part.role !== 'awning' &&
        part.role !== 'block' &&
        part.role !== 'arch' &&
        part.role !== 'canopy'
      )
        continue
      const { min, max } = part.box
      if (p.y >= min.y || p.x < min.x || p.x > max.x || p.z < min.z || p.z > max.z) continue
      if (!nearest || min.y < nearest.box.min.y) nearest = part
    }
    if (nearest) {
      const { min, max } = nearest.box
      return [
        (min.x + max.x) / 2,
        (min.z + max.z) / 2,
        (max.x - min.x) / 2,
        (max.z - min.z) / 2,
        min.y,
      ]
    }
  }
}
