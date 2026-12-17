import {
  arches,
  customWheel,
  bodyDetails,
  pilot,
  bikeHardware,
  truckHardware,
  axleLabels,
  coachwork,
} from './customMotors.ts'
import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { Model } from './nightModels.ts'
import { roadTraffic as cfg } from '../core/config.ts'
import type { Kind } from '../core/motor.ts'

const ink = 0x111323,
  steel = 0x536179,
  brass = 0xc28d56,
  ivory = 0xefd9ad,
  rubber = 0x0b0c13
const amber = new T.Color(2.9, 0.76, 0.14),
  ice = new T.Color(0.16, 1.8, 2.3)
const V = T.Vector3
// Horizontal sections (height, half width, rear, nose). Clipped corners
// preserve the long enamel highlights without subdivision surfaces.
function loft(m: Model, paint: number, rows: number[][]) {
  if (m.joint === -1) return coachwork(m, rows, paint)
  const points: number[] = [],
    index: number[] = []
  for (const [i, [y, x, a, b]] of rows.entries()) {
    const r = Math.min(0.22, x * 0.29, (b - a) * 0.2)
    for (const [u, z] of [
      [-x + r, a],
      [x - r, a],
      [x, a + r],
      [x, b - r],
      [x - r, b],
      [-x + r, b],
      [-x, b - r],
      [-x, a + r],
    ])
      points.push(u, y, z)
    if (i)
      for (let j = 0; j < 8; j++) {
        const k = 8 * (i - 1) + j,
          h = 8 * (i - 1) + ((j + 1) % 8)
        index.push(k, k + 8, h, h, k + 8, h + 8)
      }
  }
  const last = (rows.length - 1) * 8
  for (let i = 1; i < 7; i++) index.push(0, i, i + 1, last, last + i + 1, last + i)
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  g.setIndex(index)
  // Keep a consistent normal and sill-to-roof gradient on each pane.
  if (m.joint === 2) {
    const flat = g.toNonIndexed()
    flat.computeVertexNormals()
    flat.setIndex(Array.from({ length: flat.attributes.position.count }, (_, i) => i))
    m.part(flat, paint, 0, 0, 0)
    glassCoordinates(flat, false)
    return
  }
  g.computeVertexNormals()
  m.part(g, paint, 0, 0, 0)
}
// Reuse the label channels for the cabin type and height within this pane.
function glassCoordinates(g: T.BufferGeometry, busSide: boolean) {
  g.computeBoundingBox()
  const { min, max } = g.boundingBox!
  const position = g.attributes.position
  const coords = new T.BufferAttribute(new Float32Array(position.count * 2), 2)
  for (let i = 0; i < position.count; i++)
    coords.setXY(i, +busSide, (position.getY(i) - min.y) / (max.y - min.y))
  g.setAttribute('label', coords)
}
function wheel(
  m: Model,
  x: number,
  z: number,
  r: number,
  style: 'bike' | 'alloy' | 'steel' = 'alloy',
) {
  const first = m.parts.length
  m.joint = 7
  const side = Math.sign(x) || 1
  const ring = (offset: number, radius: number, w: number, paint: number) =>
    m.part(
      new T.CylinderGeometry(radius, radius, w, 16).rotateZ(Math.PI / 2),
      paint,
      x + offset * side,
      r,
      z,
    )
  // Crown the tyre shoulders and recess the inner barrel behind the rim.
  const profile = [
    [0.55, -0.14],
    [0.89, -0.14],
    [1, -0.1],
    [1, 0.09],
    [0.92, 0.137],
    [0.67, 0.15],
    [0.59, 0.128],
  ]
  m.part(
    new T.LatheGeometry(
      profile.map(([radius, depth]) => new T.Vector2(radius * r, depth)),
      20,
    ).rotateZ((-side * Math.PI) / 2),
    rubber,
    x,
    r,
    z,
  )
  ring(0, r * 0.62, 0.263, ink)
  for (const s of style === 'bike' ? [-1, 1] : [side]) {
    m.part(
      new T.RingGeometry(0.53 * r, 0.66 * r, 20).rotateY((s * Math.PI) / 2),
      0x9cabb4,
      x + s * 0.152,
      r,
      z,
    )
    if (style === 'steel') {
      m.part(
        new T.CircleGeometry(0.54 * r, 16).rotateY((s * Math.PI) / 2),
        0x6b798b,
        x + s * 0.15,
        r,
        z,
      )
      for (let i = 0; i < 8; i++) {
        const t = (i * Math.PI) / 4
        m.part(
          new T.CircleGeometry(0.077 * r, 6).rotateY((s * Math.PI) / 2),
          ink,
          x + s * 0.153,
          r + r * 0.395 * Math.cos(t),
          z + r * 0.395 * Math.sin(t),
        )
      }
      continue
    }
    for (let i = 0; i < 5; i++) {
      const t = (i * Math.PI * 2) / 5
      m.part(
        new T.BoxGeometry(0.018, r * 0.52, r * 0.106).rotateX(t + 0.19),
        0x83919d,
        x + s * 0.15,
        r + r * 0.34 * Math.cos(t),
        z + r * 0.34 * Math.sin(t),
      )
    }
  }
  ring(0, r * 0.19, 0.33, steel)
  for (const g of m.parts.slice(first)) {
    const a = new T.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)
    for (let i = 0; i < a.count; i++) a.setXY(i, r, z)
    g.setAttribute('label', a)
  }
  m.joint = 0
}
function plate(m: Model, x: number, y: number, z: number, w: number, h: number, id: number) {
  m.joint = id
  const g = new T.BoxGeometry(w, h, 0.026)
  const uv = g.getAttribute('uv')
  m.part(g, ink, x, y, z)
  g.setAttribute('label', uv)
  m.joint = 0
}
function bike(m: Model) {
  for (const s of [-1, 1]) {
    wheel(m, 0, s * 0.78, 0.35, 'bike')
    for (const x of [-0.19, 0.19])
      m.rod(new V(x, 0.35, s * 0.78), new V(x, 0.79, s * 0.27), 0.045, brass)
  }
  m.joint = 1
  m.ball(0, 0.62, 0, 0.32, 0.29, 0.58, ivory)
  m.box(0, 0.87, -0.58, 0.62, 0.49, 0.54, ivory)
  m.joint = 0
  m.box(0, 0.85, -0.86, 0.59, 0.06, 0.025, new T.Color(2, 0.04, 0.01))
  m.box(0, 1.02, 0.67, 0.46, 0.08, 0.08, ice)
  m.box(0, 0.89, 0.45, 0.78, 0.06, 0.08, steel)
  m.ball(0, 1.06, -0.04, 0.24, 0.35, 0.24, ink)
  m.ball(0, 1.4, 0.14, 0.2, 0.21, 0.21, brass)
  m.ball(0, 1.41, 0.218, 0.192, 0.11, 0.17, ink)
  for (const s of [-1, 1]) {
    m.rod(new V(s * 0.18, 1.19, 0), new V(s * 0.34, 0.91, 0.45), 0.075, steel)
    m.rod(new V(s * 0.21, 0.86, -0.15), new V(s * 0.26, 0.47, 0.13), 0.095, ink)
  }
  return labelled(m)
}
// Body styles share the simulation footprint and lamp and wheel joints
// of their parent class. Use high bits so motorway slots four apart vary.
export const bodyStyles = ['brake', 'classic', 'rally', 'market'] as const
type BodyStyle = (typeof bodyStyles)[number]
export function vehicleBody(kind: Kind, id: number) {
  const sample = Math.imul(id, 0x9e3779b1) >>> 30
  if (kind === 'coupe' && sample) return bodyStyles[sample - 1]
  return kind === 'van' && sample === 1 ? 'market' : kind
}

