import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { Rng } from '../core/seed.ts'

// Bake parts into a single coloured mesh per model. Joints are signed
// for left/right legs, the canopy, the rotors and the plant tips.
const V = T.Vector3
const steel = 0x435a76,
  black = 0x141b30,
  brass = 0xb97648
const amber = new T.Color(1.8, 0.47, 0.08),
  cyan = new T.Color(0.035, 1.25, 1.65)
type Paint = number | T.Color
class Model {
  parts: T.BufferGeometry[] = []
  joint = 0
  part(g: T.BufferGeometry, paint: Paint, x: number, y: number, z: number) {
    const color = new T.Color(paint)
    const n = g.attributes.position.count
    const colors = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) color.toArray(colors, 3 * i)
    g.setAttribute('color', new T.BufferAttribute(colors, 3))
    g.setAttribute('joint', new T.BufferAttribute(new Float32Array(n).fill(this.joint), 1))
    g.deleteAttribute('uv')
    this.parts.push(g.translate(x, y, z))
    return g
  }
  box(x: number, y: number, z: number, w: number, h: number, d: number, c: Paint) {
    return this.part(new T.BoxGeometry(w, h, d), c, x, y, z)
  }
  drum(x: number, y: number, z: number, r: number, h: number, c: Paint, top = r, sides = 10) {
    return this.part(new T.CylinderGeometry(top, r, h, sides), c, x, y, z)
  }
  ball(x: number, y: number, z: number, w: number, h: number, d: number, c: Paint) {
    return this.part(new T.SphereGeometry(1, 9, 6).scale(w, h, d), c, x, y, z)
  }
  rod(a: T.Vector3, b: T.Vector3, r: number, c: Paint) {
    const mid = a.clone().lerp(b, 0.5)
    const g = new T.CylinderGeometry(r, r, a.distanceTo(b), 6)
    g.applyQuaternion(
      new T.Quaternion().setFromUnitVectors(new V(0, 1, 0), b.clone().sub(a).normalize()),
    )
    this.part(g, c, mid.x, mid.y, mid.z)
  }
  finish() {
    return mergeGeometries(this.parts)
  }
}

export function commuter(umbrella: boolean) {
  const m = new Model()
  const coat = umbrella ? 0x594665 : 0x325063
  for (const side of [-1, 1]) {
    m.joint = side
    m.drum(side * 0.108, 0.43, 0, 0.066, 0.72, black, 0.096)
    m.ball(side * 0.108, 0.075, 0.043, 0.085, 0.078, 0.15, 0x17141d)
    m.box(side * 0.108, 0.027, 0.048, 0.16, 0.05, 0.27, 0x292437)
  }
  m.joint = 0
  m.drum(0, 0.94, 0, 0.29, 0.74, coat, 0.209).scale(1, 1, 0.71)
  m.ball(0, 1.32, 0, 0.258, 0.14, 0.168, coat)
  m.drum(0, 1.44, 0, 0.163, 0.14, 0x99494c, 0.17)
  m.ball(0, 1.615, 0.034, 0.126, 0.163, 0.14, 0x815857)
  m.ball(0, 1.647, -0.028, 0.15, 0.185, 0.15, black)
  m.ball(0, 1.72, 0.066, 0.14, 0.08, 0.11, black)
  m.box(0, 1.56, 0.151, 0.178, 0.077, 0.045, 0x26364b)
  m.box(0, 1.15, -0.179, 0.297, 0.396, 0.156, black)
  m.box(0, 1.21, -0.26, 0.27, 0.023, 0.012, 0x958489)
  m.box(0, 0.944, 0.195, 0.019, 0.59, 0.02, 0xad8390)
  m.drum(0, 0.64, 0, 0.284, 0.021, 0x9b7285, 0.284).scale(1, 1, 0.72)
  for (const side of [-1, 1]) {
    const hand = new V(side * 0.166, side === 1 && umbrella ? 1.23 : 1.07, 0.31)
    const elbow = new V(side * 0.285, 1.02, 0.035)
    m.rod(new V(side * 0.197, 1.33, 0), elbow, 0.085, coat)
    m.rod(elbow, hand, 0.073, coat)
    m.ball(hand.x, hand.y, hand.z, 0.066, 0.078, 0.061, black)
  }
  if (!umbrella) {
    m.box(0, 1.1, 0.327, 0.18, 0.11, 0.026, black)
    m.box(0, 1.11, 0.309, 0.16, 0.089, 0.014, cyan)
    m.box(0, 1.084, 0.344, 0.1, 0.018, 0.01, 0x7aabbb)
  } else {
    m.rod(new V(0.16, 1.1, 0.31), new V(0, 2.21, 0.1), 0.013, steel)
    m.joint = 3
    const ribs = 10
    const point = (i: number, r: number, y: number) =>
      new V(Math.sin((i * Math.PI * 2) / ribs) * r, y, 0.1 + Math.cos((i * Math.PI * 2) / ribs) * r)
    for (let i = 0; i < ribs; i++) {
      const vertices = [
        point(i, 0, 2.225),
        point(i, 0.44, 2.143),
        point(i + 1, 0.44, 2.143),
        point(i, 0.794, 1.94),
        point(i + 1, 0.794, 1.94),
      ]
      const g = new T.BufferGeometry().setFromPoints(vertices)
      g.setIndex([0, 1, 2, 1, 3, 4, 1, 4, 2])
      g.computeVertexNormals()
      m.part(g, i % 2 ? 0xb83256 : 0x892249, 0, 0, 0)
      m.rod(vertices[1], vertices[3], 0.008, 0xe67963)
      m.rod(vertices[3], vertices[4], 0.009, 0xff9966)
    }
    m.drum(0, 2.24, 0.1, 0.029, 0.071, black)
  }
  return m.finish()
}

