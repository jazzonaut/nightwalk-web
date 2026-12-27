// Procedural enamel-and-brass models for road traffic and street furniture: every fleet
// vehicle and body style, cyclists, stop signs, traffic signals, bus and skycraft platforms, bay
// markings, roadworks barriers and delivery robots. Each builder bakes its parts into
// one merged geometry whose `joint` and `label` attributes drive the vehicle shader.
import * as T from 'three'
import type { Platform } from '../core/transit.ts'
import { streetElevation } from '../core/street-elevation.ts'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'

import { axlesFor } from './road-pose.ts'
import { roadTraffic, worldgen } from '../core/config.ts'
import type { Kind } from '../core/motor.ts'
import {
  Joint,
  axleLabels,
  bikeHardware,
  coachwork,
  customBodyDetails,
  customWheel,
  monsterTruckHardware,
  pilot,
  wheelArch,
} from './custom-motors.ts'
import { panels, firstPanel } from './textures/fleet.ts'
import { Model } from './night-models.ts'

const V = T.Vector3

// Fleet palette. Colours above 1 are emissive in the vehicle shader.
const ink = 0x111323,
  steel = 0x536179,
  brass = 0xc28d56,
  ivory = 0xefd9ad,
  rubber = 0x0b0c13
const amber = new T.Color(2.9, 0.76, 0.14),
  ice = new T.Color(0.16, 1.8, 2.3)
const glassTint = 0x183149

/** Lamp and sign joints whose `label` is projected across the emitter face. */
const lensJoints: number[] = [
  Joint.headlamp,
  Joint.tailLamp,
  Joint.indicator,
  Joint.beacon,
  Joint.reverseLamp,
  Joint.runningLight,
  Joint.brakeLight,
]

/**
 * Alternate bodies that share the simulation footprint, lamps and wheel joints of
 * their parent class: three coupé styles and a produce truck on the van footprint.
 */
export const bodyStyles = ['brake', 'classic', 'rally', 'market'] as const

type BodyStyle = (typeof bodyStyles)[number]

/** Fleet kinds built by the shared car, van, bus and lorry builder in `motorModel`. */
type RoadKind = Exclude<Kind, 'bike' | 'monowheel' | 'superbike' | 'monster'>

/** Custom garage cars that use the clear-coated skin and custom wheels. */
type CustomCar = 'lowrider' | 'drift' | 'rocket'

/**
 * Picks a stable body style for vehicle `id` so parked, street and motorway traffic
 * match. Uses the top two bits of a Fibonacci hash so motorway slots four apart vary.
 */
export function vehicleBody(kind: Kind, id: number) {
  const sample = Math.imul(id, 0x9e3779b1) >>> 30
  if (kind === 'coupe' && sample) return bodyStyles[sample - 1]
  return kind === 'van' && sample === 1 ? 'market' : kind
}

/**
 * Lofts a painted shell through horizontal sections `[height, half width, rear z,
 * nose z]` in metres. Clipped corners preserve the long enamel highlights without
 * subdivision surfaces. Clear-coat (`Joint.clearCoat`) lofts use the rounded coachwork
 * skin instead, and glass panes get flat normals and pane coordinates.
 */
function loft(model: Model, paint: number, sections: number[][]) {
  if (model.joint === Joint.clearCoat) return coachwork(model, sections, paint)
  const points: number[] = [],
    index: number[] = []
  for (const [i, [y, halfWidth, back, front]] of sections.entries()) {
    const corner = Math.min(0.22, halfWidth * 0.29, (front - back) * 0.2)
    // Octagonal ring, anticlockwise from the rear left.
    for (const [x, z] of [
      [-halfWidth + corner, back],
      [halfWidth - corner, back],
      [halfWidth, back + corner],
      [halfWidth, front - corner],
      [halfWidth - corner, front],
      [-halfWidth + corner, front],
      [-halfWidth, front - corner],
      [-halfWidth, back + corner],
    ])
      points.push(x, y, z)
    if (i)
      for (let j = 0; j < 8; j++) {
        const a = 8 * (i - 1) + j,
          b = 8 * (i - 1) + ((j + 1) % 8)
        index.push(a, a + 8, b, b, a + 8, b + 8)
      }
  }
  // Fan caps close the bottom and top sections.
  const last = (sections.length - 1) * 8
  for (let i = 1; i < 7; i++) index.push(0, i, i + 1, last, last + i + 1, last + i)

  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  geometry.setIndex(index)
  // Keep a consistent normal and sill-to-roof gradient on each pane.
  if (model.joint === Joint.glass) {
    const flat = geometry.toNonIndexed()
    flat.computeVertexNormals()
    flat.setIndex(Array.from({ length: flat.attributes.position.count }, (_, i) => i))
    model.part(flat, paint, 0, 0, 0)
    glassCoordinates(flat, false)
    return
  }
  geometry.computeVertexNormals()
  model.part(geometry, paint, 0, 0, 0)
}

/**
 * Reuses the label channels for the cabin type (1 for bus side windows) and the
 * normalised height within this pane.
 */
function glassCoordinates(geometry: T.BufferGeometry, busSide: boolean) {
  geometry.computeBoundingBox()
  const { min, max } = geometry.boundingBox!
  const position = geometry.attributes.position
  const coords = new T.BufferAttribute(new Float32Array(position.count * 2), 2)
  for (let i = 0; i < position.count; i++)
    coords.setXY(i, +busSide, (position.getY(i) - min.y) / (max.y - min.y))
  geometry.setAttribute('label', coords)
}

/**
 * Road wheel of `radius` metres with its hub at (x, radius, z). `bike` shows both
 * faces; `steel` has a pressed disc with holes, `alloy` five spokes.
 */
function roadWheel(
  model: Model,
  x: number,
  z: number,
  radius: number,
  style: 'bike' | 'alloy' | 'steel' = 'alloy',
) {
  const first = model.parts.length
  model.joint = Joint.wheel
  const side = Math.sign(x) || 1
  const barrel = (offset: number, barrelRadius: number, width: number, paint: number) =>
    model.part(
      new T.CylinderGeometry(barrelRadius, barrelRadius, width, 16).rotateZ(Math.PI / 2),
      paint,
      x + offset * side,
      radius,
      z,
    )

  // Crown the tyre shoulders and recess the inner barrel behind the rim.
  // Profile points are (radius fraction, offset across the tread in metres).
  const profile = [
    [0.55, -0.14],
    [0.89, -0.14],
    [1, -0.1],
    [1, 0.09],
    [0.92, 0.137],
    [0.67, 0.15],
    [0.59, 0.128],
  ]
  model.part(
    new T.LatheGeometry(
      profile.map(([fraction, depth]) => new T.Vector2(fraction * radius, depth)),
      20,
    ).rotateZ((-side * Math.PI) / 2),
    rubber,
    x,
    radius,
    z,
  )
  barrel(0, radius * 0.62, 0.263, ink)

  for (const face of style === 'bike' ? [-1, 1] : [side]) {
    model.part(
      new T.RingGeometry(0.53 * radius, 0.66 * radius, 20).rotateY((face * Math.PI) / 2),
      0x9cabb4,
      x + face * 0.152,
      radius,
      z,
    )
    if (style === 'steel') {
      model.part(
        new T.CircleGeometry(0.54 * radius, 16).rotateY((face * Math.PI) / 2),
        0x6b798b,
        x + face * 0.15,
        radius,
        z,
      )
      for (let i = 0; i < 8; i++) {
        const angle = (i * Math.PI) / 4
        model.part(
          new T.CircleGeometry(0.077 * radius, 6).rotateY((face * Math.PI) / 2),
          ink,
          x + face * 0.153,
          radius + radius * 0.395 * Math.cos(angle),
          z + radius * 0.395 * Math.sin(angle),
        )
      }
      continue
    }
    for (let i = 0; i < 5; i++) {
      const angle = (i * Math.PI * 2) / 5
      model.part(
        new T.BoxGeometry(0.018, radius * 0.52, radius * 0.106).rotateX(angle + 0.19),
        0x83919d,
        x + face * 0.15,
        radius + radius * 0.34 * Math.cos(angle),
        z + radius * 0.34 * Math.sin(angle),
      )
    }
  }
  barrel(0, radius * 0.19, 0.33, steel)
  axleLabels(model, first, radius, z)
}

/** Adds a thin plate of size (w, h) that shows the sign atlas row selected by `joint`. */
function signPlate(
  model: Model,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  joint: number,
) {
  model.joint = joint
  const geometry = new T.BoxGeometry(w, h, 0.026)
  const uv = geometry.getAttribute('uv')
  model.part(geometry, ink, x, y, z)
  geometry.setAttribute('label', uv)
  model.joint = Joint.trim
}

/** Gives every part a `label`, projecting it across the face of lamps and signal lenses. */
function labelled(model: Model) {
  for (const geometry of model.parts) {
    const joint = geometry.attributes.joint.getX(0)
    if (joint >= Joint.signalLamp || lensJoints.includes(joint)) {
      // Project onto the emitter face, including cylinders without UVs.
      geometry.computeBoundingBox()
      const { min, max } = geometry.boundingBox!
      const position = geometry.attributes.position
      const label = new T.BufferAttribute(new Float32Array(position.count * 2), 2)
      for (let i = 0; i < position.count; i++)
        label.setXY(
          i,
          (2 * (position.getX(i) - min.x)) / (max.x - min.x) - 1,
          (2 * (position.getY(i) - min.y)) / (max.y - min.y) - 1,
        )
      geometry.setAttribute('label', label)
    }
    if (!geometry.attributes.label)
      geometry.setAttribute(
        'label',
        new T.BufferAttribute(new Float32Array(geometry.attributes.position.count * 2), 2),
      )
  }
  return model.build()
}

/** Delivery scooter with a top box. */
function scooter(model: Model) {
  for (const end of [-1, 1]) {
    roadWheel(model, 0, end * 0.78, 0.35, 'bike')
    for (const x of [-0.19, 0.19])
      model.rod(new V(x, 0.35, end * 0.78), new V(x, 0.79, end * 0.27), 0.045, brass)
  }
  model.joint = Joint.paint
  model.ball(0, 0.62, 0, 0.32, 0.29, 0.58, ivory)
  model.box(0, 0.87, -0.58, 0.62, 0.49, 0.54, ivory)
  model.joint = Joint.trim
  for (const side of [-1, 1]) decal(model, 'courier', side, side * 0.312, 0.884, -0.58, 0.485, 0.19)
  // Tail reflector, headlamp bar, handlebar, then the rider's body, helmet and visor.
  model.box(0, 0.85, -0.86, 0.59, 0.06, 0.025, new T.Color(2, 0.04, 0.01))
  model.box(0, 1.02, 0.67, 0.46, 0.08, 0.08, ice)
  model.box(0, 0.89, 0.45, 0.78, 0.06, 0.08, steel)
  model.ball(0, 1.06, -0.04, 0.24, 0.35, 0.24, ink)
  model.ball(0, 1.4, 0.14, 0.2, 0.21, 0.21, brass)
  model.ball(0, 1.41, 0.218, 0.192, 0.11, 0.17, ink)
  for (const side of [-1, 1]) {
    model.rod(new V(side * 0.18, 1.19, 0), new V(side * 0.34, 0.91, 0.45), 0.075, steel)
    model.rod(new V(side * 0.21, 0.86, -0.15), new V(side * 0.26, 0.47, 0.13), 0.095, ink)
  }
  return labelled(model)
}

