// Close-range hair and tailoring for the two pedestrian rest meshes, in metres.
import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import type { Model } from '../night-models.ts'

/** Fits both the umbrella and uncovered jacket rigs. */
export const jacketLooks = ['wave', 'bob', 'coils', 'knot'] as const
/** These commuter outfits use the walking rig with two free sleeves. */
export const promenadeLooks = ['chignon', 'pillbox'] as const
/** Fits the commuter's lower brow and shorter neckline. */
export const commuterLooks = ['pageboy', 'beret', ...promenadeLooks] as const
/** One merged accessory set per style, shared across all walkers. */
export type StreetLook = (typeof jacketLooks)[number] | (typeof commuterLooks)[number]
const brass = 0xd6a368,
  hide = 0x472637,
  ivory = 0xefd6a8
const shades = {
  wave: 0x796054,
  bob: 0x351e2c,
  coils: 0x30202a,
  knot: 0x231e32,
  pageboy: 0x984938,
  beret: 0x433039,
  chignon: 0x311e2c,
  pillbox: 0x70382b,
}

// Comb the crown towards the parting, then lengthen the back and sides
// independently of the fringe. Vertex colour keeps the roots in shadow.
function hair(m: Model, style: StreetLook, phone: boolean) {
  const bob = style === 'bob' || style === 'pageboy' || style === 'pillbox'
  const curl = style === 'coils'
  const eye = phone ? 1.562 : 1.702
  const cap = new T.SphereGeometry(
    1,
    curl ? 56 : 44,
    curl ? 26 : 16,
    0,
    Math.PI * 2,
    0,
    Math.PI * 0.5,
  )
  const p = cap.attributes.position
  const paint = m.part(cap, shades[style], 0, 0, 0).attributes.color
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      z = p.getZ(i),
      t = Math.hypot(x, z),
      a = Math.atan2(x, z)
    const fringe = T.MathUtils.smoothstep(Math.cos(a), 0.38, 0.85)
    const fall = T.MathUtils.lerp(bob ? 0.18 : 0.087, -0.048 + 0.015 * Math.sin(a * 4), fringe)
    const comb = a + 0.42 * p.getY(i)
    const groove = Math.cos(21 * comb)
    // Curls modulate one continuous shell. Use Cartesian coordinates
    // for the wave field so that the parting closes at the crown.
    const texture =
      Math.sin(38 * x + 3 * z) * Math.cos(29 * z + 3 * p.getY(i)) * 0.5 +
      0.5 * Math.sin(16 * x - 21 * z + 5 * p.getY(i))
    const radius = 1 + 0.022 * t * groove + (curl ? 0.265 + 0.11 * texture : 0)
    const y =
      eye +
      (phone ? 0.185 : 0.173) * p.getY(i) -
      fall * t ** 4 +
      (curl ? 0.044 * (1 - t * t) + 0.014 * texture : 0)
    p.setXYZ(
      i,
      (phone ? -0.005 : 0) + x * (phone ? 0.138 : 0.119) * radius,
      y,
      0.016 + z * (phone ? 0.143 : 0.135) * radius,
    )
    const tint = 0.55 + 0.47 * p.getY(i) + 0.15 * t * groove + (curl ? 0.39 * texture + 0.23 : 0)
    paint.setXYZ(i, paint.getX(i) * tint, paint.getY(i) * tint, paint.getZ(i) * tint)
  }
  cap.computeVertexNormals()
  if (style === 'wave') {
    for (let i = 0; i < 5; i++) {
      const wave = new T.SphereGeometry(1, 18, 10)
        .scale(0.092 - i * 0.004, 0.031, 0.04)
        .rotateZ(0.29 - i * 0.048)
      m.part(
        wave,
        i % 2 ? 0x7c6153 : 0x8c7366,
        -0.013 + i * 0.005,
        eye + 0.084 + i * 0.016,
        0.112 - i * 0.021,
      )
    }
  }
  if (style === 'knot' || style === 'chignon') {
    m.part(new T.SphereGeometry(0.083, 24, 16), 0x302439, 0, eye + 0.144, -0.091)
    for (let i = 0; i < 4; i++)
      m.part(
        new T.TorusGeometry(0.064, 0.009, 6, 24).rotateX(0.3),
        0x58404b,
        0,
        eye + 0.148,
        -0.135 - i * 0.007,
      )
    m.rod(
      new T.Vector3(-0.12, eye + 0.11, -0.133),
      new T.Vector3(0.13, eye + 0.21, -0.133),
      0.004,
      brass,
    )
    m.ball(0.13, eye + 0.21, -0.133, 0.014, 0.014, 0.014, 0x71bcab)
  }
  if (style === 'beret') {
    m.part(
      new T.SphereGeometry(1, 32, 14).scale(0.169, 0.071, 0.172).rotateZ(0.22),
      0x226358,
      -0.024,
      eye + 0.146,
      0.012,
    )
    m.part(
      new T.TorusGeometry(0.133, 0.013, 8, 32).rotateX(Math.PI / 2),
      hide,
      -0.005,
      eye + 0.091,
      0.013,
    )
    m.ball(-0.034, eye + 0.214, 0.01, 0.012, 0.014, 0.012, 0x18443e)
    m.ball(0.095, eye + 0.122, 0.112, 0.014, 0.018, 0.009, brass)
  }
}

function spectacles(m: Model, phone: boolean) {
  const y = phone ? 1.562 : 1.702,
    z = phone ? 0.149 : 0.152
  for (const s of [-1, 1]) {
    const rim = new T.TorusGeometry(0.036, 0.0034, 6, 24).scale(1, 0.74, 1)
    m.part(rim, hide, s * 0.042, y, z)
    m.rod(new T.Vector3(s * 0.078, y, z), new T.Vector3(s * 0.113, y + 0.006, 0), 0.003, brass)
    m.ball(s * 0.078, y, z, 0.005, 0.005, 0.005, brass)
  }
  m.rod(new T.Vector3(-0.009, y + 0.004, z), new T.Vector3(0.009, y + 0.004, z), 0.003, brass)
}

