import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { Model } from './nightModels.ts'
import type { Regular } from '../core/wardrobe.ts'

const V = T.Vector3
const leather = 0x482e29,
  black = 0x151927,
  brass = 0xd09650,
  cream = 0xf0dcac
// Prop joints follow the torso and head respectively in the shared gait shader.
export function outfit(name: Regular) {
  const m = new Model()
  m.joint = 8
  function bag(
    w: number,
    h: number,
    d: number,
    r: number,
    c: number,
    x: number,
    y: number,
    z: number,
  ) {
    const g = new RoundedBoxGeometry(w, h, d, 1, r)
    g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i))
    m.part(g, c, x, y, z)
  }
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
      for (let i = 1; i < strap.length; i++) m.rod(strap[i - 1], strap[i], 0.021, leather)
      m.box(x, 1.302, 0.17, 0.052, 0.043, 0.018, brass)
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
    const place = (g: T.BufferGeometry, c: number, z: number) => {
      if (!g.index) g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i))
      m.part(g.rotateZ(-0.29), c, -0.116, 0.813, z)
    }
    for (const [depth, z, c] of [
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
        c,
        z,
      )
    }
    for (const [x, y] of [
      [-0.22, 0.16],
      [0.22, 0.16],
      [-0.17, 0.49],
      [0.17, 0.49],
      [0.081, 0.82],
    ])
      place(new T.BoxGeometry(0.026, 0.045, 0.068).translate(x, y, 0), brass, -0.246)
    // Record label, crescent and a faded ticket stuck to the lid.
    function decal(x: number, y: number, r: number, c: number, layer = 0) {
      place(
        new T.CircleGeometry(r, 24).rotateY(Math.PI).translate(x, y, 0),
        c,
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
    bag(0.422, 0.596, 0.29, 0.078, 0x515c38, 0, 1.233, -0.245)
    bag(0.367, 0.293, 0.103, 0.038, 0xad572e, 0, 1.128, -0.407)
    bag(0.42, 0.128, 0.337, 0.054, 0x9c4c26, 0, 1.471, -0.277)
    for (const s of [-1, 1]) {
      m.box(s * 0.119, 1.234, -0.459, 0.036, 0.47, 0.015, leather)
      m.box(s * 0.119, 1.229, -0.474, 0.049, 0.066, 0.021, brass)
      m.drum(s * 0.228, 1.109, -0.276, 0.059, 0.263, 0x929f9f)
      m.drum(s * 0.228, 1.258, -0.276, 0.043, 0.043, black)
    }
    const roll = (x: number, r: number, length: number, c: number) =>
      m.part(new T.CylinderGeometry(r, r, length, 20).rotateZ(Math.PI / 2), c, x, 1.599, -0.297)
    roll(0, 0.087, 0.56, 0x568a97)
    for (const side of [-1, 1]) {
      roll(side * 0.16, 0.092, 0.039, leather)
      roll(side * 0.281, 0.061, 0.004, 0x34515e)
      roll(side * 0.284, 0.048, 0.005, 0x568a97)
      roll(side * 0.287, 0.024, 0.004, black)
    }
  } else if (name === 'photographer') {
    for (const s of [-1, 1]) {
      m.rod(new V(0.112 * s, 1.533, 0.036), new V(0.096 * s, 1.414, 0.157), 0.012, 0x993622)
      m.rod(new V(0.096 * s, 1.414, 0.157), new V(0.091 * s, 1.321, 0.189), 0.012, 0x993622)
      m.rod(new V(0.091 * s, 1.321, 0.189), new V(0.071 * s, 1.179, 0.217), 0.014, leather)
    }
    const device = m.parts.length
    bag(0.205, 0.128, 0.084, 0.014, black, 0, 1.171, 0.206)
    m.box(0, 1.222, 0.209, 0.209, 0.027, 0.089, 0xaaa698)
    m.box(0, 1.246, 0.209, 0.077, 0.03, 0.068, black)
    for (const [z, r, c] of [
      [0.252, 0.064, brass],
      [0.291, 0.059, black],
      [0.312, 0.061, 0x394353],
      [0.332, 0.054, black],
      [0.34, 0.041, 0x315778],
    ])
      m.part(
        new T.CylinderGeometry(r, r, z === 0.291 ? 0.078 : 0.015, 20).rotateX(Math.PI / 2),
        c,
        0,
        1.165,
        z,
      )
    m.drum(0.071, 1.246, 0.206, 0.019, 0.032, 0x969ca4)
    for (const part of m.parts.slice(device))
      part.translate(0, -1.17, -0.18).scale(0.79, 0.79, 0.79).translate(0, 1.17, 0.18)
    m.joint = 9
    for (const s of [-1, 1]) {
      m.part(new T.TorusGeometry(0.034, 0.0035, 5, 22), brass, s * 0.039, 1.699, 0.144)
      m.rod(new V(s * 0.073, 1.699, 0.144), new V(s * 0.104, 1.708, -0.015), 0.003, brass)
    }
    m.box(0, 1.705, 0.144, 0.018, 0.005, 0.007, brass)
  } else {
    m.joint = 9
    m.part(
      new T.TorusGeometry(0.124, 0.01, 6, 24, Math.PI).scale(1, 1.37, 1),
      black,
      -0.006,
      1.563,
      0.001,
    )
    for (const side of [-1, 1]) {
      for (const [x, r, c] of [
        [0.113, 0.055, black],
        [0.127, 0.048, 0x953134],
        [0.136, 0.032, brass],
        [0.14, 0.027, black],
      ]) {
        m.part(
          new T.CylinderGeometry(r, r, 0.017, 20).rotateZ(Math.PI / 2),
          c,
          -0.006 + x * side,
          1.557,
          0,
        )
      }
    }
  }
  const mesh = m.finish()
  mesh.setAttribute('_rig', mesh.getAttribute('joint'))
  mesh.deleteAttribute('joint')
  return mesh
}
