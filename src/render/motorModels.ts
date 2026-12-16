import * as T from 'three'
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
  g.computeVertexNormals()
  m.part(g, paint, 0, 0, 0)
}
function wheel(m: Model, x: number, z: number, r: number, bike = false) {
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
  ring(0, r, 0.29, rubber)
  ring(0, r * 0.71, 0.304, steel)
  ring(0, r * 0.56, 0.32, ink)
  ring(0, r * 0.23, 0.35, brass)
  for (const s of bike ? [-1, 1] : [side]) {
    for (let i = 0; i < 3; i++)
      m.part(
        new T.BoxGeometry(0.02, r * 1.1, 0.047).rotateX((Math.PI * i) / 3),
        ivory,
        x + 0.163 * s,
        r,
        z,
      )
  }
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
    wheel(m, 0, s * 0.78, 0.35, true)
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
export function motorModel(kind: Kind) {
  const m = new Model()
  if (kind === 'bike') return bike(m)
  const [length, width, h] = cfg.fleet[kind],
    x = width / 2,
    z = length / 2
  const bus = kind === 'bus',
    cab = kind === 'taxi',
    sport = kind === 'coupe',
    car = cab || sport,
    truck = kind === 'freight',
    sweeper = kind === 'sweeper'
  const r = car ? 0.345 : truck || bus ? 0.48 : 0.39
  const belt = car ? h * 0.62 : 1.16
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
  m.joint = 1
  loft(m, ivory, [
    [0.28, x - 0.17, rear + 0.13, z - 0.17],
    [0.46, x, rear, z],
    [belt - 0.14, x, rear, z],
    [belt, x - 0.055, rear + 0.09, z - 0.18],
  ])
  const roof = car ? h - (cab ? 0.19 : 0.06) : truck ? h - 0.64 : h - 0.16
  const tail = car ? -z * (cab ? 0.73 : 0.88) : rear + 0.08
  const wind = car ? z * 0.53 : z - 0.16
  const end = wind - (car ? 0.76 : 0.22)
  const start = tail + (sport ? 0.99 : cab ? 0.42 : 0.14)
  const top = x - (car ? 0.25 : 0.12)
  m.joint = 2
  loft(m, 0x183149, [
    [belt - 0.035, x - 0.075, tail, wind],
    [roof - 0.08, top, start, end],
  ])
  m.joint = 1
  loft(m, ivory, [
    [roof - 0.09, top + 0.035, start - 0.045, end + 0.04],
    [roof + 0.005, top - 0.045, start + 0.05, end - 0.06],
  ])
  m.joint = 0
  if (!car && !bus && !truck) {
    m.joint = 1
    m.box(0, (belt + roof) / 2, -0.82, width - 0.09, roof - belt + 0.04, length - 1.72, ivory)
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
    plate(m, 0, h - 0.45, z - 0.33, 1.9, 0.36, 10)
    plate(m, 0, h - 0.46, -z + 0.155, 1.76, 0.36, 10)
    m.box(0, h - 0.01, -1, 1.43, 0.22, 3.18, steel)
    for (let i = 0; i < 7; i++) m.box(0, h + 0.1, -2.3 + i * 0.42, 1.22, 0.042, 0.12, ink)
  }
  for (const side of [-1, 1]) {
    const sx = side * x
    // Front and rear window pillars, mirrors and sill trim.
    for (const [a, b] of [
      [wind, end],
      [tail, start],
    ])
      m.rod(
        new V(side * (x - 0.12), belt, a - 0.026),
        new V(side * (top - 0.08), roof - 0.06, b + (b === end ? -0.08 : 0.08)),
        0.058,
        brass,
      )
    m.box(sx * 0.99, belt + 0.16, wind - 0.3, 0.25, 0.13, 0.24, steel)
    m.box(sx, 0.49, truck ? z - 1.15 : 0, 0.035, 0.045, truck ? 1.8 : length - 0.48, brass)
    if (car) {
      m.rod(
        new V(side * (x - 0.055), belt, -0.28),
        new V(side * top, roof - 0.06, -0.31),
        0.052,
        ink,
      )
      m.box(sx, belt - 0.18, -0.19, 0.045, 0.035, 0.26, ivory)
      if (cab)
        for (let j = 0; j < 18; j++)
          m.box(sx, 0.63 + (j % 2) * 0.105, -1.8 + j * 0.2, 0.024, 0.108, 0.194, ink)
      if (sport) {
        m.box(sx, 0.32, 0, 0.08, 0.048, 2.35, ice)
        m.box(0.66 * side, 1.04, -z + 0.23, 0.085, 0.36, 0.12, ink)
      }
    } else {
      m.box(sx, 0.91, 0, 0.04, 0.13, length - 0.54, kind === 'rescue' ? 0xe24921 : brass)
      if (bus) {
        for (let i = 0; i < 7; i++) {
          const p = -3.49 + i * 1.09
          m.box(side * (x - 0.075), 2.01, p, 0.1, 1.75, 0.078, ink)
          m.box(side * (x - 0.068), 2.05, p + 0.49, 0.04, 1.24, 0.94, new T.Color(0.94, 0.51, 0.19))
          if (i % 3 !== 0) {
            m.ball(side * (x - 0.038), 2.08, p + 0.5, 0.052, 0.17, 0.15, ink)
            m.box(side * (x - 0.032), 1.66, p + 0.5, 0.08, 0.55, 0.38, ink)
          }
        }
        if (side < 0) {
          m.box(sx, 1.5, 3.55, 0.05, 2.31, 1.14, ink)
          for (const d of [-1, 1]) {
            m.joint = 8 * d
            m.box(sx - 0.04, 1.5, 3.55 + d * 0.28, 0.055, 2.32, 0.54, steel)
            m.box(sx - 0.074, 1.69, 3.55 + d * 0.28, 0.024, 1.74, 0.42, 0x0c1c29)
            m.joint = 0
          }
        }
      } else if (!truck) {
        for (let i = 0; i < 3; i++)
          m.part(
            new T.BoxGeometry(0.04, 0.67, 0.17).rotateX(-0.44),
            kind === 'rescue' ? 0xef4123 : ivory,
            sx * 0.98,
            1.71,
            -1.33 + i * 0.32,
          )
      }
    }
    for (const wheelZ of truck ? [-z + 0.85, -z + 1.9, z - 0.95] : [-z * 0.64, z * 0.64])
      wheel(m, side * (x - 0.115), wheelZ, r)
    for (const dir of [-1, 1]) {
      const y = car ? 0.57 : 0.72
      m.box(sx * 0.61, y, dir * z, width * 0.29, 0.205, 0.052, ink)
      m.joint = dir === 1 ? 3 : 4
      for (let i = 0; i < (sport ? 3 : 2); i++)
        m.box(
          sx * (0.42 + i * 0.17),
          y,
          dir * (z + 0.034),
          0.138,
          sport ? 0.092 : 0.133,
          0.03,
          ivory,
        )
      m.joint = 5
      m.box(sx * 0.81, y - 0.148, dir * z, 0.26, 0.047, 0.051, amber)
      m.joint = 0
    }
  }
  m.joint = 9
  for (const side of [-1, 1]) m.box(side * 0.38, 0.45, -z - 0.024, 0.146, 0.057, 0.027, ivory)
  m.joint = 0
  m.box(0, 0.48, z, 0.69, 0.19, 0.03, ink)
  for (let i = 0; i < 3; i++) m.box(0, 0.425 + i * 0.06, z + 0.022, 0.62, 0.015, 0.015, brass)
  plate(m, 0, 0.49, -z - 0.024, 0.49, 0.157, 12)
  if (sport) m.box(0, 1.2, -z + 0.24, 1.84, 0.065, 0.27, steel)
  if (cab) {
    m.box(0, roof + 0.094, 0, 0.77, 0.194, 0.26, ink)
    for (const s of [-1, 1]) plate(m, 0, roof + 0.097, s * 0.14, 0.73, 0.18, 11)
  }
  if (kind === 'rescue' || sweeper) {
    for (const s of [-1, 1]) {
      m.joint = 6
      m.box(
        s * 0.43,
        roof + 0.1,
        0.13,
        0.76,
        0.17,
        0.24,
        sweeper ? amber : s > 0 ? new T.Color(3, 0.04, 0.02) : ice,
      )
    }
    m.joint = 0
  }
  if (sweeper)
    for (const s of [-1, 1]) {
      m.drum(s * 0.76, 0.15, z, 0.49, 0.22, ink, 0.32)
      m.drum(s * 0.76, 0.27, z, 0.33, 0.05, brass)
    }
  return labelled(m)
}
function labelled(m: Model) {
  for (const g of m.parts)
    if (!g.attributes.label)
      g.setAttribute(
        'label',
        new T.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2),
      )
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
export function signalModel() {
  const m = new Model()
  m.drum(0, 1.9, 0, 0.075, 3.8, steel)
  m.drum(0, 0.4, 0, 0.16, 0.8, ink, 0.118)
  m.box(0, 3.32, 0.06, 0.53, 1.47, 0.34, ink)
  for (let i = 0; i < 3; i++) {
    m.joint = 20 + i
    m.part(
      new T.CylinderGeometry(0.172, 0.172, 0.046, 12).rotateX(Math.PI / 2),
      [new T.Color(4, 0.048, 0.029), amber, new T.Color(0.035, 3, 0.99)][i],
      0,
      3.78 - 0.455 * i,
      0.246,
    )
    m.joint = 0
    m.box(0, 4 - 0.455 * i, 0.31, 0.5, 0.043, 0.28, brass)
  }
  return m.finish()
}
// The kerb is to the right of travel (local -X). Keep the centre
// of the boarding area clear and the roof behind the road edge.
export function platformModel(air: boolean) {
  const m = new Model(),
    light = air ? ice : amber
  for (const z of [-2.2, 2.2]) {
    m.drum(-1, 1.57, z, 0.075, 3.14, brass)
    m.drum(-1, 0.24, z, 0.14, 0.48, ink)
    m.box(-0.66, 3.09, z, 1.42, 0.12, 0.105, brass)
  }
  m.box(-0.62, 3.21, 0, 1.85, 0.15, 5.15, ink)
  for (const x of [-1.53, 0.31]) m.box(x, 3.19, 0, 0.042, 0.052, 5.12, light)
  m.box(-1.055, 1.53, 0, 0.084, 1.96, 4.42, 0x1b3541)
  for (const z of [-1.85, -0.63, 0.63, 1.85]) m.box(-0.99, 1.52, z, 0.07, 1.94, 0.06, brass)
  for (let j = 0; j < 5; j++) m.box(-0.88 + j * 0.099, 0.56, -0.83, 0.083, 0.095, 1.83, 0xb06844)
  for (const z of [-1.53, -0.15]) m.box(-0.68, 0.27, z, 0.36, 0.54, 0.09, steel)
  // Route diagram and backlit poles at both ends.
  m.box(-1, 1.68, 0, 0.15, 0.025, 3.8, light)
  for (let i = -2; i <= 2; i++)
    m.part(
      new T.CylinderGeometry(0.078, 0.078, 0.04, 10).rotateZ(Math.PI / 2),
      i ? ivory : light,
      -0.91,
      1.68,
      i * 0.76,
    )
  for (const side of [-1, 1]) {
    m.box(-0.6, 2.78, side * 2.32, 1.6, 0.54, 0.14, ink)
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
    m.box(x, 0.44, 0, 0.15, 0.88, 0.32, ink)
    m.joint = 6
    m.drum(x, 1.12, 0, 0.114, 0.22, amber)
    m.joint = 0
  }
  m.box(0, 0.78, 0, 2.24, 0.5, 0.1, ivory)
  for (let j = -3; j <= 3; j++)
    m.part(new T.BoxGeometry(0.15, 0.52, 0.13).rotateZ(-0.42), 0xcc4220, 0.29 * j, 0.78, 0)
  return m.finish()
}
