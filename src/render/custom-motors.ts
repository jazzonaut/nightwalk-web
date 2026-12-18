// Procedural parts for the custom garage vehicles (superbike, monowheel, monster truck,
// drift, rocket and lowrider bodies) and the shared clear-coated coachwork skin.
// Every builder appends parts to a Model in a fixed order; that order is the merge order.
import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'

import type { Model } from './night-models.ts'

/**
 * Part tags written to the `joint` vertex attribute. The vehicle shader in motors.ts
 * decodes them to animate wheels and doors and to pick a lamp, glass or sign finish.
 */
export const Joint = {
  /** Unpainted trim with the worn finish. */
  trim: 0,
  /** Painted body panel tinted by the instance colour. */
  paint: 1,
  /** Painted panel with a clear-coat reflection; lofts use the smooth coachwork skin. */
  clearCoat: -1,
  /** Cabin glass. `label` holds (bus side window flag, height within the pane). */
  glass: 2,
  /** Smoked helmet visor and canopy glass. */
  visor: -2,
  headlamp: 3,
  tailLamp: 4,
  indicator: 5,
  /** Roof beacon that flashes side to side. */
  beacon: 6,
  /** Spinning, sprung wheel. `label` holds (wheel radius, axle z) in metres. */
  wheel: 7,
  /** Sliding bus door. Use `±door`; the sign gives the opening direction along z. */
  door: 8,
  reverseLamp: 9,
  /** Atlas sign rows: route board, taxi roof sign, number plate, stop sign, air route. */
  routeSign: 10,
  taxiSign: 11,
  numberPlate: 12,
  stopSign: 13,
  airRouteSign: 14,
  /** Backlit timetable panel at the stop. */
  timetable: 15,
  /** Daytime running strip below the headlamps. */
  runningLight: 16,
  /** High-level brake light. */
  brakeLight: 17,
  shelterGlass: 18,
  timber: 19,
  /** First of the three traffic signal lenses (red, amber, green). */
  signalLamp: 20,
} as const

const V = T.Vector3
const tau = Math.PI * 2

type Paint = number | T.Color

// Custom palette. Colours above 1 are emissive in the vehicle shader.
const carbon = 0x111422,
  chrome = 0xd7e1f0,
  bronze = 0xe2a957,
  rubber = 0x14131b,
  steelBlue = 0x52667f
const neon = new T.Color(0.03, 1.44, 2.1),
  red = new T.Color(2.4, 0.027, 0.012)

/** Adds an ellipsoid with radii (w, h, d) centred at (x, y, z). */
function dome(
  model: Model,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  paint: Paint,
) {
  return model.part(new T.SphereGeometry(1, 24, 14).scale(w, h, d), paint, x, y, z)
}

/** Adds an indexed rounded box of size (w, h, d) with corner radius `radius`. */
function roundedBox(
  model: Model,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  radius: number,
  paint: Paint,
) {
  return model.part(mergeVertices(new RoundedBoxGeometry(w, h, d, 2, radius)), paint, x, y, z)
}

/** Adds a smooth tube of `radius` through world-space `points`. */
function tube(model: Model, points: T.Vector3[], radius: number, paint: Paint) {
  model.part(
    new T.TubeGeometry(new T.CatmullRomCurve3(points), points.length * 3, radius, 6),
    paint,
    0,
    0,
    0,
  )
}

/**
 * Tags every part from index `start` onwards as wheel geometry spinning about an axle
 * of radius `radius` at height `radius` and position `z`, then resets the joint to trim.
 */
export function axleLabels(model: Model, start: number, radius: number, z: number) {
  for (const part of model.parts.slice(start)) {
    const label = new T.BufferAttribute(new Float32Array(part.attributes.position.count * 2), 2)
    for (let i = 0; i < label.count; i++) label.setXY(i, radius, z)
    part.setAttribute('label', label)
  }
  model.joint = Joint.trim
}

/**
 * Deep-dish street rims, wire wheels, beadlocks and exposed twin motorcycle discs.
 * The wheel of radius `radius` sits on the road with its hub at (x, radius, z).
 */