/** Open bed of the produce truck with tied crates. `x` and `z` are the van half extents. */
function marketBed(model: Model, x: number, z: number) {
  const front = z - 1.92,
    back = -z + 0.09,
    length = front - back,
    mid = (front + back) / 2
  const wood = 0x985835

  // Slatted sides, stakes and the headboard posts.
  model.box(0, 1.158, mid, x * 2 - 0.08, 0.07, length, wood)
  for (const side of [-1, 1]) {
    for (const y of [1.26, 1.403, 1.546])
      model.box(side * (x - 0.075), y, mid, 0.07, 0.117, length, wood)
    for (const stakeZ of [back, mid, front])
      model.box(side * (x - 0.041), 1.37, stakeZ, 0.064, 0.56, 0.067, steel)
    model.box(side * (x - 0.105), 1.755, front, 0.072, 1.21, 0.09, ink)
  }
  for (const y of [1.26, 1.403, 1.546]) model.box(0, y, back, 2 * x - 0.17, 0.117, 0.068, wood)
  for (const y of [1.74, 2.05, 2.33]) model.box(0, y, front, 2 * x - 0.2, 0.06, 0.06, steel)

  // Two rows of tied produce crates, with a second tier against the cab.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const crateX = 0.436 * side,
        crateZ = back + 0.65 + i * 0.99,
        top = i === 2 ? 1.99 : 1.59
      const rim = side === 1 ? 0x4f8977 : 0xce863f
      for (let y = 1.39; y < top; y += 0.4) {
        model.box(crateX, y, crateZ, 0.783, 0.38, 0.92, side === 1 ? 0x29564c : 0x98572a)
        model.box(crateX, y + 0.165, crateZ, 0.808, 0.048, 0.945, rim)
        model.box(crateX, y + 0.083, crateZ - 0.462, 0.24, 0.061, 0.012, ink)
      }
      // A 3 x 3 heap of fruit on the top crate.
      for (const dx of [-0.24, 0, 0.24])
        for (const dz of [-0.28, 0, 0.28]) {
          model.part(
            new T.SphereGeometry(0.133, 6, 4).scale(1, 0.88, 1),
            i === 1 ? 0x8ba053 : 0xe79224,
            crateX + dx,
            top - 0.038,
            crateZ + dz,
          )
        }
    }
    // Tie-down straps over the load.
    for (const strapZ of [back + 0.65, front - 0.58]) {
      const y = strapZ > mid ? 2.1 : 1.7
      model.rod(new V(side * x, 1.17, strapZ), new V(side * 0.81, y, strapZ), 0.024, ink)
      model.box(side * 0.406, y, strapZ, 0.813, 0.031, 0.062, ink)
    }
  }
}

/** Superbike with a tucked rider, or the monowheel (`mono`) with its rider inside the hoop. */
function racer(model: Model, mono: boolean) {
  const radius = roadTraffic.fleet.monowheel[2] / 2
  if (mono) {
    // Only the outer tyre and its luminous tread rotate. The cockpit hangs inside.
    model.joint = Joint.wheel
    const first = model.parts.length
    const hoop = (hoopRadius: number, thickness: number, x: number, colour: number | T.Color) => {
      model.part(
        new T.TorusGeometry(hoopRadius, thickness, 16, 96).rotateY(Math.PI / 2),
        colour,
        x,
        radius,
        0,
      )
    }
    hoop(radius - 0.14, 0.14, 0, rubber)
    for (const side of [-1, 1]) {
      hoop(radius - 0.14, 0.024, side * 0.137, ice)
      hoop(radius - 0.23, 0.034, side * 0.106, steel)
    }
    // Tread blocks on both shoulders and inner bearing pads around the hoop.
    for (let j = 0; j < 64; j++) {
      const angle = (j * Math.PI) / 32
      for (const side of [-1, 1]) {
        model.part(
          new T.BoxGeometry(0.049, 0.042, 0.073).rotateX(angle),
          j % 4 === 0 ? brass : steel,
          side * 0.137,
          radius + 0.863 * Math.cos(angle),
          0.863 * Math.sin(angle),
        )
        model.part(
          new T.BoxGeometry(0.103, 0.014, 0.026).rotateX(angle),
          0x242330,
          side * 0.055,
          radius + (radius - 0.019) * Math.cos(angle),
          (radius - 0.019) * Math.sin(angle),
        )
      }
    }
    axleLabels(model, first, radius, 0)

    // Fixed half-hoop cradle arms and struts.
    for (const side of [-1, 1]) {
      model.part(
        new T.TorusGeometry(radius - 0.27, 0.039, 6, 36, Math.PI)
          .rotateZ(Math.PI)
          .rotateY(Math.PI / 2),
        brass,
        side * 0.18,
        radius,
        0,
      )
      model.rod(new V(side * 0.18, 0.32, 0), new V(side * 0.28, 0.96, -0.4), 0.048, steel)
    }
    model.joint = Joint.clearCoat
    model.ball(0, 0.64, 0, 0.36, 0.28, 0.57, ivory)
    model.joint = Joint.trim
  } else {
    for (const end of [-1, 1]) {
      customWheel(model, 'superbike', 0, end * 0.77, 0.34)
      for (const x of [-0.19, 0.19])
        model.rod(new V(x, 0.34, end * 0.77), new V(x, 0.76, end * 0.32), 0.042, brass)
      model.rod(new V(end * 0.21, 0.31, -0.15), new V(end * 0.25, 0.57, -0.91), 0.061, steel)
      model.rod(new V(end * 0.34, 0.45, -0.25), new V(end * 0.32, 0.73, 0.49), 0.023, ice)
    }
    // Clear-coated tank and fairing, then the tail section.
    model.joint = Joint.clearCoat
    loft(model, ivory, [
      [0.21, 0.21, -0.29, 0.27],
      [0.53, 0.34, -0.43, 0.45],
      [0.86, 0.29, 0.02, 0.89],
      [0.94, 0.21, 0.17, 0.77],
    ])
    loft(model, ivory, [
      [0.61, 0.15, -0.61, -0.15],
      [0.81, 0.26, -1, -0.22],
      [0.87, 0.2, -0.96, -0.51],
    ])
    model.joint = Joint.trim
  }
  if (!mono) {
    // Recessed fairing vents, bright trailing edges and flush engine covers.
    for (const s of [-1, 1]) {
      for (let j = 0; j < 3; j++) {
        model.part(
          new T.BoxGeometry(0.045, 0.122, 0.026).rotateX(-0.49),
          ink,
          s * 0.325,
          0.58,
          j * 0.073 + 0.134,
        )
        model.part(
          new T.BoxGeometry(0.012, 0.11, 0.011).rotateX(-0.49),
          brass,
          s * 0.349,
          0.58,
          j * 0.073 + 0.145,
        )
      }
      for (const [r, c, offset] of [
        [0.121, steel, 0.322],
        [0.095, ink, 0.339],
        [0.052, brass, 0.345],
      ]) {
        model.part(
          new T.CylinderGeometry(r, r, 0.021, 24).rotateZ(Math.PI / 2),
          c,
          s * offset,
          0.502,
          -0.058,
        )
      }
    }
  }
  pilot(model, mono)
  bikeHardware(model, mono)
  for (const side of [-1, 1]) {
    model.joint = Joint.headlamp
    model.box(side * 0.16, mono ? 0.75 : 0.82, mono ? 0.48 : 0.829, 0.134, 0.053, 0.09, ice)
    model.joint = Joint.tailLamp
    model.box(side * 0.12, mono ? 1.12 : 0.81, mono ? -0.47 : -0.984, 0.172, 0.047, 0.047, amber)
    model.joint = Joint.trim
  }
  return labelled(model)
}

/** Monster truck on custom wheels of 0.82 m radius with a clear-coated cab and light bar. */
function monsterTruck(model: Model) {
  const [length, width, height] = roadTraffic.fleet.monster
  const x = width / 2,
    z = length / 2
  const radius = 0.82
  monsterTruckHardware(model, x, z, z * roadTraffic.wheelbase_fraction)

  // Axles, wheels, suspension links and the lamp at each corner.
  for (const end of [-1, 1]) {
    const axle = end * z * roadTraffic.wheelbase_fraction
    model.rod(new V(-1.1, radius, axle), new V(1.1, radius, axle), 0.12, steel)
    for (const side of [-1, 1]) {
      const hub = side * (x - 0.34)
      customWheel(model, 'monster', hub, axle, radius)
      model.rod(new V(side * 0.72, 0.76, axle), new V(side * 0.43, 1.58, axle * 0.62), 0.092, brass)
      model.rod(new V(side * 0.53, 0.85, axle), new V(side * 0.55, 1.4, -axle * 0.32), 0.067, steel)
      model.joint = end > 0 ? Joint.headlamp : Joint.tailLamp
      model.box(side * 0.69, 1.76, end * z, 0.36, 0.14, 0.06, ivory)
      model.joint = Joint.trim
    }
  }

  // Body, cab glass and roof.
  model.joint = Joint.clearCoat
  loft(model, ivory, [
    [1.22, 0.66, -z + 0.15, z - 0.16],
    [1.58, 0.93, -z, z],
    [1.95, 1, -z, z],
    [2, 0.93, -z + 0.1, z - 0.11],
  ])
  model.joint = Joint.glass
  glassCoordinates(
    coachwork(
      model,
      [
        [1.99, 0.92, -0.62, 1.5],
        [height - 0.22, 0.73, -0.55, 0.94],
      ],
      0x182d42,
    ),
    false,
  )
  model.joint = Joint.clearCoat
  model.box(0, height - 0.17, 0.22, 1.63, 0.12, 1.65, ivory)
  model.joint = Joint.trim

  // Bed floor, grille, cage bars, side marker strips and the roof light bar.
  model.box(0, 2, -1.62, 1.63, 0.06, 1.75, ink)
  model.box(0, 1.72, z, 1.01, 0.36, 0.08, ink)
  for (let i = -4; i <= 4; i++) model.box(i * 0.11, 1.72, z + 0.05, 0.047, 0.33, 0.04, steel)
  for (const side of [-1, 1]) {
    model.rod(new V(side * 0.73, 2, -2.31), new V(side * 0.73, 2.59, -0.58), 0.069, brass)
    model.rod(new V(side * 0.9, 2, 1.48), new V(side * 0.72, 2.63, 0.95), 0.062, ink)
    model.box(side * 1.002, 1.84, 0, 0.03, 0.064, 4.81, amber)
    model.box(side * 1.018, 1.57, 0.04, 0.059, 0.43, 1.33, ink)
    decal(model, 'racing', side, side * 1.05, 1.57, 0.04, 1.24, 0.388)
    for (const dx of [-0.59, 0.59])
      model.rod(new V(side * 1.04, 1.27, dx), new V(side * 1.27, 1.12, dx), 0.03, steel)
    model.box(side * 1.215, 1.121, 0, 0.212, 0.064, 1.356, steel)
    for (let j = -4; j <= 4; j++) model.box(side * 1.215, 1.162, 0.139 * j, 0.19, 0.019, 0.038, ink)
  }
  for (let i = -2; i <= 2; i++) model.box(i * 0.275, height - 0.07, 0.81, 0.212, 0.12, 0.16, amber)
  return labelled(model)
}

