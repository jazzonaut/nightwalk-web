import * as T from 'three'
import type { Model } from './nightModels.ts'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'

const V = T.Vector3
const tau = Math.PI * 2
const carbon = 0x111422,
  chrome = 0xd7e1f0,
  bronze = 0xe2a957,
  rubber = 0x14131b
const neon = new T.Color(0.03, 1.44, 2.1),
  red = new T.Color(2.4, 0.027, 0.012)
type Paint = number | T.Color
function dome(
  m: Model,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  paint: Paint,
) {
  return m.part(new T.SphereGeometry(1, 24, 14).scale(w, h, d), paint, x, y, z)
}
function round(
  m: Model,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  r: number,
  paint: Paint,
) {
  return m.part(mergeVertices(new RoundedBoxGeometry(w, h, d, 2, r)), paint, x, y, z)
}
function pipe(m: Model, points: T.Vector3[], radius: number, paint: Paint) {
  m.part(
    new T.TubeGeometry(new T.CatmullRomCurve3(points), points.length * 3, radius, 6),
    paint,
    0,
    0,
    0,
  )
}
export function axleLabels(m: Model, start: number, r: number, z: number) {
  for (const part of m.parts.slice(start)) {
    const label = new T.BufferAttribute(new Float32Array(part.attributes.position.count * 2), 2)
    for (let i = 0; i < label.count; i++) label.setXY(i, r, z)
    part.setAttribute('label', label)
  }
  m.joint = 0
}

// Deep-dish street rims, wire wheels, beadlocks and exposed twin motorcycle discs.
export function customWheel(
  m: Model,
  kind: 'superbike' | 'monster' | 'drift' | 'rocket' | 'lowrider',
  x: number,
  z: number,
  r: number,
) {
  const truck = kind === 'monster',
    wire = kind === 'lowrider',
    bike = kind === 'superbike'
  const half = truck ? 0.314 : bike ? 0.111 : 0.148
  const rim = truck ? 0.49 : wire ? 0.6 : 0.72
  const depth = truck ? 0.92 : 0.984
  const start = m.parts.length
  m.joint = 7
  const profile = [
    [rim - 0.02, -1],
    [rim + 0.07, -1],
    [depth - 0.069, -0.98],
    [depth - 0.018, -0.81],
    [depth, -0.55],
    [depth, 0.55],
    [depth - 0.018, 0.81],
    [depth - 0.069, 0.98],
    [rim + 0.07, 1],
    [rim - 0.02, 1],
    [rim - 0.02, -1],
  ]
  m.part(
    new T.LatheGeometry(
      profile.map(([a, b]) => new T.Vector2(a * r, b * half)),
      48,
    ).rotateZ(Math.PI / 2),
    rubber,
    x,
    r,
    z,
  )
  // Staggered chevron blocks retain a round contact envelope at any angle.
  const blocks = truck ? 24 : 44
  for (let j = 0; j < blocks; j++) {
    for (const s of [-1, 1]) {
      const t = (tau * (j + (s > 0 ? 0.35 : 0))) / blocks
      const h = truck ? 0.087 : 0.008
      const width = truck ? 0.132 : 0.019
      const radial = Math.sqrt(r * r - (width * 0.5) ** 2) - h / 2
      m.part(
        new T.BoxGeometry(half * 0.91, h, width).rotateX(t),
        truck ? 0x212231 : 0x21202a,
        x + s * half * 0.45,
        r + radial * Math.cos(t),
        z + radial * Math.sin(t),
      )
    }
  }
  for (const s of bike ? [-1, 1] : [Math.sign(x)]) {
    const face = x + half * s
    const disc = (scale: number, offset: number, paint: Paint) =>
      m.part(
        new T.CylinderGeometry(scale * r, scale * r, 0.013, 40).rotateZ(Math.PI / 2),
        paint,
        face + s * offset,
        r,
        z,
      )
    const trim = (scale: number, tube: number, offset: number, paint: Paint) =>
      m.part(
        new T.TorusGeometry(scale * r, tube, 6, 44).rotateY(Math.PI / 2),
        paint,
        face + s * offset,
        r,
        z,
      )
    disc(rim, -0.012, carbon)
    disc(rim * 0.78, 0, 0x505566)
    disc(rim * 0.57, 0.006, carbon)
    trim(rim, 0.011, 0.008, wire ? bronze : chrome)
    trim(rim * 0.88, 0.006, 0.009, truck ? bronze : steelBlue)
    if (wire)
      m.part(
        new T.RingGeometry(r * 0.68, r * 0.877, 44).rotateY((s * Math.PI) / 2),
        0xfff5d9,
        face + s * 0.002,
        r,
        z,
      )
    const n = wire ? 28 : truck ? 8 : bike ? 6 : 10
    for (let i = 0; i < n; i++) {
      const t = (tau * i) / n
      for (const tilt of [-1, 1]) {
        const a = t + tilt * (wire ? 0.58 : 0.1)
        m.rod(
          new V(face + s * 0.031, r + r * 0.11 * Math.cos(t), z + r * 0.11 * Math.sin(t)),
          new V(
            face + s * 0.013,
            r + r * rim * 0.94 * Math.cos(a),
            z + r * rim * 0.94 * Math.sin(a),
          ),
          wire ? 0.004 : truck ? 0.027 : 0.009,
          wire ? bronze : chrome,
        )
      }
    }
    disc(0.175, 0.031, truck ? bronze : steelBlue)
    disc(0.106, 0.041, chrome)
    for (let i = 0; i < (truck ? 18 : 6); i++) {
      const a = (tau * i) / (truck ? 18 : 6),
        rad = r * (truck ? 0.436 : 0.138)
      m.part(
        new T.CylinderGeometry(0.009, 0.009, 0.021, 6).rotateZ(Math.PI / 2),
        truck ? chrome : carbon,
        face + s * (truck ? 0.012 : 0.039),
        r + rad * Math.cos(a),
        z + rad * Math.sin(a),
      )
    }
  }
  axleLabels(m, start, r, z)
}
const steelBlue = 0x52667f