export function customWheel(
  model: Model,
  kind: 'superbike' | 'monster' | 'drift' | 'rocket' | 'lowrider',
  x: number,
  z: number,
  radius: number,
) {
  const truck = kind === 'monster',
    wire = kind === 'lowrider',
    bike = kind === 'superbike'
  const halfWidth = truck ? 0.314 : bike ? 0.111 : 0.148
  // Rim and tread radii as fractions of the wheel radius.
  const rim = truck ? 0.49 : wire ? 0.6 : 0.72
  const tread = truck ? 0.92 : 0.984
  const start = model.parts.length
  model.joint = Joint.wheel

  // Tyre cross-section (radius fraction, half-width fraction) with rounded shoulders.
  const profile = [
    [rim - 0.02, -1],
    [rim + 0.07, -1],
    [tread - 0.069, -0.98],
    [tread - 0.018, -0.81],
    [tread, -0.55],
    [tread, 0.55],
    [tread - 0.018, 0.81],
    [tread - 0.069, 0.98],
    [rim + 0.07, 1],
    [rim - 0.02, 1],
    [rim - 0.02, -1],
  ]
  model.part(
    new T.LatheGeometry(
      profile.map(([across, along]) => new T.Vector2(across * radius, along * halfWidth)),
      48,
    ).rotateZ(Math.PI / 2),
    rubber,
    x,
    radius,
    z,
  )

  // Staggered chevron blocks retain a round contact envelope at any angle.
  const blocks = truck ? 24 : 44
  for (let j = 0; j < blocks; j++) {
    for (const side of [-1, 1]) {
      const angle = (tau * (j + (side > 0 ? 0.35 : 0))) / blocks
      const blockHeight = truck ? 0.087 : 0.008
      const blockWidth = truck ? 0.132 : 0.019
      const radial = Math.sqrt(radius * radius - (blockWidth * 0.5) ** 2) - blockHeight / 2
      model.part(
        new T.BoxGeometry(halfWidth * 0.91, blockHeight, blockWidth).rotateX(angle),
        truck ? 0x212231 : 0x21202a,
        x + side * halfWidth * 0.45,
        radius + radial * Math.cos(angle),
        z + radial * Math.sin(angle),
      )
    }
  }

  // Bikes show both faces; cars and trucks only the outer face.
  for (const side of bike ? [-1, 1] : [Math.sign(x)]) {
    const face = x + halfWidth * side
    const disc = (scale: number, offset: number, paint: Paint) =>
      model.part(
        new T.CylinderGeometry(scale * radius, scale * radius, 0.013, 40).rotateZ(Math.PI / 2),
        paint,
        face + side * offset,
        radius,
        z,
      )
    const trim = (scale: number, thickness: number, offset: number, paint: Paint) =>
      model.part(
        new T.TorusGeometry(scale * radius, thickness, 6, 44).rotateY(Math.PI / 2),
        paint,
        face + side * offset,
        radius,
        z,
      )
    disc(rim, -0.012, carbon)
    disc(rim * 0.78, 0, 0x505566)
    disc(rim * 0.57, 0.006, carbon)
    trim(rim, 0.011, 0.008, wire ? bronze : chrome)
    trim(rim * 0.88, 0.006, 0.009, truck ? bronze : steelBlue)
    if (wire)
      model.part(
        new T.RingGeometry(radius * 0.68, radius * 0.877, 44).rotateY((side * Math.PI) / 2),
        0xfff5d9,
        face + side * 0.002,
        radius,
        z,
      )

    // Crossed spoke pairs from the hub to the rim.
    const spokes = wire ? 28 : truck ? 8 : bike ? 6 : 10
    for (let i = 0; i < spokes; i++) {
      const angle = (tau * i) / spokes
      for (const tilt of [-1, 1]) {
        const rimAngle = angle + tilt * (wire ? 0.58 : 0.1)
        model.rod(
          new V(
            face + side * 0.031,
            radius + radius * 0.11 * Math.cos(angle),
            z + radius * 0.11 * Math.sin(angle),
          ),
          new V(
            face + side * 0.013,
            radius + radius * rim * 0.94 * Math.cos(rimAngle),
            z + radius * rim * 0.94 * Math.sin(rimAngle),
          ),
          wire ? 0.004 : truck ? 0.027 : 0.009,
          wire ? bronze : chrome,
        )
      }
    }

    // Hub cap and the bolt circle (beadlock bolts on the truck).
    disc(0.175, 0.031, truck ? bronze : steelBlue)
    disc(0.106, 0.041, chrome)
    const bolts = truck ? 18 : 6
    for (let i = 0; i < bolts; i++) {
      const angle = (tau * i) / bolts,
        boltRadius = radius * (truck ? 0.436 : 0.138)
      model.part(
        new T.CylinderGeometry(0.009, 0.009, 0.021, 6).rotateZ(Math.PI / 2),
        truck ? chrome : carbon,
        face + side * (truck ? 0.012 : 0.039),
        radius + boltRadius * Math.cos(angle),
        z + boltRadius * Math.sin(angle),
      )
    }
  }
  axleLabels(model, start, radius, z)
}

