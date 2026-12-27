// Small procedural street models (commuters, tram stop clocks, roof gardens, drone docks,
// couriers, noodle counters, entrances, bags and parcels) and the Model builder that bakes
// coloured parts into one merged geometry. Units are metres, y up, origin at the ground.

import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

import { frameHalfWidth } from './plinth.ts'
import { worldgen } from '../core/config.ts'
import { basket } from '../core/streetball.ts'
import { Rng } from '../core/seed.ts'

const V = T.Vector3

// Shared palette. Colours above 1 are emissive in the instancing shaders.
const steel = 0x435a76
const black = 0x141b30
const brass = 0xb97648
const amber = new T.Color(1.8, 0.47, 0.08)
const cyan = new T.Color(0.035, 1.25, 1.65)

/** A hex colour or a (possibly HDR) colour for a part. */
type Paint = number | T.Color

/**
 * Bakes parts into a single coloured mesh per model. Each part gets a per-vertex `color`
 * and a `joint` id read by the instancing shaders to animate or light it. Joints are signed
 * for left/right legs, and pick out the canopy, rotors, plant tips and similar parts.
 * Parts are merged in the order they are added.
 */
export class Model {
  parts: T.BufferGeometry[] = []
  /** Joint id stamped on every part added until it is changed. 0 is static. */
  joint = 0

  /** Paints `geometry`, stamps the current joint, drops UVs and moves it to (x, y, z). */
  part(geometry: T.BufferGeometry, paint: Paint, x: number, y: number, z: number) {
    const color = new T.Color(paint)
    const vertexCount = geometry.attributes.position.count
    const colors = new Float32Array(vertexCount * 3)
    for (let i = 0; i < vertexCount; i++) color.toArray(colors, 3 * i)
    geometry.setAttribute('color', new T.BufferAttribute(colors, 3))
    geometry.setAttribute(
      'joint',
      new T.BufferAttribute(new Float32Array(vertexCount).fill(this.joint), 1),
    )
    geometry.deleteAttribute('uv')
    this.parts.push(geometry.translate(x, y, z))
    return geometry
  }

  /** Box of size (width, height, depth) centred on (x, y, z). */
  box(x: number, y: number, z: number, width: number, height: number, depth: number, paint: Paint) {
    return this.part(new T.BoxGeometry(width, height, depth), paint, x, y, z)
  }

  /** Vertical cylinder centred on (x, y, z), bottom `radius`, top `top`, `sides` segments. */
  drum(
    x: number,
    y: number,
    z: number,
    radius: number,
    height: number,
    paint: Paint,
    top = radius,
    sides = 10,
  ) {
    return this.part(new T.CylinderGeometry(top, radius, height, sides), paint, x, y, z)
  }

  /** Ellipsoid with radii (width, height, depth) centred on (x, y, z). */
  ball(
    x: number,
    y: number,
    z: number,
    width: number,
    height: number,
    depth: number,
    paint: Paint,
  ) {
    return this.part(new T.SphereGeometry(1, 9, 6).scale(width, height, depth), paint, x, y, z)
  }

  /** Six-sided rod of `radius` from `start` to `end`. */
  rod(start: T.Vector3, end: T.Vector3, radius: number, paint: Paint) {
    const mid = start.clone().lerp(end, 0.5)
    const geometry = new T.CylinderGeometry(radius, radius, start.distanceTo(end), 6)
    geometry.applyQuaternion(
      new T.Quaternion().setFromUnitVectors(new V(0, 1, 0), end.clone().sub(start).normalize()),
    )
    this.part(geometry, paint, mid.x, mid.y, mid.z)
  }

  /** Merges every part into one geometry. */
  build() {
    return mergeGeometries(this.parts)
  }
}

/**
 * A cast iron tram stop post with a clock 2.31 m up. Joint 7 marks the enamel plate, whose
 * front face shows the timetable texture.
 */