// A variable-width shoulder and a rolled lip follow each opening.
export function arches(m: Model, x: number, y: number, z: number, classic: boolean) {
  const side = Math.sign(x)
  const path = []
  for (let i = 0; i <= 24; i++) {
    const t = (Math.PI * i) / 24
    path.push(
      new V(
        x + side * (0.014 + 0.024 * Math.sin(t)),
        y + 0.414 * Math.sin(t),
        z + 0.428 * Math.cos(t),
      ),
    )
  }
  m.joint = 1
  pipe(m, path, 0.042, 0xfafafa)
  m.joint = 0
  pipe(
    m,
    path.map((p) => new V(p.x + side * 0.041, p.y, p.z)),
    0.008,
    classic ? chrome : carbon,
  )
  if (!classic)
    for (let j = 2; j < 24; j += 4) {
      const p = path[j]
      m.part(
        new T.CylinderGeometry(0.01, 0.01, 0.015, 8).rotateZ(Math.PI / 2),
        chrome,
        p.x + side * 0.047,
        p.y,
        p.z,
      )
    }
}
export function bodyDetails(
  m: Model,
  kind: 'drift' | 'rocket' | 'lowrider',
  x: number,
  z: number,
  belt: number,
) {
  const classic = kind === 'lowrider',
    rocket = kind === 'rocket'
  // Satin sill, door recesses and a raised handle casting.
  for (const s of [-1, 1]) {
    const u = s * (x + 0.012)
    const edge = z * 0.64 - 0.435
    round(m, u, 0.227, 0, 0.091, 0.097, 2 * edge, 0.035, classic ? chrome : carbon)
    pipe(
      m,
      [
        new V(u, belt - 0.08, 0.71),
        new V(u, 0.57, 0.76),
        new V(u, 0.32, 0.65),
        new V(u, 0.298, -0.66),
        new V(u, 0.37, -0.81),
        new V(u, belt - 0.08, -0.87),
      ],
      0.007,
      carbon,
    )
    round(m, u, belt - 0.131, -0.63, 0.055, 0.045, 0.203, 0.022, classic ? chrome : steelBlue)
    m.joint = 1
    dome(m, s * (x + 0.089), belt + 0.12, 0.69, 0.108, 0.067, 0.118, 0xfafafa)
    m.joint = 0
    dome(m, s * (x + 0.089), belt + 0.12, 0.638, 0.092, 0.049, 0.082, steelBlue)
    if (classic) {
      // Streamlined tail fins and twin flank spears.
      for (const d of [-1, 1]) {
        pipe(
          m,
          [
            new V(u, 0.58, 1.09),
            new V(u, 0.58, 0.49),
            new V(u, 0.61 + d * 0.066, -0.34),
            new V(u, 0.63 + d * 0.078, -1.12),
          ],
          0.009,
          bronze,
        )
      }
      dome(m, s * (x - 0.146), 0.773, -z + 0.65, 0.126, 0.144, 0.615, 0x9f2035)
      pipe(
        m,
        [
          new V(s * (x - 0.115), 0.86, -z + 0.08),
          new V(s * (x - 0.115), 0.917, -z + 0.62),
          new V(s * (x - 0.115), 0.81, -z + 1.37),
        ],
        0.021,
        chrome,
      )
      for (let i = 0; i < 7; i++)
        m.part(
          new T.BoxGeometry(0.031, 0.14, 0.026).rotateX(0.42),
          chrome,
          u,
          0.481,
          0.75 + i * 0.047,
        )
    } else {
      // Gills in the hood, rear diffuser and twin polished exhausts.
      for (let j = 0; j < 6; j++)
        m.part(
          new T.BoxGeometry(0.36, 0.023, 0.06).rotateX(0.26),
          carbon,
          s * 0.54,
          belt + 0.011,
          1.42 + j * 0.076,
        )
      for (let j = 1; j < 6; j++)
        m.part(
          new T.BoxGeometry(0.034, 0.135, 0.47).rotateX(0.22),
          carbon,
          s * j * 0.127,
          0.212,
          -z + 0.11,
        )
      for (const offset of [-0.069, 0.069]) {
        for (const [r, d, p] of [
          [0.065, 0, steelBlue],
          [0.049, -0.011, carbon],
        ]) {
          m.part(
            new T.CylinderGeometry(r, r, 0.195, 24).rotateX(Math.PI / 2),
            p,
            s * 0.82 + offset,
            0.278,
            -z + d,
          )
        }
      }
    }
    if (rocket) {
      const cx = s * x * 0.6
      // Inset turbine well with concentric ignition rings and nozzle petals.
      for (const [r, t, depth, c] of [
        [0.296, 0.026, 0.144, steelBlue],
        [0.248, 0.009, 0.164, neon],
        [0.201, 0.019, 0.185, chrome],
        [0.141, 0.014, 0.194, neon],
      ] as const) {
        m.part(new T.TorusGeometry(r, t, 8, 40), c, cx, 0.82, -z - depth)
      }
      for (let i = 0; i < 20; i++) {
        const a = (i * tau) / 20
        m.part(
          new T.BoxGeometry(0.078, 0.061, 0.244).rotateX(-0.19).rotateZ(a),
          i % 2 ? steelBlue : carbon,
          cx - 0.3 * Math.sin(a),
          0.82 + 0.3 * Math.cos(a),
          -z - 0.033,
        )
      }
      m.part(
        new T.CylinderGeometry(0.13, 0.086, 0.106, 32).rotateX(Math.PI / 2),
        carbon,
        cx,
        0.82,
        -z - 0.188,
      )
      m.part(
        new T.CylinderGeometry(0.052, 0.052, 0.066, 32).rotateX(Math.PI / 2),
        neon,
        cx,
        0.82,
        -z - 0.218,
      )
      for (let i = 0; i < 5; i++)
        m.part(new T.TorusGeometry(0.33, 0.014, 6, 32), chrome, cx, 0.82, -z + 0.15 + i * 0.13)
    }
  }
  if (!classic) {
    round(m, 0, 0.434, z, 0.84, 0.243, 0.057, 0.028, carbon)
    for (let j = -8; j <= 8; j++) m.box(j * 0.042, 0.429, z + 0.03, 0.009, 0.19, 0.013, steelBlue)
    for (let j = 0; j < 7; j++)
      m.box(0, 0.351 + j * 0.028, z + 0.032, 0.74, 0.006, 0.015, steelBlue)
  }
}

