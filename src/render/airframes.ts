import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { landform } from '../core/terrain.ts'
import { pairAt, crossingHalf } from '../core/waterways.ts'
import type { Flight as Craft } from '../core/traffic.ts'
import { lineAt } from './districts.ts'
import { core, roadTraffic, scenery, skycraft, worldgen } from '../core/config.ts'
import type { Profile } from '../core/destinations.ts'

export const models = ['Crown', 'Lantern', 'Comet', 'Northline', 'Needle'] as const
export type Model = (typeof models)[number]
// All lengths are in metres. Local forward points down -Z.
// The lamps use the same end planes as the meshes and their glow sprites.
export const ends: Record<Model, [number, number]> = {
  Crown: [-2.37, 2.34],
  Lantern: [-2.22, 2.22],
  Comet: [-2.57, 2.36],
  Northline: [-2.92, 2.78],
  Needle: [-4.45, 2.66],
}
export function identity(profile: Profile, id: number) {
  const model = profile === 'express' ? 4 : profile === 'commuter' ? 3 : id % 3
  const palette = scenery.fleet.paint
  const paint = (id + Math.floor(id / 3) * 2) % palette.length
  return { model, paint, number: 100 + ((id * 37 + 41) % 900) }
}

// Lower the chassis as the short suspension struts extend. The physical
// waypoint stays fixed and every scale lands flush on its own surface.
export const foldedDepth = 0.84 + 0.114 / 2
// The light pass and vehicle batch share this offset. Ease the lowest
// traffic up before the treeline or a raised deck, keeping stops at grade.
function clearance(c: Craft) {
  if (c.profile !== 'drifter') return 0
  const { x, y, z } = c.p
  // Height-only suspension samples have no surrounding terrain.
  if (!Number.isFinite(x) || !Number.isFinite(z)) return 0
  const id = pairAt(z)
  const spacing = worldgen.roads.major_spacing
  const n = Math.floor(x / spacing)
  const { hill } = landform(id, n)
  const distance = Math.max(hill.min.x - x, x - hill.max.x, hill.min.z - z, z - hill.max.z)
  const margin = worldgen.waterways.island_clearance
  const treeTop = hill.max.y + core.graphics.waterways.island_tree_height[1]
  const grove = hill.isEmpty()
    ? 0
    : Math.max(0, treeTop + skycraft.drifter.altitude_min - y) *
      (1 - T.MathUtils.smoothstep(distance, 0, margin))
  const i = Math.round(x / spacing)
  const deck = landform(id, i).deck
  const span = deck
    ? deck.height(z) *
      (1 - T.MathUtils.smoothstep(Math.abs(x - i * spacing), crossingHalf, crossingHalf + margin))
    : 0
  // Lift low taxis into a separate band over cross-town shuttles and
  // over the train roofs. Settle only on the open road median.
  const bay = worldgen.roads.major_width / 2 - roadTraffic.parking_clearance
  const boulevardDistance = Math.abs(z - Math.round(z / spacing) * spacing - bay)
  const buffer = skycraft.render.wash_radius
  const shuttle =
    Math.max(0, roadTraffic.shuttle_height + 2 * buffer - y) *
    (1 - T.MathUtils.smoothstep(boulevardDistance, buffer, bay))
  const rail =
    Math.max(0, scenery.blocks.rail_height + skycraft.drifter.altitude_min - y) *
    (1 - T.MathUtils.smoothstep(Math.abs(x - lineAt(x)), buffer, buffer + margin))
  return Math.max(span, grove, shuttle, rail)
}
export function landing(c: Craft) {
  const { render, landing } = skycraft
  const height = ['rest', 'land', 'rise'].includes(c.phase)
    ? c.p.y - c.landingHeight - landing.settle_altitude
    : Infinity
  const idle = 1 - T.MathUtils.smoothstep(height, 0, render.idle_height)
  const open = 1 - T.MathUtils.smoothstep(height, 0, render.gear_height)
  const road = c.profile === 'drifter' || c.shuttle ? worldgen.roads.road_height : 0
  const stroke = render.gear_stroke
  return {
    idle,
    travel: stroke * open,
    drop:
      (landing.settle_altitude - road - c.scale * (foldedDepth + stroke)) * open -
      clearance(c) * (1 - open),
  }
}