export function garden() {
  const m = new Model()
  const rng = new Rng(0x6091)
  const wood = 0x88513b
  // The back of the terrace faces the parapet. Keep a seat and aisle
  // between the climbing plants and the low hydroponic troughs.
  m.box(0, 0.033, 0, 7.5, 0.064, 3.18, black)
  m.joint = 5
  for (let i = -9; i <= 9; i++)
    m.part(
      new T.BoxGeometry(0.362, 0.028, 3.06, 1, 1, 12),
      i % 2 ? 0x624250 : 0x583540,
      i * 0.386,
      0.073,
      0,
    )
  m.joint = 0
  for (let j = -1; j <= 1; j++) m.box(0, 0.74 + 0.34 * j, -1.47, 7.3, 0.046, 0.048, steel)
  for (const s of [-1, 1]) {
    m.box(s * 3, 0.41, 0, 1.08, 0.69, 2.93, steel)
    m.box(s * 3, 0.77, 0, 1.17, 0.096, 3.01, black)
    m.box(s * 3, 0.736, 1.48, 1, 0.043, 0.05, cyan)
    m.box(s * 2.43, 0.62, 0, 0.046, 0.042, 2.8, cyan)
    m.box(s * 2.28, 1.53, -1.31, 0.094, 2.9, 0.094, steel)
    m.box(s * 2.28, 2.89, -0.63, 0.11, 0.11, 1.62, steel)
    m.box(s * 2.28, 2.822, -0.66, 0.068, 0.032, 1.35, amber)
    m.box(s * 1.37, 0.28, -0.52, 0.12, 0.43, 0.65, black)
    m.box(s * 1.37, 0.84, -0.89, 0.091, 0.8, 0.1, black)
  }
  for (let i = 0; i < 4; i++) m.box(0, 0.519, -0.78 + i * 0.175, 3.22, 0.09, 0.149, wood)
  m.box(0, 0.439, -0.25, 2.81, 0.037, 0.025, amber)
  for (let i = 0; i < 3; i++) m.box(0, 0.76 + i * 0.19, -0.88, 3.22, 0.16, 0.07, wood)
  m.box(0, 2.97, -1.3, 5.15, 0.14, 0.12, black)
  for (let i = 0; i < 9; i++) {
    const x = (i - 4) * 0.51
    const h = 2.78 - 0.25 * Math.cos(x * 0.75)
    if (i > 0)
      m.rod(
        new V(x - 0.51, 2.78 - 0.25 * Math.cos((x - 0.51) * 0.75), -1.2),
        new V(x, h, -1.2),
        0.012,
        black,
      )
    if (i === 0 || i === 8)
      m.rod(new V(Math.sign(x) * 2.28, 2.96, -1.3), new V(x, h, -1.2), 0.012, black)
    m.ball(x, h - 0.054, -1.2, 0.05, 0.07, 0.05, amber)
  }
  // Pointed, folded leaves grow in rosettes around each stem.
  const greens = [0x379477, 0x8abc63, 0x39b18a, 0x197457, 0x93c955]
  function rosette(p: T.Vector3, size: number) {
    m.joint = 6
    for (let i = 0; i < 11; i++) {
      const a = i * 2.4 + rng.double() * 0.4
      const ray = new V(Math.sin(a), 0, Math.cos(a))
      const across = new V(ray.z, 0, -ray.x).multiplyScalar(size * 0.17)
      const mid = ray
        .clone()
        .multiplyScalar(size * 0.5)
        .setY(size * 0.39)
      const tip = ray
        .multiplyScalar(size * rng.range(0.65, 1.13))
        .setY(size * rng.range(-0.22, 0.84))
      const leaf = new T.BufferGeometry().setFromPoints([
        new V(),
        mid.clone().add(across),
        mid.clone().sub(across),
        mid.clone().add(new V(0, 0.084 * size, 0)),
        tip,
      ])
      leaf.setIndex([0, 1, 3, 0, 3, 2, 1, 4, 3, 3, 4, 2])
      leaf.computeVertexNormals()
      m.part(leaf, greens[rng.int(greens.length)], p.x, p.y, p.z)
    }
    m.joint = 0
  }
  for (const s of [-1, 1]) {
    for (let i = 0; i < 7; i++) rosette(new V(s * 3, 0.82, i * 0.405 - 1.2), rng.range(0.42, 0.72))
    const root = new V(s * 3, 0.77, -0.51)
    for (let i = 0; i < 6; i++) {
      const h = rng.range(0.77, s === 1 ? 1.89 : 2.5)
      const top = root.clone().add(new V(rng.range(-0.49, 0.49), h, rng.range(-0.67, 0.77)))
      m.rod(root, top, 0.034, 0x635035)
      rosette(top, 0.72)
    }
    for (let i = 0; i < 8; i++) {
      const x = s * (2.64 + rng.double() * 0.6),
        z = 0.1 + rng.double() * 1.22
      const height = rng.range(1.04, 1.45)
      m.rod(new V(x, 0.8, z), new V(x, height, z), 0.012, 0x2b6556)
      for (let j = 0; j < 5; j++)
        m.ball(
          x + 0.067 * Math.sin(j * 1.257),
          height,
          z + 0.067 * Math.cos(j * 1.257),
          0.058,
          0.043,
          0.065,
          i % 2 ? 0xff6289 : 0xf9b454,
        )
      m.ball(x, height + 0.035, z, 0.039, 0.036, 0.039, amber)
    }
  }
  return m.finish()
}