// Fitted riding suit. The hip and shoulders follow the forward tuck of the sport bike.
export function pilot(m: Model, mono: boolean) {
  const head = mono ? 1.55 : 1.19,
    reach = mono ? 0.09 : 0.3
  const hip = new V(0, 0.845, -0.216),
    neck = new V(0, head - 0.129, reach - 0.073)
  const suit = 0x24283b
  const pads = 0x454c62
  const limb = (a: T.Vector3, b: T.Vector3, r: number, paint: Paint) => {
    const center = a.clone().lerp(b, 0.5)
    const q = new T.Quaternion().setFromUnitVectors(new V(0, 1, 0), b.clone().sub(a).normalize())
    m.part(
      new T.SphereGeometry(1, 16, 10)
        .scale(r, a.distanceTo(b) * 0.5 + r * 0.61, r)
        .applyQuaternion(q),
      paint,
      center.x,
      center.y,
      center.z,
    )
  }
  limb(hip, neck, 0.192, suit)
  dome(m, 0, head, reach, 0.178, 0.184, 0.192, 0xddd4ae)
  // Reflective smoked visor cut from a spherical band, with rubber seals.
  m.joint = -2
  m.part(
    new T.SphereGeometry(1, 32, 12, 0.19, Math.PI - 0.38, 1.055, 0.865).scale(0.188, 0.19, 0.211),
    0x1a273a,
    0,
    head,
    reach,
  )
  m.joint = 0
  for (const angle of [1.06, 1.915]) {
    const curve = Array.from({ length: 17 }, (_, i) => {
      const t = 0.19 + (i * (Math.PI - 0.38)) / 16
      return new V(
        -0.19 * Math.cos(t) * Math.sin(angle),
        head + 0.19 * Math.cos(angle),
        reach + 0.211 * Math.sin(angle) * Math.sin(t),
      )
    })
    pipe(m, curve, 0.009, carbon)
  }
  round(m, 0, head - 0.095, reach + 0.115, 0.242, 0.076, 0.113, 0.034, 0xc2b697)
  round(m, 0, head - 0.091, reach + 0.17, 0.138, 0.039, 0.015, 0.007, carbon)
  for (const s of [-1, 1]) {
    const grip = new V(s * 0.302, mono ? 1.14 : 0.92, 0.42)
    const shoulder = new V(s * 0.154, neck.y - 0.015, neck.z)
    const elbow = new V(s * 0.295, head - 0.308, mono ? -0.139 : -0.024)
    const knee = new V(s * 0.274, 0.666, 0.157),
      foot = new V(s * 0.255, 0.414, mono ? 0.234 : -0.194)
    limb(shoulder, elbow, 0.085, suit)
    limb(elbow, grip, 0.071, pads)
    dome(m, shoulder.x, shoulder.y, shoulder.z, 0.093, 0.089, 0.103, pads)
    dome(m, elbow.x, elbow.y, elbow.z, 0.081, 0.08, 0.074, carbon)
    limb(new V(s * 0.122, 0.833, -0.224), knee, 0.108, suit)
    limb(knee, foot, 0.088, carbon)
    dome(m, knee.x, knee.y, knee.z, 0.107, 0.102, 0.11, pads)
    round(m, foot.x, foot.y, foot.z + 0.066, 0.135, 0.118, 0.258, 0.048, carbon)
    round(m, foot.x, foot.y - 0.058, foot.z + 0.066, 0.138, 0.024, 0.254, 0.01, steelBlue)
    m.rod(grip, new V(0, grip.y, 0.42), 0.023, chrome)
    dome(m, grip.x, grip.y, grip.z, 0.071, 0.059, 0.077, carbon)
    pipe(
      m,
      [
        new V(s * 0.214, shoulder.y + 0.047, shoulder.z),
        new V(s * 0.294, elbow.y + 0.126, elbow.z + 0.015),
        new V(s * 0.365, elbow.y, elbow.z),
        new V(s * 0.364, grip.y, grip.z - 0.09),
      ],
      0.01,
      mono ? bronze : neon,
    )
    pipe(
      m,
      [
        new V(s * 0.184, 0.848, -0.253),
        new V(s * 0.314, 0.731, 0.041),
        new V(s * 0.376, 0.666, 0.157),
      ],
      0.012,
      chrome,
    )
    m.part(
      new T.CylinderGeometry(0.047, 0.047, 0.023, 20).rotateZ(Math.PI / 2),
      carbon,
      s * 0.174,
      head,
      reach,
    )
    m.part(
      new T.CylinderGeometry(0.031, 0.031, 0.024, 20).rotateZ(Math.PI / 2),
      bronze,
      s * 0.177,
      head,
      reach,
    )
    const stripe = Array.from(
      { length: 16 },
      (_, j) =>
        new V(s * 0.048, head + 0.18 * Math.sin(j * 0.168), reach - 0.187 * Math.cos(j * 0.168)),
    )
    pipe(m, stripe, 0.011, carbon)
  }
  for (let i = 0; i < 5; i++) {
    const center = hip.clone().lerp(neck, 0.18 + i * 0.138)
    const a = Math.atan2(neck.z - hip.z, neck.y - hip.y)
    m.part(
      new T.BoxGeometry(0.144, 0.037, 0.032).rotateX(a),
      i === 4 ? red : pads,
      0,
      center.y + 0.178 * Math.sin(a),
      center.z - 0.178 * Math.cos(a),
    )
  }
}