export function stopClock() {
  const model = new Model()
  const depth = 0.205 * Math.SQRT2 * worldgen.relief.max_grade
  model.drum(0, -depth / 2, 0, 0.181, depth, black)
  model.drum(0, 0.32, 0, 0.181, 0.64, black, 0.119)
  model.drum(0, 1.41, 0, 0.067, 1.61, steel)
  for (const [y, r] of [
    [0.048, 0.205],
    [0.52, 0.143],
    [0.641, 0.131],
    [0.84, 0.087],
    [1.82, 0.087],
    [2, 0.101],
  ])
    model.drum(0, y, 0, r, 0.054, brass)
  model.box(0, 1.36, 0.074, 0.644, 0.917, 0.14, black)
  model.box(0, 1.36, 0.15, 0.612, 0.88, 0.026, brass)
  model.joint = 7
  model.box(0, 1.36, 0.173, 0.568, 0.827, 0.024, black)
  model.joint = 0
  // Clock dial at 2.31 m: discs face +Z.
  const disc = (radius: number, z: number, depth: number, paint: Paint) =>
    model.part(
      new T.CylinderGeometry(radius, radius, depth, 32).rotateX(Math.PI / 2),
      paint,
      0,
      2.31,
      z,
    )
  disc(0.345, 0, 0.208, black)
  disc(0.316, 0.11, 0.042, brass)
  disc(0.302, 0.128, 0.018, black)
  disc(0.286, 0.134, 0.018, new T.Color(1.016, 0.743, 0.429))
  for (let i = 0; i < 60; i++) {
    if (i % 5 === 0) continue
    const a = (i * Math.PI) / 30
    model.part(
      new T.BoxGeometry(0.007, 0.018, 0.009).rotateZ(-a),
      black,
      0.262 * Math.sin(a),
      2.31 + 0.262 * Math.cos(a),
      0.149,
    )
  }
  // Hour ticks, longer at the quarters, then the two hands.
  for (let i = 0; i < 12; i++) {
    const angle = (i * Math.PI) / 6
    model.part(
      new T.BoxGeometry(0.019, i % 3 ? 0.04 : 0.074, 0.012).rotateZ(-angle),
      black,
      0.247 * Math.sin(angle),
      2.31 + 0.247 * Math.cos(angle),
      0.15,
    )
  }
  model.rod(new V(0, 2.31, 0.17), new V(-0.132, 2.38, 0.17), 0.011, black)
  model.rod(new V(0, 2.31, 0.17), new V(0.167, 2.448, 0.17), 0.007, black)
  disc(0.032, 0.184, 0.025, brass)
  model.drum(0, 2.676, 0, 0.059, 0.064, brass)
  model.ball(0, 2.741, 0, 0.066, 0.064, 0.066, black)
  // A small shelf under the timetable keeps the cup and ticket level on hills.
  const ledge = 0.77
  model.box(0, ledge - 0.024, 0.18, 0.61, 0.048, 0.36, steel)
  for (const side of [-1, 1])
    model.rod(new V(0, 0.57, 0.05), new V(side * 0.22, ledge - 0.05, 0.27), 0.022, brass)
  model.drum(0.16, ledge + 0.088, 0.27, 0.048, 0.176, 0xa94b2f, 0.069)
  model.drum(0.16, ledge + 0.179, 0.27, 0.074, 0.019, 0xc9b898)
  model.box(-0.15, ledge + 0.0045, 0.21, 0.116, 0.009, 0.087, 0xb19f86)
  return model.build()
}

/**
 * A walking commuter about 1.8 m tall, facing +Z. Legs use joints -1 and +1. With
 * `umbrella` the +X hand holds an umbrella (canopy joint 3); otherwise both hands
 * hold a glowing phone.
 */
