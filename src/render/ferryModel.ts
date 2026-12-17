import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

import {
  passengerHalfLength,
  freightHalfLength,
  passengerDeck,
  freightDeck,
  doorOffset,
} from './harbour.ts'
const V = T.Vector3
const navy = '#11232c',
  teal = '#125051',
  ivory = '#cab98b',
  steel = '#99836a',
  brass = '#db9b4a',
  rubber = '#181e2a',
  orange = '#ff5727'
export const stackZ = 2.31,
  stackHeight = 4.92
export const finishId = {
  paint: 0,
  lamp: 1,
  letter: 2,
  cabin: 3,
  glass: 4,
  deck: 5,
  tyre: 6,
  board: 7,
  brass: 8,
}

// Cross sections run along Z. Narrow the keel as well as both bows.
// Keep separate vertices across the chines for hard specular breaks.
function hull(y: number, h: number, width: number, keel: number) {
  const stations = [
    -passengerHalfLength,
    -6.15,
    -5.73,
    -5.16,
    -4.46,
    4.46,
    5.16,
    5.73,
    6.15,
    passengerHalfLength,
  ]
  const breadth = [0.44, 0.66, 0.85, 0.96, 1, 1, 0.96, 0.85, 0.66, 0.44]
  const points: number[] = []
  const ring = (i: number) => {
    const x = width * breadth[i],
      z = stations[i]
    return [
      new V(-x, y + h, z),
      new V(x, y + h, z),
      new V(x * keel, y, z * keel),
      new V(-x * keel, y, z * keel),
    ]
  }
  const quad = (a: T.Vector3, b: T.Vector3, c: T.Vector3, d: T.Vector3) => {
    for (const p of [a, d, c, a, c, b]) points.push(p.x, p.y, p.z)
  }
  for (let i = 1; i < stations.length; i++) {
    const a = ring(i - 1),
      b = ring(i)
    for (let j = 0; j < 4; j++) {
      const k = (j + 1) % 4
      quad(a[j], a[k], b[k], b[j])
    }
  }
  const a = ring(0),
    b = ring(stations.length - 1)
  quad(a[3], a[2], a[1], a[0])
  quad(b[0], b[1], b[2], b[3])
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(new Float32Array((points.length * 2) / 3), 2))
  g.computeVertexNormals()
  return g
}