export function bikeHardware(m: Model, mono: boolean) {
  if (mono) {
    // Guide rollers on the sprung cradle bear on the inside of the tyre.
    for (const s of [-1, 1]) {
      for (let i = -3; i <= 3; i++) {
        const a = i * 0.43
        const y = 1.08 - 0.771 * Math.cos(a),
          z = 0.771 * Math.sin(a)
        m.part(
          new T.CylinderGeometry(0.076, 0.076, 0.099, 20).rotateZ(Math.PI / 2),
          steelBlue,
          s * 0.189,
          y,
          z,
        )
        m.part(
          new T.CylinderGeometry(0.043, 0.043, 0.113, 16).rotateZ(Math.PI / 2),
          bronze,
          s * 0.192,
          y,
          z,
        )
        m.rod(new V(s * 0.2, y, z), new V(s * 0.211, 0.735, z * 0.53), 0.022, chrome)
      }
      pipe(
        m,
        [
          new V(s * 0.229, 0.478, -0.32),
          new V(s * 0.296, 0.566, -0.14),
          new V(s * 0.29, 0.591, 0.299),
          new V(s * 0.195, 0.72, 0.524),
        ],
        0.019,
        neon,
      )
      for (let i = 0; i < 5; i++)
        m.box(s * 0.26, 0.872 + 0.064 * i, -0.391, 0.036, 0.03, 0.135, carbon)
    }
    round(m, 0, 1.036, -0.401, 0.494, 0.642, 0.188, 0.074, steelBlue)
    for (let i = 0; i < 6; i++)
      round(m, 0, 0.897 + i * 0.046, -0.5, 0.275, 0.017, 0.027, 0.007, i === 4 ? red : carbon)
    return
  }
  for (const s of [-1, 1]) {
    for (const z of [-0.77, 0.77]) {
      m.part(
        new T.TorusGeometry(0.377, 0.026, 8, 32, Math.PI * 0.76).rotateZ(0.38).rotateY(Math.PI / 2),
        steelBlue,
        s * 0.109,
        0.34,
        z,
      )
      m.part(
        new T.CylinderGeometry(0.054, 0.054, 0.067, 20).rotateZ(Math.PI / 2),
        chrome,
        s * 0.185,
        0.34,
        z,
      )
    }
    m.rod(new V(s * 0.17, 0.34, 0.77), new V(s * 0.17, 0.924, 0.442), 0.035, chrome)
    m.rod(new V(s * 0.169, 0.33, -0.77), new V(s * 0.254, 0.411, -0.042), 0.052, carbon)
    for (let i = 0; i < 5; i++)
      m.part(
        new T.BoxGeometry(0.034, 0.023, 0.238).rotateX(0.37),
        carbon,
        s * (0.338 - i * 0.007),
        0.536 + i * 0.045,
        0.213,
      )
    for (let i = 0; i < 2; i++) {
      const x = s * (0.214 + i * 0.081)
      m.rod(new V(x, 0.381, -0.24), new V(x, 0.607, -0.89), 0.046, steelBlue)
      m.part(
        new T.CylinderGeometry(0.039, 0.039, 0.032, 20).rotateX(1.91),
        carbon,
        x,
        0.611,
        -0.897,
      )
    }
    const post = new V(s * 0.374, 1.016, 0.561)
    m.rod(new V(s * 0.223, 0.887, 0.585), post, 0.011, steelBlue)
    dome(m, post.x, post.y, post.z, 0.067, 0.035, 0.045, carbon)
  }
  m.joint = -2
  dome(m, 0, 0.971, 0.6, 0.224, 0.164, 0.227, 0x1e394b)
  m.joint = 0
  round(m, 0, 0.814, -0.62, 0.382, 0.085, 0.499, 0.042, carbon)
}

