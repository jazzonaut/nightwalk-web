// The corner's fixed props, in metres east and south of the first brick of the ramen shop.

import { CanvasTexture, Color, SRGBColorSpace, TorusGeometry, Vector3 as V } from 'three'
import { van } from '../../core/last-stop.ts'
import { Model } from '../night-models.ts'

const iron = 0x343543,
  brass = 0xcb8951,
  timber = 0x894834,
  cream = 0xffdfae,
  teal = 0x389488
const bulb = new Color(1.7, 0.64, 0.19)

/** The cook's paper menu, rendered once. A grease stain and edits survive each service. */
export function menuTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = 384
  canvas.height = 512
  const pen = canvas.getContext('2d')!
  pen.fillStyle = '#edcd91'
  pen.fillRect(0, 0, 384, 512)
  pen.strokeStyle = '#ad3827'
  pen.lineWidth = 5
  pen.strokeRect(12, 12, 360, 488)
  pen.textAlign = 'center'
  pen.fillStyle = '#94291d'
  pen.font = 'bold 54px Georgia'
  pen.fillText('LAST STOP', 192, 81, 335)
  pen.font = 'italic 29px Georgia'
  pen.fillText('night kitchen', 192, 121)
  pen.font = 'bold 35px "Segoe Print", cursive'
  for (const [i, dish] of [
    'Shoyu     650',
    'Miso      750',
    'Egg       +80',
    'Tea    on us',
  ].entries()) {
    pen.save()
    pen.translate(190, 189 + i * 64)
    pen.rotate(0.035 * Math.cos(i * 3))
    pen.fillStyle = '#3c261c'
    pen.fillText(dish, 0, 0, 311)
    pen.restore()
  }
  pen.beginPath()
  pen.moveTo(40, 261)
  pen.lineTo(342, 240)
  pen.stroke()
  pen.fillStyle = '#a43726'
  pen.fillText('sold out!', 195, 462)
  pen.strokeStyle = '#9c521e44'
  pen.beginPath()
  pen.arc(39, 390, 59, 0, 5)
  pen.stroke()
  const map = new CanvasTexture(canvas)
  map.colorSpace = SRGBColorSpace
  return map
}

/** Stool centres, seat heights in metres and paint. The first is left empty. */
export const stools = [
  { x: 1.24, z: -2.98, h: 0.68, color: 0x378b7e },
  { x: 2.43, z: -2.89, h: 0.74, color: 0xac3628 },
  { x: 3.64, z: -2.89, h: 0.72, color: 0xb27540 },
]

function kitchen(m: Model) {
  m.joint = 9
  for (const { x, z, h, color } of stools) {
    for (const a of [-1, 1])
      for (const b of [-1, 1]) {
        m.rod(
          new V(x + a * 0.2, 0, z + b * 0.2),
          new V(x + a * 0.123, h, z + b * 0.123),
          0.026,
          color,
        )
        if (b > 0)
          m.rod(
            new V(x + a * 0.16, 0.23, z + b * 0.16),
            new V(x + a * 0.16, 0.23, z - b * 0.16),
            0.016,
            brass,
          )
      }
    m.drum(x, h - 0.04, z, 0.246, 0.08, color)
    m.drum(x, h + 0.002, z, 0.216, 0.012, color === 0xac3628 ? timber : color)
  }
  // Paper clipped to the post, a battered cedar surround, and a taped-up split.
  m.box(4.44, 1.58, -2.27, 0.68, 0.89, 0.053, timber)
  m.joint = 16
  m.box(4.44, 1.58, -2.303, 0.61, 0.8, 0.013, cream)
  m.joint = 9
  for (const x of [4.23, 4.62]) m.box(x, 1.97, -2.319, 0.093, 0.122, 0.01, 0xd1ae75)
  for (let i = 0; i < 4; i++) m.box(0.69, 1.15 + i * 0.035, -2.14, 0.135, 0.022, 0.14, brass)
  // Stained cedar facing below the old lightbox.
  for (let i = 0; i < 21; i++)
    m.box(0.91 + i * 0.169, 0.239, -2.228, 0.161, 0.44, 0.045, i % 3 === 0 ? 0x673e32 : timber)
  m.box(2.6, 0.165, -2.27, 3.54, 0.046, 0.09, iron)
  m.joint = 0
}

function plant(m: Model, x: number, y: number, z: number, size: number) {
  m.drum(x, y + 0.16 * size, z, 0.142 * size, 0.32 * size, timber, 0.201 * size)
  m.drum(x, y + 0.31 * size, z, 0.217 * size, 0.055 * size, brass)
  m.drum(x, y + 0.34 * size, z, 0.176 * size, 0.014 * size, iron)
  for (let i = 0; i < 11; i++) {
    const a = i * 2.4,
      r = size * (0.1 + 0.018 * i)
    const end = new V(x + r * Math.sin(a), y + size * (0.84 - i * 0.036), z + r * Math.cos(a))
    m.rod(new V(x, y + 0.3 * size, z), end, 0.011 * size, 0x5d8343)
    m.ball(
      end.x,
      end.y,
      end.z,
      0.065 * size,
      0.173 * size,
      0.044 * size,
      i % 3 ? 0x61985a : 0x9ab958,
    )
      .translate(-end.x, -end.y, -end.z)
      .rotateZ(0.27 + i * 0.107)
      .rotateY(a)
      .translate(end.x, end.y, end.z)
  }
}