function marketBed(m: Model, x: number, z: number) {
  const front = z - 1.92,
    back = -z + 0.09,
    length = front - back,
    mid = (front + back) / 2
  const wood = 0x985835
  m.box(0, 1.158, mid, x * 2 - 0.08, 0.07, length, wood)
  for (const side of [-1, 1]) {
    for (const y of [1.26, 1.403, 1.546])
      m.box(side * (x - 0.075), y, mid, 0.07, 0.117, length, wood)
    for (const t of [back, mid, front])
      m.box(side * (x - 0.041), 1.37, t, 0.064, 0.56, 0.067, steel)
    m.box(side * (x - 0.105), 1.755, front, 0.072, 1.21, 0.09, ink)
  }
  for (const y of [1.26, 1.403, 1.546]) m.box(0, y, back, 2 * x - 0.17, 0.117, 0.068, wood)
  for (const y of [1.74, 2.05, 2.33]) m.box(0, y, front, 2 * x - 0.2, 0.06, 0.06, steel)
  // Two rows of tied produce crates, with a second tier against the cab.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const cx = 0.436 * side,
        cz = back + 0.65 + i * 0.99,
        top = i === 2 ? 1.99 : 1.59
      const rim = side === 1 ? 0x4f8977 : 0xce863f
      for (let y = 1.39; y < top; y += 0.4) {
        m.box(cx, y, cz, 0.783, 0.38, 0.92, side === 1 ? 0x29564c : 0x98572a)
        m.box(cx, y + 0.165, cz, 0.808, 0.048, 0.945, rim)
        m.box(cx, y + 0.083, cz - 0.462, 0.24, 0.061, 0.012, ink)
      }
      for (const dx of [-0.24, 0, 0.24])
        for (const dz of [-0.28, 0, 0.28]) {
          m.part(
            new T.SphereGeometry(0.133, 6, 4).scale(1, 0.88, 1),
            i === 1 ? 0x8ba053 : 0xe79224,
            cx + dx,
            top - 0.038,
            cz + dz,
          )
        }
    }
    for (const t of [back + 0.65, front - 0.58]) {
      const y = t > mid ? 2.1 : 1.7
      m.rod(new V(side * x, 1.17, t), new V(side * 0.81, y, t), 0.024, ink)
      m.box(side * 0.406, y, t, 0.813, 0.031, 0.062, ink)
    }
  }
}

function racer(m: Model, mono: boolean) {
  const radius = cfg.fleet.monowheel[2] / 2
  if (mono) {
    // Only the outer tyre and its luminous tread rotate. The cockpit hangs inside.
    m.joint = 7
    const first = m.parts.length
    const hoop = (r: number, tube: number, x: number, colour: number | T.Color) => {
      m.part(new T.TorusGeometry(r, tube, 16, 96).rotateY(Math.PI / 2), colour, x, radius, 0)
    }
    hoop(radius - 0.14, 0.14, 0, rubber)
    for (const s of [-1, 1]) {
      hoop(radius - 0.14, 0.024, s * 0.137, ice)
      hoop(radius - 0.23, 0.034, s * 0.106, steel)
    }
    for (let j = 0; j < 64; j++) {
      const a = (j * Math.PI) / 32
      for (const side of [-1, 1]) {
        m.part(
          new T.BoxGeometry(0.049, 0.042, 0.073).rotateX(a),
          j % 4 === 0 ? brass : steel,
          side * 0.137,
          radius + 0.863 * Math.cos(a),
          0.863 * Math.sin(a),
        )
        m.part(
          new T.BoxGeometry(0.103, 0.014, 0.026).rotateX(a),
          0x242330,
          side * 0.055,
          radius + (radius - 0.019) * Math.cos(a),
          (radius - 0.019) * Math.sin(a),
        )
      }
    }
    axleLabels(m, first, radius, 0)
    for (const s of [-1, 1]) {
      m.part(
        new T.TorusGeometry(radius - 0.27, 0.039, 6, 36, Math.PI)
          .rotateZ(Math.PI)
          .rotateY(Math.PI / 2),
        brass,
        s * 0.18,
        radius,
        0,
      )
      m.rod(new V(s * 0.18, 0.32, 0), new V(s * 0.28, 0.96, -0.4), 0.048, steel)
    }
    m.joint = -1
    m.ball(0, 0.64, 0, 0.36, 0.28, 0.57, ivory)

    m.joint = 0
  } else {
    for (const s of [-1, 1]) {
      customWheel(m, 'superbike', 0, s * 0.77, 0.34)
      for (const x of [-0.19, 0.19])
        m.rod(new V(x, 0.34, s * 0.77), new V(x, 0.76, s * 0.32), 0.042, brass)
      m.rod(new V(s * 0.21, 0.31, -0.15), new V(s * 0.25, 0.57, -0.91), 0.061, steel)
      m.rod(new V(s * 0.34, 0.45, -0.25), new V(s * 0.32, 0.73, 0.49), 0.023, ice)
    }
    m.joint = -1
    loft(m, ivory, [
      [0.21, 0.21, -0.29, 0.27],
      [0.53, 0.34, -0.43, 0.45],
      [0.86, 0.29, 0.02, 0.89],
      [0.94, 0.21, 0.17, 0.77],
    ])
    loft(m, ivory, [
      [0.61, 0.15, -0.61, -0.15],
      [0.81, 0.26, -1, -0.22],
      [0.87, 0.2, -0.96, -0.51],
    ])
    m.joint = 0
  }
  pilot(m, mono)
  bikeHardware(m, mono)
  for (const s of [-1, 1]) {
    m.joint = 3
    m.box(s * 0.16, mono ? 0.75 : 0.82, mono ? 0.48 : 0.829, 0.134, 0.053, 0.09, ice)
    m.joint = 4
    m.box(s * 0.12, mono ? 1.12 : 0.81, mono ? -0.47 : -0.984, 0.172, 0.047, 0.047, amber)
    m.joint = 0
  }
  return labelled(m)
}