// Each horizontal section specifies height, half-width, nose, tail and
// corner cut. Joining sections allows separate rakes on each windshield.
type Section = [number, number, number, number, number]
const hull = 0,
  carbon = 1,
  glass = 2,
  alloy = 3,
  trim = 4,
  head = 5,
  tail = 6,
  drive = 7,
  beacon = 8,
  taxi = 9,
  fare = 10,
  route = 11,
  leg = 12,
  shoe = 13,
  stripe = 14,
  plate = 15,
  copper = 16
class Shell {
  parts: T.BufferGeometry[] = []
  add(g: T.BufferGeometry, tag: number, x = 0, y = 0, z = 0) {
    const n = g.attributes.position.count
    g.setAttribute('surface', new T.BufferAttribute(new Float32Array(n).fill(tag), 1))
    if (!g.attributes.uv) g.setAttribute('uv', new T.BufferAttribute(new Float32Array(2 * n), 2))
    this.parts.push(g.translate(x, y, z))
  }
  box(x: number, y: number, z: number, w: number, h: number, d: number, tag = carbon) {
    this.add(new T.BoxGeometry(w, h, d), tag, x, y, z)
  }
  band(tag: number, ...rings: Section[]) {
    // Quarter-circle corners with shared vertices give continuous highlights.
    // Duplicate only the end caps so glass never inherits the roof normal.
    const steps = 5,
      count = 4 * (steps + 1)
    const points: number[] = [],
      idx: number[] = []
    for (const [y, w, f, b, r] of rings) {
      for (let corner = 0; corner < 4; corner++) {
        const cx = (corner < 2 ? 1 : -1) * (w - r)
        const cz = corner === 0 || corner === 3 ? f + r : b - r
        for (let i = 0; i <= steps; i++) {
          const a = ((corner - 1 + i / steps) * Math.PI) / 2
          points.push(cx + r * Math.cos(a), y, cz + r * Math.sin(a))
        }
      }
    }
    for (let row = 1; row < rings.length; row++)
      for (let j = 0; j < count; j++) {
        const k = (row - 1) * count + j,
          next = (row - 1) * count + ((j + 1) % count)
        idx.push(k, k + count, next + count, k, next + count, next)
      }
    for (const end of [0, rings.length - 1]) {
      const n = points.length / 3
      points.push(...points.slice(3 * count * end, 3 * count * (end + 1)))
      for (let i = 1; i < count - 1; i++) idx.push(n, n + (end ? i + 1 : i), n + (end ? i : i + 1))
    }
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(points, 3))
    g.setIndex(idx)
    g.computeVertexNormals()
    this.add(g, tag)
  }
  rod(x: number, y: number, z: number, X: number, Y: number, Z: number, r: number, tag: number) {
    const d = new T.Vector3(X - x, Y - y, Z - z)
    const g = new T.CylinderGeometry(r, r, d.length(), 6)
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize()))
    this.add(g, tag, (x + X) / 2, (y + Y) / 2, (z + Z) / 2)
  }
  disk(x: number, y: number, z: number, r: number, h: number, tag: number, top = r) {
    this.add(new T.CylinderGeometry(top, r, h, 20), tag, x, y, z)
  }
  // The four shrouded lift units share a stepped lip and recessed nozzle.
  lift(x: number, z: number, r: number) {
    this.disk(x, -0.35, z, r * 0.76, 0.19, carbon, r)
    this.disk(x, -0.238, z, r, 0.037, trim)
    this.disk(x, -0.174, z, r, 0.092, hull, r * 1.01)
    this.disk(x, -0.104, z, r * 1.01, 0.048, copper, r * 0.92)
    this.disk(x, -0.065, z, r * 0.84, 0.038, alloy)
    this.disk(x, -0.041, z, r * 0.68, 0.018, carbon)
    this.disk(x, -0.455, z, r * 0.71, 0.027, drive)
    this.disk(x, -0.477, z, r * 0.52, 0.028, carbon)
    this.disk(x, -0.497, z, r * 0.29, 0.023, drive)
    for (let k = -2; k <= 2; k++)
      this.box(x + k * r * 0.22, -0.028, z, 0.028, 0.012, r * (1.03 - 0.055 * k * k), alloy)
  }
  feet(x: number, z: number) {
    this.box(x, -0.53, z, 0.29, 0.135, 0.65, carbon)
    for (const d of [-1, 1]) this.box(x, -0.69, z + d * 0.135, 0.132, 0.25, 0.095, leg)
    this.box(x, -0.63, z, 0.224, 0.176, 0.47, carbon)
    this.box(x, -0.84, z, 0.24, 0.114, 0.55, shoe)
  }
  exhaust(x: number, y: number, z: number, r: number) {
    for (const [offset, size, tag] of [
      [-0.23, 1.17, carbon],
      [-0.105, 1.08, copper],
      [-0.04, 1, drive],
      [0, 0.73, carbon],
      [0.018, 0.47, drive],
    ]) {
      this.add(
        new T.CylinderGeometry(r * size, r * size, offset === -0.23 ? 0.32 : 0.05, 14).rotateX(
          Math.PI / 2,
        ),
        tag,
        x,
        y,
        z + offset,
      )
    }
  }
  finish() {
    return mergeGeometries(this.parts)
  }
}