function bicycle(m: Model) {
  // A step-through bicycle chained to a low guard rail outside the vinyl shop.
  const z = 5.54
  for (const s of [-1, 1]) m.drum(-0.48, 0.46, z + s * 0.96, 0.037, 0.92, iron)
  for (const h of [0.31, 0.9])
    m.rod(new V(-0.48, h, z - 0.96), new V(-0.48, h, z + 0.96), 0.032, brass)
  const p = (u: number, y: number) => new V(-0.8, y, z + u)
  for (const c of [-0.61, 0.61]) {
    m.part(
      new TorusGeometry(0.336, 0.029, 6, 36).rotateY(Math.PI / 2),
      0x171729,
      -0.8,
      0.366,
      z + c,
    )
    m.part(
      new TorusGeometry(0.304, 0.012, 4, 36).rotateY(Math.PI / 2),
      0xbab9ad,
      -0.8,
      0.366,
      z + c,
    )
    for (let i = 0; i < 12; i++)
      m.rod(
        p(c, 0.366),
        p(c + 0.305 * Math.cos((i * Math.PI) / 6), 0.366 + 0.305 * Math.sin((i * Math.PI) / 6)),
        0.004,
        0x92959d,
      )
  }
  const crank = p(-0.08, 0.334),
    saddle = p(-0.23, 0.94),
    fork = p(0.42, 1.07)
  for (const [a, b] of [
    [saddle, crank],
    [p(-0.61, 0.366), crank],
    [p(-0.61, 0.366), saddle],
    [fork, p(0.61, 0.366)],
    [p(0.47, 0.81), crank],
    [p(0.47, 0.81), p(-0.16, 0.63)],
  ])
    m.rod(a, b, 0.026, teal)
  m.ball(-0.8, 0.95, z - 0.23, 0.113, 0.044, 0.157, timber)
  m.rod(new V(-1.06, 1.08, z + 0.42), new V(-0.54, 1.08, z + 0.42), 0.023, brass)
  m.box(-0.8, 0.83, z + 0.71, 0.356, 0.24, 0.28, 0x986039)
  for (let i = 0; i < 4; i++) m.box(-0.8, 0.736 + 0.055 * i, z + 0.71, 0.37, 0.017, 0.298, brass)
  for (let i = 0; i < 18; i++) {
    const a = (i * Math.PI) / 9
    m.part(
      new TorusGeometry(0.03, 0.009, 4, 8).rotateY(((i % 2) * Math.PI) / 2),
      0xb8a998,
      -0.63 + 0.21 * Math.cos(a),
      0.8 + 0.158 * Math.sin(a),
      z + 0.41,
    )
  }
}

function upstairs(m: Model) {
  // An occupied window, curtains, balcony pots and a little transistor set.
  m.box(-0.13, 7.17, 5.63, 0.24, 2.4, 2.86, iron)
  m.box(-0.26, 7.17, 5.63, 0.035, 2.16, 2.65, new Color(1.06, 0.39, 0.122))
  for (let i = 0; i < 13; i++) m.box(-0.3, 8.18 - i * 0.081, 5.63, 0.12, 0.038, 2.66, timber)
  for (const z of [4.31, 5.45, 6.96]) m.box(-0.31, 7.17, z, 0.077, 2.26, 0.072, iron)
  m.box(-0.39, 6.02, 5.63, 0.8, 0.106, 3.13, iron)
  plant(m, -0.53, 6.075, 4.74, 0.94)
  plant(m, -0.46, 6.075, 5.24, 0.59)
  m.box(-0.48, 6.26, 6.14, 0.23, 0.37, 0.61, timber)
  m.box(-0.603, 6.31, 6.14, 0.023, 0.052, 0.52, bulb)
  m.rod(new V(-0.48, 6.41, 6.27), new V(-0.48, 7.14, 6.65), 0.012, iron)
}

function drain(m: Model) {
  const x = -0.31,
    z = 8.99
  m.drum(x, 4.41, z, 0.089, 7.92, 0x75645b)
  for (const y of [0.51, 2.98, 5.22, 7.99]) m.drum(x, y, z, 0.107, 0.076, brass)
  m.rod(new V(x, 0.55, z), new V(-0.57, 0.4, z), 0.086, 0x786558)
  m.drum(-0.59, 0.094, z, 0.14, 0.188, teal, 0.194)
  m.drum(-0.59, 0.192, z, 0.179, 0.01, 0x304360)
  m.joint = 17
  m.ball(-0.59, 0.406, z, 0.014, 0.032, 0.014, 0xb4dcff)
  m.joint = 0
}