function monsterTruck(m: Model) {
  const [length, width, height] = cfg.fleet.monster
  const x = width / 2,
    z = length / 2
  const radius = 0.82
  truckHardware(m, x, z, z * cfg.wheelbase_fraction)
  for (const end of [-1, 1]) {
    const axle = end * z * cfg.wheelbase_fraction
    m.rod(new V(-1.1, radius, axle), new V(1.1, radius, axle), 0.12, steel)
    for (const s of [-1, 1]) {
      const hub = s * (x - 0.34)
      customWheel(m, 'monster', hub, axle, radius)
      m.rod(new V(s * 0.72, 0.76, axle), new V(s * 0.43, 1.58, axle * 0.62), 0.092, brass)
      m.rod(new V(s * 0.53, 0.85, axle), new V(s * 0.55, 1.4, -axle * 0.32), 0.067, steel)

      m.joint = end > 0 ? 3 : 4
      m.box(s * 0.69, 1.76, end * z, 0.36, 0.14, 0.06, ivory)
      m.joint = 0
    }
  }
  m.joint = -1
  loft(m, ivory, [
    [1.22, 0.66, -z + 0.15, z - 0.16],
    [1.58, 0.93, -z, z],
    [1.95, 1, -z, z],
    [2, 0.93, -z + 0.1, z - 0.11],
  ])
  m.joint = 2
  glassCoordinates(
    coachwork(
      m,
      [
        [1.99, 0.92, -0.62, 1.5],
        [height - 0.22, 0.73, -0.55, 0.94],
      ],
      0x182d42,
    ),
    false,
  )
  m.joint = -1
  m.box(0, height - 0.17, 0.22, 1.63, 0.12, 1.65, ivory)
  m.joint = 0
  m.box(0, 2, -1.62, 1.63, 0.06, 1.75, ink)
  m.box(0, 1.72, z, 1.01, 0.36, 0.08, ink)
  for (let i = -4; i <= 4; i++) m.box(i * 0.11, 1.72, z + 0.05, 0.047, 0.33, 0.04, steel)
  for (const s of [-1, 1]) {
    m.rod(new V(s * 0.73, 2, -2.31), new V(s * 0.73, 2.59, -0.58), 0.069, brass)
    m.rod(new V(s * 0.9, 2, 1.48), new V(s * 0.72, 2.63, 0.95), 0.062, ink)
    m.box(s * 1.002, 1.84, 0, 0.03, 0.064, 4.81, amber)
  }
  for (let i = -2; i <= 2; i++) m.box(i * 0.275, height - 0.07, 0.81, 0.212, 0.12, 0.16, amber)
  return labelled(m)
}

