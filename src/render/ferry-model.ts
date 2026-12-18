// Procedural "Night Line" river ferry hulls: a passenger boat and a stretched container
// freighter, each merged into a main mesh and a distance-culled fittings mesh.

import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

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

/** Distance of each funnel from midships along the passenger hull, in metres. */
export const funnelZ = 2.31

/** Height of the funnel tops above the waterline, in metres. */
export const stackHeight = 4.92

/** Surface finish IDs stored in the `kind` vertex attribute and read by the ferry shader. */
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

/** Hull cross-section stations along Z, in metres from midships. */
const hullStations = [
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

/** Beam at each station as a fraction of the full half-width. */
const hullBreadth = [0.44, 0.66, 0.85, 0.96, 1, 1, 0.96, 0.85, 0.66, 0.44]

/**
 * A lofted hull band from height `y` to `y + height`. Cross sections run along Z; `keel`
 * narrows the bottom edge in X and Z, so the bows taper as well as the keel. Faces keep
 * separate vertices across the chines for hard specular breaks.
 */
function hull(y: number, height: number, halfWidth: number, keel: number) {
  const points: number[] = []
  const ring = (i: number) => {
    const x = halfWidth * hullBreadth[i],
      z = hullStations[i]
    return [
      new V(-x, y + height, z),
      new V(x, y + height, z),
      new V(x * keel, y, z * keel),
      new V(-x * keel, y, z * keel),
    ]
  }
  const quad = (a: T.Vector3, b: T.Vector3, c: T.Vector3, d: T.Vector3) => {
    for (const p of [a, d, c, a, c, b]) points.push(p.x, p.y, p.z)
  }

  for (let i = 1; i < hullStations.length; i++) {
    const aft = ring(i - 1),
      fore = ring(i)
    for (let j = 0; j < 4; j++) {
      const next = (j + 1) % 4
      quad(aft[j], aft[next], fore[next], fore[j])
    }
  }

  // Cap both ends.
  const stern = ring(0),
    bow = ring(hullStations.length - 1)
  quad(stern[3], stern[2], stern[1], stern[0])
  quad(bow[0], bow[1], bow[2], bow[3])

  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  geometry.setAttribute(
    'uv',
    new T.Float32BufferAttribute(new Float32Array((points.length * 2) / 3), 2),
  )
  geometry.computeVertexNormals()
  return geometry
}

/**
 * Collects coloured, finish-tagged parts into a main list, then a fittings list after
 * `startFittings()`. Brass parts with the default finish get the brass finish ID.
 */
function ferryBuilder() {
  const main: T.BufferGeometry[] = [],
    fittings: T.BufferGeometry[] = []
  let parts = main

  const add = (
    shape: T.BufferGeometry,
    x: number,
    y: number,
    z: number,
    color: string,
    kind = 0,
  ) => {
    const geometry = shape.index ? shape.toNonIndexed() : shape
    geometry.translate(x, y, z)
    const count = geometry.attributes.position.count
    const tint = new T.Color(color)
    const values = new Float32Array(count * 3)
    for (let i = 0; i < count; i++) tint.toArray(values, i * 3)
    geometry.setAttribute('color', new T.BufferAttribute(values, 3))
    geometry.setAttribute(
      'kind',
      new T.BufferAttribute(
        new Float32Array(count).fill(color === brass && kind === 0 ? finishId.brass : kind),
        1,
      ),
    )
    parts.push(geometry)
  }

  /** A box centred at (x, y, z); a non-zero `radius` rounds its edges. */
  const box = (
    x: number,
    y: number,
    z: number,
    width: number,
    height: number,
    depth: number,
    color: string,
    kind = 0,
    radius = 0,
  ) =>
    add(
      radius
        ? new RoundedBoxGeometry(width, height, depth, 1, radius)
        : new T.BoxGeometry(width, height, depth),
      x,
      y,
      z,
      color,
      kind,
    )

  /** An eight-sided tube of `radius` from `a` to `b`. */
  const rail = (a: T.Vector3, b: T.Vector3, radius: number, color = steel, kind = 0) => {
    const span = b.clone().sub(a),
      mid = a.clone().lerp(b, 0.5)
    const cylinder = new T.CylinderGeometry(radius, radius, span.length(), 8)
    cylinder.applyQuaternion(
      new T.Quaternion().setFromUnitVectors(new V(0, 1, 0), span.normalize()),
    )
    add(cylinder, mid.x, mid.y, mid.z, color, kind)
  }

  /** A vertical twelve-sided cylinder centred at (x, y, z). */
  const post = (
    x: number,
    y: number,
    z: number,
    radius: number,
    height: number,
    color: string,
    kind = 0,
  ) => add(new T.CylinderGeometry(radius, radius, height, 12), x, y, z, color, kind)

  const startFittings = () => {
    parts = fittings
  }
  const finish = () => ({ main: mergeGeometries(main), fittings: mergeGeometries(fittings) })

  return { add, box, rail, post, startFittings, finish }
}

type FerryBuilder = ReturnType<typeof ferryBuilder>

/**
 * Builds the passenger ferry, or the freight ferry when `cargo` is set. Returns merged,
 * non-indexed geometries with `color` and `kind` attributes; `fittings` holds small
 * details that the renderer hides at a distance. Origin is midships at the waterline.
 */
export function ferryModel(cargo = false) {
  const builder = ferryBuilder()
  if (cargo) buildFreighter(builder)
  else buildPassengerFerry(builder)
  return builder.finish()
}

/** Container freighter: stretched hull, three containers and an aft wheelhouse. */
function buildFreighter({ add, box, rail, post, startFittings }: FerryBuilder) {
  const { lamp, cabin, tyre } = finishId

  // The passenger hull lofts, stretched lengthwise to the freighter's half-length.
  const shell = (y: number, height: number, halfWidth: number, keel: number) =>
    hull(y, height, halfWidth, keel).scale(1, 1, freightHalfLength / passengerHalfLength)
  add(shell(-0.32, 1.09, 2.11, 0.91), 0, 0, 0, navy)
  add(shell(0.77, 0.16, 2.17, 1), 0, 0, 0, rubber, tyre)
  add(shell(freightDeck - 0.09, 0.09, 2.11, 1), 0, 0, 0, steel)

  // Ribbed containers with corner rails and a placard on each side.
  for (const [i, color] of ['#7f352c', '#365058', '#826539'].entries()) {
    const z = -5 + i * 2.92
    box(0, 2, z, 3.19, 2, 2.78, color)
    for (const side of [-1, 1]) {
      for (const y of [1.09, 2.93]) box(side * 1.62, y, z, 0.095, 0.105, 2.79, navy)
      for (let j = -5; j <= 5; j++) box(side * 1.604, 2, z + j * 0.25, 0.07, 1.81, 0.085, color)
      box(side * 1.658, 2.54, z - 0.78, 0.024, 0.29, 0.57, ivory)
    }
  }

  // Wheelhouse, mast and navigation lights.
  box(0, 1.53, 4.62, 3.3, 1.1, 3.21, teal, 0, 0.11)
  box(0, 2.49, 4.62, 3.14, 1, 3.16, '#efa854', cabin, 0.12)
  box(0, 3.03, 4.62, 3.82, 0.21, 3.62, brass, 0, 0.09)
  post(0, 3.97, 4.62, 0.076, 1.79, steel)
  box(0, 4.37, 4.62, 1.67, 0.084, 0.087, steel)
  post(0, 4.93, 4.62, 0.125, 0.181, '#ffbc49', lamp)
  for (const side of [-1, 1]) {
    post(1.3 * side, 3.66, 5.68, 0.176, 1.16, navy)
    post(1.3 * side, 4.13, 5.68, 0.202, 0.09, brass)
    post(1.55 * side, 3.22, 3.12, 0.086, 0.17, side === 1 ? '#ff2711' : '#11ff87', lamp)
  }

  startFittings()
  for (const side of [-1, 1]) {
    // Wheelhouse window mullions.
    for (const j of [-1, 0, 1]) {
      box(side * 1.59, 2.52, 4.62 + j * 0.95, 0.11, 1.05, 0.097, navy)
      box(j * 0.95, 2.52, 4.62 + side * 1.61, 0.094, 1.05, 0.11, navy)
    }
    // Tyre fenders along the hull.
    for (const z of [-4, -1, 2, 5])
      add(
        new T.TorusGeometry(0.226, 0.09, 7, 16).rotateY(Math.PI / 2),
        side * 2.146,
        0.76,
        z,
        rubber,
        tyre,
      )
    for (const x of [-0.46, 0.46]) box(x, 2, -5 + side * 1.4, 0.063, 1.87, 0.062, steel)
    // Guard rail stanchions and top rail.
    for (let i = -3; i <= 3; i++) post(side * 1.91, 1.39, i * 1.89, 0.03, 0.84, steel)
    rail(new V(side * 1.91, 1.81, -5.67), new V(side * 1.91, 1.81, 5.67), 0.032, brass)
  }
}

/** Passenger ferry: lettered hull sides, saloon cabin, central wheelhouse and twin funnels. */
function buildPassengerFerry(builder: FerryBuilder) {
  const { add, box, post, startFittings } = builder
  const { lamp, letter, cabin, glass, deck, tyre, board } = finishId

  add(hull(-0.35, 1.12, 2.11, 0.88), 0, 0, 0, navy)
  add(hull(0.77, 0.14, 2.17, 1), 0, 0, 0, rubber, tyre)
  add(hull(passengerDeck - 0.09, 0.09, 2.12, 1), 0, 0, 0, ivory, deck)

  // Lower saloon and roof.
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

  for (const side of [-1, 1]) {
    // Saloon window mullions.
    for (let i = -3; i <= 3; i++) {
      box(side * 1.658, 2.43, i, 0.093, 1.24, 0.09, navy)
      box(side * 1.704, 2.43, i, 0.035, 1.24, 0.046, brass)
    }
    for (const z of [-3.94, 3.94]) {
      box(side * 1.63, 2.43, z, 0.18, 1.26, 0.27, ivory)
      box(side * 0.59, 2.43, z * 1.022, 0.08, 1.25, 0.09, ivory)
    }

    // Name board on the hull side.
    box(side * 1.741, 1.395, 0, 0.028, 0.49, 3.58, navy)
    add(
      new T.PlaneGeometry(3.46, 0.43).rotateY((side * Math.PI) / 2),
      side * 1.763,
      1.4,
      0,
      brass,
      letter,
    )

    // Boarding doors with porthole, trim and wheelhouse window frames.
    for (const j of [-1, 1]) {
      box(side * 1.72, 2.02, j * doorOffset, 0.089, 1.99, 0.93, navy)
      box(side * 1.769, 2.4, j * doorOffset, 0.032, 0.95, 0.69, teal)
      add(
        new T.CylinderGeometry(0.254, 0.254, 0.042, 24).rotateZ(Math.PI / 2),
        side * 1.792,
        2.46,
        j * doorOffset,
        navy,
        glass,
      )
      add(
        new T.TorusGeometry(0.257, 0.041, 6, 24).rotateY(Math.PI / 2),
        side * 1.811,
        2.46,
        j * doorOffset,
        brass,
      )
      box(side * 1.774, 1.32, j * doorOffset, 0.03, 0.35, 0.69, teal)
      box(side * 1.195, 4.04, j * 0.96, 0.099, 0.78, 0.09, ivory)
      box(side * 0.62, 4.04, j * 1.36, 0.086, 0.75, 0.073, ivory)
      box(side * 1.76, 2.97, j * 1.01, 0.045, 0.045, 1.77, '#ffcf86', lamp)
    }

    // Destination board at each end and a navigation light on each side.
    box(0, 3.17, side * 4.322, 1.98, 0.32, 0.065, navy)
    add(
      new T.PlaneGeometry(1.9, 0.26).rotateY(side > 0 ? 0 : Math.PI),
      0,
      3.17,
      side * 4.36,
      '#ffc96c',
      board,
    )
    post(side * 1.19, 4.65, 0, 0.11, 0.21, side === 1 ? '#ff2417' : '#16ffb2', lamp)
  }

  // Paired, flared stacks read from either direction on the crossing.
  for (const end of [-1, 1]) {
    const z = end * funnelZ
    post(0, 3.57, z, 0.44, 0.59, teal)
    post(0, 4.18, z, 0.317, 1.13, navy)
    post(0, 4.59, z, 0.327, 0.27, '#9e3c20')
    for (const y of [3.77, 4.43, 4.74]) post(0, y, z, 0.357, 0.061, brass)
    post(0, 4.82, z, 0.398, 0.119, rubber, tyre)
    post(0, 4.89, z, 0.326, 0.03, brass)
    post(0, stackHeight - 0.01, z, 0.288, 0.017, rubber, tyre)
  }

  startFittings()
  for (const side of [-1, 1]) addPassengerFittings(builder, side)
}

/** Rails, vents, mooring hardware, lifebuoys, fenders and liferafts on one side. */
function addPassengerFittings({ add, box, rail, post }: FerryBuilder, side: number) {
  const { lamp, tyre } = finishId

  for (const height of [1.14, 1.679]) box(side * 1.747, height, 0, 0.031, 0.031, 3.53, brass)
  rail(new V(side * 1.64, 3.37, -3.87), new V(side * 1.64, 3.37, 3.87), 0.054, brass)
  for (let i = -3; i <= 3; i++) post(side * 1.64, 3.36, i, 0.081, 0.163, navy)

  for (const end of [-1, 1]) {
    const z = end * funnelZ

    // Cowl vent bent over towards the funnel.
    rail(new V(side * 0.94, 3.69, z), new V(side * 0.94, 4.05, z), 0.069, brass)
    rail(new V(side * 0.94, 4.05, z), new V(side * 0.77, 4.22, z), 0.071, brass)
    rail(new V(side * 0.77, 4.22, z), new V(side * 0.31, 4.22, z), 0.073, brass)
    post(side * 0.94, 3.92, z, 0.101, 0.054, navy)

    // Door grab rails.
    for (let i = 0; i < 4; i++)
      box(side * 1.8, 1.21 + i * 0.07, end * doorOffset, 0.025, 0.035, 0.52, brass)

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
      const [x, along] = path[i]
      // The centreline post at each end is shared, so only one side adds it.
      if (x || side > 0) post(side * x, 1.43, end * along, 0.032, 0.9, steel)
      if (i)
        for (const height of [1.39, 1.87]) {
          const [previousX, previousAlong] = path[i - 1]
          rail(
            new V(side * previousX, height, end * previousAlong),
            new V(side * x, height, end * along),
            0.028,
            height > 1.5 ? brass : steel,
          )
        }
    }

    // Bollard, cleat and lifebuoy with its holder.
    post(side * 1.39, 1.125, end * 4.84, 0.105, 0.25, rubber)
    post(side * 1.39, 1.27, end * 4.84, 0.146, 0.065, steel)
    box(side * 1.81, 1.89, end * 2.78, 0.058, 0.31, 0.044, steel)
    box(side * 1.774, 2.45, end * 2.96, 0.055, 1.14, 0.047, orange)
    add(
      new T.TorusGeometry(0.307, 0.083, 8, 24).rotateY(Math.PI / 2),
      side * 1.87,
      2.12,
      end * 3.51,
      orange,
    )
    for (const t of [-1, 1]) {
      box(side * 1.87, 2.12 + t * 0.309, end * 3.51, 0.18, 0.166, 0.114, ivory)
      box(side * 1.87, 2.12, end * 3.51 + t * 0.309, 0.18, 0.114, 0.166, ivory)
    }

    // Tyre fenders hung on short chains.
    for (const along of [1.48, 3.53]) {
      add(
        new T.TorusGeometry(0.235, 0.093, 7, 16).rotateY(Math.PI / 2),
        side * 2.155,
        0.717,
        end * along,
        rubber,
        tyre,
      )
      rail(
        new V(side * 2.16, 0.97, end * along),
        new V(side * 1.87, 1.17, end * along),
        0.024,
        steel,
      )
    }

    // Funnel stay and vent base.
    rail(new V(side * 0.71, 4.02, end * 1.41), new V(side * 0.14, 3.75, end * 1.41), 0.017, rubber)
    post(side * 0.94, 3.44, end * funnelZ, 0.22, 0.35, navy)
    post(side * 0.94, 3.64, end * funnelZ, 0.247, 0.074, steel)
  }

  // Liferaft canisters strapped to cradles.
  box(0, 3.32, side * 3.51, 2.2, 0.12, 0.56, navy)
  add(new T.CapsuleGeometry(0.233, 1.58, 3, 12).rotateZ(Math.PI / 2), 0, 3.61, side * 3.51, ivory)
  for (const x of [-0.62, 0.62])
    add(
      new T.CylinderGeometry(0.24, 0.24, 0.08, 12).rotateZ(Math.PI / 2),
      x,
      3.61,
      side * 3.51,
      orange,
    )

  // Mast stay and side lamp.
  post(side * 0.94, 5.16, 0.52, 0.018, 1.27, steel)
  post(side * 0.67, 5.52, 0, 0.058, 0.15, '#ff9a47', lamp)
}