/**
 * Dimensions and style flags shared by the car, van, bus and lorry builders. Lengths
 * are metres; z runs from the tail (-) to the nose (+), and `x`/`z` are half extents.
 */
interface BodyPlan {
  kind: RoadKind
  /** Shooting brake, classic coupé or lowrider, rally coupé and produce truck styles. */
  estate: boolean
  classic: boolean
  rally: boolean
  market: boolean
  /** Lowrider, drift or rocket garage body. */
  custom: boolean
  /** Joint for painted panels: clear-coated on passenger cars. */
  enamel: number
  bus: boolean
  cab: boolean
  sport: boolean
  /** Taxi or sports car: low roof and side doors. */
  car: boolean
  truck: boolean
  sweeper: boolean
  length: number
  width: number
  height: number
  x: number
  z: number
  wheelRadius: number
  /** Waistline height where the glass begins. */
  belt: number
  /** Axle positions along z. */
  axles: number[]
  /** Rear of the painted body (behind the lorry cab for freight). */
  rear: number
  roof: number
  /** Roof half width at the top of the glass. */
  roofHalfWidth: number
  /** Rear glass base and top, and windscreen base and top, along z. */
  rearGlassBase: number
  rearGlassTop: number
  windscreenBase: number
  windscreenTop: number
}

/** Derives the body plan for a fleet kind and optional body style. */
function bodyPlan(kind: RoadKind, style: Kind | BodyStyle): BodyPlan {
  const estate = style === 'brake',
    classic = style === 'classic' || style === 'lowrider',
    rally = style === 'rally',
    market = style === 'market'
  const [length, width, height] = roadTraffic.fleet[kind],
    x = width / 2,
    z = length / 2
  const custom = kind === 'drift' || kind === 'rocket' || kind === 'lowrider'
  const bus = kind === 'bus',
    cab = kind === 'taxi',
    sport = kind === 'coupe' || custom,
    car = cab || sport,
    truck = kind === 'freight'
  const wheelRadius = car ? 0.345 : truck || bus ? 0.48 : 0.39
  const belt = classic ? 0.81 : sport ? 0.89 : cab ? 1.01 : 1.16
  // Set the bus axle behind the boarding step.
  const axles = axlesFor(kind, length)
  const rear = truck ? z - 2.32 : -z

  const roof = estate
    ? height - 0.09
    : market
      ? height - 0.25
      : car
        ? height - (cab ? 0.19 : 0.008)
        : truck
          ? height - 0.64
          : height - 0.16
  const rearGlassBase = market
    ? z - 1.81
    : estate
      ? -z + 0.16
      : classic
        ? -z * 0.62
        : car
          ? -z * (cab ? 0.84 : 0.81)
          : rear + 0.08
  const windscreenBase = classic ? z * 0.39 : estate ? z * 0.57 : car ? z * 0.49 : z - 0.16
  // Rake the windscreen and rear glass back by these distances.
  const windscreenTop =
    windscreenBase -
    (classic ? 0.43 : estate ? 0.64 : sport ? 0.87 : cab ? 0.68 : bus ? 0.13 : 0.37)
  const rearGlassTop =
    rearGlassBase + (estate ? 0.19 : classic ? 0.48 : sport ? 0.94 : cab ? 0.42 : 0.14)
  const roofHalfWidth = x - (car ? 0.235 : bus ? 0.075 : 0.14)

  return {
    kind,
    estate,
    classic,
    rally,
    market,
    custom,
    enamel: car ? Joint.clearCoat : Joint.paint,
    bus,
    cab,
    sport,
    car,
    truck,
    sweeper: kind === 'sweeper',
    length,
    width,
    height,
    x,
    z,
    wheelRadius,
    belt,
    axles,
    rear,
    roof,
    roofHalfWidth,
    rearGlassBase,
    rearGlassTop,
    windscreenBase,
    windscreenTop,
  }
}

/** Floor pan plus underbody rails, axle housings and the centre tunnel that show in a roll. */
function addChassis(model: Model, plan: BodyPlan) {
  const { width, length, x, z } = plan
  const axleZ = z * roadTraffic.wheelbase_fraction
  model.box(0, 0.37, 0, width - 0.4, 0.34, length - 0.15, ink)
  for (const side of [-1, 1]) {
    model.box(side * x * 0.58, 0.185, 0, 0.095, 0.07, length * 0.8, steel)
    model.box(0, 0.19, side * axleZ, width - 0.25, 0.095, 0.16, steel)
    model.box(0, 0.16, side * axleZ, 0.42, 0.12, 0.35, ink)
  }
  model.box(0, 0.17, 0, 0.15, 0.09, length * roadTraffic.wheelbase_fraction, steel)
  model.box(0, 0.16, z * 0.34, width * 0.42, 0.11, z * 0.33, 0x343949)
}

/** Painted lower body, glasshouse and roof, plus the van box and lorry or bus upper works. */
function addShell(model: Model, plan: BodyPlan) {
  const { x, z, belt, rear, roof, roofHalfWidth, height, width, length } = plan

  model.joint = plan.enamel
  loft(model, ivory, [
    [0.235, x - 0.085, rear + 0.08, z - 0.095],
    [0.32, x - 0.015, rear + 0.025, z - 0.025],
    [0.46, x, rear, z],
    [belt - 0.11, x, rear, z],
    [belt - 0.045, x - 0.018, rear + 0.028, z - 0.067],
    [belt, x - 0.055, rear + 0.09, z - 0.18],
  ])

  model.joint = Joint.glass
  const windows = [
    [belt - 0.035, x - 0.075, plan.rearGlassBase, plan.windscreenBase],
    [roof - 0.08, roofHalfWidth, plan.rearGlassTop, plan.windscreenTop],
  ]
  if (plan.enamel === Joint.clearCoat) glassCoordinates(coachwork(model, windows, glassTint), false)
  else loft(model, glassTint, windows)

  model.joint = plan.enamel
  loft(model, ivory, [
    [roof - 0.09, roofHalfWidth + 0.035, plan.rearGlassTop - 0.045, plan.windscreenTop + 0.04],
    [roof - 0.035, roofHalfWidth - 0.022, plan.rearGlassTop + 0.018, plan.windscreenTop - 0.015],
    [roof, roofHalfWidth - 0.14, plan.rearGlassTop + 0.15, plan.windscreenTop - 0.13],
  ])
  model.joint = Joint.trim

  if (plan.market) marketBed(model, x, z)

  // Vans, ambulances and sweepers carry a painted box behind the cab.
  if (!plan.car && !plan.bus && !plan.truck && !plan.market) {
    model.joint = Joint.paint
    loft(model, ivory, [
      [belt - 0.07, x - 0.025, -z + 0.04, z - 1.53],
      [roof - 0.12, x - 0.05, -z + 0.04, z - 1.53],
      [roof, x - 0.14, -z + 0.12, z - 1.63],
    ])
    model.joint = Joint.trim
  }

  if (plan.truck) {
    // Ribbed container with brass top and bottom rails and corner posts.
    model.box(0, height * 0.54, -1.2, width - 0.08, height * 0.92, length - 2.46, 0x304457)
    for (let i = 0; i < 13; i++)
      model.box(0, height * 0.56, -z + 0.18 + i * 0.376, width - 0.04, height * 0.82, 0.084, steel)
    for (const y of [0.68, height - 0.12]) model.box(0, y, -1.22, width, 0.12, length - 2.44, brass)
    for (const side of [-1, 1])
      model.box(0.78 * side, height * 0.55, -z, 0.05, height * 0.8, 0.05, ivory)
  }

  if (plan.bus) {
    // Front and rear route boards, roof pod and its vents.
    signPlate(model, 0, height - 0.45, z - 0.24, 1.9, 0.36, Joint.routeSign)
    signPlate(model, 0, height - 0.46, -z + 0.155, 1.76, 0.36, Joint.routeSign)
    model.box(0, height - 0.095, -1, 1.43, 0.22, 3.18, steel)
    for (let i = 0; i < 7; i++)
      model.box(0, height + 0.012, -2.3 + i * 0.42, 1.22, 0.042, 0.12, ink)
  }
}

/** Window seals, windscreen wipers and the door mirror on one side. */
function addGlazingTrim(model: Model, plan: BodyPlan, side: number) {
  const { x, belt, roof, roofHalfWidth, windscreenBase, windscreenTop } = plan
  const sideX = side * x

  // Window seals follow the taper from waist to roof.
  for (const [base, top, sign] of [
    [windscreenBase, windscreenTop, -1],
    [plan.rearGlassBase, plan.rearGlassTop, 1],
  ]) {
    model.joint = Joint.paint
    model.rod(
      new V(side * (x - 0.109), belt, base + sign * 0.111),
      new V(side * (roofHalfWidth - 0.035), roof - 0.068, top + sign * 0.114),
      plan.car ? 0.048 : 0.072,
      ivory,
    )
    model.joint = Joint.trim
  }

  // Each wiper sits on the slope of the windscreen; `t` runs from its base to its top.
  const blade = (across: number, t: number) =>
    new V(
      across,
      belt - 0.035 + t * (roof - 0.08 - belt + 0.035),
      windscreenBase + 0.018 + (windscreenTop - windscreenBase) * t,
    )
  if (!plan.car) {
    // A shallow rain visor above the windscreen and reflectors in the mirror pods.
    model.box(side * x * 0.41, roof - 0.079, windscreenTop + 0.064, x * 0.82, 0.059, 0.102, steel)
    model.box(side * (x + 0.109), belt + 0.225, windscreenBase - 0.322, 0.109, 0.036, 0.018, amber)
    for (const level of [0.31, 0.69])
      model.box(
        side * (x + 0.072),
        belt + level * 0.35,
        windscreenBase - 0.39,
        0.105,
        0.026,
        0.094,
        steel,
      )
  }
  const pivot = side * x * 0.39
  model.rod(blade(pivot - 0.27, 0.056), blade(pivot + 0.29, 0.105), 0.014, ink)
  model.rod(blade(pivot - 0.19, 0), blade(pivot, 0.08), 0.012, steel)

  // Mirror arm, housing and glass. Commercial mirrors are taller.
  const mirrorZ = windscreenBase - 0.38
  model.box(sideX, belt + 0.118, mirrorZ, 0.26, 0.043, 0.067, ink)
  model.box(sideX + side * 0.105, belt + 0.158, mirrorZ, 0.139, plan.car ? 0.098 : 0.29, 0.107, ink)
  model.box(
    sideX + side * 0.105,
    belt + 0.158,
    mirrorZ - 0.056,
    0.112,
    plan.car ? 0.069 : 0.254,
    0.012,
    steel,
  )
}