export function commuter(umbrella: boolean) {
  const model = new Model()
  const coat = umbrella ? 0x594665 : 0x325063

  // Legs and shoes.
  for (const side of [-1, 1]) {
    model.joint = side
    model.drum(side * 0.108, 0.43, 0, 0.066, 0.72, black, 0.096)
    model.ball(side * 0.108, 0.075, 0.043, 0.085, 0.078, 0.15, 0x17141d)
    model.box(side * 0.108, 0.027, 0.048, 0.16, 0.05, 0.27, 0x292437)
  }
  model.joint = 0

  // Coat, scarf, head, hair, backpack and belt.
  model.drum(0, 0.94, 0, 0.29, 0.74, coat, 0.209).scale(1, 1, 0.71)
  model.ball(0, 1.32, 0, 0.258, 0.14, 0.168, coat)
  model.drum(0, 1.44, 0, 0.163, 0.14, 0x99494c, 0.17)
  model.ball(0, 1.615, 0.034, 0.126, 0.163, 0.14, 0x815857)
  model.ball(0, 1.647, -0.028, 0.15, 0.185, 0.15, black)
  model.ball(0, 1.72, 0.066, 0.14, 0.08, 0.11, black)
  model.box(0, 1.56, 0.151, 0.178, 0.077, 0.045, 0x26364b)
  model.box(0, 1.15, -0.179, 0.297, 0.396, 0.156, black)
  model.box(0, 1.21, -0.26, 0.27, 0.023, 0.012, 0x958489)
  model.box(0, 0.944, 0.195, 0.019, 0.59, 0.02, 0xad8390)
  model.drum(0, 0.64, 0, 0.284, 0.021, 0x9b7285, 0.284).scale(1, 1, 0.72)

  // Arms bent forward at the elbow.
  for (const side of [-1, 1]) {
    const hand = new V(side * 0.166, side === 1 && umbrella ? 1.23 : 1.07, 0.31)
    const elbow = new V(side * 0.285, 1.02, 0.035)
    model.rod(new V(side * 0.197, 1.33, 0), elbow, 0.085, coat)
    model.rod(elbow, hand, 0.073, coat)
    model.ball(hand.x, hand.y, hand.z, 0.066, 0.078, 0.061, black)
  }
  // Shoulder piping, scarf tails and brass closures.
  for (const side of [-1, 1]) {
    model.rod(new V(side * 0.19, 1.34, 0.085), new V(side * 0.146, 1.1, 0.169), 0.018, 0x8d6852)
    model.rod(new V(side * 0.145, 1.09, 0.163), new V(side * 0.206, 0.81, 0.137), 0.018, black)
  }
  for (let i = 0; i < 4; i++) model.ball(0.05, 0.72 + i * 0.105, 0.196, 0.013, 0.013, 0.011, brass)
  model.box(-0.081, 1.311, 0.177, 0.082, 0.27, 0.045, 0x943931)
  model.drum(0, 1.708, 0.007, 0.17, 0.049, 0x392c33, 0.146)
  model.ball(0, 1.703, 0.167, 0.034, 0.024, 0.012, brass)
  if (!umbrella) {
    // Phone held in both hands with a lit screen.
    model.box(0, 1.1, 0.327, 0.18, 0.11, 0.026, black)
    model.box(0, 1.11, 0.309, 0.16, 0.089, 0.014, cyan)
    model.box(0, 1.084, 0.344, 0.1, 0.018, 0.01, 0x7aabbb)
  } else {
    model.rod(new V(0.16, 1.1, 0.31), new V(0, 2.21, 0.1), 0.013, steel)
    model.joint = 3
    const ribs = 10
    /** Point on canopy rib `i` at `radius` from the shaft and height `y`. */
    const point = (i: number, radius: number, y: number) =>
      new V(
        Math.sin((i * Math.PI * 2) / ribs) * radius,
        y,
        0.1 + Math.cos((i * Math.PI * 2) / ribs) * radius,
      )
    // Each panel between ribs `i` and `i + 1` is a triangle from the tip to the inner ring
    // and a quad from there out to the hem.
    for (let i = 0; i < ribs; i++) {
      const vertices = [
        point(i, 0, 2.225),
        point(i, 0.44, 2.143),
        point(i + 1, 0.44, 2.143),
        point(i, 0.794, 1.94),
        point(i + 1, 0.794, 1.94),
      ]
      const panel = new T.BufferGeometry().setFromPoints(vertices)
      panel.setIndex([0, 1, 2, 1, 3, 4, 1, 4, 2])
      panel.computeVertexNormals()
      model.part(panel, i % 2 ? 0xb83256 : 0x892249, 0, 0, 0)
      model.rod(vertices[1], vertices[3], 0.008, 0xe67963)
      model.rod(vertices[3], vertices[4], 0.009, 0xff9966)
    }
    model.drum(0, 2.24, 0.1, 0.029, 0.071, black)
  }
  return model.build()
}