export function passengerWidth(name: Model) {
  return name === 'Northline' ? 1.13 : name === 'Lantern' ? 1.02 : name === 'Comet' ? 1.01 : 0.97
}
export function liftStations(name: Model) {
  const [f, b] = ends[name]
  return [f + 0.73, b - 0.72]
}
function passenger(m: Shell, name: Model) {
  const van = name === 'Lantern',
    coach = name === 'Northline',
    sport = name === 'Comet'
  const [f, b] = ends[name]
  const w = passengerWidth(name)
  const roof = coach ? 1.13 : van ? 1.04 : sport ? 0.63 : 0.82
  const belt = sport ? 0.105 : 0.18
  const sill = van || coach ? f + 0.15 : sport ? -1.58 : -1.31
  const back = coach || van ? b - 0.18 : sport ? 1.99 : 1.52
  const rake = van ? 0.48 : coach ? 0.59 : sport ? 1.06 : 0.66
  const rearSlope = van || coach ? 0.24 : sport ? 0.98 : 0.49
  const rw = w - (van || coach ? 0.15 : 0.235)
  m.band(
    carbon,
    [-0.54, w - 0.28, f + 0.36, b - 0.24, 0.31],
    [-0.32, w - 0.02, f + 0.04, b - 0.05, 0.23],
    [-0.19, w, f, b, 0.2],
  )
  m.band(
    hull,
    [-0.25, w - 0.048, f + 0.035, b - 0.035, 0.32],
    [-0.16, w, f, b, 0.32],
    [belt - 0.095, w, f + 0.02, b - 0.03, 0.33],
    [belt - 0.035, w - 0.022, f + 0.064, b - 0.07, 0.35],
    [belt, w - 0.07, f + 0.14, b - 0.14, 0.36],
  )
  m.band(
    glass,
    [belt - 0.015, w - 0.083, sill, back, 0.175],
    [
      belt + (roof - belt) * 0.55,
      (w - 0.083 + rw) * 0.5 + 0.027,
      sill + rake * 0.47,
      back - rearSlope * 0.47,
      0.237,
    ],
    [roof, rw, sill + rake, back - rearSlope, 0.19],
  )
  m.band(
    sport ? carbon : hull,
    [roof - 0.014, rw + 0.043, sill + rake - 0.053, back - rearSlope + 0.05, 0.15],
    [roof + 0.036, rw + 0.01, sill + rake - 0.014, back - rearSlope + 0.01, 0.21],
    [roof + 0.074, rw - 0.061, sill + rake + 0.048, back - rearSlope - 0.05, 0.24],
    [roof + 0.102, rw - 0.25, sill + rake + 0.19, back - rearSlope - 0.17, 0.22],
  )
  const radius = coach ? 0.51 : van ? 0.435 : sport ? 0.4 : 0.43
  for (const s of [-1, 1]) {
    const x = s * w
    m.box(x - s * 0.14, -0.421, 0, 0.24, 0.241, b - f - 1.38, hull)
    m.box(x - s * 0.154, -0.56, 0, 0.265, 0.078, b - f - 1.49, carbon)
    for (const dz of [-0.72, 0.21, 0.97])
      m.box(x - s * 0.013, -0.425, dz, 0.018, 0.198, 0.021, carbon)
    m.box(x, -0.275, 0, 0.125, 0.12, b - f - 0.84, carbon)
    m.box(x + s * 0.067, -0.276, 0, 0.019, 0.036, b - f - 1.01, trim)
    m.box(x, -0.071, 0, 0.04, 0.123, b - f - 0.52, sport ? carbon : stripe)
    m.box(x, 0.021, 0.05, 0.038, 0.024, b - f - 0.68, alloy)
    for (const z of liftStations(name)) {
      m.lift(x + s * 0.056, z, radius)
      m.feet(s * w * 0.68, z)
    }
    // Windscreen seals and the central door posts follow the glass.
    for (const [z, Z] of [
      [sill + 0.174, sill + rake + 0.14],
      [back - 0.174, back - rearSlope - 0.14],
      [0.19, sport ? 0.45 : 0.19],
    ]) {
      m.rod(x - s * 0.082, belt, z, s * rw, roof, Z, 0.046, carbon)
    }
    if (coach || van)
      for (const z of [-0.81, 1.16]) m.rod(x - s * 0.082, belt, z, s * rw, roof, z, 0.04, alloy)
    if (coach)
      for (const z of [-1.62, 1.88]) m.rod(x - s * 0.082, belt, z, s * rw, roof, z, 0.04, carbon)
    for (const z of sport ? [0.4] : [0.07, 1.02])
      m.box(x + s * 0.029, belt - 0.115, z, 0.039, 0.047, 0.202, alloy)
    m.box(x + s * 0.022, -0.056, 0.21, 0.023, 0.33, 0.018, carbon)
    m.box(x + s * 0.033, -0.094, -0.46, 0.026, 0.253, 0.77, coach ? route : fare)
    m.rod(
      x - s * 0.13,
      belt + 0.07,
      sill + 0.37,
      x + s * 0.2,
      belt + 0.17,
      sill + 0.29,
      0.029,
      alloy,
    )
    m.box(x + s * 0.21, belt + 0.18, sill + 0.29, 0.157, 0.115, 0.237, carbon)
    m.box(x + s * 0.21, belt + 0.18, sill + 0.168, 0.126, 0.038, 0.018, beacon)
    m.box(s * 0.56, -0.073, f - 0.008, 0.448, 0.178, 0.067, carbon)
    if (van) {
      for (const dx of [-0.094, 0.094])
        m.add(
          new T.CylinderGeometry(0.078, 0.078, 0.066, 12).rotateX(Math.PI / 2),
          head,
          s * 0.56 + dx,
          -0.066,
          f - 0.046,
        )
    } else {
      for (const dy of sport ? [0] : [-0.041, 0.041])
        m.box(s * 0.56, dy - 0.073, f - 0.052, 0.391, 0.038, 0.026, head)
    }
    m.box(s * 0.61, -0.087, b, 0.494, 0.16, 0.066, carbon)
    for (let j = 0; j < 3; j++)
      m.box(s * (0.47 + j * 0.146), -0.078, b + 0.041, 0.113, 0.087, 0.019, tail)
    m.exhaust(s * 0.55, -0.332, b + 0.035, sport ? 0.174 : 0.129)
    m.box(s * 0.26, -0.543, 0, 0.082, 0.044, 2.71, trim)
    if (sport) {
      m.box(s * 0.7, 0.262, 1.96, 0.074, 0.38, 0.14, alloy)
      m.box(s * 0.82, 0.446, 2, 0.65, 0.07, 0.34, carbon)
    }
    if (van || coach) m.box(s * (rw - 0.08), roof + 0.115, 0.19, 0.055, 0.085, 2.97, alloy)
  }
  m.box(0, -0.079, f - 0.017, 0.623, 0.18, 0.051, carbon)
  for (const y of [-0.123, -0.076, -0.029]) m.box(0, y, f - 0.046, 0.588, 0.014, 0.012, alloy)
  m.box(0, -0.305, f + 0.012, 1.54, 0.078, 0.162, carbon)
  m.box(0, -0.287, f - 0.072, 1.35, 0.025, 0.011, trim)
  m.box(0, -0.087, b + 0.026, 0.45, 0.143, 0.043, plate)
  if (coach) {
    m.box(0, roof + 0.15, 0.34, 1.25, 0.166, 2.89, carbon)
    for (let j = 0; j < 7; j++) m.box(0, roof + 0.245, j * 0.25 - 0.41, 1.09, 0.036, 0.11, alloy)
    m.box(0, roof - 0.096, sill + rake - 0.092, 1.21, 0.185, 0.11, route)
  } else {
    const y = roof + 0.14
    m.box(0, y, 0, 0.89, 0.086, 0.329, carbon)
    m.box(0, y + 0.126, 0, 0.79, 0.208, 0.223, taxi)
    for (const side of [-1, 1]) m.box(side * 0.403, y + 0.13, 0, 0.042, 0.19, 0.22, carbon)
    if (!van)
      for (const s of [-1, 1])
        m.box(s * 0.308, belt + 0.007, (f + sill + 0.14) / 2, 0.08, 0.022, sill - f - 0.22, carbon)
  }
}