/** Style-specific flank trim: estate pillars and roof rails, classic whitewall strips, rally mud flaps. */
function addStyleFlank(model: Model, plan: BodyPlan, side: number) {
  const { x, belt, roof, roofHalfWidth, axles, wheelRadius } = plan
  const sideX = side * x
  if (plan.estate) {
    model.rod(
      new V(side * (x - 0.064), belt, -1.31),
      new V(side * roofHalfWidth, roof - 0.065, -1.4),
      0.047,
      ink,
    )
    for (const railZ of [-1.49, 0.28])
      model.box(side * 0.59, roof + 0.021, railZ, 0.068, 0.065, 0.13, steel)
    model.box(side * 0.59, roof + 0.062, -0.6, 0.061, 0.045, 1.99, ink)
    // Tall tail lamp up the rear pillar.
    model.joint = Joint.tailLamp
    model.rod(
      new V(side * (x - 0.245), belt - 0.03, plan.rearGlassBase - 0.014),
      new V(side * (roofHalfWidth - 0.162), roof - 0.084, plan.rearGlassTop - 0.012),
      0.036,
      ivory,
    )
    model.joint = Joint.trim
  }
  if (plan.classic) {
    model.box(sideX, 0.525, 0, 0.023, 0.04, 2 * (axles[1] - wheelRadius - 0.08), 0xc6c5bc)
    model.box(sideX, 0.451, 0, 0.023, 0.082, 2 * (axles[1] - wheelRadius - 0.08), 0x582921)
  }
  if (plan.rally) {
    model.box(sideX, 0.57, 0, 0.022, 0.118, 1.996, ivory)
    for (const axle of axles)
      model.box(side * (x - 0.084), 0.218, axle - 0.413, 0.219, 0.269, 0.043, 0x9e3021)
  }
}

/** Car doors: B pillar, waist and sill trims, shut lines and handles, and taxi chequers. */
function addCarDoors(model: Model, plan: BodyPlan, side: number) {
  const { x, belt, roof, roofHalfWidth, axles, wheelRadius, length, cab } = plan
  const sideX = side * x
  model.rod(
    new V(side * (x - 0.063), belt, -0.33),
    new V(side * roofHalfWidth, roof - 0.06, -0.45),
    0.053,
    ink,
  )
  model.box(sideX, belt - 0.109, 0, 0.013, 0.017, length - 0.52, steel)
  const span = axles[1] - wheelRadius - 0.1
  model.box(sideX, 0.335, 0, 0.033, 0.077, span * 2, ink)
  for (const shutLine of cab ? [-span, -0.32, span] : [-0.58, span]) {
    model.box(sideX, 0.5 * belt + 0.116, shutLine, 0.012, belt - 0.46, 0.014, ink)
    if (shutLine !== span) {
      model.box(sideX, belt - 0.178, shutLine + 0.165, 0.029, 0.048, 0.206, ink)
      model.box(sideX + side * 0.017, belt - 0.171, shutLine + 0.165, 0.019, 0.022, 0.172, 0xa5acb2)
    }
  }
  if (cab) {
    model.box(sideX, 0.663, 0, 0.017, 0.065, 2 * span, ink)
    for (let j = -6; j <= 6; j++) model.box(sideX, 0.73, j * 0.16, 0.021, 0.066, 0.081, ink)
  }
}

/** Bus saloon: tinted panes with interior lighting, skirt trim and the sliding doors. */
function addBusSide(model: Model, plan: BodyPlan, side: number) {
  const { x } = plan
  const sideX = side * x
  // Tinted panes, interior light trough and opening top vents.
  model.box(side * (x - 0.064), 2.02, 0, 0.045, 1.66, 8.35, ink)
  for (let i = 0; i < (side < 0 ? 6 : 7); i++) {
    const paneZ = -3.53 + i * 1.174
    model.joint = Joint.glass
    glassCoordinates(model.box(side * (x - 0.035), 2.01, paneZ, 0.024, 1.46, 1.106, 0x334a58), true)
    model.joint = Joint.trim
    model.box(side * (x - 0.017), 2.45, paneZ, 0.014, 0.042, 1.11, ink)
    model.box(side * (x - 0.018), 2.67, paneZ, 0.014, 0.024, 0.94, new T.Color(1.12, 0.71, 0.36))
  }
  model.box(sideX, 0.74, -0.36, 0.018, 0.044, 4, ivory)
  for (let j = 0; j < 4; j++) model.box(sideX, 0.565, -1.94 + j * 1.196, 0.018, 0.51, 0.017, ink)

  // Kerbside (-X) door aperture with two leaves that slide apart.
  if (side < 0) {
    model.box(sideX, 1.5, 3.55, 0.05, 2.31, 1.14, ink)
    for (const leaf of [-1, 1]) {
      model.joint = Joint.door * leaf
      model.box(sideX - 0.04, 1.5, 3.55 + leaf * 0.28, 0.055, 2.32, 0.54, steel)
      model.box(sideX - 0.074, 1.69, 3.55 + leaf * 0.28, 0.024, 1.74, 0.42, 0x0c1c29)
      model.box(sideX - 0.09, 1.12, 3.55 + leaf * 0.28, 0.018, 0.052, 0.415, brass)
      model.box(sideX - 0.09, 0.415, 3.55 + leaf * 0.28, 0.018, 0.069, 0.51, ivory)
      model.box(sideX - 0.09, 1.59, 3.55 + leaf * 0.078, 0.024, 1.15, 0.031, brass)
      model.joint = Joint.trim
    }
    decal(model, 'access', side, sideX - 0.017, 2.842, 3.55, 0.89, 0.221)
  }
}

/** Van, ambulance and sweeper box sides: a painted panel with ribs or the ambulance pulse line. */
function addVanSide(model: Model, plan: BodyPlan, side: number, livery: number) {
  const { x, z, length, roof, belt } = plan
  const sideX = side * x
  const depth = length - 2.13,
    center = -z + 0.29 + depth / 2
  const mid = (roof + belt) / 2
  model.box(side * (x - 0.032), mid, center, 0.025, roof - belt - 0.33, depth, ink)
  model.joint = Joint.paint
  model.box(side * (x - 0.021), mid, center, 0.016, roof - belt - 0.38, depth - 0.05, ivory)
  model.joint = Joint.trim
  if (plan.kind === 'rescue') {
    // Livery band with a heartbeat trace as (z offset, height offset) points.
    model.box(sideX, mid, center, 0.026, 0.48, depth - 0.07, livery)
    const pulse = [
      [-0.6, 0],
      [-0.21, 0],
      [-0.13, 0.087],
      [0, -0.154],
      [0.112, 0.192],
      [0.206, 0],
      [0.6, 0],
    ]
    const point = ([dz, dy]: number[]) => new V(sideX + side * 0.019, mid + dy, center + dz)
    for (let i = 1; i < pulse.length; i++)
      model.rod(point(pulse[i - 1]), point(pulse[i]), 0.019, ivory)
  } else {
    for (const y of [mid - 0.189, mid + 0.189])
      model.box(sideX, y, center, 0.016, 0.029, depth - 0.27, steel)
  }
  // Cab door shut line and handle.
  model.box(sideX, 0.754, z - 1.49, 0.013, 0.68, 0.019, ink)
  model.box(sideX, 0.912, z - 1.28, 0.043, 0.053, 0.22, ink)
}

/** Dark wheel wells, their lips and the wheels on one side. Keep the lip fixed to the body. */
function addWheels(model: Model, plan: BodyPlan, side: number) {
  const { x, wheelRadius } = plan
  const sideX = side * x
  for (const wheelZ of plan.axles) {
    model.part(
      new T.CircleGeometry(wheelRadius + 0.057, 20, 0, Math.PI).rotateY((side * Math.PI) / 2),
      0x05060b,
      sideX + side * 0.004,
      wheelRadius,
      wheelZ,
    )
    model.part(
      new T.RingGeometry(wheelRadius + 0.046, wheelRadius + 0.077, 20, 1, 0, Math.PI).rotateY(
        (side * Math.PI) / 2,
      ),
      0x2f3440,
      sideX + side * 0.014,
      wheelRadius,
      wheelZ,
    )
    if (plan.custom) {
      wheelArch(model, sideX, wheelRadius, wheelZ, plan.classic)
      customWheel(model, plan.kind as CustomCar, side * (x - 0.115), wheelZ, wheelRadius)
    } else
      roadWheel(
        model,
        side * (x - 0.125),
        wheelZ,
        wheelRadius,
        plan.sport && !plan.classic ? 'alloy' : 'steel',
      )
  }
}

/** Front and rear lamp clusters and indicators on one side. */
function addLamps(model: Model, plan: BodyPlan, side: number) {
  const { x, z, car } = plan
  const sideX = side * x
  for (const end of [-1, 1]) {
    const y = car ? 0.57 : 0.72
    if (plan.classic || plan.cab) {
      // Twin round lamps with chrome bezels and a low indicator.
      for (const across of [0.492, 0.707]) {
        const disk = (radius: number, depth: number, color: number) =>
          model.part(
            new T.CylinderGeometry(radius, radius, 0.04, 16).rotateX(Math.PI / 2),
            color,
            sideX * across,
            y,
            end * (z + depth),
          )
        disk(0.107, 0.008, plan.cab ? brass : 0xb9bdbc)
        model.joint = end === 1 ? Joint.headlamp : Joint.tailLamp
        disk(0.081, 0.034, ivory)
        model.joint = Joint.trim
      }
      model.joint = Joint.indicator
      model.box(sideX * 0.701, 0.427, end * z, 0.129, 0.047, 0.064, amber)
      model.joint = Joint.trim
      continue
    }

    // Lamp housing and its dark recess.
    const centreX = sideX * 0.61
    const faceZ = end * z
    const span = plan.width * 0.258
    const lampHeight = car ? 0.158 : 0.207
    model.box(centreX, y, faceZ, span + 0.034, lampHeight + 0.026, 0.049, steel)
    model.box(centreX, y, faceZ + end * 0.022, span, lampHeight, 0.026, ink)
    if (end === 1) {
      // Recess two projector lenses above a continuous running strip.
      const lensRadius = car ? 0.056 : 0.073
      for (const offset of [-1, 1]) {
        const lensX = centreX + offset * span * 0.205
        model.part(
          new T.CylinderGeometry(lensRadius * 1.18, lensRadius * 1.18, 0.033, 16).rotateX(
            Math.PI / 2,
          ),
          steel,
          lensX,
          y + 0.014,
          z + 0.044,
        )
        model.joint = Joint.headlamp
        model.part(new T.CircleGeometry(lensRadius, 20), ivory, lensX, y + 0.014, z + 0.062)
        model.joint = Joint.trim
      }
      model.joint = Joint.runningLight
      model.box(centreX, y - lampHeight * 0.375, z + 0.044, span * 0.92, 0.015, 0.012, ivory)
    } else {
      // Separate optical cells sit inside a common ruby lens surround.
      model.box(centreX, y, -z - 0.037, span * 0.973, lampHeight * 0.89, 0.009, 0x630d19)
      model.joint = Joint.tailLamp
      const cells = plan.sport ? 3 : 2
      for (let i = 0; i < cells; i++)
        model.box(
          centreX + span * ((i + 0.5) / cells - 0.5) * 0.95,
          y,
          -z - 0.046,
          (span * 0.9) / cells,
          lampHeight * 0.71,
          0.013,
          ivory,
        )
    }
    model.joint = Joint.indicator
    model.box(sideX * 0.81, y - lampHeight * 0.68, faceZ, 0.139, 0.032, 0.051, amber)
    model.joint = Joint.trim
  }
}