export function motorModel(body: Kind | BodyStyle) {
  const estate = body === 'brake',
    classic = body === 'classic' || body === 'lowrider',
    rally = body === 'rally',
    market = body === 'market'
  const kind = estate || body === 'classic' || rally ? 'coupe' : market ? 'van' : body
  const m = new Model()
  if (kind === 'bike') return bike(m)
  if (kind === 'monowheel' || kind === 'superbike') return racer(m, kind === 'monowheel')
  if (kind === 'monster') return monsterTruck(m)
  const [length, width, h] = cfg.fleet[kind],
    x = width / 2,
    z = length / 2
  const enamel = kind === 'drift' || kind === 'rocket' || kind === 'lowrider' ? -1 : 1
  const bus = kind === 'bus',
    cab = kind === 'taxi',
    sport = kind === 'coupe' || kind === 'lowrider' || kind === 'drift' || kind === 'rocket',
    car = cab || sport,
    truck = kind === 'freight',
    sweeper = kind === 'sweeper'
  const r = car ? 0.345 : truck || bus ? 0.48 : 0.39
  const belt = classic ? 0.81 : sport ? 0.89 : cab ? 1.01 : 1.16
  // Set the bus axle behind the boarding step.
  const axles = truck
    ? [-z + 0.85, -z + 1.9, z - 0.95]
    : bus
      ? [-2.83, 2.26]
      : [-z * 0.64, z * 0.64]
  const rear = truck ? z - 2.32 : -z
  m.box(0, 0.37, 0, width - 0.4, 0.34, length - 0.15, ink)
  // Underbody rails, axle housings and the centre tunnel show in a roll.
  for (const side of [-1, 1]) {
    m.box(side * x * 0.58, 0.185, 0, 0.095, 0.07, length * 0.8, steel)
    m.box(0, 0.19, side * z * cfg.wheelbase_fraction, width - 0.25, 0.095, 0.16, steel)
    m.box(0, 0.16, side * z * cfg.wheelbase_fraction, 0.42, 0.12, 0.35, ink)
  }
  m.box(0, 0.17, 0, 0.15, 0.09, length * cfg.wheelbase_fraction, steel)
  m.box(0, 0.16, z * 0.34, width * 0.42, 0.11, z * 0.33, 0x343949)
  m.joint = enamel
  loft(m, ivory, [
    [0.235, x - 0.085, rear + 0.08, z - 0.095],
    [0.32, x - 0.015, rear + 0.025, z - 0.025],
    [0.46, x, rear, z],
    [belt - 0.11, x, rear, z],
    [belt - 0.045, x - 0.018, rear + 0.028, z - 0.067],
    [belt, x - 0.055, rear + 0.09, z - 0.18],
  ])
  const roof = estate
    ? h - 0.09
    : market
      ? h - 0.25
      : car
        ? h - (cab ? 0.19 : 0.008)
        : truck
          ? h - 0.64
          : h - 0.16
  const tail = market
    ? z - 1.81
    : estate
      ? -z + 0.16
      : classic
        ? -z * 0.62
        : car
          ? -z * (cab ? 0.84 : 0.81)
          : rear + 0.08
  const wind = classic ? z * 0.39 : estate ? z * 0.57 : car ? z * 0.49 : z - 0.16
  const end =
    wind - (classic ? 0.43 : estate ? 0.64 : sport ? 0.87 : cab ? 0.68 : bus ? 0.13 : 0.37)
  const start = tail + (estate ? 0.19 : classic ? 0.48 : sport ? 0.94 : cab ? 0.42 : 0.14)
  const top = x - (car ? 0.235 : bus ? 0.075 : 0.14)
  m.joint = 2
  const windows = [
    [belt - 0.035, x - 0.075, tail, wind],
    [roof - 0.08, top, start, end],
  ]
  if (enamel === -1) glassCoordinates(coachwork(m, windows, 0x183149), false)
  else loft(m, 0x183149, windows)
  m.joint = enamel
  loft(m, ivory, [
    [roof - 0.09, top + 0.035, start - 0.045, end + 0.04],
    [roof - 0.035, top - 0.022, start + 0.018, end - 0.015],
    [roof, top - 0.14, start + 0.15, end - 0.13],
  ])
  m.joint = 0
  if (market) marketBed(m, x, z)
  if (!car && !bus && !truck && !market) {
    m.joint = 1
    loft(m, ivory, [
      [belt - 0.07, x - 0.025, -z + 0.04, z - 1.53],
      [roof - 0.12, x - 0.05, -z + 0.04, z - 1.53],
      [roof, x - 0.14, -z + 0.12, z - 1.63],
    ])
    m.joint = 0
  }
  if (truck) {
    m.box(0, h * 0.54, -1.2, width - 0.08, h * 0.92, length - 2.46, 0x304457)
    for (let i = 0; i < 13; i++)
      m.box(0, h * 0.56, -z + 0.18 + i * 0.376, width - 0.04, h * 0.82, 0.084, steel)
    for (const y of [0.68, h - 0.12]) m.box(0, y, -1.22, width, 0.12, length - 2.44, brass)
    for (const side of [-1, 1]) m.box(0.78 * side, h * 0.55, -z, 0.05, h * 0.8, 0.05, ivory)
  }
  if (bus) {
    plate(m, 0, h - 0.45, z - 0.24, 1.9, 0.36, 10)
    plate(m, 0, h - 0.46, -z + 0.155, 1.76, 0.36, 10)
    m.box(0, h - 0.095, -1, 1.43, 0.22, 3.18, steel)
    for (let i = 0; i < 7; i++) m.box(0, h + 0.012, -2.3 + i * 0.42, 1.22, 0.042, 0.12, ink)
  }
  for (const side of [-1, 1]) {
    const sx = side * x
    // Window seals follow the taper from waist to roof.
    for (const [a, b, sign] of [
      [wind, end, -1],
      [tail, start, 1],
    ]) {
      m.joint = 1
      m.rod(
        new V(side * (x - 0.109), belt, a + sign * 0.111),
        new V(side * (top - 0.035), roof - 0.068, b + sign * 0.114),
        car ? 0.048 : 0.072,
        ivory,
      )
      m.joint = 0
    }
    // Each wiper sits on the slope of the windscreen.
    const blade = (u: number, t: number) =>
      new V(u, belt - 0.035 + t * (roof - 0.08 - belt + 0.035), wind + 0.018 + (end - wind) * t)
    const pivot = side * x * 0.39
    m.rod(blade(pivot - 0.27, 0.056), blade(pivot + 0.29, 0.105), 0.014, ink)
    m.rod(blade(pivot - 0.19, 0), blade(pivot, 0.08), 0.012, steel)
    const mirrorZ = wind - 0.38
    m.box(sx, belt + 0.118, mirrorZ, 0.26, 0.043, 0.067, ink)
    m.box(sx + side * 0.105, belt + 0.158, mirrorZ, 0.139, car ? 0.098 : 0.29, 0.107, ink)
    m.box(
      sx + side * 0.105,
      belt + 0.158,
      mirrorZ - 0.056,
      0.112,
      car ? 0.069 : 0.254,
      0.012,
      steel,
    )
    if (estate) {
      m.rod(
        new V(side * (x - 0.064), belt, -1.31),
        new V(side * top, roof - 0.065, -1.4),
        0.047,
        ink,
      )
      for (const t of [-1.49, 0.28]) m.box(side * 0.59, roof + 0.021, t, 0.068, 0.065, 0.13, steel)
      m.box(side * 0.59, roof + 0.062, -0.6, 0.061, 0.045, 1.99, ink)
      m.joint = 4
      m.rod(
        new V(side * (x - 0.245), belt - 0.03, tail - 0.014),
        new V(side * (top - 0.162), roof - 0.084, start - 0.012),
        0.036,
        ivory,
      )
      m.joint = 0
    }
    if (classic) {
      m.box(sx, 0.525, 0, 0.023, 0.04, 2 * (axles[1] - r - 0.08), 0xc6c5bc)
      m.box(sx, 0.451, 0, 0.023, 0.082, 2 * (axles[1] - r - 0.08), 0x582921)
    }
    if (rally) {
      m.box(sx, 0.57, 0, 0.022, 0.118, 1.996, ivory)
      for (const t of axles)
        m.box(side * (x - 0.084), 0.218, t - 0.413, 0.219, 0.269, 0.043, 0x9e3021)
    }
    if (car) {
      m.rod(
        new V(side * (x - 0.063), belt, -0.33),
        new V(side * top, roof - 0.06, -0.45),
        0.053,
        ink,
      )
      m.box(sx, belt - 0.109, 0, 0.013, 0.017, length - 0.52, steel)
      const span = axles[1] - r - 0.1
      m.box(sx, 0.335, 0, 0.033, 0.077, span * 2, ink)
      for (const p of cab ? [-span, -0.32, span] : [-0.58, span]) {
        m.box(sx, 0.5 * belt + 0.116, p, 0.012, belt - 0.46, 0.014, ink)
        if (p !== span) {
          m.box(sx, belt - 0.178, p + 0.165, 0.029, 0.048, 0.206, ink)
          m.box(sx + side * 0.017, belt - 0.171, p + 0.165, 0.019, 0.022, 0.172, 0xa5acb2)
        }
      }
      if (cab) {
        m.box(sx, 0.663, 0, 0.017, 0.065, 2 * span, ink)
        for (let j = -6; j <= 6; j++) m.box(sx, 0.73, j * 0.16, 0.021, 0.066, 0.081, ink)
      }
    } else {
      const livery = kind === 'rescue' ? 0xd6371e : bus ? 0xe8dab2 : 0x354452
      m.box(sx, 1.035, truck ? z - 1.16 : 0, 0.025, 0.082, truck ? 1.89 : length - 0.46, livery)
      if (bus) {
        // Tinted panes, interior light trough and opening top vents.
        m.box(side * (x - 0.064), 2.02, 0, 0.045, 1.66, 8.35, ink)
        for (let i = 0; i < (side < 0 ? 6 : 7); i++) {
          const p = -3.53 + i * 1.174
          m.joint = 2
          glassCoordinates(m.box(side * (x - 0.035), 2.01, p, 0.024, 1.46, 1.106, 0x334a58), true)
          m.joint = 0
          m.box(side * (x - 0.017), 2.45, p, 0.014, 0.042, 1.11, ink)
          m.box(side * (x - 0.018), 2.67, p, 0.014, 0.024, 0.94, new T.Color(1.12, 0.71, 0.36))
        }
        m.box(sx, 0.74, -0.36, 0.018, 0.044, 4, ivory)
        for (let j = 0; j < 4; j++) m.box(sx, 0.565, -1.94 + j * 1.196, 0.018, 0.51, 0.017, ink)
        if (side < 0) {
          m.box(sx, 1.5, 3.55, 0.05, 2.31, 1.14, ink)
          for (const d of [-1, 1]) {
            m.joint = 8 * d
            m.box(sx - 0.04, 1.5, 3.55 + d * 0.28, 0.055, 2.32, 0.54, steel)
            m.box(sx - 0.074, 1.69, 3.55 + d * 0.28, 0.024, 1.74, 0.42, 0x0c1c29)
            m.joint = 0
          }
        }
      } else if (!truck && !market) {
        const depth = length - 2.13,
          center = -z + 0.29 + depth / 2
        const mid = (roof + belt) / 2
        m.box(side * (x - 0.032), mid, center, 0.025, roof - belt - 0.33, depth, ink)
        m.joint = 1
        m.box(side * (x - 0.021), mid, center, 0.016, roof - belt - 0.38, depth - 0.05, ivory)
        m.joint = 0
        if (kind === 'rescue') {
          m.box(sx, mid, center, 0.026, 0.48, depth - 0.07, livery)
          const pulse = [
            [-0.6, 0],
            [-0.21, 0],
            [-0.13, 0.087],
            [0, -0.154],
            [0.112, 0.192],
            [0.206, 0],
            [0.6, 0],
          ]
          const point = ([dz, dy]: number[]) => new V(sx + side * 0.019, mid + dy, center + dz)
          for (let i = 1; i < pulse.length; i++)
            m.rod(point(pulse[i - 1]), point(pulse[i]), 0.019, ivory)
        } else {
          for (const y of [mid - 0.189, mid + 0.189])
            m.box(sx, y, center, 0.016, 0.029, depth - 0.27, steel)
        }
        m.box(sx, 0.754, z - 1.49, 0.013, 0.68, 0.019, ink)
        m.box(sx, 0.912, z - 1.28, 0.043, 0.053, 0.22, ink)
      }
    }
    for (const wheelZ of axles) {
      // Dark wheel wells surround the tyres. Keep the lip fixed to the body.
      m.part(
        new T.CircleGeometry(r + 0.057, 20, 0, Math.PI).rotateY((side * Math.PI) / 2),
        0x05060b,
        sx + side * 0.004,
        r,
        wheelZ,
      )
      m.part(
        new T.RingGeometry(r + 0.046, r + 0.077, 20, 1, 0, Math.PI).rotateY((side * Math.PI) / 2),
        0x2f3440,
        sx + side * 0.014,
        r,
        wheelZ,
      )
      if (kind === 'lowrider' || kind === 'drift' || kind === 'rocket') {
        arches(m, sx, r, wheelZ, classic)
        customWheel(m, kind, side * (x - 0.115), wheelZ, r)
      } else wheel(m, side * (x - 0.125), wheelZ, r, sport && !classic ? 'alloy' : 'steel')
    }
    for (const dir of [-1, 1]) {
      const y = car ? 0.57 : 0.72
      if (classic) {
        for (const u of [0.492, 0.707]) {
          const disk = (radius: number, depth: number, color: number) =>
            m.part(
              new T.CylinderGeometry(radius, radius, 0.04, 16).rotateX(Math.PI / 2),
              color,
              sx * u,
              y,
              dir * (z + depth),
            )
          disk(0.107, 0.008, 0xb9bdbc)
          m.joint = dir === 1 ? 3 : 4
          disk(0.081, 0.034, ivory)
          m.joint = 0
        }
        m.joint = 5
        m.box(sx * 0.701, 0.427, dir * z, 0.129, 0.047, 0.064, amber)
        m.joint = 0
        continue
      }
      const cx = sx * 0.61
      const depth = dir * z
      const span = width * 0.258
      const lampHeight = car ? 0.158 : 0.207
      m.box(cx, y, depth, span + 0.034, lampHeight + 0.026, 0.049, steel)
      m.box(cx, y, depth + dir * 0.022, span, lampHeight, 0.026, ink)
      if (dir === 1) {
        // Recess two projector lenses above a continuous running strip.
        const r = car ? 0.056 : 0.073
        for (const offset of [-1, 1]) {
          const u = cx + offset * span * 0.205
          m.part(
            new T.CylinderGeometry(r * 1.18, r * 1.18, 0.033, 16).rotateX(Math.PI / 2),
            steel,
            u,
            y + 0.014,
            z + 0.044,
          )
          m.joint = 3
          m.part(new T.CircleGeometry(r, 20), ivory, u, y + 0.014, z + 0.062)
          m.joint = 0
        }
        m.joint = 16
        m.box(cx, y - lampHeight * 0.375, z + 0.044, span * 0.92, 0.015, 0.012, ivory)
      } else {
        // Separate optical cells sit inside a common ruby lens surround.
        m.box(cx, y, -z - 0.037, span * 0.973, lampHeight * 0.89, 0.009, 0x630d19)
        m.joint = 4
        const cells = sport ? 3 : 2
        for (let i = 0; i < cells; i++)
          m.box(
            cx + span * ((i + 0.5) / cells - 0.5) * 0.95,
            y,
            -z - 0.046,
            (span * 0.9) / cells,
            lampHeight * 0.71,
            0.013,
            ivory,
          )
      }
      m.joint = 5
      m.box(sx * 0.81, y - lampHeight * 0.68, depth, 0.139, 0.032, 0.051, amber)
      m.joint = 0
    }
  }
  m.joint = 9
  for (const side of [-1, 1]) m.box(side * 0.38, 0.45, -z - 0.024, 0.146, 0.057, 0.027, ivory)
  m.joint = 0
  if (!car) {
    m.box(0, 0.868, z, width - 0.49, 0.306, 0.043, ink)
    for (const y of [0.781, 0.867, 0.953]) m.box(0, y, z + 0.023, width - 0.56, 0.023, 0.017, steel)
    m.box(0, 0.875, z + 0.044, 0.166, 0.129, 0.032, 0x8a98ab)
    plate(m, 0, 0.489, z + 0.041, 0.49, 0.157, 12)
  } else {
    m.box(0, 0.48, z, 0.69, 0.19, 0.03, ink)
    for (let i = 0; i < 3; i++) m.box(0, 0.425 + i * 0.06, z + 0.022, 0.62, 0.015, 0.015, brass)
    m.box(0, 0.663, z, 0.134, 0.041, 0.026, steel)
    m.box(0, belt - 0.143, -z, width - 0.49, 0.023, 0.026, ink)
    m.joint = 17
    m.box(0, belt - 0.143, -z - 0.017, 0.482, 0.022, 0.012, 0x760c16)
    m.joint = 0
  }
  plate(m, 0, 0.49, -z - 0.024, 0.49, 0.157, 12)
  for (const d of [-1, 1]) {
    m.box(0, 0.328, d * (z - 0.009), width - 0.41, 0.106, 0.084, ink)
    m.box(0, 0.382, d * z, width - 0.452, 0.014, 0.042, steel)
  }
  if (classic) {
    for (const side of [-1, 1]) {
      m.box(0, 0.325, side * z, width - 0.34, 0.083, 0.082, 0xb4bdc6)
      m.box(side * 0.45, 0.365, z, 0.06, 0.198, 0.104, steel)
    }
    for (let i = -7; i <= 7; i++) m.box(i * 0.042, 0.496, z + 0.036, 0.019, 0.156, 0.018, steel)
    m.box(0, roof - 0.006, -0.23, 1.27, 0.034, 1.25, 0xebe1cb)
  }
  if (rally) {
    for (const side of [-1, 1]) {
      m.box(side * 0.57, 1.015, -z + 0.154, 0.053, 0.27, 0.134, ink)
      for (const u of [0.137, 0.414]) {
        m.part(
          new T.CylinderGeometry(0.13, 0.13, 0.121, 16).rotateX(Math.PI / 2),
          ink,
          u * side,
          0.683,
          z + 0.04,
        )
        m.part(
          new T.CylinderGeometry(0.101, 0.101, 0.029, 16).rotateX(Math.PI / 2),
          0xe9bb65,
          u * side,
          0.683,
          z + 0.104,
        )
      }
    }
    m.box(0, 1.15, -z + 0.144, 1.814, 0.044, 0.255, ink)
    m.box(0, 0.925, 1.598, 0.557, 0.09, 0.376, steel)
    m.box(0, 0.924, 1.79, 0.477, 0.059, 0.02, ink)
  }
  if (kind === 'lowrider' || kind === 'drift' || kind === 'rocket') bodyDetails(m, kind, x, z, belt)
  if (kind === 'drift') {
    m.box(0, 1.22, -z + 0.12, width, 0.052, 0.29, ink)
    m.box(0, 1.224, -z - 0.03, width, 0.03, 0.023, ice)
    m.box(0, 0.19, z - 0.11, width, 0.058, 0.32, ink)
    for (const s of [-1, 1]) {
      m.box(0.61 * s, 1.04, -z + 0.16, 0.05, 0.39, 0.16, steel)
      m.box(s * (x - 0.014), 1.21, -z + 0.13, 0.036, 0.19, 0.35, ink)
      m.box(x * s, 0.25, 0, 0.052, 0.066, 2 * (z * 0.64 - r), ice)
      for (let i = 0; i < 4; i++)
        m.part(
          new T.BoxGeometry(0.034, 0.34, 0.119).rotateX(0.53),
          i === 0 ? ice : ink,
          x * s,
          0.55,
          -0.49 + i * 0.24,
        )
    }
  }
  if (kind === 'lowrider') {
    for (const s of [-1, 1]) {
      for (const y of [0.39, 0.69, 0.74])
        m.box(s * x, y, 0, 0.037, 0.019, 2 * (z * 0.64 - 0.43), brass)
      m.box(s * (x - 0.06), 0.82, -z + 0.48, 0.09, 0.19, 0.79, brass)
      m.joint = 4
      m.box(s * (x - 0.06), 0.81, -z + 0.064, 0.091, 0.19, 0.06, amber)
      m.joint = 0
    }
  }
  if (kind === 'rocket') {
    for (const s of [-1, 1]) {
      const u = s * width * 0.3
      for (const [radius, depth, offset, paint] of [
        [0.325, 1.26, 0.55, steel],
        [0.34, 0.11, -0.05, brass],
        [0.28, 0.05, -0.12, ink],
        [0.207, 0.04, -0.15, ice],
      ] as const) {
        m.part(
          new T.CylinderGeometry(radius, radius, depth, 20).rotateX(Math.PI / 2),
          paint,
          u,
          0.82,
          -z + offset,
        )
      }
      m.part(new T.BoxGeometry(0.065, 0.59, 0.78).rotateX(0.42), ink, s * 0.92, 0.87, -z + 0.49)
      m.box(s * x, 0.48, 0, 0.036, 0.046, 2 * (z * 0.64 - r), amber)
      m.box(s * 0.24, 0.891, z - 0.83, 0.117, 0.024, 1.18, ink)
    }
  }
  if (sport && !classic && !estate) {
    m.joint = 1
    m.box(0, belt + 0.013, -z + 0.162, width - 0.29, 0.05, 0.166, ivory)
    m.joint = 0
  }
  if (!car && !bus && !market) {
    for (const s of [-1, 1]) {
      m.box(0.52 * s, 1.68, -z + 0.018, 0.038, 1.23, 0.067, steel)
      m.box(0.52 * s, 1.28, -z - 0.016, 0.204, 0.061, 0.059, ink)
    }
    m.box(0, 1.68, -z + 0.03, 0.023, 1.33, 0.046, ink)
  }
  if (cab) {
    m.box(0, roof + 0.094, 0, 0.77, 0.194, 0.26, ink)
    for (const s of [-1, 1]) plate(m, 0, roof + 0.097, s * 0.14, 0.73, 0.18, 11)
  }
  if (kind === 'rescue' || sweeper) {
    for (const s of [-1, 1]) {
      m.joint = 0
      m.box(s * 0.43, roof + 0.062, 0.13, 0.818, 0.113, 0.245, ink)
      m.joint = 6
      for (let cell = 0; cell < 5; cell++)
        m.box(
          s * (0.125 + cell * 0.151),
          roof + 0.1,
          0.13,
          0.138,
          0.106,
          0.256,
          sweeper ? amber : s > 0 ? new T.Color(3, 0.04, 0.02) : ice,
        )
    }
    m.joint = 0
  }
  if (sweeper)
    for (const s of [-1, 1]) {
      m.drum(s * 0.76, 0.15, z, 0.49, 0.22, ink, 0.32)
      m.drum(s * 0.76, 0.27, z, 0.33, 0.05, steel)
      m.drum(s * 0.76, 0.342, z, 0.115, 0.117, ink)
      m.rod(new V(s * 0.76, 0.361, z), new V(s * 0.467, 0.409, z - 0.083), 0.043, steel)
      for (let i = 0; i < 16; i++) {
        const t = (i * Math.PI) / 8
        const stem = (y: number, d: number) =>
          new V(s * 0.76 + d * Math.cos(t), y, z + d * Math.sin(t))
        m.rod(stem(0.238, 0.316), stem(0.016, 0.494), 0.024, 0x34333b)
      }
    }
  return labelled(m)
}
function labelled(m: Model) {
  for (const g of m.parts) {
    const part = g.attributes.joint.getX(0)
    if (part >= 20 || [3, 4, 5, 6, 9, 16, 17].includes(part)) {
      // Project onto the emitter face, including cylinders without UVs.
      g.computeBoundingBox()
      const { min, max } = g.boundingBox!
      const p = g.attributes.position
      const label = new T.BufferAttribute(new Float32Array(p.count * 2), 2)
      for (let i = 0; i < p.count; i++)
        label.setXY(
          i,
          (2 * (p.getX(i) - min.x)) / (max.x - min.x) - 1,
          (2 * (p.getY(i) - min.y)) / (max.y - min.y) - 1,
        )
      g.setAttribute('label', label)
    }
    if (!g.attributes.label)
      g.setAttribute(
        'label',
        new T.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2),
      )
  }
  return m.finish()
}

