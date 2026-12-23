/**
 * Street tailoring, hats and signature props worn by regulars. Each set is
 * a merged model rigged to the torso or head joint of the shared walking shader.
 */
import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

import { Model } from './night-models.ts'
import {
  jacketLooks,
  commuterLooks,
  promenadeLooks,
  streetTailoring,
  type StreetLook,
} from './models/street-tailoring.ts'
import { regular, walkingModel, type Regular } from '../core/wardrobe.ts'

/** District headwear shares the stroller's rig and load path. */
export const teaHats = ['fedora', 'cloche'] as const
/** Props are cosmetic and never drive traffic or named character selection. */
export type Outfit = Regular | (typeof teaHats)[number] | StreetLook
const styles = new Set<Outfit>([...jacketLooks, ...commuterLooks])
const commuterStyles = new Set<Outfit>(['headphones', ...commuterLooks])
const promenadeStyles = new Set<Outfit>(promenadeLooks)

/** Whether this accessory set replaces the original character's hair. */
export function isStreetLook(name: Outfit): name is StreetLook {
  return styles.has(name)
}

/** Match head accessories to the lower eye line of commuters. */
export function commuterKit(name: Outfit) {
  return commuterStyles.has(name)
}

/** Whether the seeded outfit needs the phone-free body and its moving sleeves. */
export function freeHands(name: Outfit | undefined) {
  return name !== undefined && promenadeStyles.has(name)
}

/** Pick one compatible prop for a seeded walker in [0,1). Street hats
 * stay with their owners through rain and shelter. Market visitors always
 * use the sheltered rig and retain their original selection. */
export function walkingOutfit(variant: number, teaMarket = false): Outfit | undefined {
  const role = regular(variant)
  if (!teaMarket && role) return role
  const body = walkingModel(variant, teaMarket ? 0 : 1)
  // The last slot leaves room for a regular's gear or an uncovered hairstyle.
  const slot = Math.floor(((variant * 211) % 1) * (teaHats.length + 1))
  if (body === 'stroller' && teaHats[slot]) return teaHats[slot]
  if (role) return role
  const looks = body === 'commuter' ? commuterLooks : jacketLooks
  // Keep the original close crops in the mix, including the rain cap.
  return looks[Math.floor(((variant * 157) % 1) * (looks.length + 1))]
}

const V = T.Vector3

const leather = 0x482e29
const black = 0x151927
const brass = 0xd09650
const cream = 0xf0dcac

/** Gait shader joint indices that props follow. */
const TORSO_JOINT = 8
const HEAD_JOINT = 9

/** Give a non-indexed geometry a trivial index so it can merge with indexed parts. */
function indexSequentially(geometry: T.BufferGeometry) {
  geometry.setIndex(Array.from({ length: geometry.attributes.position.count }, (_, i) => i))
}

/**
 * Build the prop geometry for a regular, in metres relative to the walker's feet (+z forward).
 * The joint attribute is renamed `_rig` so the walking shader can read it as a custom rig index.
 */