/**
 * A 7.5 m x 3.2 m rooftop garden terrace: decking (joint 5), two planter troughs with
 * benches and lamp-lit pergola posts, a catenary of string lights, and seeded rosette
 * plants whose leaves sway (joint 6). Uses a fixed seed so every garden is identical.
 */
export function garden() {
  const model = new Model()
  const rng = new Rng(0x6091)
  const wood = 0x88513b
  // The back of the terrace faces the parapet. Keep a seat and aisle
  // between the climbing plants and the low hydroponic troughs.
  model.box(0, 0.033, 0, 7.5, 0.064, 3.18, black)
  model.joint = 5
  for (let i = -9; i <= 9; i++)
    model.part(
      new T.BoxGeometry(0.362, 0.028, 3.06, 1, 1, 12),
      i % 2 ? 0x624250 : 0x583540,
      i * 0.386,
      0.073,
      0,
    )
  model.joint = 0
  // Rear railing along the parapet side.
  for (let j = -1; j <= 1; j++) model.box(0, 0.74 + 0.34 * j, -1.47, 7.3, 0.046, 0.048, steel)

  // Planters, bench supports and pergola posts on each side.
  for (const s of [-1, 1]) {
    model.box(s * 3, 0.41, 0, 1.08, 0.69, 2.93, steel)
    const rimDepth = 3.01
    model.box(s * 3, 0.77, 0, 1.17, 0.096, rimDepth, black)
    // Stand the diffuser proud of the rim. A flush face fights it for depth.
    model.box(s * 3, 0.766, rimDepth / 2 + 0.015, 1, 0.043, 0.05, cyan)
    for (const end of [-1, 1]) {
      const corner = s * 3 + end * 0.463
      model.box(corner, 0.395, 1.473, 0.077, 0.632, 0.048, black)
      model.box(corner, 0.76, 1.531, 0.096, 0.111, 0.051, brass)
      model.drum(corner, 0.385, 1.505, 0.028, 0.55, brass)
    }
    model.rod(new V(s * 1.37, 0.816, -0.82), new V(s * 1.37, 0.816, -0.22), 0.034, brass)
    model.drum(s * 1.37, 0.669, -0.24, 0.029, 0.287, brass)
    model.ball(s * 1.37, 0.813, -0.24, 0.046, 0.046, 0.046, brass)

    model.box(s * 2.43, 0.62, 0, 0.046, 0.042, 2.8, cyan)
    model.box(s * 2.28, 1.53, -1.31, 0.094, 2.9, 0.094, steel)
    model.box(s * 2.28, 2.89, -0.63, 0.11, 0.11, 1.62, steel)
    model.box(s * 2.28, 2.822, -0.66, 0.068, 0.032, 1.35, amber)
    model.box(s * 1.37, 0.28, -0.52, 0.12, 0.43, 0.65, black)
    model.box(s * 1.37, 0.84, -0.89, 0.091, 0.8, 0.1, black)
  }
  // Central bench: seat slats, under-seat glow and backrest.
  for (let i = 0; i < 4; i++) model.box(0, 0.519, -0.78 + i * 0.175, 3.22, 0.09, 0.149, wood)
  model.box(0, 0.439, -0.25, 2.81, 0.037, 0.025, amber)
  for (let i = 0; i < 3; i++) model.box(0, 0.76 + i * 0.19, -0.88, 3.22, 0.16, 0.07, wood)
  // Pergola beam and a sagging string of nine bulbs, 0.51 m apart.
  model.box(0, 2.97, -1.3, 5.15, 0.14, 0.12, black)
  for (let i = 0; i < 9; i++) {
    const x = (i - 4) * 0.51
    const sag = 2.78 - 0.25 * Math.cos(x * 0.75)
    if (i > 0)
      model.rod(
        new V(x - 0.51, 2.78 - 0.25 * Math.cos((x - 0.51) * 0.75), -1.2),
        new V(x, sag, -1.2),
        0.012,
        black,
      )
    if (i === 0 || i === 8)
      model.rod(new V(Math.sign(x) * 2.28, 2.96, -1.3), new V(x, sag, -1.2), 0.012, black)
    model.ball(x, sag - 0.054, -1.2, 0.05, 0.07, 0.05, amber)
  }
  // Pointed, folded leaves grow in rosettes around each stem.
  const greens = [0x379477, 0x8abc63, 0x39b18a, 0x197457, 0x93c955]
  /** Eleven leaves of about `size` metres around `base`, spaced by roughly the golden angle. */
  function rosette(base: T.Vector3, size: number) {
    model.joint = 6
    for (let i = 0; i < 11; i++) {
      const angle = i * 2.4 + rng.double() * 0.4
      const ray = new V(Math.sin(angle), 0, Math.cos(angle))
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
      model.part(leaf, greens[rng.int(greens.length)], base.x, base.y, base.z)
    }
    model.joint = 0
  }

  // Per trough: a row of low rosettes, six climbing stems and eight flower stalks.
  // RNG draw order here fixes the garden's look; keep it stable.
  for (const s of [-1, 1]) {
    for (let i = 0; i < 7; i++) rosette(new V(s * 3, 0.82, i * 0.405 - 1.2), rng.range(0.42, 0.72))
    const root = new V(s * 3, 0.77, -0.51)
    for (let i = 0; i < 6; i++) {
      const rise = rng.range(0.77, s === 1 ? 1.89 : 2.5)
      const top = root.clone().add(new V(rng.range(-0.49, 0.49), rise, rng.range(-0.67, 0.77)))
      model.rod(root, top, 0.034, 0x635035)
      rosette(top, 0.72)
    }
    for (let i = 0; i < 8; i++) {
      const x = s * (2.64 + rng.double() * 0.6)
      const z = 0.1 + rng.double() * 1.22
      const height = rng.range(1.04, 1.45)
      model.rod(new V(x, 0.8, z), new V(x, height, z), 0.012, 0x2b6556)
      for (let j = 0; j < 5; j++)
        model.ball(
          x + 0.067 * Math.sin(j * 1.257),
          height,
          z + 0.067 * Math.cos(j * 1.257),
          0.058,
          0.043,
          0.065,
          i % 2 ? 0xff6289 : 0xf9b454,
        )
      model.ball(x, height + 0.035, z, 0.039, 0.036, 0.039, amber)
    }
  }
  return model.build()
}