export function cyclist() {
  const m = new Model()
  const crank = new V(0, 0.38, 0),
    seat = new V(0, 0.92, -0.18),
    handle = new V(0, 1.06, 0.54)
  for (const s of [-1, 1]) {
    const center = new V(0, 0.36, s * 0.59)
    m.part(new T.TorusGeometry(0.33, 0.033, 5, 16).rotateY(Math.PI / 2), ink, 0, 0.36, s * 0.59)
    m.rod(center, crank, 0.026, steel)
    m.rod(center, s === 1 ? handle : seat, 0.024, brass)
    m.rod(new V(0.15 * s, 1.32, 0.02), new V(0.22 * s, 1.08, 0.54), 0.057, 0xc0844d)
    const knee = new V(0.14 * s, 0.69 + s * 0.09, 0.2)
    m.rod(seat, knee, 0.083, ink)
    m.rod(knee, new V(0.14 * s, 0.38 + s * 0.1, 0), 0.062, steel)
  }
  m.rod(crank, seat, 0.03, steel)
  m.rod(seat, handle, 0.034, brass)
  m.ball(0, 1.19, -0.04, 0.22, 0.34, 0.19, 0xbd6028)
  m.ball(0, 1.63, 0.08, 0.146, 0.17, 0.154, 0x935c4f)
  m.ball(0, 1.7, 0.08, 0.16, 0.104, 0.18, ivory)
  m.box(0, 1.14, -0.27, 0.31, 0.42, 0.21, 0x26445d)
  m.box(0, 1.12, -0.38, 0.28, 0.04, 0.025, amber)
  m.ball(0, 1.08, 0.59, 0.055, 0.055, 0.055, ice)
  return m.finish()
}
export function stopSign() {
  const m = new Model()
  m.drum(0, 1.25, 0, 0.046, 2.5, steel)
  for (const [r, z, paint] of [
    [0.49, 0.03, ivory],
    [0.44, 0.065, 0xb32027],
  ]) {
    m.part(
      new T.CylinderGeometry(r, r, 0.04, 8, 1, false, Math.PI / 8).rotateX(Math.PI / 2),
      paint,
      0,
      2.42,
      z,
    )
  }
  plate(m, 0, 2.42, 0.101, 0.71, 0.23, 13)
  return labelled(m)
}
// Keep curved castings indexed like the other parts in the merged model.
function casting(w: number, h: number, d: number, r: number) {
  return mergeVertices(new RoundedBoxGeometry(w, h, d, 1, r))
}
export function signalModel() {
  const m = new Model()
  m.drum(0, 1.9, 0, 0.089, 3.8, steel, 0.068, 16)
  // Flanged foot, access hatch and a conduit looping into the rear casting.
  m.drum(0, 0.29, 0, 0.199, 0.08, steel, 0.174, 16)
  for (const y of [0.4, 0.71, 1.97, 2.42])
    m.drum(0, y, 0, y < 1 ? 0.155 : 0.095, 0.044, brass, undefined, 16)
  m.part(casting(0.174, 0.39, 0.108, 0.044), ink, 0, 1.41, 0.081)
  for (const y of [1.28, 1.54]) m.box(0, y, 0.138, 0.115, 0.025, 0.013, brass)
  m.part(
    new T.TubeGeometry(
      new T.CatmullRomCurve3([
        new V(0, 2.16, -0.052),
        new V(0, 2.34, -0.168),
        new V(0, 2.77, -0.223),
        new V(0, 2.84, -0.105),
      ]),
      12,
      0.026,
      7,
    ),
    rubber,
    0,
    0,
    0,
  )
  m.part(casting(0.39, 1.27, 0.098, 0.045), steel, 0, 3.32, -0.132)
  for (let i = 0; i < 6; i++) m.box(0, 3.15 + i * 0.088, -0.19, 0.275, 0.03, 0.036, ink)
  for (const side of [-1, 1]) {
    m.part(casting(0.046, 1.29, 0.056, 0.019), brass, 0.264 * side, 3.32, 0.13)
    for (const y of [2.85, 3.32, 3.78]) {
      m.drum(0.27 * side, y, 0.182, 0.037, 0.154, steel)
      m.drum(0.27 * side, y, 0.182, 0.04, 0.034, brass)
      m.part(
        new T.CylinderGeometry(0.016, 0.016, 0.021, 6).rotateX(Math.PI / 2),
        brass,
        0.212 * side,
        y + 0.173,
        0.261,
      )
    }
  }
  m.drum(0, 0.4, 0, 0.16, 0.8, ink, 0.118)
  m.drum(0, 0.81, 0, 0.123, 0.065, steel, 0.092, 16)
  m.drum(0, 2.55, 0, 0.125, 0.12, ink, 0.15, 16)
  m.part(casting(0.53, 1.47, 0.34, 0.076), ink, 0, 3.32, 0.06)
  m.part(casting(0.48, 1.42, 0.056, 0.027), 0x293044, 0, 3.32, 0.229)
  for (let i = 0; i < 3; i++) {
    const y = 3.78 - 0.455 * i
    // Revolve a rolled lip and the upper half of a hollow rain hood about +Z.
    m.part(new T.TorusGeometry(0.178, 0.019, 6, 24), ink, 0, y, 0.266)
    const hood = new T.LatheGeometry(
      [
        [0.207, 0],
        [0.207, 0.19],
        [0.2, 0.197],
        [0.193, 0.19],
        [0.193, 0],
      ].map(([r, z]) => new T.Vector2(r, z)),
      16,
      Math.PI / 2,
      Math.PI,
    ).rotateX(Math.PI / 2)
    // Extended crown sheds water while the cutaway sides preserve cross visibility.
    const lip = hood.attributes.position
    for (let j = 0; j < lip.count; j++)
      lip.setZ(j, lip.getZ(j) * (0.56 + (1.04 * lip.getY(j)) / 0.207))
    hood.computeVertexNormals()
    m.part(hood, 0x465467, 0, y, 0.257)
    m.part(new T.TorusGeometry(0.173, 0.006, 4, 24), brass, 0, y, 0.284)
    m.joint = 20 + i
    m.part(
      new T.SphereGeometry(0.166, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2)
        .scale(1, 0.27, 1)
        .rotateX(Math.PI / 2),
      [new T.Color(4, 0.048, 0.029), amber, new T.Color(0.035, 3, 0.99)][i],
      0,
      y,
      0.263,
    )
    m.joint = 0
  }
  return labelled(m)
}
// The kerb is to the right of travel (local -X). Keep the centre
// of the boarding area clear and the roof behind the road edge.
export const platformRoof = { x: -0.62, width: 1.85, length: 5.15 }
export function platformModel(air: boolean) {
  const m = new Model(),
    light = air ? ice : amber
  for (const z of [-2.2, 2.2]) {
    m.drum(-1, 1.57, z, 0.084, 3.14, brass, 0.069, 16)
    m.drum(-1, 0.053, z, 0.197, 0.106, steel, 0.166, 16)
    for (const y of [0.44, 0.51, 2.47, 2.59])
      m.drum(-1, y, z, y < 1 ? 0.147 : 0.104, 0.045, steel, undefined, 16)
    m.drum(-1, 0.55, z, 0.139, 0.11, brass, 0.084, 16)
    for (const x of [-1.26, -0.22]) m.drum(x, 2.99, z, 0.026, 0.29, steel)
    m.drum(-1, 0.24, z, 0.14, 0.48, ink)
    m.box(-0.66, 3.09, z, 1.42, 0.12, 0.105, brass)
  }
  m.part(
    casting(platformRoof.width, 0.15, platformRoof.length, 0.073),
    ink,
    platformRoof.x,
    3.21,
    0,
  )
  // Shallow barrel vault with standing seams and rolled gutters.
  const crown = (r: number, length: number, z: number, paint: number) => {
    const a = 0.52
    const arch = new T.CylinderGeometry(r, r, length, 20, 1, true, Math.PI - a, a * 2).rotateX(
      Math.PI / 2,
    )
    m.part(arch, paint, platformRoof.x, 1.68, z)
  }
  crown(1.81, 5.08, 0, air ? 0x315565 : 0x404359)
  for (let i = -3; i <= 3; i++) crown(1.83, 0.044, i * 0.835, brass)
  for (const z of [-2.54, 2.54]) {
    const edge = new T.Shape()
    edge.moveTo(-0.88, 0)
    edge.quadraticCurveTo(0, 0.46, 0.88, 0)
    edge.closePath()
    const g = new T.ShapeGeometry(edge, 20)
    if (z < 0) g.rotateY(Math.PI)
    m.part(g, steel, platformRoof.x, 3.26, z)
  }
  for (const x of [-1.53, 0.31])
    m.part(new T.CylinderGeometry(0.059, 0.059, 5.15, 12).rotateX(Math.PI / 2), brass, x, 3.254, 0)
  for (let i = -6; i <= 6; i++) m.box(-0.71, 3.118, i * 0.37, 1.49, 0.039, 0.044, steel)
  // Swept braces join the posts to the underside of the canopy.
  for (const z of [-2.2, 2.2]) {
    const brace = new T.QuadraticBezierCurve3(
      new V(-1, 2.56, z),
      new V(-0.94, 3.04, z),
      new V(-0.16, 3.09, z),
    )
    m.part(new T.TubeGeometry(brace, 8, 0.043, 8), brass, 0, 0, 0)
  }
  for (const x of [-1.53, 0.31]) m.box(x, 3.19, 0, 0.042, 0.052, 5.12, light)
  // Joint 18 is smoked safety glass, 19 is varnished timber.
  m.joint = 18
  m.part(casting(0.084, 1.96, 4.42, 0.04), 0x1b3541, -1.055, 1.53, 0)
  m.joint = 0
  for (const y of [0.55, 2.51]) m.part(casting(0.125, 0.067, 4.43, 0.032), steel, -1.05, y, 0)
  // An inset route blade and a recessed downlight beneath the canopy.
  m.part(casting(0.13, 0.34, 1.24, 0.06), ink, -0.98, 2.23, -1.24)
  const blade = new T.PlaneGeometry(1.13, 0.26).rotateY(Math.PI / 2)
  const uv = blade.attributes.uv
  m.joint = air ? 14 : 10
  m.part(blade, ink, -0.91, 2.23, -1.24).setAttribute('label', uv)
  m.joint = 0
  m.part(casting(0.23, 0.062, 3.96, 0.03), steel, -0.35, 3.12, 0)
  m.part(casting(0.116, 0.035, 3.86, 0.016), light, -0.35, 3.08, 0)
  for (const z of [-1.85, -0.63, 0.63, 1.85]) m.drum(-0.99, 1.52, z, 0.035, 1.94, brass)
  m.joint = 19
  // Dished timber seat, tilted back and two continuous bent steel supports.
  for (let j = 0; j < 5; j++)
    m.part(
      casting(0.085, 0.07, 1.83, 0.021),
      j % 2 ? 0x975135 : 0xb06844,
      -0.88 + j * 0.099,
      0.55 + 0.006 * (j - 2) ** 2,
      -0.83,
    )
  for (let j = 0; j < 3; j++)
    m.part(
      casting(0.06, 0.108, 1.83, 0.02).rotateZ(0.13),
      0xa55c38,
      -0.889 - j * 0.017,
      0.77 + j * 0.126,
      -0.83,
    )
  m.joint = 0
  for (const z of [-1.53, -0.15]) {
    const path = new T.CatmullRomCurve3(
      [
        [-0.85, 0.037],
        [-0.61, 0.044],
        [-0.53, 0.11],
        [-0.53, 0.43],
        [-0.61, 0.49],
        [-0.87, 0.49],
        [-0.94, 0.56],
        [-0.952, 0.77],
        [-0.986, 1.06],
      ].map(([x, y]) => new V(x, y, z)),
    )
    m.part(new T.TubeGeometry(path, 20, 0.037, 8), steel, 0, 0, 0)
  }
  // Grab rails curve back to the seat frame.
  for (const z of [-1.628, -0.042])
    m.part(
      new T.TubeGeometry(
        new T.CatmullRomCurve3([
          new V(-0.93, 0.815, z),
          new V(-0.55, 0.81, z),
          new V(-0.496, 0.74, z),
          new V(-0.5, 0.55, z),
        ]),
        12,
        0.026,
        8,
      ),
      brass,
      0,
      0,
      0,
    )
  // Enamel timetable on the waiting side. Keep the centre of the bay open.
  m.part(casting(0.089, 1.11, 0.84, 0.041), brass, -0.917, 1.38, 1.43)
  m.part(casting(0.052, 1.067, 0.795, 0.024), ink, -0.863, 1.38, 1.43)
  const panel = new T.PlaneGeometry(0.72, 0.98).rotateY(Math.PI / 2)
  const mapUV = panel.attributes.uv
  m.joint = 15
  m.part(panel, light, -0.832, 1.38, 1.43).setAttribute('label', mapUV)
  m.joint = 0
  for (const z of [-1.85, -0.63, 0.63, 1.85])
    for (const h of [0.624, 2.44]) m.drum(-0.99, h, z, 0.057, 0.086, steel)
  // Route diagram and backlit poles at both ends.
  m.box(-1, 1.68, 0, 0.15, 0.025, 3.8, light)
  for (let i = -2; i <= 2; i++) {
    m.part(
      new T.TorusGeometry(0.081, 0.016, 6, 24).rotateY(Math.PI / 2),
      brass,
      -0.91,
      1.68,
      i * 0.76,
    )
    m.part(
      new T.CylinderGeometry(0.066, 0.066, 0.04, 24).rotateZ(Math.PI / 2),
      i ? ivory : light,
      -0.91,
      1.68,
      i * 0.76,
    )
  }
  for (const side of [-1, 1]) {
    m.part(casting(1.6, 0.54, 0.14, 0.069), ink, -0.6, 2.78, side * 2.32)
    plate(m, -0.6, 2.78, side * 2.4, 1.45, 0.42, air ? 14 : 10)
  }
  for (const s of [-1, 1])
    for (let i = 0; i < 4; i++) {
      m.box(-0.18, 0.025, s * (3.64 + 0.14 * i), 2.22, 0.025, 0.068, i === 0 ? light : ivory)
    }
  return labelled(m)
}
export function bayMark(air: boolean) {
  const m = new Model(),
    light = air ? ice : amber
  const z = air ? 3.4 : 5
  for (const side of [-1, 1]) {
    m.box(0, 0.023, side * z, 2.7, 0.02, 0.08, ivory)
    for (const x of [-1.34, 1.34]) {
      m.box(x, 0.023, side * (z - 0.46), 0.083, 0.02, 0.94, light)
      for (let j = 1; j <= 3; j++)
        m.box(x, 0.023, (side * j * (z - 1)) / 4, 0.06, 0.02, 0.23, ivory)
    }
  }
  return m.finish()
}
export function worksModel() {
  const m = new Model()
  for (const x of [-0.8, 0.8]) {
    m.box(x, 0.061, 0, 0.364, 0.122, 0.69, rubber)
    m.box(x, 0.155, 0, 0.216, 0.087, 0.51, steel)
    m.drum(x, 1.039, 0, 0.143, 0.081, ink)
    m.drum(x, 1.237, 0, 0.113, 0.038, steel)
    for (const z of [-0.25, 0.25]) m.rod(new V(x, 0.15, z), new V(x, 0.54, 0), 0.026, steel)
    m.box(x, 0.44, 0, 0.15, 0.88, 0.32, ink)
    m.joint = 6
    m.drum(x, 1.12, 0, 0.114, 0.22, amber)
    m.joint = 0
  }
  for (const y of [0.52, 1.04]) m.box(0, y, 0, 2.3, 0.046, 0.151, steel)
  for (const x of [-1.11, 1.11]) m.box(x, 0.78, 0, 0.067, 0.53, 0.147, ink)
  m.box(0, 0.78, 0, 2.24, 0.5, 0.1, ivory)
  for (let j = -3; j <= 3; j++)
    m.part(new T.BoxGeometry(0.15, 0.49, 0.108).rotateZ(-0.42), 0xcc4220, 0.29 * j, 0.78, 0)
  return m.finish()
}