/**
 * Wheel arch over the opening centred at (x, y, z): a painted, variable-width shoulder
 * and a rolled lip, riveted unless `classic`.
 */
export function wheelArch(model: Model, x: number, y: number, z: number, classic: boolean) {
  const side = Math.sign(x)
  const path = []
  for (let i = 0; i <= 24; i++) {
    const angle = (Math.PI * i) / 24
    path.push(
      new V(
        x + side * (0.014 + 0.024 * Math.sin(angle)),
        y + 0.414 * Math.sin(angle),
        z + 0.428 * Math.cos(angle),
      ),
    )
  }
  model.joint = Joint.paint
  tube(model, path, 0.042, 0xfafafa)
  model.joint = Joint.trim
  tube(
    model,
    path.map((point) => new V(point.x + side * 0.041, point.y, point.z)),
    0.008,
    classic ? chrome : carbon,
  )
  if (!classic)
    for (let j = 2; j < 24; j += 4) {
      const point = path[j]
      model.part(
        new T.CylinderGeometry(0.01, 0.01, 0.015, 8).rotateZ(Math.PI / 2),
        chrome,
        point.x + side * 0.047,
        point.y,
        point.z,
      )
    }
}

/**
 * Side and tail detail for the custom cars. `x` and `z` are the body half width and half
 * length in metres and `belt` is the waistline height.
 */