function express(m: Shell) {
  m.band(
    hull,
    [-0.365, 0.44, -3.14, 2.34, 0.19],
    [0, 0.819, -4.45, 2.5, 0.29],
    [0.24, 0.62, -2.33, 2.4, 0.19],
  )
  m.band(glass, [0.217, 0.566, -2.37, 0.763, 0.145], [0.758, 0.37, -0.84, 0.32, 0.102])
  m.band(carbon, [0.74, 0.392, -0.872, 0.383, 0.12], [0.81, 0.33, -0.76, 0.26, 0.12])
  for (const s of [-1, 1]) {
    m.rod(s * 0.42, 0.18, -2.52, s * 0.285, 0.8, -0.79, 0.035, alloy)
    m.rod(s * 0.64, 0.13, -1.69, s * 0.64, 0.13, 2.18, 0.035, trim)
    m.rod(s * 0.19, -0.052, -4.16, s * 0.516, -0.054, -2.69, 0.038, head)
    const wing = new T.ExtrudeGeometry(
      new T.Shape([
        new T.Vector2(0.47, -0.82),
        new T.Vector2(2.44, 1.63),
        new T.Vector2(2.29, 2.21),
        new T.Vector2(0.51, 1.75),
      ]),
      { depth: 0.105, bevelEnabled: false },
    )
    // Extrusions are unindexed, unlike the remaining components.
    wing.setIndex(Array.from({ length: wing.attributes.position.count }, (_, i) => i))
    wing.rotateX(Math.PI / 2)
    if (s < 0) wing.rotateZ(Math.PI)
    m.add(wing, alloy, 0, s < 0 ? -0.135 : -0.03, 0)
    m.rod(s * 0.55, -0.07, -0.75, s * 2.43, -0.07, 1.64, 0.043, trim)
    m.add(
      new T.CylinderGeometry(0.27, 0.39, 2.53, 12).rotateX(Math.PI / 2),
      carbon,
      s * 1.02,
      0.025,
      1.32,
    )
    m.exhaust(s * 1.02, 0.025, 2.66, 0.31)
    m.box(s * 1.03, 0.54, 1.94, 0.092, 0.93, 0.53, hull)
    m.box(s * 1.03, 1.02, 1.94, 0.094, 0.035, 0.53, tail)
    m.box(s * 0.332, -0.37, 0, 0.061, 0.027, 4.55, trim)
  }
}

export function airframe(name: Model) {
  const m = new Shell()
  if (name === 'Needle') express(m)
  else passenger(m, name)
  return m.finish()
}