export function ferryModel(cargo = false) {
  const main: T.BufferGeometry[] = [],
    fittings: T.BufferGeometry[] = []
  let parts = main
  const { lamp, letter, cabin, glass, deck, tyre, board } = finishId
  const add = (
    shape: T.BufferGeometry,
    x: number,
    y: number,
    z: number,
    color: string,
    kind = 0,
  ) => {
    const g = shape.index ? shape.toNonIndexed() : shape
    g.translate(x, y, z)
    const count = g.attributes.position.count
    const tint = new T.Color(color)
    const values = new Float32Array(count * 3)
    for (let i = 0; i < count; i++) tint.toArray(values, i * 3)
    g.setAttribute('color', new T.BufferAttribute(values, 3))
    g.setAttribute(
      'kind',
      new T.BufferAttribute(
        new Float32Array(count).fill(color === brass && kind === 0 ? finishId.brass : kind),
        1,
      ),
    )
    parts.push(g)
  }
  const box = (
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    c: string,
    k = 0,
    r = 0,
  ) => add(r ? new RoundedBoxGeometry(w, h, d, 1, r) : new T.BoxGeometry(w, h, d), x, y, z, c, k)
  const rail = (a: T.Vector3, b: T.Vector3, r: number, c = steel, k = 0) => {
    const v = b.clone().sub(a),
      mid = a.clone().lerp(b, 0.5)
    const cylinder = new T.CylinderGeometry(r, r, v.length(), 8)
    cylinder.applyQuaternion(new T.Quaternion().setFromUnitVectors(new V(0, 1, 0), v.normalize()))
    add(cylinder, mid.x, mid.y, mid.z, c, k)
  }
  const post = (x: number, y: number, z: number, r: number, h: number, c: string, k = 0) =>
    add(new T.CylinderGeometry(r, r, h, 12), x, y, z, c, k)
  if (cargo) {
    // Stretch the central cargo hold and keep the bow profiles clear of the berth.
    const shell = (y: number, h: number, w: number, keel: number) =>
      hull(y, h, w, keel).scale(1, 1, freightHalfLength / passengerHalfLength)
    add(shell(-0.32, 1.09, 2.11, 0.91), 0, 0, 0, navy)
    add(shell(0.77, 0.16, 2.17, 1), 0, 0, 0, rubber, tyre)
    add(shell(freightDeck - 0.09, 0.09, 2.11, 1), 0, 0, 0, steel)
    for (const [i, color] of ['#7f352c', '#365058', '#826539'].entries()) {
      const z = -5 + i * 2.92
      box(0, 2, z, 3.19, 2, 2.78, color)
      for (const s of [-1, 1]) {
        for (const y of [1.09, 2.93]) box(s * 1.62, y, z, 0.095, 0.105, 2.79, navy)
        for (let j = -5; j <= 5; j++) box(s * 1.604, 2, z + j * 0.25, 0.07, 1.81, 0.085, color)
        box(s * 1.658, 2.54, z - 0.78, 0.024, 0.29, 0.57, ivory)
      }
    }
    box(0, 1.53, 4.62, 3.3, 1.1, 3.21, teal, 0, 0.11)
    box(0, 2.49, 4.62, 3.14, 1, 3.16, '#efa854', cabin, 0.12)
    box(0, 3.03, 4.62, 3.82, 0.21, 3.62, brass, 0, 0.09)
    post(0, 3.97, 4.62, 0.076, 1.79, steel)
    box(0, 4.37, 4.62, 1.67, 0.084, 0.087, steel)
    post(0, 4.93, 4.62, 0.125, 0.181, '#ffbc49', lamp)
    for (const s of [-1, 1]) {
      post(1.3 * s, 3.66, 5.68, 0.176, 1.16, navy)
      post(1.3 * s, 4.13, 5.68, 0.202, 0.09, brass)
      post(1.55 * s, 3.22, 3.12, 0.086, 0.17, s === 1 ? '#ff2711' : '#11ff87', lamp)
    }
    parts = fittings
    for (const s of [-1, 1]) {
      for (const j of [-1, 0, 1]) {
        box(s * 1.59, 2.52, 4.62 + j * 0.95, 0.11, 1.05, 0.097, navy)
        box(j * 0.95, 2.52, 4.62 + s * 1.61, 0.094, 1.05, 0.11, navy)
      }
      for (const z of [-4, -1, 2, 5])
        add(
          new T.TorusGeometry(0.226, 0.09, 7, 16).rotateY(Math.PI / 2),
          s * 2.146,
          0.76,
          z,
          rubber,
          tyre,
        )
      for (const x of [-0.46, 0.46]) box(x, 2, -5 + s * 1.4, 0.063, 1.87, 0.062, steel)
      for (let i = -3; i <= 3; i++) post(s * 1.91, 1.39, i * 1.89, 0.03, 0.84, steel)
      rail(new V(s * 1.91, 1.81, -5.67), new V(s * 1.91, 1.81, 5.67), 0.032, brass)
    }
    return { main: mergeGeometries(main), fittings: mergeGeometries(fittings) }
  }
  add(hull(-0.35, 1.12, 2.11, 0.88), 0, 0, 0, navy)
  add(hull(0.77, 0.14, 2.17, 1), 0, 0, 0, rubber, tyre)
  add(hull(passengerDeck - 0.09, 0.09, 2.12, 1), 0, 0, 0, ivory, deck)
  box(0, 1.42, 0, 3.44, 0.86, 8.2, teal, 0, 0.12)
  box(0, 1.76, 0, 3.48, 0.12, 8.22, ivory)
  box(0, 2.43, 0, 3.23, 1.35, 7.97, '#ffc480', cabin, 0.1)
  box(0, 3.11, 0, 3.8, 0.18, 8.62, brass, 0, 0.085)
  box(0, 3.23, 0, 3.72, 0.1, 8.54, teal, 0, 0.045)
  // Central wheelhouse with a wraparound band of smoked glass.
  box(0, 3.48, 0, 2.47, 0.51, 2.74, ivory, 0, 0.11)
  box(0, 4.04, 0, 2.4, 0.74, 2.71, navy, glass, 0.12)
  box(0, 4.47, 0, 2.85, 0.16, 3.17, brass, 0, 0.078)
  post(0, 5.18, 0, 0.066, 1.42, steel)
  post(0, 5.95, 0, 0.09, 0.17, '#ffe8bc', lamp)
  box(0, 5.42, 0, 1.36, 0.095, 0.15, steel)
  for (const s of [-1, 1]) {
    for (let i = -3; i <= 3; i++) {
      box(s * 1.658, 2.43, i, 0.093, 1.24, 0.09, navy)
      box(s * 1.704, 2.43, i, 0.035, 1.24, 0.046, brass)
    }
    for (const z of [-3.94, 3.94]) {
      box(s * 1.63, 2.43, z, 0.18, 1.26, 0.27, ivory)
      box(s * 0.59, 2.43, z * 1.022, 0.08, 1.25, 0.09, ivory)
    }
    box(s * 1.741, 1.395, 0, 0.028, 0.49, 3.58, navy)
    add(
      new T.PlaneGeometry(3.46, 0.43).rotateY((s * Math.PI) / 2),
      s * 1.763,
      1.4,
      0,
      brass,
      letter,
    )
    for (const j of [-1, 1]) {
      box(s * 1.72, 2.02, j * doorOffset, 0.089, 1.99, 0.93, navy)
      box(s * 1.769, 2.4, j * doorOffset, 0.032, 0.95, 0.69, teal)
      add(
        new T.CylinderGeometry(0.254, 0.254, 0.042, 24).rotateZ(Math.PI / 2),
        s * 1.792,
        2.46,
        j * doorOffset,
        navy,
        glass,
      )
      add(
        new T.TorusGeometry(0.257, 0.041, 6, 24).rotateY(Math.PI / 2),
        s * 1.811,
        2.46,
        j * doorOffset,
        brass,
      )
      box(s * 1.774, 1.32, j * doorOffset, 0.03, 0.35, 0.69, teal)
      box(s * 1.195, 4.04, j * 0.96, 0.099, 0.78, 0.09, ivory)
      box(s * 0.62, 4.04, j * 1.36, 0.086, 0.75, 0.073, ivory)
      box(s * 1.76, 2.97, j * 1.01, 0.045, 0.045, 1.77, '#ffcf86', lamp)
    }
    box(0, 3.17, s * 4.322, 1.98, 0.32, 0.065, navy)
    add(
      new T.PlaneGeometry(1.9, 0.26).rotateY(s > 0 ? 0 : Math.PI),
      0,
      3.17,
      s * 4.36,
      '#ffc96c',
      board,
    )
    post(s * 1.19, 4.65, 0, 0.11, 0.21, s === 1 ? '#ff2417' : '#16ffb2', lamp)
  }
  // Paired, flared stacks read from either direction on the crossing.
  for (const s of [-1, 1]) {
    const z = s * stackZ
    post(0, 3.57, z, 0.44, 0.59, teal)
    post(0, 4.18, z, 0.317, 1.13, navy)
    post(0, 4.59, z, 0.327, 0.27, '#9e3c20')
    for (const y of [3.77, 4.43, 4.74]) post(0, y, z, 0.357, 0.061, brass)
    post(0, 4.82, z, 0.398, 0.119, rubber, tyre)
    post(0, 4.89, z, 0.326, 0.03, brass)
    post(0, stackHeight - 0.01, z, 0.288, 0.017, rubber, tyre)
  }
  parts = fittings
  for (const s of [-1, 1]) {
    for (const h of [1.14, 1.679]) box(s * 1.747, h, 0, 0.031, 0.031, 3.53, brass)
    rail(new V(s * 1.64, 3.37, -3.87), new V(s * 1.64, 3.37, 3.87), 0.054, brass)
    for (let i = -3; i <= 3; i++) post(s * 1.64, 3.36, i, 0.081, 0.163, navy)
    for (const j of [-1, 1]) {
      const z = j * stackZ
      rail(new V(s * 0.94, 3.69, z), new V(s * 0.94, 4.05, z), 0.069, brass)
      rail(new V(s * 0.94, 4.05, z), new V(s * 0.77, 4.22, z), 0.071, brass)
      rail(new V(s * 0.77, 4.22, z), new V(s * 0.31, 4.22, z), 0.073, brass)
      post(s * 0.94, 3.92, z, 0.101, 0.054, navy)
      for (let i = 0; i < 4; i++)
        box(s * 1.8, 1.21 + i * 0.07, j * doorOffset, 0.025, 0.035, 0.52, brass)
      // Mooring hardware and guard rails follow the changing beam.
      const path = [
        [1.96, 3.16],
        [1.96, 4.38],
        [1.85, 5.05],
        [1.5, 5.64],
        [0.86, 6.04],
        [0, 6.04],
      ]
      for (let i = 0; i < path.length; i++) {
        const [x, z] = path[i]
        if (x || s > 0) post(s * x, 1.43, j * z, 0.032, 0.9, steel)
        if (i)
          for (const h of [1.39, 1.87]) {
            const [a, b] = path[i - 1]
            rail(new V(s * a, h, j * b), new V(s * x, h, j * z), 0.028, h > 1.5 ? brass : steel)
          }
      }
      post(s * 1.39, 1.125, j * 4.84, 0.105, 0.25, rubber)
      post(s * 1.39, 1.27, j * 4.84, 0.146, 0.065, steel)
      box(s * 1.81, 1.89, j * 2.78, 0.058, 0.31, 0.044, steel)
      box(s * 1.774, 2.45, j * 2.96, 0.055, 1.14, 0.047, orange)
      add(
        new T.TorusGeometry(0.307, 0.083, 8, 24).rotateY(Math.PI / 2),
        s * 1.87,
        2.12,
        j * 3.51,
        orange,
      )
      for (const t of [-1, 1]) {
        box(s * 1.87, 2.12 + t * 0.309, j * 3.51, 0.18, 0.166, 0.114, ivory)
        box(s * 1.87, 2.12, j * 3.51 + t * 0.309, 0.18, 0.114, 0.166, ivory)
      }
      for (const z of [1.48, 3.53]) {
        add(
          new T.TorusGeometry(0.235, 0.093, 7, 16).rotateY(Math.PI / 2),
          s * 2.155,
          0.717,
          j * z,
          rubber,
          tyre,
        )
        rail(new V(s * 2.16, 0.97, j * z), new V(s * 1.87, 1.17, j * z), 0.024, steel)
      }
      rail(new V(s * 0.71, 4.02, j * 1.41), new V(s * 0.14, 3.75, j * 1.41), 0.017, rubber)
      post(s * 0.94, 3.44, j * stackZ, 0.22, 0.35, navy)
      post(s * 0.94, 3.64, j * stackZ, 0.247, 0.074, steel)
    }
    // Liferaft canisters strapped to cradles.
    box(0, 3.32, s * 3.51, 2.2, 0.12, 0.56, navy)
    add(new T.CapsuleGeometry(0.233, 1.58, 3, 12).rotateZ(Math.PI / 2), 0, 3.61, s * 3.51, ivory)
    for (const x of [-0.62, 0.62])
      add(
        new T.CylinderGeometry(0.24, 0.24, 0.08, 12).rotateZ(Math.PI / 2),
        x,
        3.61,
        s * 3.51,
        orange,
      )
    post(s * 0.94, 5.16, 0.52, 0.018, 1.27, steel)
    post(s * 0.67, 5.52, 0, 0.058, 0.15, '#ff9a47', lamp)
  }
  return { main: mergeGeometries(main), fittings: mergeGeometries(fittings) }
}