export function customBodyDetails(
  model: Model,
  kind: 'drift' | 'rocket' | 'lowrider',
  x: number,
  z: number,
  belt: number,
) {
  const classic = kind === 'lowrider',
    rocket = kind === 'rocket'
  for (const side of [-1, 1]) {
    // Satin sill, door recesses and a raised handle casting.
    const flank = side * (x + 0.012)
    const sillEnd = z * 0.64 - 0.435
    roundedBox(model, flank, 0.227, 0, 0.091, 0.097, 2 * sillEnd, 0.035, classic ? chrome : carbon)
    tube(
      model,
      [
        new V(flank, belt - 0.08, 0.71),
        new V(flank, 0.57, 0.76),
        new V(flank, 0.32, 0.65),
        new V(flank, 0.298, -0.66),
        new V(flank, 0.37, -0.81),
        new V(flank, belt - 0.08, -0.87),
      ],
      0.007,
      carbon,
    )
    roundedBox(
      model,
      flank,
      belt - 0.131,
      -0.63,
      0.055,
      0.045,
      0.203,
      0.022,
      classic ? chrome : steelBlue,
    )

    // Painted mirror shell with a darker glass face.
    model.joint = Joint.paint
    dome(model, side * (x + 0.089), belt + 0.12, 0.69, 0.108, 0.067, 0.118, 0xfafafa)
    model.joint = Joint.trim
    dome(model, side * (x + 0.089), belt + 0.12, 0.638, 0.092, 0.049, 0.082, steelBlue)

    if (classic) {
      // Streamlined tail fins and twin flank spears.
      for (const offset of [-1, 1]) {
        tube(
          model,
          [
            new V(flank, 0.58, 1.09),
            new V(flank, 0.58, 0.49),
            new V(flank, 0.61 + offset * 0.066, -0.34),
            new V(flank, 0.63 + offset * 0.078, -1.12),
          ],
          0.009,
          bronze,
        )
      }
      dome(model, side * (x - 0.146), 0.773, -z + 0.65, 0.126, 0.144, 0.615, 0x9f2035)
      tube(
        model,
        [
          new V(side * (x - 0.115), 0.86, -z + 0.08),
          new V(side * (x - 0.115), 0.917, -z + 0.62),
          new V(side * (x - 0.115), 0.81, -z + 1.37),
        ],
        0.021,
        chrome,
      )
      for (let i = 0; i < 7; i++)
        model.part(
          new T.BoxGeometry(0.031, 0.14, 0.026).rotateX(0.42),
          chrome,
          flank,
          0.481,
          0.75 + i * 0.047,
        )
    } else {
      // Gills in the hood, rear diffuser and twin polished exhausts.
      for (let j = 0; j < 6; j++)
        model.part(
          new T.BoxGeometry(0.36, 0.023, 0.06).rotateX(0.26),
          carbon,
          side * 0.54,
          belt + 0.011,
          1.42 + j * 0.076,
        )
      for (let j = 1; j < 6; j++)
        model.part(
          new T.BoxGeometry(0.034, 0.135, 0.47).rotateX(0.22),
          carbon,
          side * j * 0.127,
          0.212,
          -z + 0.11,
        )
      for (const offset of [-0.069, 0.069]) {
        for (const [pipeRadius, inset, paint] of [
          [0.065, 0, steelBlue],
          [0.049, -0.011, carbon],
        ]) {
          model.part(
            new T.CylinderGeometry(pipeRadius, pipeRadius, 0.195, 24).rotateX(Math.PI / 2),
            paint,
            side * 0.82 + offset,
            0.278,
            -z + inset,
          )
        }
      }
    }

    if (rocket) {
      const centreX = side * x * 0.6
      // Inset turbine well with concentric ignition rings and nozzle petals.
      for (const [ringRadius, thickness, depth, paint] of [
        [0.296, 0.026, 0.144, steelBlue],
        [0.248, 0.009, 0.164, neon],
        [0.201, 0.019, 0.185, chrome],
        [0.141, 0.014, 0.194, neon],
      ] as const) {
        model.part(
          new T.TorusGeometry(ringRadius, thickness, 8, 40),
          paint,
          centreX,
          0.82,
          -z - depth,
        )
      }
      for (let i = 0; i < 20; i++) {
        const angle = (i * tau) / 20
        model.part(
          new T.BoxGeometry(0.078, 0.061, 0.244).rotateX(-0.19).rotateZ(angle),
          i % 2 ? steelBlue : carbon,
          centreX - 0.3 * Math.sin(angle),
          0.82 + 0.3 * Math.cos(angle),
          -z - 0.033,
        )
      }
      model.part(
        new T.CylinderGeometry(0.13, 0.086, 0.106, 32).rotateX(Math.PI / 2),
        carbon,
        centreX,
        0.82,
        -z - 0.188,
      )
      model.part(
        new T.CylinderGeometry(0.052, 0.052, 0.066, 32).rotateX(Math.PI / 2),
        neon,
        centreX,
        0.82,
        -z - 0.218,
      )
      for (let i = 0; i < 5; i++)
        model.part(
          new T.TorusGeometry(0.33, 0.014, 6, 32),
          chrome,
          centreX,
          0.82,
          -z + 0.15 + i * 0.13,
        )
    }
  }

  if (!classic) {
    // Mesh grille: a rounded frame with vertical then horizontal bars.
    roundedBox(model, 0, 0.434, z, 0.84, 0.243, 0.057, 0.028, carbon)
    for (let j = -8; j <= 8; j++)
      model.box(j * 0.042, 0.429, z + 0.03, 0.009, 0.19, 0.013, steelBlue)
    for (let j = 0; j < 7; j++)
      model.box(0, 0.351 + j * 0.028, z + 0.032, 0.74, 0.006, 0.015, steelBlue)
  }
}

/**
 * Rider in a fitted suit. The hip and shoulders follow the forward tuck of the sport
 * bike; on the monowheel (`mono`) the rider sits upright inside the hoop.
 */