export function dock() {
  const m = new Model()
  m.box(0, -0.18, 0, 2.75, 0.31, 2.47, steel)
  m.box(0, -0.01, 0, 2.72, 0.04, 2.42, black)
  m.drum(0, 0.018, 0, 0.92, 0.014, cyan, 0.92, 24)
  m.drum(0, 0.028, 0, 0.86, 0.012, black, 0.86, 24)
  for (const s of [-1, 1]) {
    m.box(s * 1.28, 0.07, 0, 0.073, 0.14, 2.42, amber)
    m.box(s * 1.15, -0.42, 0, 0.14, 0.26, 2.42, black)
    m.rod(new V(s * 1.15, -0.45, 1), new V(s * 1.15, -1.62, -2.52), 0.074, steel)
    m.box(s * 1.15, -0.18, -1.92, 0.15, 0.22, 1.67, steel)
    m.box(s * 1.16, 0.4, -1.01, 0.13, 0.8, 0.13, black)
    m.box(s * 1.16, 0.82, -1.01, 0.095, 0.078, 0.095, cyan)
  }
  m.box(0, -0.14, 1.24, 2.48, 0.06, 0.02, cyan)
  return m.finish()
}
export function courier() {
  const m = new Model()
  m.box(0, 0, 0, 0.88, 0.263, 0.68, 0xd28835)
  m.box(0, 0.156, 0, 0.72, 0.091, 0.59, black)
  m.box(0, 0.016, 0.348, 0.64, 0.109, 0.056, black)
  m.box(0, 0.029, 0.379, 0.52, 0.036, 0.016, cyan)
  for (const s of [-1, 1]) {
    m.box(s * 0.447, 0, 0, 0.035, 0.184, 0.52, black)
    m.box(s * 0.467, 0.038, 0, 0.012, 0.04, 0.4, amber)
    m.box(s * 0.19, -0.166, 0, 0.065, 0.138, 0.256, steel)
    for (let j = 0; j < 4; j++)
      m.box(s * 0.469, -0.049, j * 0.084 - 0.126, 0.015, 0.033, 0.038, steel)
    m.box(s * 0.38, -0.58, 0, 0.07, 0.062, 0.89, black)
    for (const d of [-1, 1]) {
      m.rod(new V(s * 0.28, -0.1, d * 0.22), new V(s * 0.38, -0.57, d * 0.37), 0.036, steel)
      const x = s * 0.68,
        z = d * 0.57
      m.rod(new V(s * 0.29, 0.02, d * 0.19), new V(x, 0.074, z), 0.078, black)
      m.drum(x, 0.11, z, 0.33, 0.14, steel, 0.33, 16)
      m.drum(x, 0.19, z, 0.291, 0.024, black, 0.291, 16)
      m.drum(x, 0.21, z, 0.084, 0.07, brass)
      m.box(x, 0.12, z + d * 0.329, 0.16, 0.047, 0.034, d === 1 ? cyan : amber)
      m.joint = 4
      m.box(x, 0.218, z, 0.544, 0.024, 0.074, 0x94bbd2)
      m.joint = 0
    }
  }
  return m.finish()
}
export function parcel() {
  const m = new Model()
  m.box(0, 0, 0, 0.56, 0.38, 0.48, brass)
  m.box(0, 0.01, 0, 0.081, 0.381, 0.485, 0xffbc71)
  m.box(0.15, 0.02, 0.247, 0.123, 0.093, 0.014, 0xffe9bc)
  return m.finish()
}