/** A flush enamel panel, facing a side wall or the tail. UVs stay upright on both flanks. */
function decal(
  model: Model,
  name: (typeof panels)[number],
  side: number,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
) {
  const plate = new T.PlaneGeometry(w, h).rotateY(side === 0 ? Math.PI : (side * Math.PI) / 2)
  const uv = plate.attributes.uv
  const joint = model.joint
  model.joint = firstPanel - panels.indexOf(name)
  model.part(plate, ivory, x, y, z).setAttribute('label', uv)
  model.joint = joint
}

/** Printed service markings, rub strips and retroreflectors in local chassis metres. */
function fleetFlank(m: Model, p: BodyPlan, s: number) {
  const { x, z, axles, roof, belt } = p
  const face = (x + 0.024) * s
  if (p.car) {
    const span = axles[1] - p.wheelRadius - 0.12
    if (p.cab) {
      decal(m, 'taxi', s, face, 0.499, 0.3, 0.84, 0.247)
      for (const end of [-1, 1]) m.box(face, 0.537, end * (span - 0.14), 0.012, 0.023, 0.25, brass)
    } else if (p.rally) {
      decal(m, 'racing', s, face, 0.538, 0.17, 0.92, 0.292)
    } else if (!p.custom) {
      m.box(face, 0.42, 0, 0.014, 0.023, span * 2, p.classic ? brass : steel)
      for (let i = 0; i < 3; i++)
        m.box(face, 0.58, span - 0.12 - i * 0.076, 0.017, 0.135, 0.035, ink)
    }
    return
  }
  if (p.bus) {
    decal(m, 'bus', s, face, 0.726, -0.35, 1.88, 0.494)
    for (const offset of [-1.75, 1.07]) {
      m.box(face, 0.7, offset, 0.026, 0.42, 0.62, ink)
      for (let i = 0; i < 5; i++)
        m.box(face + s * 0.019, 0.56 + i * 0.067, offset, 0.024, 0.028, 0.55, steel)
    }
    m.box(face, 1.185, -0.4, 0.02, 0.055, 7.42, brass)
    for (const dz of [-3.92, -1.98, 1.47, 2.81]) m.box(face, 0.43, dz, 0.035, 0.081, 0.126, amber)
    return
  }
  if (p.truck) {
    m.box(s * (x - 0.01), 2.11, -1.17, 0.04, 1.17, 3.75, ink)
    decal(m, 'cargo', s, s * (x + 0.013), 2.11, -1.17, 3.64, 1.105)
    decal(m, 'inspection', s, face, 3.02, -2.83, 1.03, 0.315)
    for (const dz of [-3.48, 0.98]) {
      m.box(s * x, 2.03, dz, 0.052, 2.62, 0.079, brass)
      for (let i = 0; i < 4; i++) m.box(face, 0.91 + i * 0.75, dz, 0.023, 0.084, 0.105, steel)
    }
  } else if (p.market) {
    decal(m, 'farm', s, face, 0.734, -0.26, 1.47, 0.415)
  } else {
    const middle = -z + 0.29 + (p.length - 2.13) / 2
    const h = (roof + belt) / 2
    if (p.sweeper) {
      decal(m, 'city', s, face, h, middle, 1.32, 0.424)
    } else if (p.kind === 'rescue') {
      decal(m, 'rescue', s, face, 0.74, -0.17, 1.72, 0.442)
      for (const end of [-1, 1])
        for (let i = 0; i < 4; i++)
          m.box(face, h, middle + end * (1.01 + 0.16 * i), 0.025, 0.319, 0.059, ivory)
    } else {
      decal(m, 'dispatch', s, face, h, middle, 2.66, 0.793)
      m.box(face, 0.805, -0.035, 0.024, 0.297, 1.69, ink)
      for (let j = 0; j < 4; j++)
        m.box(face + s * 0.019, 0.715 + j * 0.061, -0.035, 0.021, 0.021, 1.58, steel)
    }
  }
  if (!p.sweeper) {
    const size = p.truck ? 6 : 4
    for (let j = 0; j < size; j++)
      m.box(face, 1.033, -z + 0.45 + j * 0.66, 0.024, 0.044, 0.48, j % 2 ? ivory : brass)
  }
}

/** Recessed rear fittings, hinges, loading locks and bumper reflectors. */
function tailHardware(m: Model, p: BodyPlan) {
  const { x, z, roof } = p
  m.joint = Joint.trim
  for (const s of [-1, 1]) {
    m.box(s * (x - 0.33), 0.324, -z - 0.056, 0.18, 0.041, 0.01, 0xe14b26)
    if (p.car) {
      m.box(s * 0.55, 0.252, -z + 0.025, 0.205, 0.072, 0.135, steel)
      m.box(s * 0.55, 0.252, -z - 0.048, 0.174, 0.046, 0.01, ink)
    }
  }
  if (p.bus) {
    m.box(0, 1.55, -z + 0.052, 1.86, 0.76, 0.16, ink)
    for (let j = 0; j < 7; j++) m.box(0, 1.26 + j * 0.093, -z - 0.043, 1.77, 0.038, 0.051, steel)
    decal(m, 'bus', 0, 0, 2.28, -z - 0.01, 1.53, 0.45)
  } else if (!p.car && !p.market) {
    const top = p.truck ? p.height - 0.28 : roof - 0.18
    const bottom = 1.01
    for (const s of [-1, 1]) {
      const lock = s * (p.truck ? 0.78 : 0.52)
      m.box(lock, (bottom + top) / 2, -z - 0.035, 0.043, top - bottom, 0.044, steel)
      for (const y of [bottom + 0.09, top - 0.09]) {
        m.box(lock, y, -z - 0.065, 0.104, 0.076, 0.035, brass)
        m.box(s * (x - 0.22), y, -z - 0.026, 0.187, 0.069, 0.052, steel)
      }
      m.box(lock * 0.78, 1.26, -z - 0.056, 0.256, 0.036, 0.036, brass)
    }
    decal(
      m,
      p.truck ? 'inspection' : 'warning',
      0,
      0,
      p.truck ? 2.38 : 1.63,
      -z - 0.049,
      p.truck ? 1.24 : 0.87,
      p.truck ? 0.385 : 0.269,
    )
    if (p.truck) decal(m, 'warning', 0, 0, 1.63, -z - 0.05, 1.19, 0.36)
  }
}

/** Everything on one flank, in merge order. */
function addSide(model: Model, plan: BodyPlan, side: number) {
  addGlazingTrim(model, plan, side)
  addStyleFlank(model, plan, side)
  if (plan.car) addCarDoors(model, plan, side)
  else {
    // Waist livery stripe.
    const livery = plan.kind === 'rescue' ? 0xd6371e : plan.bus ? 0xe8dab2 : 0x354452
    model.box(
      side * plan.x,
      1.035,
      plan.truck ? plan.z - 1.16 : 0,
      0.025,
      0.082,
      plan.truck ? 1.89 : plan.length - 0.46,
      livery,
    )
    if (plan.bus) addBusSide(model, plan, side)
    else if (!plan.truck && !plan.market) addVanSide(model, plan, side, livery)
  }
  fleetFlank(model, plan, side)
  addWheels(model, plan, side)
  addLamps(model, plan, side)
}

/** Reversing lamps, grille or radiator, number plates and bumpers. */
function addEnds(model: Model, plan: BodyPlan) {
  const { z, width, belt } = plan
  // Slotted valance and twin tow eyes sit inside the existing bumper projection.
  for (const s of [-1, 1]) {
    const x = s * width * 0.31
    model.box(x, 0.328, z + 0.037, 0.36, 0.075, 0.024, steel)
    for (let j = -2; j <= 2; j++)
      model.box(x + j * 0.061, 0.328, z + 0.052, 0.039, 0.053, 0.013, ink)
    model.box(s * (width * 0.5 - 0.096), belt - 0.244, z - 0.272, 0.09, 0.06, 0.149, brass)
    if (!plan.car) {
      model.box(s * (width * 0.5 - 0.092), 0.536, z - 0.233, 0.092, 0.299, 0.128, steel)
      model.box(s * (width * 0.5 - 0.092), 0.566, z - 0.16, 0.067, 0.139, 0.021, amber)
    }
  }
  model.joint = Joint.reverseLamp
  for (const side of [-1, 1]) model.box(side * 0.38, 0.45, -z - 0.024, 0.146, 0.057, 0.027, ivory)
  model.joint = Joint.trim
  if (!plan.car) {
    // Commercial grille with slats, badge and front plate.
    model.box(0, 0.868, z, width - 0.49, 0.306, 0.043, ink)
    for (let j = -5; j <= 5; j++)
      model.box((j * (width - 0.64)) / 10, 0.868, z + 0.023, 0.014, 0.281, 0.017, steel)
    for (const y of [0.781, 0.867, 0.953])
      model.box(0, y, z + 0.023, width - 0.56, 0.023, 0.017, steel)
    model.box(0, 0.875, z + 0.044, 0.166, 0.129, 0.032, 0x8a98ab)
    signPlate(model, 0, 0.489, z + 0.041, 0.49, 0.157, Joint.numberPlate)
  } else {
    if (plan.cab) {
      // A fluted radiator and swept bonnet spears echo the tram windbreaks.
      model.box(0, 0.728, z - 0.012, 0.51, 0.34, 0.046, ink)
      for (let j = -6; j <= 6; j++) {
        const h = 0.29 - 0.009 * Math.abs(j)
        model.box(j * 0.037, 0.65 + h / 2, z + 0.02, 0.014, h, 0.021, brass)
      }
      for (const side of [-1, 1]) {
        model.box(side * 0.48, belt + 0.004, z - 0.49, 0.024, 0.016, 0.54, brass)
        for (let j = 0; j < 3; j++)
          model.box(
            side * (plan.x - 0.002),
            belt - 0.137 - 0.043 * j,
            0,
            0.026,
            0.018,
            2 * z - 0.62,
            j === 0 ? brass : ink,
          )
      }
    }
    // Car grille, badge, boot lid trim and high-level brake light.
    model.box(0, 0.48, z, 0.69, 0.19, 0.03, ink)
    for (let i = 0; i < 3; i++) model.box(0, 0.425 + i * 0.06, z + 0.022, 0.62, 0.015, 0.015, brass)
    model.box(0, 0.597, z + 0.014, 0.738, 0.033, 0.047, steel)
    model.box(0, 0.635, z + 0.024, 0.139, 0.103, 0.044, ink)
    model.part(new T.RingGeometry(0.025, 0.042, 16), brass, 0, 0.636, z + 0.051)
    model.box(0, 0.636, z + 0.054, 0.067, 0.012, 0.012, ivory)
    if (plan.cab) {
      model.box(0, belt + 0.009, z - 0.469, 0.84, 0.028, 0.26, ink)
      for (let j = -2; j <= 2; j++)
        model.box(0, belt + 0.027, z - 0.469 + j * 0.047, 0.77, 0.014, 0.019, steel)
    }
    model.box(0, belt - 0.143, -z, width - 0.49, 0.023, 0.026, ink)
    model.joint = Joint.brakeLight
    model.box(0, belt - 0.143, -z - 0.017, 0.482, 0.022, 0.012, 0x760c16)
    model.joint = Joint.trim
  }
  signPlate(model, 0, 0.49, -z - 0.024, 0.49, 0.157, Joint.numberPlate)
  for (const end of [-1, 1]) {
    model.box(0, 0.328, end * (z - 0.009), width - 0.41, 0.106, 0.084, ink)
    model.box(0, 0.382, end * z, width - 0.452, 0.014, 0.042, steel)
  }
}