export function pilot(model: Model, mono: boolean) {
  const head = mono ? 1.55 : 1.19,
    reach = mono ? 0.09 : 0.3
  const hip = new V(0, 0.845, -0.216),
    neck = new V(0, head - 0.129, reach - 0.073)
  const suit = 0x24283b
  const pads = 0x454c62

  // An elongated ellipsoid spanning a joint pair.
  const limb = (from: T.Vector3, to: T.Vector3, limbRadius: number, paint: Paint) => {
    const center = from.clone().lerp(to, 0.5)
    const rotation = new T.Quaternion().setFromUnitVectors(
      new V(0, 1, 0),
      to.clone().sub(from).normalize(),
    )
    model.part(
      new T.SphereGeometry(1, 16, 10)
        .scale(limbRadius, from.distanceTo(to) * 0.5 + limbRadius * 0.61, limbRadius)
        .applyQuaternion(rotation),
      paint,
      center.x,
      center.y,
      center.z,
    )
  }

  limb(hip, neck, 0.192, suit)
  dome(model, 0, head, reach, 0.178, 0.184, 0.192, 0xddd4ae)

  // Reflective smoked visor cut from a spherical band, with rubber seals.
  model.joint = Joint.visor
  model.part(
    new T.SphereGeometry(1, 32, 12, 0.19, Math.PI - 0.38, 1.055, 0.865).scale(0.188, 0.19, 0.211),
    0x1a273a,
    0,
    head,
    reach,
  )
  model.joint = Joint.trim
  for (const angle of [1.06, 1.915]) {
    const curve = Array.from({ length: 17 }, (_, i) => {
      const around = 0.19 + (i * (Math.PI - 0.38)) / 16
      return new V(
        -0.19 * Math.cos(around) * Math.sin(angle),
        head + 0.19 * Math.cos(angle),
        reach + 0.211 * Math.sin(angle) * Math.sin(around),
      )
    })
    tube(model, curve, 0.009, carbon)
  }
  // Chin guard and its vent.
  roundedBox(model, 0, head - 0.095, reach + 0.115, 0.242, 0.076, 0.113, 0.034, 0xc2b697)
  roundedBox(model, 0, head - 0.091, reach + 0.17, 0.138, 0.039, 0.015, 0.007, carbon)

  for (const side of [-1, 1]) {
    const grip = new V(side * 0.302, mono ? 1.14 : 0.92, 0.42)
    const shoulder = new V(side * 0.154, neck.y - 0.015, neck.z)
    const elbow = new V(side * 0.295, head - 0.308, mono ? -0.139 : -0.024)
    const knee = new V(side * 0.274, 0.666, 0.157),
      foot = new V(side * 0.255, 0.414, mono ? 0.234 : -0.194)

    // Arms, legs, armour pads and boots.
    limb(shoulder, elbow, 0.085, suit)
    limb(elbow, grip, 0.071, pads)
    dome(model, shoulder.x, shoulder.y, shoulder.z, 0.093, 0.089, 0.103, pads)
    dome(model, elbow.x, elbow.y, elbow.z, 0.081, 0.08, 0.074, carbon)
    limb(new V(side * 0.122, 0.833, -0.224), knee, 0.108, suit)
    limb(knee, foot, 0.088, carbon)
    dome(model, knee.x, knee.y, knee.z, 0.107, 0.102, 0.11, pads)
    roundedBox(model, foot.x, foot.y, foot.z + 0.066, 0.135, 0.118, 0.258, 0.048, carbon)
    roundedBox(model, foot.x, foot.y - 0.058, foot.z + 0.066, 0.138, 0.024, 0.254, 0.01, steelBlue)

    // Handlebar half and glove.
    model.rod(grip, new V(0, grip.y, 0.42), 0.023, chrome)
    dome(model, grip.x, grip.y, grip.z, 0.071, 0.059, 0.077, carbon)

    // Piping along the arm and leg seams.
    tube(
      model,
      [
        new V(side * 0.214, shoulder.y + 0.047, shoulder.z),
        new V(side * 0.294, elbow.y + 0.126, elbow.z + 0.015),
        new V(side * 0.365, elbow.y, elbow.z),
        new V(side * 0.364, grip.y, grip.z - 0.09),
      ],
      0.01,
      mono ? bronze : neon,
    )
    tube(
      model,
      [
        new V(side * 0.184, 0.848, -0.253),
        new V(side * 0.314, 0.731, 0.041),
        new V(side * 0.376, 0.666, 0.157),
      ],
      0.012,
      chrome,
    )

    // Visor pivot and a helmet stripe.
    model.part(
      new T.CylinderGeometry(0.047, 0.047, 0.023, 20).rotateZ(Math.PI / 2),
      carbon,
      side * 0.174,
      head,
      reach,
    )
    model.part(
      new T.CylinderGeometry(0.031, 0.031, 0.024, 20).rotateZ(Math.PI / 2),
      bronze,
      side * 0.177,
      head,
      reach,
    )
    const stripe = Array.from(
      { length: 16 },
      (_, j) =>
        new V(side * 0.048, head + 0.18 * Math.sin(j * 0.168), reach - 0.187 * Math.cos(j * 0.168)),
    )
    tube(model, stripe, 0.011, carbon)
  }

  // Spine protector segments, the last one a red reflector.
  for (let i = 0; i < 5; i++) {
    const center = hip.clone().lerp(neck, 0.18 + i * 0.138)
    const lean = Math.atan2(neck.z - hip.z, neck.y - hip.y)
    model.part(
      new T.BoxGeometry(0.144, 0.037, 0.032).rotateX(lean),
      i === 4 ? red : pads,
      0,
      center.y + 0.178 * Math.sin(lean),
      center.z - 0.178 * Math.cos(lean),
    )
  }
}