export function truckHardware(m: Model, x: number, z: number, axle: number) {
  // Open bed, tubular cage, side steps and twin coilovers.
  for (let i = -7; i <= 7; i++) m.box(i * 0.099, 2.033, -1.604, 0.053, 0.028, 1.628, steelBlue)
  for (const s of [-1, 1]) {
    round(m, s * 0.896, 2.051, -1.616, 0.121, 0.129, 1.946, 0.053, steelBlue)
    round(m, s * 1.004, 1.352, 0, 0.19, 0.105, 1.24, 0.05, chrome)
    round(m, s * 1.005, 1.77, -0.32, 0.068, 0.061, 0.203, 0.029, chrome)
    pipe(
      m,
      [
        new V(s * 0.952, 1.94, -0.611),
        new V(s * 0.938, 1.481, -0.611),
        new V(s * 0.948, 1.463, 0.541),
        new V(s * 0.957, 1.924, 0.562),
      ],
      0.016,
      carbon,
    )
    m.rod(new V(s * 0.904, 1.953, -0.621), new V(s * 0.745, 2.63, -0.531), 0.063, steelBlue)
    m.rod(new V(s * 0.922, 1.959, 0.339), new V(s * 0.739, 2.592, 0.357), 0.036, carbon)
    m.rod(new V(s * 0.893, 2, 1.12), new V(s * 1.122, 2.164, 1.095), 0.036, steelBlue)
    round(m, s * 1.138, 2.175, 1.091, 0.233, 0.182, 0.121, 0.053, chrome)
    m.rod(new V(s * 0.7, 2.58, -0.607), new V(-s * 0.707, 2.006, -0.848), 0.037, steelBlue)
    for (const d of [-1, 1]) {
      const u = s * (x - 0.34),
        v = d * axle
      const path = Array.from(
        { length: 21 },
        (_, j) =>
          new V(
            u,
            0.83 + 0.882 * Math.cos((j - 10) * 0.122),
            v + 0.903 * Math.sin((j - 10) * 0.122),
          ),
      )
      m.joint = 1
      pipe(m, path, 0.074, 0xffffff)
      m.joint = 0
      pipe(
        m,
        path.map((p) => new V(p.x + s * 0.068, p.y, p.z)),
        0.021,
        chrome,
      )
      m.rod(new V(0.644 * s, 0.823, v), new V(0.644 * s, 1.593, v), 0.042, chrome)
      const coil = Array.from(
        { length: 65 },
        (_, i) =>
          new V(
            0.644 * s + 0.078 * Math.cos((i * tau) / 10),
            0.891 + i * 0.01,
            v + 0.078 * Math.sin((i * tau) / 10),
          ),
      )
      m.part(new T.TubeGeometry(new T.CatmullRomCurve3(coil), 74, 0.018, 5), bronze, 0, 0, 0)
    }
    m.drum(s * 0.838, 2.255, -1, 0.068, 0.598, chrome, 0.068, 24)
    m.drum(s * 0.838, 2.555, -1, 0.051, 0.009, carbon, 0.051, 24)
    m.box(s * 0.649, 1.732, -z - 0.029, 0.461, 0.228, 0.048, carbon)
    for (let j = 0; j < 3; j++)
      m.box(s * 0.649, 1.661 + j * 0.07, -z - 0.059, 0.422, 0.036, 0.03, red)
  }
  for (const d of [-1, 1]) {
    round(m, 0, 1.39, z * d, 2.18, 0.167, 0.152, 0.073, steelBlue)
    for (let i = -2; i <= 2; i++)
      m.box(0.22 * i, 1.389, d * (z + 0.079), 0.071, 0.084, 0.025, bronze)
  }
  m.box(0, 1.749, -z - 0.024, 0.671, 0.203, 0.061, carbon)
  for (let i = -3; i <= 3; i++)
    m.part(
      new T.BoxGeometry(0.05, 0.145, 0.019).rotateZ(-0.34),
      chrome,
      i * 0.083,
      1.747,
      -z - 0.063,
    )
}