/** Classic chrome bumpers and grille, and the rally spotlights, roof vent and bonnet scoop. */
function addClassicAndRallyDetails(model: Model, plan: BodyPlan) {
  const { z, width, roof } = plan
  if (plan.classic) {
    for (const end of [-1, 1]) {
      model.box(0, 0.325, end * z, width - 0.34, 0.083, 0.082, 0xb4bdc6)
      model.box(end * 0.45, 0.365, z, 0.06, 0.198, 0.104, steel)
    }
    for (let i = -7; i <= 7; i++) model.box(i * 0.042, 0.496, z + 0.036, 0.019, 0.156, 0.018, steel)
    model.box(0, roof - 0.006, -0.23, 1.27, 0.034, 1.25, 0xebe1cb)
  }
  if (plan.rally) {
    for (const side of [-1, 1]) {
      model.box(side * 0.57, 1.015, -z + 0.154, 0.053, 0.27, 0.134, ink)
      for (const across of [0.137, 0.414]) {
        model.part(
          new T.CylinderGeometry(0.13, 0.13, 0.121, 16).rotateX(Math.PI / 2),
          ink,
          across * side,
          0.683,
          z + 0.04,
        )
        model.part(
          new T.CylinderGeometry(0.101, 0.101, 0.029, 16).rotateX(Math.PI / 2),
          0xe9bb65,
          across * side,
          0.683,
          z + 0.104,
        )
      }
    }
    model.box(0, 1.15, -z + 0.144, 1.814, 0.044, 0.255, ink)
    model.box(0, 0.925, 1.598, 0.557, 0.09, 0.376, steel)
    model.box(0, 0.924, 1.79, 0.477, 0.059, 0.02, ink)
  }
}

/** Drift wing and splitter, lowrider brightwork and rocket turbines. */
function addGarageDetails(model: Model, plan: BodyPlan) {
  const { kind, x, z, width, wheelRadius } = plan
  if (kind === 'drift') {
    model.box(0, 1.22, -z + 0.12, width, 0.052, 0.29, ink)
    model.box(0, 1.224, -z - 0.03, width, 0.03, 0.023, ice)
    model.box(0, 0.19, z - 0.11, width, 0.058, 0.32, ink)
    for (const side of [-1, 1]) {
      model.box(0.61 * side, 1.04, -z + 0.16, 0.05, 0.39, 0.16, steel)
      model.box(side * (x - 0.014), 1.21, -z + 0.13, 0.036, 0.19, 0.35, ink)
      model.box(x * side, 0.25, 0, 0.052, 0.066, 2 * (z * 0.64 - wheelRadius), ice)
      for (let i = 0; i < 4; i++)
        model.part(
          new T.BoxGeometry(0.034, 0.34, 0.119).rotateX(0.53),
          i === 0 ? ice : ink,
          x * side,
          0.55,
          -0.49 + i * 0.24,
        )
    }
  }
  if (kind === 'lowrider') {
    for (const side of [-1, 1]) {
      for (const y of [0.39, 0.69, 0.74])
        model.box(side * x, y, 0, 0.037, 0.019, 2 * (z * 0.64 - 0.43), brass)
      model.box(side * (x - 0.06), 0.82, -z + 0.48, 0.09, 0.19, 0.79, brass)
      model.joint = Joint.tailLamp
      model.box(side * (x - 0.06), 0.81, -z + 0.064, 0.091, 0.19, 0.06, amber)
      model.joint = Joint.trim
    }
  }
  if (kind === 'rocket') {
    for (const side of [-1, 1]) {
      // Booster nacelle as (radius, depth, z offset from the tail, paint) rings.
      const nacelleX = side * width * 0.3
      for (const [radius, depth, offset, paint] of [
        [0.325, 1.26, 0.55, steel],
        [0.34, 0.11, -0.05, brass],
        [0.28, 0.05, -0.12, ink],
        [0.207, 0.04, -0.15, ice],
      ] as const) {
        model.part(
          new T.CylinderGeometry(radius, radius, depth, 20).rotateX(Math.PI / 2),
          paint,
          nacelleX,
          0.82,
          -z + offset,
        )
      }
      model.part(
        new T.BoxGeometry(0.065, 0.59, 0.78).rotateX(0.42),
        ink,
        side * 0.92,
        0.87,
        -z + 0.49,
      )
      model.box(side * x, 0.48, 0, 0.036, 0.046, 2 * (z * 0.64 - wheelRadius), amber)
      model.box(side * 0.24, 0.891, z - 0.83, 0.117, 0.024, 1.18, ink)
    }
  }
}

/** Sports spoiler, rear ladder, taxi sign, beacon bars and sweeper brushes. */
function addRoofAndService(model: Model, plan: BodyPlan) {
  const { z, width, roof, belt, sweeper } = plan
  if (plan.sport && !plan.classic && !plan.estate) {
    model.joint = Joint.paint
    model.box(0, belt + 0.013, -z + 0.162, width - 0.29, 0.05, 0.166, ivory)
    model.joint = Joint.trim
  }
  if (!plan.car && !plan.bus && !plan.market) {
    // Rear ladder rails and steps.
    for (const side of [-1, 1]) {
      model.box(0.52 * side, 1.68, -z + 0.018, 0.038, 1.23, 0.067, steel)
      model.box(0.52 * side, 1.28, -z - 0.016, 0.204, 0.061, 0.059, ink)
    }
    model.box(0, 1.68, -z + 0.03, 0.023, 1.33, 0.046, ink)
  }
  if (plan.cab) {
    for (const s of [-1, 1]) {
      model.box(0.371 * s, roof + 0.095, 0, 0.037, 0.186, 0.278, brass)
      model.box(0.395 * s, roof + 0.1, 0, 0.018, 0.111, 0.196, amber)
    }
    model.box(0, roof + 0.094, 0, 0.77, 0.194, 0.26, ink)
    for (const end of [-1, 1])
      signPlate(model, 0, roof + 0.097, end * 0.14, 0.73, 0.18, Joint.taxiSign)
  }
  if (plan.kind === 'rescue' || sweeper) {
    // Light bar of five cells per side: amber on the sweeper, red and blue on the ambulance.
    for (const side of [-1, 1]) {
      model.joint = Joint.trim
      model.box(side * 0.43, roof + 0.062, 0.13, 0.818, 0.113, 0.245, ink)
      model.joint = Joint.beacon
      for (let cell = 0; cell < 5; cell++)
        model.box(
          side * (0.125 + cell * 0.151),
          roof + 0.1,
          0.13,
          0.138,
          0.106,
          0.256,
          sweeper ? amber : side > 0 ? new T.Color(3, 0.04, 0.02) : ice,
        )
    }
    model.joint = Joint.trim
  }
  if (sweeper)
    for (const side of [-1, 1]) {
      // Gutter brush: hub, motor, arm and 16 splayed bristle tufts.
      const brushX = side * 0.76
      model.drum(brushX, 0.15, z, 0.49, 0.22, ink, 0.32)
      model.drum(brushX, 0.27, z, 0.33, 0.05, steel)
      model.drum(brushX, 0.342, z, 0.115, 0.117, ink)
      model.rod(new V(brushX, 0.361, z), new V(side * 0.467, 0.409, z - 0.083), 0.043, steel)
      for (let i = 0; i < 16; i++) {
        const angle = (i * Math.PI) / 8
        const stem = (y: number, reach: number) =>
          new V(brushX + reach * Math.cos(angle), y, z + reach * Math.sin(angle))
        model.rod(stem(0.238, 0.316), stem(0.016, 0.494), 0.024, 0x34333b)
      }
    }
}

/**
 * Builds the merged model for a fleet kind or body style. Length runs along +Z (nose
 * forward), the wheels touch y = 0 and the footprint matches `roadTraffic.fleet`.
 */
export function motorModel(body: Kind | BodyStyle) {
  const kind =
    body === 'brake' || body === 'classic' || body === 'rally'
      ? 'coupe'
      : body === 'market'
        ? 'van'
        : body
  const model = new Model()
  if (kind === 'bike') return scooter(model)
  if (kind === 'monowheel' || kind === 'superbike') return racer(model, kind === 'monowheel')
  if (kind === 'monster') return monsterTruck(model)

  const plan = bodyPlan(kind, body)
  addChassis(model, plan)
  addShell(model, plan)
  for (const side of [-1, 1]) addSide(model, plan, side)
  addEnds(model, plan)
  addClassicAndRallyDetails(model, plan)
  if (plan.custom) customBodyDetails(model, kind as CustomCar, plan.x, plan.z, plan.belt)
  addGarageDetails(model, plan)
  addRoofAndService(model, plan)
  tailHardware(model, plan)
  return labelled(model)
}