function satchel(m: Model, fitted = false) {
  const shoulder = fitted ? 1.427 : 1.53
  const x = fitted ? 0.098 : 0.137
  const inset = fitted ? 0.025 : 0
  const path = new T.CatmullRomCurve3([
    ...(fitted
      ? [
          new T.Vector3(0.184, 0.96, 0.157),
          new T.Vector3(0.182, 1.01, -0.02),
          new T.Vector3(0.084, 1.1, -0.116),
          new T.Vector3(-0.052, 1.23, -0.131),
        ]
      : []),
    new T.Vector3(-0.145, 1.31, fitted ? -0.103 : -0.133),
    new T.Vector3(-0.16, shoulder, 0.014),
    new T.Vector3(-0.138, shoulder - 0.135, 0.139),
    new T.Vector3(0.015, 1.19, 0.198 - inset),
    new T.Vector3(fitted ? 0.08 : 0.158, 1.04, 0.148),
    new T.Vector3(x + 0.041, 0.94, 0.175 - inset),
  ])
  for (const s of [-1, 0, 1]) {
    const strap = new T.TubeGeometry(path, 24, s ? 0.003 : 0.017, 7)
    m.part(strap.scale(1, 1, 0.96), s ? 0xbe8454 : hide, s * 0.014, s * 0.007, 0.01)
  }
  for (const [w, h, d, y, z, color] of [
    [0.246, 0.189, 0.099, 0.94, 0.19, hide],
    [0.251, 0.11, 0.056, 0.98, 0.226, 0x995435],
    [0.042, 0.057, 0.015, 0.94, 0.258, brass],
  ]) {
    const bag = new RoundedBoxGeometry(w, h, d, 2, 0.016)
    bag.setIndex(Array.from({ length: bag.attributes.position.count }, (_, i) => i))
    m.part(bag, color, x, y, z - inset)
  }
  m.ball(x, 0.94, 0.27 - inset, 0.009, 0.009, 0.005, hide)
}

/** Attach one complete set to the walking shader's head and torso joints. */
export function streetTailoring(m: Model, style: StreetLook) {
  const phone = commuterLooks.some((look) => look === style)
  m.joint = 9
  hair(m, style, phone)
  if (style === 'wave' || style === 'beret' || style === 'pillbox') spectacles(m, phone)
  if (style === 'pillbox') {
    const felt = new T.CylinderGeometry(0.116, 0.136, 0.083, 48).scale(1, 1, 1.08).rotateZ(-0.17)
    m.part(felt, 0x762243, 0.012, 1.71, 0.003)
    for (const dy of [-0.008, 0.008]) {
      const braid = new T.TorusGeometry(0.134, 0.005, 8, 48)
        .rotateX(Math.PI / 2)
        .scale(1, 1, 1.08)
        .rotateZ(-0.17)
      m.part(braid, dy < 0 ? brass : ivory, 0.012, 1.69 + dy, 0.003)
    }
    m.ball(-0.076, 1.708, 0.118, 0.023, 0.023, 0.009, brass)
    m.ball(-0.076, 1.708, 0.126, 0.015, 0.015, 0.007, 0x248789)
  }
  if (style === 'chignon') {
    for (const side of [-1, 1]) {
      m.rod(
        new T.Vector3(side * 0.11, 1.555, 0.038),
        new T.Vector3(side * 0.116, 1.503, 0.04),
        0.003,
        brass,
      )
      m.ball(side * 0.116, 1.5, 0.04, 0.011, 0.016, 0.011, ivory)
    }
  }
  if (style === 'knot' || style === 'bob')
    for (const s of [-1, 1]) {
      m.part(
        new T.TorusGeometry(0.023, 0.003, 6, 16).rotateY(0.7 * s),
        brass,
        s * 0.115,
        1.626,
        0.031,
      )
      m.ball(s * 0.115, 1.6, 0.031, 0.009, 0.013, 0.009, ivory)
    }
  m.joint = 8
  if (style === 'chignon' || style === 'pillbox') {
    const silk = style === 'chignon' ? 0x197c77 : 0xdf9357
    for (let i = 0; i < 4; i++) {
      const fold = new T.TorusGeometry(0.122 + i * 0.004, 0.022, 10, 40)
        .rotateX(Math.PI / 2)
        .scale(1.09, 1, 1)
        .rotateZ(0.055 * (i - 1))
      m.part(fold, i === 1 ? ivory : silk, 0, 1.442 - i * 0.026, 0.008)
    }
    if (style === 'chignon') satchel(m, true)
  }
  if (style === 'coils') satchel(m)
  if (!phone && style !== 'coils') {
    const silk = style === 'wave' ? 0x834234 : style === 'knot' ? 0x226b69 : 0x775381
    for (let i = 0; i < 4; i++) {
      const roll = new T.TorusGeometry(0.128 + i * 0.004, 0.018, 8, 32)
        .rotateX(Math.PI / 2)
        .scale(1.13, 1, 1)
        .rotateZ(0.06 * (i - 1))
      m.part(roll, i === 1 ? ivory : silk, 0, 1.536 - i * 0.027, 0.012)
    }
    m.ball(0.082, 1.466, 0.144, 0.024, 0.024, 0.01, brass)
    m.ball(0.082, 1.466, 0.154, 0.015, 0.015, 0.006, 0x429381)
  }
}