/** A 2.75 m x 2.47 m drone landing pad with guide lamps, crash rails, bollards and supports. */
export function dock() {
  const model = new Model()
  model.box(0, -0.18, 0, 2.75, 0.31, 2.47, steel)
  model.joint = 8 // Painted landing deck
  model.box(0, -0.01, 0, 2.72, 0.04, 2.42, black)
  model.joint = 0
  model.drum(0, 0.018, 0, 0.92, 0.014, cyan, 0.92, 24)
  model.drum(0, 0.028, 0, 0.86, 0.012, black, 0.86, 24)
  for (const s of [-1, 1]) {
    // Recessed amber guide lamps between steel crash rails.
    model.box(s * 1.27, 0.06, 0, 0.146, 0.118, 2.37, black)
    for (const z of [-0.81, 0, 0.81]) {
      model.box(s * 1.27, 0.126, z, 0.083, 0.032, 0.68, amber)
      model.box(s * 1.392, -0.163, z, 0.054, 0.19, 0.62, 0x253143)
    }
    for (const z of [-1.13, -0.407, 0.407, 1.13])
      model.box(s * 1.27, 0.083, z, 0.19, 0.157, 0.061, brass)
    model.box(s * 0.885, -0.171, 1.256, 0.35, 0.227, 0.081, black)
    for (let i = 0; i < 4; i++)
      model.box(s * (0.769 + i * 0.076), -0.17, 1.307, 0.034, 0.142, 0.038, brass)
    model.rod(new V(s * 1.16, 0.186, -1.01), new V(s * 0.77, 0.035, -1.01), 0.033, brass)
    model.drum(s * 1.16, 0.162, -1.01, 0.127, 0.308, steel)
    model.drum(s * 1.16, 0.736, -1.01, 0.104, 0.083, brass)
    model.drum(s * 1.16, 0.918, -1.01, 0.101, 0.039, brass)
    model.box(s * 1.15, -0.42, 0, 0.14, 0.26, 2.42, black)
    model.rod(new V(s * 1.15, -0.45, 1), new V(s * 1.15, -1.62, -2.52), 0.074, steel)
    model.box(s * 1.15, -0.18, -1.92, 0.15, 0.22, 1.67, steel)
    model.box(s * 1.16, 0.4, -1.01, 0.13, 0.8, 0.13, black)
    model.drum(s * 1.16, 0.845, -1.01, 0.078, 0.156, cyan)
  }
  model.box(0, -0.16, 1.254, 1.33, 0.15, 0.066, black)
  model.box(0, -0.14, 1.295, 1.18, 0.046, 0.024, cyan)
  return model.build()
}