export function robot() {
  const m = new Model()
  loft(m, ink, [
    [0.103, 0.245, -0.32, 0.32],
    [0.29, 0.342, -0.42, 0.42],
    [0.355, 0.338, -0.436, 0.436],
  ])
  loft(m, 0xb9b6a4, [
    [0.32, 0.316, -0.419, 0.419],
    [0.52, 0.36, -0.467, 0.467],
    [0.598, 0.354, -0.46, 0.46],
  ])
  loft(m, 0x101624, [
    [0.59, 0.359, -0.465, 0.465],
    [0.694, 0.354, -0.46, 0.46],
  ])
  loft(m, 0xd89137, [
    [0.701, 0.349, -0.453, 0.453],
    [0.76, 0.305, -0.404, 0.404],
  ])
  m.box(0, 0.764, 0, 0.228, 0.012, 0.071, ink)
  m.box(0, 0.284, 0.423, 0.478, 0.075, 0.047, rubber)
  for (const s of [-1, 1]) {
    m.box(s * 0.178, 0.633, 0.467, 0.117, 0.018, 0.017, ice)
    m.box(s * 0.176, 0.631, -0.466, 0.116, 0.027, 0.017, new T.Color(1.56, 0.04, 0.01))
    m.part(
      new T.CylinderGeometry(0.043, 0.043, 0.023, 12).rotateX(Math.PI / 2),
      steel,
      s * 0.059,
      0.643,
      0.465,
    )
    m.part(
      new T.CylinderGeometry(0.031, 0.031, 0.025, 12).rotateX(Math.PI / 2),
      ink,
      s * 0.059,
      0.643,
      0.468,
    )
    for (const z of [-0.26, 0, 0.26]) {
      for (const [r, w, c] of [
        [0.128, 0.108, rubber],
        [0.084, 0.119, steel],
        [0.057, 0.129, ink],
        [0.021, 0.134, brass],
      ])
        m.part(new T.CylinderGeometry(r, r, w, 16).rotateZ(Math.PI / 2), c, s * 0.33, 0.128, z)
    }
    for (let i = -2; i <= 2; i++) m.box(s * 0.354, 0.521, i * 0.048, 0.018, 0.054, 0.023, ink)
    m.box(s * 0.354, 0.65, 0.27, 0.021, 0.024, 0.106, amber)
  }
  return m.finish()
}