/** Frame, suspension and bodywork hardware of the superbike, or the monowheel cradle. */
export function bikeHardware(model: Model, mono: boolean) {
  if (mono) {
    for (const side of [-1, 1]) {
      // Guide rollers on the sprung cradle bear on the inside of the tyre.
      for (let i = -3; i <= 3; i++) {
        const angle = i * 0.43
        const y = 1.08 - 0.771 * Math.cos(angle),
          z = 0.771 * Math.sin(angle)
        model.part(
          new T.CylinderGeometry(0.076, 0.076, 0.099, 20).rotateZ(Math.PI / 2),
          steelBlue,
          side * 0.189,
          y,
          z,
        )
        model.part(
          new T.CylinderGeometry(0.043, 0.043, 0.113, 16).rotateZ(Math.PI / 2),
          bronze,
          side * 0.192,
          y,
          z,
        )
        model.rod(new V(side * 0.2, y, z), new V(side * 0.211, 0.735, z * 0.53), 0.022, chrome)
      }
      tube(
        model,
        [
          new V(side * 0.229, 0.478, -0.32),
          new V(side * 0.296, 0.566, -0.14),
          new V(side * 0.29, 0.591, 0.299),
          new V(side * 0.195, 0.72, 0.524),
        ],
        0.019,
        neon,
      )
      for (let i = 0; i < 5; i++)
        model.box(side * 0.26, 0.872 + 0.064 * i, -0.391, 0.036, 0.03, 0.135, carbon)
    }
    // Battery pack with a slotted cover and one red reflector slot.
    roundedBox(model, 0, 1.036, -0.401, 0.494, 0.642, 0.188, 0.074, steelBlue)
    for (let i = 0; i < 6; i++)
      roundedBox(
        model,
        0,
        0.897 + i * 0.046,
        -0.5,
        0.275,
        0.017,
        0.027,
        0.007,
        i === 4 ? red : carbon,
      )
    return
  }

  for (const side of [-1, 1]) {
    // Brake rotors and calipers at both wheels.
    for (const z of [-0.77, 0.77]) {
      model.part(
        new T.TorusGeometry(0.377, 0.026, 8, 32, Math.PI * 0.76).rotateZ(0.38).rotateY(Math.PI / 2),
        steelBlue,
        side * 0.109,
        0.34,
        z,
      )
      model.part(
        new T.CylinderGeometry(0.054, 0.054, 0.067, 20).rotateZ(Math.PI / 2),
        chrome,
        side * 0.185,
        0.34,
        z,
      )
    }
    // Fork leg and swingarm.
    model.rod(new V(side * 0.17, 0.34, 0.77), new V(side * 0.17, 0.924, 0.442), 0.035, chrome)
    model.rod(new V(side * 0.169, 0.33, -0.77), new V(side * 0.254, 0.411, -0.042), 0.052, carbon)
    // Fairing vents.
    for (let i = 0; i < 5; i++)
      model.part(
        new T.BoxGeometry(0.034, 0.023, 0.238).rotateX(0.37),
        carbon,
        side * (0.338 - i * 0.007),
        0.536 + i * 0.045,
        0.213,
      )
    // Twin exhausts with end caps.
    for (let i = 0; i < 2; i++) {
      const x = side * (0.214 + i * 0.081)
      model.rod(new V(x, 0.381, -0.24), new V(x, 0.607, -0.89), 0.046, steelBlue)
      model.part(
        new T.CylinderGeometry(0.039, 0.039, 0.032, 20).rotateX(1.91),
        carbon,
        x,
        0.611,
        -0.897,
      )
    }
    // Mirror stalk and head.
    const post = new V(side * 0.374, 1.016, 0.561)
    model.rod(new V(side * 0.223, 0.887, 0.585), post, 0.011, steelBlue)
    dome(model, post.x, post.y, post.z, 0.067, 0.035, 0.045, carbon)
  }
  // Tinted screen and seat.
  model.joint = Joint.visor
  dome(model, 0, 0.971, 0.6, 0.224, 0.164, 0.227, 0x1e394b)
  model.joint = Joint.trim
  roundedBox(model, 0, 0.814, -0.62, 0.382, 0.085, 0.499, 0.042, carbon)
}