/**
 * A delivery drone about 2 m across: an orange cargo body with four ducted rotors on
 * arms. Rotor blades use joint 4 so the shader can spin them.
 */
export function courier() {
  const model = new Model()
  model.box(0, 0, 0, 0.88, 0.263, 0.68, 0xd28835)
  model.box(0, 0.156, 0, 0.72, 0.091, 0.59, black)
  model.drum(0, 0.204, 0, 0.241, 0.067, brass, 0.187, 16)
  model.drum(0, 0.245, 0, 0.152, 0.041, steel, 0.102, 16)
  model.ball(0, 0.268, 0, 0.063, 0.056, 0.063, amber)
  for (const s of [-1, 1]) {
    model.box(0.322 * s, 0.111, 0, 0.054, 0.197, 0.696, brass)
    model.rod(new V(s * 0.374, 0.055, -0.28), new V(s * 0.39, 0.372, -0.32), 0.014, steel)
    model.ball(s * 0.39, 0.372, -0.32, 0.028, 0.028, 0.028, amber)
    model.box(0.375 * s, -0.548, 0, 0.106, 0.11, 0.18, brass)
  }
  model.box(0, 0.016, 0.348, 0.64, 0.109, 0.056, black)
  model.box(0, 0.029, 0.379, 0.52, 0.036, 0.016, cyan)
  for (const s of [-1, 1]) {
    model.box(s * 0.447, 0, 0, 0.035, 0.184, 0.52, black)
    model.box(s * 0.467, 0.038, 0, 0.012, 0.04, 0.4, amber)
    model.box(s * 0.19, -0.166, 0, 0.065, 0.138, 0.256, steel)
    for (let j = 0; j < 4; j++)
      model.box(s * 0.469, -0.049, j * 0.084 - 0.126, 0.015, 0.033, 0.038, steel)
    model.box(s * 0.38, -0.58, 0, 0.07, 0.062, 0.89, black)
    // One rotor per corner: landing strut, arm, duct, hub, spokes and blade.
    for (const d of [-1, 1]) {
      model.rod(new V(s * 0.28, -0.1, d * 0.22), new V(s * 0.38, -0.57, d * 0.37), 0.036, steel)
      const x = s * 0.68
      const z = d * 0.57
      model.rod(new V(s * 0.29, 0.02, d * 0.19), new V(x, 0.074, z), 0.078, black)
      model.drum(x, 0.11, z, 0.33, 0.14, steel, 0.33, 16)
      model.drum(x, 0.179, z, 0.337, 0.029, brass, 0.337, 16)
      model.drum(x, 0.19, z, 0.291, 0.024, black, 0.291, 16)
      model.drum(x, 0.238, z, 0.084, 0.112, brass)
      model.box(x, 0.12, z + d * 0.329, 0.16, 0.047, 0.034, d === 1 ? cyan : amber)
      for (let i = 0; i < 3; i++) {
        const angle = (i * Math.PI * 2) / 3
        model.rod(
          new V(x, 0.286, z),
          new V(x + 0.31 * Math.sin(angle), 0.266, z + 0.31 * Math.cos(angle)),
          0.016,
          steel,
        )
      }
      model.part(new T.CylinderGeometry(0.331, 0.331, 0.084, 16, 1, true), steel, x, 0.236, z)
      model.joint = 4
      model.box(x, 0.218, z, 0.544, 0.024, 0.074, 0x94bbd2)
      model.joint = 0
    }
  }
  return model.build()
}

