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
export class Model {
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

// Cast iron tram stop. The enamel plate and clock use the same material as the base.
export function stopClock() {
  const m = new Model()
  m.drum(0, 0.32, 0, 0.181, 0.64, black, 0.119)
  m.drum(0, 1.41, 0, 0.067, 1.61, steel)
  for (const [y, r] of [
    [0.048, 0.205],
    [0.52, 0.143],
    [0.641, 0.131],
    [0.84, 0.087],
    [1.82, 0.087],
    [2, 0.101],
  ])
    m.drum(0, y, 0, r, 0.054, brass)
  m.box(0, 1.36, 0.074, 0.644, 0.917, 0.14, black)
  m.box(0, 1.36, 0.15, 0.612, 0.88, 0.026, brass)
  m.joint = 7
  m.box(0, 1.36, 0.173, 0.568, 0.827, 0.024, black)
  m.joint = 0
  const disc = (r: number, z: number, depth: number, c: Paint) =>
    m.part(new T.CylinderGeometry(r, r, depth, 32).rotateX(Math.PI / 2), c, 0, 2.31, z)
  disc(0.345, 0, 0.208, black)
  disc(0.316, 0.11, 0.042, brass)
  disc(0.288, 0.134, 0.018, new T.Color(1.26, 0.723, 0.284))
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6
    m.part(
      new T.BoxGeometry(0.019, i % 3 ? 0.04 : 0.074, 0.012).rotateZ(-a),
      black,
      0.247 * Math.sin(a),
      2.31 + 0.247 * Math.cos(a),
      0.15,
    )
  }
  m.rod(new V(0, 2.31, 0.17), new V(-0.132, 2.38, 0.17), 0.017, black)
  m.rod(new V(0, 2.31, 0.17), new V(0.167, 2.448, 0.17), 0.012, black)
  disc(0.032, 0.184, 0.025, brass)
  m.drum(0, 2.676, 0, 0.059, 0.064, brass)
  m.ball(0, 2.741, 0, 0.066, 0.064, 0.066, black)
  // A takeaway cup on the paving and a folded ticket.
  m.drum(0.252, 0.088, 0.133, 0.048, 0.176, 0xa94b2f, 0.069)
  m.drum(0.252, 0.179, 0.133, 0.074, 0.019, 0xc9b898)
  m.box(0.23, 0.012, 0.295, 0.116, 0.009, 0.087, 0xb19f86)
  return m.finish()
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
  // Shoulder piping, scarf tails and brass closures.
  for (const side of [-1, 1]) {
    m.rod(new V(side * 0.19, 1.34, 0.085), new V(side * 0.146, 1.1, 0.169), 0.018, 0x8d6852)
    m.rod(new V(side * 0.145, 1.09, 0.163), new V(side * 0.206, 0.81, 0.137), 0.018, black)
  }
  for (let i = 0; i < 4; i++) m.ball(0.05, 0.72 + i * 0.105, 0.196, 0.013, 0.013, 0.011, brass)
  m.box(-0.081, 1.311, 0.177, 0.082, 0.27, 0.045, 0x943931)
  m.drum(0, 1.708, 0.007, 0.17, 0.049, 0x392c33, 0.146)
  m.ball(0, 1.703, 0.167, 0.034, 0.024, 0.012, brass)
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
    const rimDepth = 3.01
    m.box(s * 3, 0.77, 0, 1.17, 0.096, rimDepth, black)
    // Stand the diffuser proud of the rim. A flush face fights it for depth.
    m.box(s * 3, 0.766, rimDepth / 2 + 0.015, 1, 0.043, 0.05, cyan)
    for (const end of [-1, 1]) {
      const corner = s * 3 + end * 0.463
      m.box(corner, 0.395, 1.473, 0.077, 0.632, 0.048, black)
      m.box(corner, 0.76, 1.531, 0.096, 0.111, 0.051, brass)
      m.drum(corner, 0.385, 1.505, 0.028, 0.55, brass)
    }
    m.rod(new V(s * 1.37, 0.816, -0.82), new V(s * 1.37, 0.816, -0.22), 0.034, brass)
    m.drum(s * 1.37, 0.669, -0.24, 0.029, 0.287, brass)
    m.ball(s * 1.37, 0.813, -0.24, 0.046, 0.046, 0.046, brass)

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
  m.joint = 8 // Painted landing deck
  m.box(0, -0.01, 0, 2.72, 0.04, 2.42, black)
  m.joint = 0
  m.drum(0, 0.018, 0, 0.92, 0.014, cyan, 0.92, 24)
  m.drum(0, 0.028, 0, 0.86, 0.012, black, 0.86, 24)
  for (const s of [-1, 1]) {
    // Recessed amber guide lamps between steel crash rails.
    m.box(s * 1.27, 0.06, 0, 0.146, 0.118, 2.37, black)
    for (const z of [-0.81, 0, 0.81]) {
      m.box(s * 1.27, 0.126, z, 0.083, 0.032, 0.68, amber)
      m.box(s * 1.392, -0.163, z, 0.054, 0.19, 0.62, 0x253143)
    }
    for (const z of [-1.13, -0.407, 0.407, 1.13])
      m.box(s * 1.27, 0.083, z, 0.19, 0.157, 0.061, brass)
    m.box(s * 0.885, -0.171, 1.256, 0.35, 0.227, 0.081, black)
    for (let i = 0; i < 4; i++)
      m.box(s * (0.769 + i * 0.076), -0.17, 1.307, 0.034, 0.142, 0.038, brass)
    m.rod(new V(s * 1.16, 0.186, -1.01), new V(s * 0.77, 0.035, -1.01), 0.033, brass)
    m.drum(s * 1.16, 0.162, -1.01, 0.127, 0.308, steel)
    m.drum(s * 1.16, 0.736, -1.01, 0.104, 0.083, brass)
    m.drum(s * 1.16, 0.918, -1.01, 0.101, 0.039, brass)
    m.box(s * 1.15, -0.42, 0, 0.14, 0.26, 2.42, black)
    m.rod(new V(s * 1.15, -0.45, 1), new V(s * 1.15, -1.62, -2.52), 0.074, steel)
    m.box(s * 1.15, -0.18, -1.92, 0.15, 0.22, 1.67, steel)
    m.box(s * 1.16, 0.4, -1.01, 0.13, 0.8, 0.13, black)
    m.drum(s * 1.16, 0.845, -1.01, 0.078, 0.156, cyan)
  }
  m.box(0, -0.16, 1.254, 1.33, 0.15, 0.066, black)
  m.box(0, -0.14, 1.295, 1.18, 0.046, 0.024, cyan)
  return m.finish()
}
export function courier() {
  const m = new Model()
  m.box(0, 0, 0, 0.88, 0.263, 0.68, 0xd28835)
  m.box(0, 0.156, 0, 0.72, 0.091, 0.59, black)
  m.drum(0, 0.204, 0, 0.241, 0.067, brass, 0.187, 16)
  m.drum(0, 0.245, 0, 0.152, 0.041, steel, 0.102, 16)
  m.ball(0, 0.268, 0, 0.063, 0.056, 0.063, amber)
  for (const s of [-1, 1]) {
    m.box(0.322 * s, 0.111, 0, 0.054, 0.197, 0.696, brass)
    m.rod(new V(s * 0.374, 0.055, -0.28), new V(s * 0.39, 0.372, -0.32), 0.014, steel)
    m.ball(s * 0.39, 0.372, -0.32, 0.028, 0.028, 0.028, amber)
    m.box(0.375 * s, -0.548, 0, 0.106, 0.11, 0.18, brass)
  }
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
      m.drum(x, 0.179, z, 0.337, 0.029, brass, 0.337, 16)
      m.drum(x, 0.19, z, 0.291, 0.024, black, 0.291, 16)
      m.drum(x, 0.238, z, 0.084, 0.112, brass)
      m.box(x, 0.12, z + d * 0.329, 0.16, 0.047, 0.034, d === 1 ? cyan : amber)
      for (let i = 0; i < 3; i++) {
        const a = (i * Math.PI * 2) / 3
        m.rod(
          new V(x, 0.286, z),
          new V(x + 0.31 * Math.sin(a), 0.266, z + 0.31 * Math.cos(a)),
          0.016,
          steel,
        )
      }
      m.part(new T.CylinderGeometry(0.331, 0.331, 0.084, 16, 1, true), steel, x, 0.236, z)
      m.joint = 4
      m.box(x, 0.218, z, 0.544, 0.024, 0.074, 0x94bbd2)
      m.joint = 0
    }
  }
  return m.finish()
}
// A complete counter setting shares one instanced mesh across all kitchens.
export function tableware() {
  const m = new Model()
  const ivory = 0xf4d9a4,
    lacquer = 0x922a16
  m.joint = 9
  for (let i = 0; i < 5; i++)
    m.box(0, 0.014, -0.22 + i * 0.171, 3.77, 0.027, 0.164, i % 2 ? 0x85402b : 0x703327)
  for (const x of [-0.56, 0.19]) {
    m.box(x, 0.041, 0.247, 0.621, 0.026, 0.467, black)
    m.drum(x, 0.087, 0.266, 0.086, 0.066, lacquer, 0.103)
    m.drum(x, 0.15, 0.266, 0.1, 0.108, ivory, 0.19, 20)
    m.drum(x, 0.202, 0.266, 0.194, 0.023, lacquer, 0.194, 20)
    m.drum(x, 0.217, 0.266, 0.172, 0.011, 0xcd6721, 0.172, 20)
    m.ball(x - 0.067, 0.221, 0.237, 0.06, 0.024, 0.048, ivory)
    m.ball(x - 0.067, 0.244, 0.237, 0.032, 0.013, 0.029, 0xffaa1f)
    for (let i = 0; i < 5; i++)
      m.ball(
        x + 0.064 + 0.031 * Math.sin(2 * i),
        0.225,
        0.25 + i * 0.015,
        0.026,
        0.015,
        0.018,
        0x518936,
      )
    for (const dx of [0.183, 0.218])
      m.rod(new V(x + dx, 0.068, 0.039), new V(x + dx + 0.04, 0.068, 0.45), 0.009, brass)
  }
  // Copper tea urn with sight glass, tap and insulated handle.
  const u = -1.324
  m.drum(u, 0.132, 0.1, 0.268, 0.209, black)
  m.drum(u, 0.438, 0.1, 0.238, 0.43, brass, 0.238, 20)
  for (const y of [0.245, 0.602]) m.drum(u, y, 0.1, 0.25, 0.042, steel, 0.25, 20)
  m.drum(u, 0.674, 0.1, 0.264, 0.071, brass, 0.124, 20)
  m.ball(u, 0.736, 0.1, 0.057, 0.047, 0.057, black)
  m.drum(u + 0.119, 0.449, 0.316, 0.023, 0.291, ivory)
  m.rod(new V(u, 0.302, 0.31), new V(u, 0.302, 0.488), 0.032, steel)
  m.drum(u, 0.283, 0.469, 0.043, 0.11, brass)
  m.box(u, 0.378, 0.438, 0.139, 0.043, 0.045, lacquer)
  for (let i = 0; i < 3; i++) {
    const x = 0.78 + i * 0.209
    m.drum(x, 0.139, 0.24, 0.081, 0.224, i === 1 ? lacquer : black)
    m.drum(x, 0.26, 0.24, 0.084, 0.036, brass, 0.046)
    m.drum(x, 0.154, 0.24, 0.084, 0.074, ivory)
    m.drum(x, 0.301, 0.24, 0.032, 0.059, black)
  }
  m.drum(1.49, 0.164, 0.168, 0.119, 0.272, steel, 0.145)
  for (let i = 0; i < 9; i++)
    m.rod(
      new V(1.49, 0.168, 0.168),
      new V(
        1.49 + 0.116 * Math.sin(i * 2),
        0.492 + 0.064 * Math.cos(i * 3),
        0.168 + 0.113 * Math.cos(i * 2),
      ),
      0.012,
      ivory,
    )
  return m.finish()
}
// Local +Z faces the pavement. The leaves slide apart into the jambs.
export function entrance() {
  const m = new Model()
  m.joint = 15
  m.box(0, 1.2, 0.035, 1.62, 2.4, 0.07, black)
  m.joint = 14
  m.box(0, 1.15, 0.078, 1.38, 2.3, 0.025, 0x4c3231)
  m.joint = 0
  m.box(0, 2.22, 0.096, 1.3, 0.04, 0.03, amber)
  for (const side of [-1, 1]) {
    m.box(side * 0.752, 1.18, 0.12, 0.084, 2.36, 0.16, steel)
    m.box(side * 0.689, 1.16, 0.104, 0.032, 2.32, 0.03, brass)
    m.joint = side * 13
    m.box(side * 0.337, 1.14, 0.135, 0.673, 2.28, 0.051, 0x283449)
    m.box(side * 0.337, 1.4, 0.169, 0.574, 1.51, 0.021, 0x395662)
    m.box(side * 0.337, 1.17, 0.184, 0.58, 0.044, 0.01, 0xbeb698)
    m.box(side * 0.065, 1.03, 0.213, 0.034, 0.43, 0.046, brass)
    m.joint = 0
  }
  m.box(0, 2.39, 0.14, 1.71, 0.17, 0.29, black)
  m.box(0, 2.32, 0.285, 1.5, 0.024, 0.019, cyan)
  return m.finish()
}
export function shoppingBag() {
  const m = new Model()
  m.box(0, 0, 0, 0.185, 0.32, 0.29, 0xb57849)
  m.box(0, 0.164, 0, 0.17, 0.013, 0.27, black)
  m.box(0, -0.078, 0, 0.19, 0.04, 0.294, 0x263548)
  for (const s of [-1, 1]) {
    m.rod(new V(0, 0.27, 0), new V(0, 0.14, 0.093 * s), 0.011, brass)
    m.box(0.094 * s, 0.03, 0, 0.008, 0.07, 0.08, 0xf5cf94)
  }
  return m.finish()
}

export function parcel() {
  const m = new Model()
  m.box(0, 0, 0, 0.56, 0.38, 0.48, brass)
  m.box(0, 0.01, 0, 0.081, 0.381, 0.485, 0xffbc71)
  for (const s of [-1, 1]) {
    m.box(s * 0.237, 0, 0, 0.042, 0.405, 0.504, black)
    m.box(s * 0.234, 0.12, 0.254, 0.061, 0.068, 0.022, steel)
  }
  m.box(0.15, 0.02, 0.247, 0.123, 0.093, 0.014, 0xffe9bc)
  return m.finish()
}