/** Cyclist on a roadster bicycle with a backpack and front lamp. */
export function cyclist() {
  const model = new Model()
  const crank = new V(0, 0.38, 0),
    seat = new V(0, 0.92, -0.18),
    handle = new V(0, 1.06, 0.54)
  for (const end of [-1, 1]) {
    // Wheel, frame tubes, then the rider's arm and leg on this side.
    const hub = new V(0, 0.36, end * 0.59)
    model.part(
      new T.TorusGeometry(0.33, 0.033, 5, 16).rotateY(Math.PI / 2),
      ink,
      0,
      0.36,
      end * 0.59,
    )
    model.rod(hub, crank, 0.026, steel)
    model.rod(hub, end === 1 ? handle : seat, 0.024, brass)
    model.rod(new V(0.15 * end, 1.32, 0.02), new V(0.22 * end, 1.08, 0.54), 0.057, 0xc0844d)
    const knee = new V(0.14 * end, 0.69 + end * 0.09, 0.2)
    model.rod(seat, knee, 0.083, ink)
    model.rod(knee, new V(0.14 * end, 0.38 + end * 0.1, 0), 0.062, steel)
  }
  model.rod(crank, seat, 0.03, steel)
  model.rod(seat, handle, 0.034, brass)
  // Torso, face, cap, backpack with reflector and the front lamp.
  model.ball(0, 1.19, -0.04, 0.22, 0.34, 0.19, 0xbd6028)
  model.ball(0, 1.63, 0.08, 0.146, 0.17, 0.154, 0x935c4f)
  model.ball(0, 1.7, 0.08, 0.16, 0.104, 0.18, ivory)
  model.box(0, 1.14, -0.27, 0.31, 0.42, 0.21, 0x26445d)
  model.box(0, 1.12, -0.38, 0.28, 0.04, 0.025, amber)
  model.ball(0, 1.08, 0.59, 0.055, 0.055, 0.055, ice)
  return model.build()
}

/** Octagonal stop sign on a 2.5 m pole, facing +Z. */
export function stopSign() {
  const model = new Model()
  model.drum(0, 1.25, 0, 0.046, 2.5, steel)
  for (const [radius, z, paint] of [
    [0.49, 0.03, ivory],
    [0.44, 0.065, 0xb32027],
  ]) {
    model.part(
      new T.CylinderGeometry(radius, radius, 0.04, 8, 1, false, Math.PI / 8).rotateX(Math.PI / 2),
      paint,
      0,
      2.42,
      z,
    )
  }
  signPlate(model, 0, 2.42, 0.101, 0.71, 0.23, Joint.stopSign)
  return labelled(model)
}

/** A rounded casting, kept indexed like the other parts in the merged model. */
function casting(w: number, h: number, d: number, radius: number) {
  return mergeVertices(new RoundedBoxGeometry(w, h, d, 1, radius))
}

/**
 * Traffic signal post with three hooded lenses facing +Z. The lenses use joints
 * `signalLamp` + 0, 1, 2 for red, amber and green.
 */