/**
 * A complete noodle counter setting (3.8 m long): runner mat, two bowls with chopsticks,
 * a tea urn, condiment jars and a utensil pot. One instanced mesh serves all kitchens.
 */
export function tableware() {
  const model = new Model()
  const ivory = 0xf4d9a4
  const lacquer = 0x922a16
  model.joint = 9
  // Striped runner, then two noodle bowls on trays.
  for (let i = 0; i < 5; i++)
    model.box(0, 0.014, -0.22 + i * 0.171, 3.77, 0.027, 0.164, i % 2 ? 0x85402b : 0x703327)
  for (const x of [-0.56, 0.19]) {
    model.box(x, 0.041, 0.247, 0.621, 0.026, 0.467, black)
    model.drum(x, 0.087, 0.266, 0.086, 0.066, lacquer, 0.103)
    model.drum(x, 0.15, 0.266, 0.1, 0.108, ivory, 0.19, 20)
    model.drum(x, 0.202, 0.266, 0.194, 0.023, lacquer, 0.194, 20)
    model.drum(x, 0.217, 0.266, 0.172, 0.011, 0xcd6721, 0.172, 20)
    model.ball(x - 0.067, 0.221, 0.237, 0.06, 0.024, 0.048, ivory)
    model.ball(x - 0.067, 0.244, 0.237, 0.032, 0.013, 0.029, 0xffaa1f)
    for (let i = 0; i < 5; i++)
      model.ball(
        x + 0.064 + 0.031 * Math.sin(2 * i),
        0.225,
        0.25 + i * 0.015,
        0.026,
        0.015,
        0.018,
        0x518936,
      )
    for (const dx of [0.183, 0.218])
      model.rod(new V(x + dx, 0.068, 0.039), new V(x + dx + 0.04, 0.068, 0.45), 0.009, brass)
  }
  // Copper tea urn with sight glass, tap and insulated handle.
  const urnX = -1.324
  model.drum(urnX, 0.132, 0.1, 0.268, 0.209, black)
  model.drum(urnX, 0.438, 0.1, 0.238, 0.43, brass, 0.238, 20)
  for (const y of [0.245, 0.602]) model.drum(urnX, y, 0.1, 0.25, 0.042, steel, 0.25, 20)
  model.drum(urnX, 0.674, 0.1, 0.264, 0.071, brass, 0.124, 20)
  model.ball(urnX, 0.736, 0.1, 0.057, 0.047, 0.057, black)
  model.drum(urnX + 0.119, 0.449, 0.316, 0.023, 0.291, ivory)
  model.rod(new V(urnX, 0.302, 0.31), new V(urnX, 0.302, 0.488), 0.032, steel)
  model.drum(urnX, 0.283, 0.469, 0.043, 0.11, brass)
  model.box(urnX, 0.378, 0.438, 0.139, 0.043, 0.045, lacquer)

  // Three condiment jars and a pot of chopsticks.
  for (let i = 0; i < 3; i++) {
    const x = 0.78 + i * 0.209
    model.drum(x, 0.139, 0.24, 0.081, 0.224, i === 1 ? lacquer : black)
    model.drum(x, 0.26, 0.24, 0.084, 0.036, brass, 0.046)
    model.drum(x, 0.154, 0.24, 0.084, 0.074, ivory)
    model.drum(x, 0.301, 0.24, 0.032, 0.059, black)
  }
  model.drum(1.49, 0.164, 0.168, 0.119, 0.272, steel, 0.145)
  for (let i = 0; i < 9; i++)
    model.rod(
      new V(1.49, 0.168, 0.168),
      new V(
        1.49 + 0.116 * Math.sin(i * 2),
        0.492 + 0.064 * Math.cos(i * 3),
        0.168 + 0.113 * Math.cos(i * 2),
      ),
      0.012,
      ivory,
    )
  return model.build()
}