/**
 * Open bed, tubular cage, side steps, twin coilovers and bumpers of the monster truck.
 * `x` and `z` are the half width and half length and `axle` the axle distance from the
 * centre, all in metres.
 */
export function monsterTruckHardware(model: Model, x: number, z: number, axle: number) {
  for (let i = -7; i <= 7; i++) model.box(i * 0.099, 2.033, -1.604, 0.053, 0.028, 1.628, steelBlue)
  for (const side of [-1, 1]) {
    // Bed rails, side step and step light housing.
    roundedBox(model, side * 0.896, 2.051, -1.616, 0.121, 0.129, 1.946, 0.053, steelBlue)
    roundedBox(model, side * 1.004, 1.352, 0, 0.19, 0.105, 1.24, 0.05, chrome)
    roundedBox(model, side * 1.005, 1.77, -0.32, 0.068, 0.061, 0.203, 0.029, chrome)
    tube(
      model,
      [
        new V(side * 0.952, 1.94, -0.611),
        new V(side * 0.938, 1.481, -0.611),
        new V(side * 0.948, 1.463, 0.541),
        new V(side * 0.957, 1.924, 0.562),
      ],
      0.016,
      carbon,
    )
    // Roll cage bars and the mirror arm.
    model.rod(
      new V(side * 0.904, 1.953, -0.621),
      new V(side * 0.745, 2.63, -0.531),
      0.063,
      steelBlue,
    )
    model.rod(new V(side * 0.922, 1.959, 0.339), new V(side * 0.739, 2.592, 0.357), 0.036, carbon)
    model.rod(new V(side * 0.893, 2, 1.12), new V(side * 1.122, 2.164, 1.095), 0.036, steelBlue)
    roundedBox(model, side * 1.138, 2.175, 1.091, 0.233, 0.182, 0.121, 0.053, chrome)
    model.rod(
      new V(side * 0.7, 2.58, -0.607),
      new V(-side * 0.707, 2.006, -0.848),
      0.037,
      steelBlue,
    )

    for (const end of [-1, 1]) {
      // Painted fender arc with a chrome lip over each wheel.
      const archX = side * (x - 0.34),
        axleZ = end * axle
      const path = Array.from(
        { length: 21 },
        (_, j) =>
          new V(
            archX,
            0.83 + 0.882 * Math.cos((j - 10) * 0.122),
            axleZ + 0.903 * Math.sin((j - 10) * 0.122),
          ),
      )
      model.joint = Joint.paint
      tube(model, path, 0.074, 0xffffff)
      model.joint = Joint.trim
      tube(
        model,
        path.map((point) => new V(point.x + side * 0.068, point.y, point.z)),
        0.021,
        chrome,
      )
      // Coilover: damper rod inside a 6.4-turn spring.
      model.rod(new V(0.644 * side, 0.823, axleZ), new V(0.644 * side, 1.593, axleZ), 0.042, chrome)
      const coil = Array.from(
        { length: 65 },
        (_, i) =>
          new V(
            0.644 * side + 0.078 * Math.cos((i * tau) / 10),
            0.891 + i * 0.01,
            axleZ + 0.078 * Math.sin((i * tau) / 10),
          ),
      )
      model.part(new T.TubeGeometry(new T.CatmullRomCurve3(coil), 74, 0.018, 5), bronze, 0, 0, 0)
    }

    // Exhaust stack, tail lamp housing and its lenses.
    model.drum(side * 0.838, 2.255, -1, 0.068, 0.598, chrome, 0.068, 24)
    model.drum(side * 0.838, 2.555, -1, 0.051, 0.009, carbon, 0.051, 24)
    model.box(side * 0.649, 1.732, -z - 0.029, 0.461, 0.228, 0.048, carbon)
    for (let j = 0; j < 3; j++)
      model.box(side * 0.649, 1.661 + j * 0.07, -z - 0.059, 0.422, 0.036, 0.03, red)
  }

  // Tube bumpers with bronze tow points, then the rear number plate surround and louvres.
  for (const end of [-1, 1]) {
    roundedBox(model, 0, 1.39, z * end, 2.18, 0.167, 0.152, 0.073, steelBlue)
    for (let i = -2; i <= 2; i++)
      model.box(0.22 * i, 1.389, end * (z + 0.079), 0.071, 0.084, 0.025, bronze)
  }
  model.box(0, 1.749, -z - 0.024, 0.671, 0.203, 0.061, carbon)
  for (let i = -3; i <= 3; i++)
    model.part(
      new T.BoxGeometry(0.05, 0.145, 0.019).rotateZ(-0.34),
      chrome,
      i * 0.083,
      1.747,
      -z - 0.063,
    )
}