export function signalModel() {
  const model = new Model()
  model.drum(0, 1.9, 0, 0.089, 3.8, steel, 0.068, 16)

  // Flanged foot, access hatch and a conduit looping into the rear casting.
  model.drum(0, 0.29, 0, 0.199, 0.08, steel, 0.174, 16)
  for (const y of [0.4, 0.71, 1.97, 2.42])
    model.drum(0, y, 0, y < 1 ? 0.155 : 0.095, 0.044, brass, undefined, 16)
  model.part(casting(0.174, 0.39, 0.108, 0.044), ink, 0, 1.41, 0.081)
  for (const y of [1.28, 1.54]) model.box(0, y, 0.138, 0.115, 0.025, 0.013, brass)
  model.part(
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

  // Rear casting with cooling fins, side rails and lens hinge pins.
  model.part(casting(0.39, 1.27, 0.098, 0.045), steel, 0, 3.32, -0.132)
  for (let i = 0; i < 6; i++) model.box(0, 3.15 + i * 0.088, -0.19, 0.275, 0.03, 0.036, ink)
  for (const side of [-1, 1]) {
    model.part(casting(0.046, 1.29, 0.056, 0.019), brass, 0.264 * side, 3.32, 0.13)
    for (const y of [2.85, 3.32, 3.78]) {
      model.drum(0.27 * side, y, 0.182, 0.037, 0.154, steel)
      model.drum(0.27 * side, y, 0.182, 0.04, 0.034, brass)
      model.part(
        new T.CylinderGeometry(0.016, 0.016, 0.021, 6).rotateX(Math.PI / 2),
        brass,
        0.212 * side,
        y + 0.173,
        0.261,
      )
    }
  }

  // Base cabinet, collars and the lamp head.
  model.drum(0, 0.4, 0, 0.16, 0.8, ink, 0.118)
  model.drum(0, 0.81, 0, 0.123, 0.065, steel, 0.092, 16)
  model.drum(0, 2.55, 0, 0.125, 0.12, ink, 0.15, 16)
  model.part(casting(0.53, 1.47, 0.34, 0.076), ink, 0, 3.32, 0.06)
  model.part(casting(0.48, 1.42, 0.056, 0.027), 0x293044, 0, 3.32, 0.229)

  for (let i = 0; i < 3; i++) {
    const y = 3.78 - 0.455 * i
    // Revolve a rolled lip and the upper half of a hollow rain hood about +Z.
    model.part(new T.TorusGeometry(0.178, 0.019, 6, 24), ink, 0, y, 0.266)
    const hood = new T.LatheGeometry(
      [
        [0.207, 0],
        [0.207, 0.19],
        [0.2, 0.197],
        [0.193, 0.19],
        [0.193, 0],
      ].map(([radius, z]) => new T.Vector2(radius, z)),
      16,
      Math.PI / 2,
      Math.PI,
    ).rotateX(Math.PI / 2)
    // Extended crown sheds water while the cutaway sides preserve cross visibility.
    const lip = hood.attributes.position
    for (let j = 0; j < lip.count; j++)
      lip.setZ(j, lip.getZ(j) * (0.56 + (1.04 * lip.getY(j)) / 0.207))
    hood.computeVertexNormals()
    model.part(hood, 0x465467, 0, y, 0.257)
    model.part(new T.TorusGeometry(0.173, 0.006, 4, 24), brass, 0, y, 0.284)
    model.joint = Joint.signalLamp + i
    model.part(
      new T.SphereGeometry(0.166, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2)
        .scale(1, 0.27, 1)
        .rotateX(Math.PI / 2),
      [new T.Color(4, 0.048, 0.029), amber, new T.Color(0.035, 3, 0.99)][i],
      0,
      y,
      0.263,
    )
    model.joint = Joint.trim
  }
  return labelled(model)
}

/**
 * Canopy footprint of the stop shelter in model space: centre `x` and the `width` and
 * `length` in metres. The kerb is to the right of travel (local -X). Keep the centre
 * of the boarding area clear and the roof behind the road edge.
 */
export const platformRoof = { x: -0.62, width: 1.85, length: 5.15, base: 3.21, crown: 3.51 }

/** Bus seat footing in local metres. The kerb is on the negative X side. */
export const seatBase = { x: -0.735, z: -0.83, length: 1.9, width: 0.63 }

/** Bus (`air` false) or skycraft (`air` true) stop shelter, lit amber or ice blue. */
export function platformModel(air: boolean) {
  const model = new Model(),
    light = air ? ice : amber

  const rearReach = Math.abs(seatBase.z) + seatBase.length / 2
  // Posts with collars, feet and the canopy beams at each end.
  for (const z of [-2.2, 2.2]) {
    // The downhill post continues through the paving to its footing.
    const footing = (Math.abs(z) + 1 + (air ? 0 : rearReach)) * worldgen.relief.max_grade
    model.drum(-1, -footing / 2, z, 0.135, footing, steel)
    model.drum(-1, 1.57, z, 0.084, 3.14, brass, 0.069, 16)
    model.drum(-1, 0.053, z, 0.197, 0.106, steel, 0.166, 16)
    for (const y of [0.44, 0.51, 2.47, 2.59])
      model.drum(-1, y, z, y < 1 ? 0.147 : 0.104, 0.045, steel, undefined, 16)
    model.drum(-1, 0.55, z, 0.139, 0.11, brass, 0.084, 16)
    for (const x of [-1.26, -0.22]) model.drum(x, 2.99, z, 0.026, 0.29, steel)
    model.drum(-1, 0.24, z, 0.14, 0.48, ink)
    model.box(-0.66, 3.09, z, 1.42, 0.12, 0.105, brass)
  }
  model.part(
    casting(platformRoof.width, 0.15, platformRoof.length, 0.073),
    ink,
    platformRoof.x,
    platformRoof.base,
    0,
  )

  // Shallow barrel vault with standing seams and rolled gutters.
  const crown = (radius: number, length: number, z: number, paint: number) => {
    const halfAngle = 0.52
    const arch = new T.CylinderGeometry(
      radius,
      radius,
      length,
      20,
      1,
      true,
      Math.PI - halfAngle,
      halfAngle * 2,
    ).rotateX(Math.PI / 2)
    model.part(arch, paint, platformRoof.x, 1.68, z)
  }
  crown(1.81, 5.08, 0, air ? 0x315565 : 0x404359)
  for (let i = -3; i <= 3; i++) crown(1.83, 0.044, i * 0.835, brass)
  for (const z of [-2.54, 2.54]) {
    const edge = new T.Shape()
    edge.moveTo(-0.88, 0)
    edge.quadraticCurveTo(0, 0.46, 0.88, 0)
    edge.closePath()
    const gable = new T.ShapeGeometry(edge, 20)
    if (z < 0) gable.rotateY(Math.PI)
    model.part(gable, steel, platformRoof.x, 3.26, z)
  }
  for (const x of [-1.53, 0.31])
    model.part(
      new T.CylinderGeometry(0.059, 0.059, 5.15, 12).rotateX(Math.PI / 2),
      brass,
      x,
      3.254,
      0,
    )
  for (let i = -6; i <= 6; i++) model.box(-0.71, 3.118, i * 0.37, 1.49, 0.039, 0.044, steel)

  // Swept braces join the posts to the underside of the canopy.
  for (const z of [-2.2, 2.2]) {
    const brace = new T.QuadraticBezierCurve3(
      new V(-1, 2.56, z),
      new V(-0.94, 3.04, z),
      new V(-0.16, 3.09, z),
    )
    model.part(new T.TubeGeometry(brace, 8, 0.043, 8), brass, 0, 0, 0)
  }
  for (const x of [-1.53, 0.31]) model.box(x, 3.19, 0, 0.042, 0.052, 5.12, light)

  // Smoked safety glass back wall with steel rails.
  model.joint = Joint.shelterGlass
  model.part(casting(0.084, 1.96, 4.42, 0.04), 0x1b3541, -1.055, 1.53, 0)
  model.joint = Joint.trim
  for (const y of [0.55, 2.51]) model.part(casting(0.125, 0.067, 4.43, 0.032), steel, -1.05, y, 0)

  // An inset route blade and a recessed downlight beneath the canopy.
  model.part(casting(0.13, 0.34, 1.24, 0.06), ink, -0.98, 2.23, -1.24)
  const blade = new T.PlaneGeometry(1.13, 0.26).rotateY(Math.PI / 2)
  const bladeUv = blade.attributes.uv
  model.joint = air ? Joint.airRouteSign : Joint.routeSign
  model.part(blade, ink, -0.91, 2.23, -1.24).setAttribute('label', bladeUv)
  model.joint = Joint.trim
  model.part(casting(0.23, 0.062, 3.96, 0.03), steel, -0.35, 3.12, 0)
  model.part(casting(0.116, 0.035, 3.86, 0.016), light, -0.35, 3.08, 0)
  for (const z of [-1.85, -0.63, 0.63, 1.85]) model.drum(-0.99, 1.52, z, 0.035, 1.94, brass)

  if (!air) {
    // A recessed cast footing below both seat runners, behind the tactile strip.
    const { x, z, width, length } = seatBase
    const depth = worldgen.relief.max_grade * (2 * rearReach + Math.abs(x) + width / 2)
    model.box(x, -depth / 2, z, width, depth, length, steel)
    model.box(x, -0.034, z, width + 0.02, 0.076, length + 0.04, ink)
    model.box(x + width / 2 + 0.012, -0.056, z, 0.018, 0.024, length - 0.02, brass)
  }

  // Dished varnished timber seat, tilted back and two continuous bent steel supports.
  model.joint = Joint.timber
  for (let j = 0; j < 5; j++)
    model.part(
      casting(0.085, 0.07, 1.83, 0.021),
      j % 2 ? 0x975135 : 0xb06844,
      -0.88 + j * 0.099,
      0.55 + 0.006 * (j - 2) ** 2,
      -0.83,
    )
  for (let j = 0; j < 3; j++)
    model.part(
      casting(0.06, 0.108, 1.83, 0.02).rotateZ(0.13),
      0xa55c38,
      -0.889 - j * 0.017,
      0.77 + j * 0.126,
      -0.83,
    )
  model.joint = Joint.trim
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
    model.part(new T.TubeGeometry(path, 20, 0.037, 8), steel, 0, 0, 0)
  }

  // Grab rails curve back to the seat frame.
  for (const z of [-1.628, -0.042])
    model.part(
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
  model.part(casting(0.089, 1.11, 0.84, 0.041), brass, -0.917, 1.38, 1.43)
  model.part(casting(0.052, 1.067, 0.795, 0.024), ink, -0.863, 1.38, 1.43)
  const panel = new T.PlaneGeometry(0.72, 0.98).rotateY(Math.PI / 2)
  const mapUv = panel.attributes.uv
  model.joint = Joint.timetable
  model.part(panel, light, -0.832, 1.38, 1.43).setAttribute('label', mapUv)
  model.joint = Joint.trim
  for (const z of [-1.85, -0.63, 0.63, 1.85])
    for (const y of [0.624, 2.44]) model.drum(-0.99, y, z, 0.057, 0.086, steel)

  // Route diagram, and backlit route signs at both ends.
  model.box(-1, 1.68, 0, 0.15, 0.025, 3.8, light)
  for (let i = -2; i <= 2; i++) {
    model.part(
      new T.TorusGeometry(0.081, 0.016, 6, 24).rotateY(Math.PI / 2),
      brass,
      -0.91,
      1.68,
      i * 0.76,
    )
    model.part(
      new T.CylinderGeometry(0.066, 0.066, 0.04, 24).rotateZ(Math.PI / 2),
      i ? ivory : light,
      -0.91,
      1.68,
      i * 0.76,
    )
  }
  for (const end of [-1, 1]) {
    model.part(casting(1.6, 0.54, 0.14, 0.069), ink, -0.6, 2.78, end * 2.32)
    signPlate(model, -0.6, 2.78, end * 2.4, 1.45, 0.42, air ? Joint.airRouteSign : Joint.routeSign)
  }

  // Cast validator beside the stop map, with a recessed screen and reader shelf.
  model.part(casting(0.22, 0.69, 0.417, 0.05), steel, -0.847, 1.21, 0.59)
  model.box(-0.731, 1.22, 0.59, 0.026, 0.622, 0.356, ink)
  decal(model, 'ticket', 1, -0.715, 1.419, 0.59, 0.332, 0.115)
  model.box(-0.69, 1.15, 0.59, 0.109, 0.17, 0.287, brass)
  model.box(-0.63, 1.15, 0.59, 0.016, 0.116, 0.216, ink)
  model.box(-0.619, 1.162, 0.59, 0.011, 0.019, 0.166, light)
  for (const end of [-1, 1]) {
    model.box(-0.954, 1.343, -0.853 + end * 0.556, 0.16, 0.32, 1.008, ink)
    decal(
      model,
      end === 1 ? 'transfer' : 'stop',
      1,
      -0.87,
      1.343,
      -0.853 + end * 0.556,
      0.951,
      0.269,
    )
  }
  return labelled(model)
}

/** Tactile paving and kerb paint use the sidewalk grade independently of the shelter. */
export function platformPaving(air: boolean) {
  const model = new Model(),
    light = air ? ice : amber
  for (let i = -3; i <= 3; i++) {
    model.box(-0.275, 0.011, i * 0.583, 0.088, 0.021, 0.54, brass)
    for (const z of [-0.19, 0, 0.19])
      model.box(-0.274, 0.025, i * 0.583 + z, 0.042, 0.012, 0.071, ivory)
  }
  // Kerb edge markings beyond each end of the shelter.
  for (const end of [-1, 1])
    for (let i = 0; i < 4; i++) {
      model.box(-0.18, 0.025, end * (3.64 + 0.14 * i), 2.22, 0.025, 0.068, i === 0 ? light : ivory)
    }
  return model.build()
}

/** Painted stopping bay outline, 3.4 m half length for skycraft and 5 m for buses. */
export function bayMark(air: boolean) {
  const model = new Model(),
    light = air ? ice : amber
  const z = air ? 3.4 : 5
  for (const end of [-1, 1]) {
    model.box(0, 0.023, end * z, 2.7, 0.02, 0.08, ivory)
    for (const x of [-1.34, 1.34]) {
      model.box(x, 0.023, end * (z - 0.46), 0.083, 0.02, 0.94, light)
      for (let j = 1; j <= 3; j++)
        model.box(x, 0.023, (end * j * (z - 1)) / 4, 0.06, 0.02, 0.23, ivory)
    }
  }
  return model.build()
}

/** Roadworks barrier on two weighted feet with flashing beacons. */
export function worksModel() {
  const model = new Model()
  for (const x of [-0.8, 0.8]) {
    model.box(x, 0.061, 0, 0.364, 0.122, 0.69, rubber)
    model.box(x, 0.155, 0, 0.216, 0.087, 0.51, steel)
    model.drum(x, 1.039, 0, 0.143, 0.081, ink)
    model.drum(x, 1.237, 0, 0.113, 0.038, steel)
    for (const z of [-0.25, 0.25]) model.rod(new V(x, 0.15, z), new V(x, 0.54, 0), 0.026, steel)
    model.box(x, 0.44, 0, 0.15, 0.88, 0.32, ink)
    model.joint = Joint.beacon
    model.drum(x, 1.12, 0, 0.114, 0.22, amber)
    model.joint = Joint.trim
  }
  // Rails, end posts and the striped board.
  for (const y of [0.52, 1.04]) model.box(0, y, 0, 2.3, 0.046, 0.151, steel)
  for (const x of [-1.11, 1.11]) model.box(x, 0.78, 0, 0.067, 0.53, 0.147, ink)
  model.box(0, 0.78, 0, 2.24, 0.5, 0.1, ivory)
  for (let j = -3; j <= 3; j++)
    model.part(new T.BoxGeometry(0.15, 0.49, 0.108).rotateZ(-0.42), 0xcc4220, 0.29 * j, 0.78, 0)
  return model.build()
}

/** Six-wheeled pavement delivery robot, about 0.76 m tall, facing +Z. */
export function robot() {
  const model = new Model()
  // Stacked lofts: dark skirt, cream body, tinted lid band and an amber lid.
  loft(model, ink, [
    [0.103, 0.245, -0.32, 0.32],
    [0.29, 0.342, -0.42, 0.42],
    [0.355, 0.338, -0.436, 0.436],
  ])
  loft(model, 0xb9b6a4, [
    [0.32, 0.316, -0.419, 0.419],
    [0.52, 0.36, -0.467, 0.467],
    [0.598, 0.354, -0.46, 0.46],
  ])
  loft(model, 0x101624, [
    [0.59, 0.359, -0.465, 0.465],
    [0.694, 0.354, -0.46, 0.46],
  ])
  loft(model, 0xd89137, [
    [0.701, 0.349, -0.453, 0.453],
    [0.76, 0.305, -0.404, 0.404],
  ])
  model.box(0, 0.764, 0, 0.228, 0.012, 0.071, ink)
  model.box(0, 0.284, 0.423, 0.478, 0.075, 0.047, rubber)

  for (const side of [-1, 1]) {
    // Head and tail lamps, then the camera eyes.
    model.box(side * 0.178, 0.633, 0.467, 0.117, 0.018, 0.017, ice)
    model.box(side * 0.176, 0.631, -0.466, 0.116, 0.027, 0.017, new T.Color(1.56, 0.04, 0.01))
    model.part(
      new T.CylinderGeometry(0.043, 0.043, 0.023, 12).rotateX(Math.PI / 2),
      steel,
      side * 0.059,
      0.643,
      0.465,
    )
    model.part(
      new T.CylinderGeometry(0.031, 0.031, 0.025, 12).rotateX(Math.PI / 2),
      ink,
      side * 0.059,
      0.643,
      0.468,
    )
    // Three wheels per side as nested (radius, width, paint) cylinders.
    for (const z of [-0.26, 0, 0.26]) {
      for (const [radius, width, paint] of [
        [0.128, 0.108, rubber],
        [0.084, 0.119, steel],
        [0.057, 0.129, ink],
        [0.021, 0.134, brass],
      ])
        model.part(
          new T.CylinderGeometry(radius, radius, width, 16).rotateZ(Math.PI / 2),
          paint,
          side * 0.33,
          0.128,
          z,
        )
    }
    // Side vents and an amber marker.
    for (let i = -2; i <= 2; i++)
      model.box(side * 0.354, 0.521, i * 0.048, 0.018, 0.054, 0.023, ink)
    model.box(side * 0.354, 0.65, 0.27, 0.021, 0.024, 0.106, amber)
  }
  return model.build()
}

/** Local floor in metres of the rigid platform shell and its rain cover. */
export function platformHeight(stop: Platform) {
  const { x, y, z } = stop.kerb
  if (stop.line === 'A02') return y
  const { X, Z } = stop.lane
  const base = streetElevation(x, z)
  let height = y
  for (let side = -1; side <= 1; side += 2) {
    const along = seatBase.z + (side * seatBase.length) / 2
    height = Math.max(
      height,
      y + streetElevation(x + along * X + seatBase.x * Z, z + along * Z - seatBase.x * X) - base,
    )
  }
  return height
}