/**
 * A 1.6 m sliding shop door. Local +Z faces the pavement. The leaves (joints -13 and +13)
 * slide apart into the jambs; joints 14 and 15 mark the recess and frame.
 */
export function entrance() {
  const model = new Model()
  model.joint = 15
  model.box(0, 1.2, 0.035, 2 * frameHalfWidth, 2.4, 0.07, black)
  // Extend the threshold below the lower jamb on either hand of a hill.
  const footing = (frameHalfWidth + 0.22) * worldgen.relief.max_grade
  model.box(0, -footing / 2, 0.11, 2 * frameHalfWidth, footing, 0.22, steel)
  model.box(0, 0.016, 0.133, 1.63, 0.032, 0.265, brass)
  model.joint = 14
  model.box(0, 1.15, 0.078, 1.38, 2.3, 0.025, 0x4c3231)
  model.joint = 0
  model.box(0, 2.22, 0.096, 1.3, 0.04, 0.03, amber)
  for (const side of [-1, 1]) {
    model.box(side * 0.752, 1.18, 0.12, 0.084, 2.36, 0.16, steel)
    model.box(side * 0.689, 1.16, 0.104, 0.032, 2.32, 0.03, brass)
    model.joint = side * 13
    model.box(side * 0.337, 1.14, 0.135, 0.673, 2.28, 0.051, 0x283449)
    model.box(side * 0.337, 1.4, 0.169, 0.574, 1.51, 0.021, 0x395662)
    model.box(side * 0.337, 1.17, 0.184, 0.58, 0.044, 0.01, 0xbeb698)
    model.box(side * 0.065, 1.03, 0.213, 0.034, 0.43, 0.046, brass)
    model.joint = 0
  }
  model.box(0, 2.39, 0.14, 1.71, 0.17, 0.29, black)
  model.box(0, 2.32, 0.285, 1.5, 0.024, 0.019, cyan)
  return model.build()
}

/** A paper shopping bag about 0.3 m tall with rope handles, centred on its middle. */
export function shoppingBag() {
  const model = new Model()
  model.box(0, 0, 0, 0.185, 0.32, 0.29, 0xb57849)
  model.box(0, 0.164, 0, 0.17, 0.013, 0.27, black)
  model.box(0, -0.078, 0, 0.19, 0.04, 0.294, 0x263548)
  for (const s of [-1, 1]) {
    model.rod(new V(0, 0.27, 0), new V(0, 0.14, 0.093 * s), 0.011, brass)
    model.box(0.094 * s, 0.03, 0, 0.008, 0.07, 0.08, 0xf5cf94)
  }
  return model.build()
}

/** A taped cardboard parcel (0.56 x 0.38 x 0.48 m) carried by couriers, centred on its middle. */
export function parcel() {
  const model = new Model()
  model.box(0, 0, 0, 0.56, 0.38, 0.48, brass)
  model.box(0, 0.01, 0, 0.081, 0.381, 0.485, 0xffbc71)
  for (const s of [-1, 1]) {
    model.box(s * 0.237, 0, 0, 0.042, 0.405, 0.504, black)
    model.box(s * 0.234, 0.12, 0.254, 0.061, 0.068, 0.022, steel)
  }
  model.box(0.15, 0.02, 0.247, 0.123, 0.093, 0.014, 0xffe9bc)
  return model.build()
}

/** A regulation-size orange ball with three inset rubber channels, centred on its spin axis. */
export function basketball() {
  const m = new Model()
  m.part(new T.SphereGeometry(basket.radius, 24, 16), 0xf27325, 0, 0, 0)
  for (const [x, y] of [
    [0, 0],
    [Math.PI / 2, 0],
    [0, Math.PI / 2],
  ]) {
    m.part(
      new T.TorusGeometry(basket.radius - 0.001, 0.004, 5, 32).rotateX(x).rotateY(y),
      black,
      0,
      0,
      0,
    )
  }
  return m.build()
}