export function regularProp(name: Outfit) {
  const model = new Model()
  model.joint = TORSO_JOINT

  /** Add a softly rounded box (bag body or pocket) of the given size, corner radius and colour. */
  function bag(
    width: number,
    height: number,
    depth: number,
    radius: number,
    color: number,
    x: number,
    y: number,
    z: number,
  ) {
    const geometry = new RoundedBoxGeometry(width, height, depth, 1, radius)
    indexSequentially(geometry)
    model.part(geometry, color, x, y, z)
  }

  // Shoulder straps with brass buckles, shared by the two back-carried props.
  if (name === 'busker' || name === 'backpacker') {
    for (const side of [-1, 1]) {
      const x = side * 0.136
      const strap = [
        new V(x, 1.33, -0.195),
        new V(x, 1.513, -0.093),
        new V(x, 1.51, 0.069),
        new V(x, 1.31, 0.159),
        new V(x, 1.14, 0.166),
        new V(side * 0.194, 1.05, 0.025),
      ]
      for (let i = 1; i < strap.length; i++) model.rod(strap[i - 1], strap[i], 0.021, leather)
      model.box(x, 1.302, 0.17, 0.052, 0.043, 0.018, brass)
    }
  }

  if (name === 'busker') {
    // A shaped hard case with a narrow waist, raised binding and brass catches.
    const outline = new T.Shape()
    outline.moveTo(0, 0)
    outline.bezierCurveTo(-0.29, 0, -0.262, 0.212, -0.163, 0.322)
    outline.bezierCurveTo(-0.104, 0.413, -0.285, 0.49, -0.083, 0.614)
    outline.lineTo(-0.066, 1.139)
    outline.quadraticCurveTo(0, 1.19, 0.066, 1.139)
    outline.lineTo(0.083, 0.614)
    outline.bezierCurveTo(0.285, 0.49, 0.104, 0.413, 0.163, 0.322)
    outline.bezierCurveTo(0.262, 0.212, 0.29, 0, 0, 0)
    // Every case part is tilted across the back and hung at the same anchor.
    const place = (geometry: T.BufferGeometry, color: number, z: number) => {
      if (!geometry.index) indexSequentially(geometry)
      model.part(geometry.rotateZ(-0.29), color, -0.116, 0.813, z)
    }

    // Body shell, then the brass binding around the lid.
    for (const [depth, z, color] of [
      [0.124, -0.282, 0x452d28],
      [0.009, -0.258, brass],
    ]) {
      place(
        new T.ExtrudeGeometry(outline, {
          depth,
          bevelSize: 0.009,
          bevelThickness: 0.009,
          bevelSegments: 2,
          curveSegments: 7,
        }),
        color,
        z,
      )
    }

    // Catches along the rim.
    for (const [x, y] of [
      [-0.22, 0.16],
      [0.22, 0.16],
      [-0.17, 0.49],
      [0.17, 0.49],
      [0.081, 0.82],
    ])
      place(new T.BoxGeometry(0.026, 0.045, 0.068).translate(x, y, 0), brass, -0.246)

    // Record label, crescent and a faded ticket stuck to the lid. Higher layers sit 1 mm further out.
    function decal(x: number, y: number, radius: number, color: number, layer = 0) {
      place(
        new T.CircleGeometry(radius, 24).rotateY(Math.PI).translate(x, y, 0),
        color,
        -0.294 - 0.001 * layer,
      )
    }
    decal(-0.064, 0.174, 0.067, cream)
    decal(-0.064, 0.174, 0.062, black, 1)
    decal(-0.064, 0.174, 0.026, 0xb24332, 2)
    decal(-0.064, 0.174, 0.008, cream, 3)
    decal(0.027, 0.468, 0.058, 0x317a83)
    decal(0.027, 0.468, 0.041, cream, 1)
    decal(0.012, 0.48, 0.036, 0x317a83, 2)
    place(
      new T.PlaneGeometry(0.127, 0.066).rotateY(Math.PI).rotateZ(0.28).translate(0.088, 0.244, 0),
      0xbd6636,
      -0.294,
    )
    // Printed lines on the ticket: one long heading then three short rows.
    for (let i = 0; i < 4; i++)
      place(
        new T.PlaneGeometry(i ? 0.054 : 0.099, 0.005)
          .rotateY(Math.PI)
          .translate(0, 0.019 - i * 0.012, 0)
          .rotateZ(0.28)
          .translate(0.088, 0.244, 0),
        cream,
        -0.295,
      )
  } else if (name === 'backpacker') {
    // Rucksack body, front pocket and lid.
    bag(0.422, 0.596, 0.29, 0.078, 0x515c38, 0, 1.233, -0.245)
    bag(0.367, 0.293, 0.103, 0.038, 0xad572e, 0, 1.128, -0.407)
    bag(0.42, 0.128, 0.337, 0.054, 0x9c4c26, 0, 1.471, -0.277)

    // Compression straps and a side water bottle with cap on each flank.
    for (const side of [-1, 1]) {
      model.box(side * 0.119, 1.234, -0.459, 0.036, 0.47, 0.015, leather)
      model.box(side * 0.119, 1.229, -0.474, 0.049, 0.066, 0.021, brass)
      model.drum(side * 0.228, 1.109, -0.276, 0.059, 0.263, 0x929f9f)
      model.drum(side * 0.228, 1.258, -0.276, 0.043, 0.043, black)
    }

    // Sleeping mat rolled across the top, with tie straps and layered end caps.
    const roll = (x: number, radius: number, length: number, color: number) =>
      model.part(
        new T.CylinderGeometry(radius, radius, length, 20).rotateZ(Math.PI / 2),
        color,
        x,
        1.599,
        -0.297,
      )
    roll(0, 0.087, 0.56, 0x568a97)
    for (const side of [-1, 1]) {
      roll(side * 0.16, 0.092, 0.039, leather)
      roll(side * 0.281, 0.061, 0.004, 0x34515e)
      roll(side * 0.284, 0.048, 0.005, 0x568a97)
      roll(side * 0.287, 0.024, 0.004, black)
    }
  } else if (name === 'photographer') {
    // Neck strap down to the camera lugs.
    for (const side of [-1, 1]) {
      model.rod(
        new V(0.112 * side, 1.533, 0.036),
        new V(0.096 * side, 1.414, 0.157),
        0.012,
        0x993622,
      )
      model.rod(
        new V(0.096 * side, 1.414, 0.157),
        new V(0.091 * side, 1.321, 0.189),
        0.012,
        0x993622,
      )
      model.rod(
        new V(0.091 * side, 1.321, 0.189),
        new V(0.071 * side, 1.179, 0.217),
        0.014,
        leather,
      )
    }

    // Camera body, top plate, prism hump and stacked lens rings.
    const cameraStart = model.parts.length
    bag(0.205, 0.128, 0.084, 0.014, black, 0, 1.171, 0.206)
    model.box(0, 1.222, 0.209, 0.209, 0.027, 0.089, 0xaaa698)
    model.box(0, 1.246, 0.209, 0.077, 0.03, 0.068, black)
    for (const [z, radius, color] of [
      [0.252, 0.064, brass],
      [0.291, 0.059, black],
      [0.312, 0.061, 0x394353],
      [0.332, 0.054, black],
      [0.34, 0.041, 0x315778],
    ])
      model.part(
        new T.CylinderGeometry(radius, radius, z === 0.291 ? 0.078 : 0.015, 20).rotateX(
          Math.PI / 2,
        ),
        color,
        0,
        1.165,
        z,
      )
    model.drum(0.071, 1.246, 0.206, 0.019, 0.032, 0x969ca4)
    // Shrink the camera to 79% about its centre so it sits neatly on the chest.
    for (const part of model.parts.slice(cameraStart))
      part.translate(0, -1.17, -0.18).scale(0.79, 0.79, 0.79).translate(0, 1.17, 0.18)

    // Round wire glasses follow the head.
    model.joint = HEAD_JOINT
    for (const side of [-1, 1]) {
      model.part(new T.TorusGeometry(0.034, 0.0035, 5, 22), brass, side * 0.039, 1.699, 0.144)
      model.rod(new V(side * 0.073, 1.699, 0.144), new V(side * 0.104, 1.708, -0.015), 0.003, brass)
    }
    model.box(0, 1.705, 0.144, 0.018, 0.005, 0.007, brass)
  } else if (name === 'headphones') {
    // Over-ear headphones: headband arc and layered ear cups.
    model.joint = HEAD_JOINT
    model.part(
      new T.TorusGeometry(0.124, 0.01, 6, 24, Math.PI).scale(1, 1.37, 1),
      black,
      -0.006,
      1.563,
      0.001,
    )
    for (const side of [-1, 1]) {
      for (const [x, radius, color] of [
        [0.113, 0.055, black],
        [0.127, 0.048, 0x953134],
        [0.136, 0.032, brass],
        [0.14, 0.027, black],
      ]) {
        model.part(
          new T.CylinderGeometry(radius, radius, 0.017, 20).rotateZ(Math.PI / 2),
          color,
          -0.006 + x * side,
          1.557,
          0,
        )
      }
    }
  }

  if (name === 'fedora' || name === 'cloche') millinery(model, name === 'fedora')
  else if (isStreetLook(name)) streetTailoring(model, name)

  const geometry = model.build()
  geometry.setAttribute('_rig', geometry.getAttribute('joint'))
  geometry.deleteAttribute('joint')
  return geometry
}