/**
 * A continuous painted skin with rolled shoulders, lofted through horizontal sections
 * `[height, half width, rear z, nose z]` in metres. Each section uses the same corner
 * samples so reflections cross the seams. Glass (joint 2) gets a single straight span.
 * Returns the indexed geometry so callers can add glass coordinates.
 */
export function coachwork(model: Model, sections: number[][], paint: number) {
  const positions: number[] = [],
    indices: number[] = []
  const cornerSteps = 8,
    ringSize = 4 * (cornerSteps + 1)
  const curves = [0, 1, 2, 3].map(
    (column) => new T.SplineCurve(sections.map((section, i) => new T.Vector2(i, section[column]))),
  )
  const rings = model.joint === Joint.glass ? 1 : (sections.length - 1) * 4

  for (let i = 0; i <= rings; i++) {
    const [y, halfWidth, back, front] = curves.map((curve) => curve.getPoint(i / rings).y)
    const cornerRadius = Math.min(0.27, halfWidth * 0.32, (front - back) * 0.25)
    // Four quarter-circle corners, anticlockwise from the front right.
    for (let corner = 0; corner < 4; corner++) {
      const cornerX = (corner === 0 || corner === 3 ? 1 : -1) * (halfWidth - cornerRadius)
      const cornerZ = corner < 2 ? front - cornerRadius : back + cornerRadius
      for (let k = 0; k <= cornerSteps; k++) {
        const angle = ((corner + k / cornerSteps) * Math.PI) / 2
        positions.push(
          cornerX + Math.cos(angle) * cornerRadius,
          y,
          cornerZ + Math.sin(angle) * cornerRadius,
        )
      }
    }
    // Stitch this ring to the previous one.
    if (i)
      for (let j = 0; j < ringSize; j++) {
        const a = (i - 1) * ringSize + j,
          b = (i - 1) * ringSize + ((j + 1) % ringSize)
        indices.push(a, a + ringSize, b, b, a + ringSize, b + ringSize)
      }
  }

  // Fan caps close the bottom and top rings.
  const lastRing = rings * ringSize
  for (let j = 1; j < ringSize - 1; j++)
    indices.push(0, j, j + 1, lastRing, lastRing + j + 1, lastRing + j)

  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return model.part(geometry, paint, 0, 0, 0)
}