/** Sleeping spot under the raised hatch in corner-local metres. */
export const catBed = new V(van.x - 0.57, 0, van.z - van.length / 2 - 0.36)

function delivery(m: Model) {
  const { x, z, width: w, length: d, height: h } = van
  const back = z - d / 2
  const paint = 0xa8b5a2
  m.box(x, 0.65, z, w, 0.65, d, teal)
  m.box(x, 1.397, z - 0.48, w, 0.844, d - 0.96, paint)
  m.box(x, 1.334, z + 1.211, w - 0.08, 0.722, 1.032, 0x243450)
  m.box(x, h - 0.066, z, w + 0.046, 0.132, d + 0.04, paint)
  m.box(x, 1.745, z + 1.23, w, 0.146, 0.96, paint)
  m.box(x, 1.15, back - 0.045, w - 0.2, 1.16, 0.093, 0x151a25)
  // Crates inside the open hatch, including the empty one the cat came in.
  for (const side of [-1, 1]) {
    const c = x + side * 0.315
    for (let row = 0; row < (side > 0 ? 2 : 1); row++) {
      const y = 0.61 + 0.34 * row
      m.box(c, y + 0.16, back - 0.12, 0.594, 0.302, 0.109, side > 0 ? timber : teal)
      for (let j = 0; j < 3; j++)
        m.box(c, y + 0.06 + j * 0.104, back - 0.18, 0.58, 0.072, 0.022, side > 0 ? brass : 0x5cafa1)
      m.box(c, y + 0.256, back - 0.195, 0.182, 0.047, 0.016, iron)
    }
  }
  for (const side of [-1, 1]) {
    const edge = x + (side * w) / 2
    m.box(edge, 1.32, z + 1.66, 0.08, 1.11, 0.087, paint)
    m.box(edge, 1.33, z + 0.566, 0.08, 1.11, 0.088, paint)
    m.box(edge, 1.01, z - 0.47, 0.04, 0.127, d - 1, teal)
    m.box(edge, 1.25, z + 0.27, 0.061, 0.071, 0.213, iron)
    for (const u of [-1.12, 1.12]) {
      m.part(
        new TorusGeometry(0.232, 0.081, 8, 22).rotateY(Math.PI / 2),
        0x151623,
        edge - side * 0.05,
        0.316,
        z + u,
      )
      m.part(new TorusGeometry(0.13, 0.05, 6, 16).rotateY(Math.PI / 2), iron, edge, 0.316, z + u)
      m.ball(edge, 0.316, z + u, 0.042, 0.113, 0.113, 0x858995)
    }
    for (const a of [-1.62, 0.45, 1.64]) m.box(edge, 1.22, z + a, 0.025, 1.15, 0.016, iron)
    m.box(edge, 1.77, z - 0.59, 0.037, 0.036, 2.1, teal)
    for (let i = 0; i < 4; i++) m.box(edge, 1.23, z - 1.38 + i * 0.09, 0.026, 0.186, 0.033, iron)
    m.box(x + side * 0.49, 0.783, z + d / 2, 0.32, 0.183, 0.043, cream)
    m.box(x + side * 0.68, 0.678, back - 0.035, 0.13, 0.276, 0.07, 0xac3121)
    m.rod(new V(edge, 1.24, back + 0.04), new V(edge, 1.85, back - 0.84), 0.02, iron)
  }
  m.box(x, 0.41, back - 0.058, w + 0.055, 0.16, 0.127, iron)
  m.box(x, 0.413, back - 0.131, 0.42, 0.14, 0.035, 0xe5ac4a)
  m.box(x, 1.875, back - 0.53, w + 0.05, 0.084, 1.04, teal)
  m.box(x, 1.812, back - 0.79, 0.65, 0.028, 0.065, bulb)
  // A sleeping ginger-and-white stray under the lifted tailgate, beside a saucer.
  const { x: cx, z: cz } = catBed
  m.joint = 9
  m.drum(cx - 0.13, 0.041, cz - 0.37, 0.12, 0.082, 0xbc9b75, 0.15)
  m.drum(cx - 0.13, 0.084, cz - 0.37, 0.136, 0.01, 0x845335)
  m.joint = 0
}

/** Single merged prop mesh. Joints 16 and 17 select paper and falling water. */
export function lastStopModel() {
  const m = new Model()
  kitchen(m)
  bicycle(m)
  upstairs(m)
  drain(m)
  delivery(m)
  plant(m, -0.39, 0, 1.14, 1.14)
  plant(m, -0.36, 0, 1.69, 0.67)
  plant(m, -0.81, 0, 0.66, 0.84)
  plant(m, -0.48, 0, 9.78, 1.17)
  plant(m, 5.02, 0, -0.63, 1.28)
  plant(m, 5.51, 0, -0.42, 0.78)
  return m.build()
}