// Elliptical hat blocks fitted to the uncovered stroller. Heights are relative
// to the brow, measured on the rest mesh before head yaw and breathing.
function millinery(m: Model, fedora: boolean) {
  m.joint = HEAD_JOINT
  const felt = fedora ? 0x303143 : 0x753444,
    ribbon = fedora ? 0x974628 : 0xe2a85c
  function turn(profile: number[][], color: number) {
    const geometry = new T.LatheGeometry(
      profile.map(([r, y]) => new T.Vector2(r, y)),
      36,
    )
    m.part(geometry.scale(1, 1, 1.14), color, 0, 1.742, 0.014)
  }
  turn(
    fedora
      ? [
          [0.107, 0],
          [0.185, -0.007],
          [0.189, -0.004],
          [0.188, 0.002],
          [0.123, 0.013],
          [0.118, 0.088],
          [0.108, 0.118],
          [0.086, 0.126],
          [0.052, 0.107],
          [0, 0.105],
        ]
      : [
          [0.096, 0],
          [0.14, -0.024],
          [0.148, -0.016],
          [0.132, 0.014],
          [0.12, 0.04],
          [0.112, 0.083],
          [0.09, 0.113],
          [0.053, 0.132],
          [0, 0.138],
        ],
    felt,
  )
  turn(
    [
      [0.122, 0.017],
      [0.125, 0.021],
      [0.122, 0.052],
      [0.117, 0.054],
    ],
    ribbon,
  )
  turn(
    [
      [0.125, 0.021],
      [0.126, 0.024],
      [0.125, 0.026],
    ],
    cream,
  )
  if (fedora) {
    for (const s of [-1, 1]) {
      const rim = new T.TorusGeometry(0.032, 0.0026, 6, 28)
      m.part(rim, brass, s * 0.039, 1.699, 0.137)
      m.rod(new V(0.07 * s, 1.701, 0.137), new V(0.102 * s, 1.706, 0.004), 0.0025, brass)
    }
    m.rod(new V(-0.009, 1.705, 0.137), new V(0.009, 1.705, 0.137), 0.0028, brass)
  } else {
    for (let i = 0; i < 7; i++) {
      const a = (i * Math.PI * 2) / 7
      m.ball(
        -0.112,
        1.782 + 0.018 * Math.sin(a),
        0.072 + 0.019 * Math.cos(a),
        0.012,
        0.013,
        0.013,
        0xce765c,
      )
    }
    m.ball(-0.125, 1.782, 0.072, 0.012, 0.012, 0.012, cream)
  }
  m.joint = TORSO_JOINT
  const silk = fedora ? 0x326468 : 0x944354
  for (let i = 0; i < 3; i++) {
    const fold = new T.TorusGeometry(0.128, 0.022, 8, 36).rotateX(Math.PI / 2).scale(1.11, 1, 1)
    m.part(fold.rotateZ(0.09 * (i - 1)), i === 1 ? ribbon : silk, 0, 1.482 + i * 0.022, 0.006)
  }
  m.ball(0.073, 1.474, 0.127, 0.027, 0.023, 0.013, brass)
  m.ball(0.073, 1.474, 0.136, 0.018, 0.016, 0.009, 0x327e75)
}