// A continuous painted skin with rolled shoulders.
// Each horizontal section uses the same corner samples so reflections cross the seams.
export function coachwork(m: Model, rows: number[][], paint: number) {
  const positions: number[] = [],
    indices: number[] = []
  const steps = 8,
    stride = 4 * (steps + 1)
  const curves = [0, 1, 2, 3].map(
    (column) => new T.SplineCurve(rows.map((row, i) => new T.Vector2(i, row[column]))),
  )
  const count = m.joint === 2 ? 1 : (rows.length - 1) * 4
  for (let i = 0; i <= count; i++) {
    const [y, w, back, front] = curves.map((c) => c.getPoint(i / count).y)
    const r = Math.min(0.27, w * 0.32, (front - back) * 0.25)
    for (let q = 0; q < 4; q++) {
      const cx = (q === 0 || q === 3 ? 1 : -1) * (w - r)
      const cz = q < 2 ? front - r : back + r
      for (let k = 0; k <= steps; k++) {
        const angle = ((q + k / steps) * Math.PI) / 2
        positions.push(cx + Math.cos(angle) * r, y, cz + Math.sin(angle) * r)
      }
    }
    if (i)
      for (let j = 0; j < stride; j++) {
        const a = (i - 1) * stride + j,
          b = (i - 1) * stride + ((j + 1) % stride)
        indices.push(a, a + stride, b, b, a + stride, b + stride)
      }
  }
  const last = count * stride
  for (let j = 1; j < stride - 1; j++) indices.push(0, j, j + 1, last, last + j + 1, last + j)
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  g.setIndex(indices)
  g.computeVertexNormals()
  return m.part(g, paint, 0, 0, 0)
}
