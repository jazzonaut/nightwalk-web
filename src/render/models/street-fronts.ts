// Weathered shop castings, local +Z towards the street. Heights are relative
// to the underside of the shop cornice. Reuse each casting across parcels.
import * as T from 'three'
import { worldgen } from '../../core/config.ts'
import { sidewalkTop } from '../../core/crosswalks.ts'
import { eaveWidth } from '../facade-models.ts'
import { Model } from '../night-models.ts'
import type { ShopStyle } from '../street-style.ts'

type Finish = Exclude<ShopStyle, 'original'>
const V = T.Vector3
const { floor_height: floor, ground_floor_height: base, window_spacing: pitch } = worldgen.facades
const height = floor + base - sidewalkTop
const dark = 0x202431,
  iron = 0x525558,
  brass = 0xb08551,
  wood = 0x80472f,
  green = 0x315a54
const opal = new T.Color(1.48, 0.61, 0.19)
const milk = new T.Color(0.58, 0.93, 1.08)

// Coatings use the same material codes as the Night Owl frontage.
const metal = 5,
  glass = 6,
  tile = 7,
  timber = 8,
  diffuser = 9

/** End screens fit the 2.64 m timber wall inside the existing refuge footprint. */
export function boothScreen(style: 'iron' | 'tile' | 'timber') {
  const m = new Model()
  m.joint = style === 'tile' ? tile : timber
  m.box(0, 1.5, 0.017, 2.54, 2.81, 0.04, style === 'tile' ? green : 0x4c3029)
  if (style === 'iron') {
    m.joint = metal
    m.box(-0.2, 1.91, 0.05, 1.65, 1.27, 0.06, dark)
    for (let i = 0; i < 9; i++) m.box(-0.2, 1.37 + i * 0.135, 0.091, 1.55, 0.078, 0.088, iron)
    m.drum(0.92, 1.48, 0.069, 0.044, 2.85, iron)
    m.box(0.92, 1.16, 0.088, 0.42, 0.6, 0.115, green)
  } else {
    const tiled = style === 'tile'
    m.joint = diffuser
    m.box(0, 1.94, 0.046, 2.1, 1.39, 0.035, tiled ? milk : opal)
    m.joint = tiled ? metal : timber
    const divisions = tiled ? 3 : 8
    for (let i = 0; i <= divisions; i++)
      m.box(2.1 * (i / divisions - 0.5), 1.94, 0.084, 0.068, 1.44, 0.068, tiled ? dark : wood)
    for (const y of [1.23, tiled ? 2.2 : 1.61, 2.65])
      m.box(0, y, 0.092, 2.24, 0.075, 0.09, tiled ? iron : wood)
  }
  return m.build()
}

/** One shop roof section, eaveWidth metres wide by one metre deep before fitting. */
export function canopySection(style: Finish) {
  const m = new Model(),
    w = eaveWidth
  m.joint = style === 'timber' || style === 'bow' ? timber : tile
  m.box(0, -0.238, 0.48, w, 0.09, 0.96, style === 'iron' ? iron : wood)
  if (style === 'iron') {
    m.joint = tile
    m.box(0, -0.04, 0.968, w, 0.51, 0.144, 0x41494b)
    m.joint = metal
    for (const y of [-0.26, 0.19]) m.box(0, y, 1.042, w, 0.065, 0.09, iron)
    for (let i = 0; i < 5; i++) {
      const x = w * ((i + 0.5) / 5 - 0.5)
      m.box(x, -0.03, 1.044, 0.048, 0.42, 0.037, dark)
      for (const y of [-0.18, 0.12]) m.box(x, y, 1.069, 0.074, 0.056, 0.025, iron)
    }
    m.box(0, -0.33, 0.81, w * 0.72, 0.11, 0.14, dark)
    m.joint = diffuser
    m.box(0, -0.384, 0.81, w * 0.68, 0.063, 0.086, milk)
  } else if (style === 'timber') {
    m.joint = timber
    m.box(0, -0.055, 0.95, w, 0.39, 0.18, 0x64342b)
    for (let i = 0; i < 9; i++) {
      const x = w * ((i + 0.5) / 9 - 0.5)
      m.box(x, -0.305, 0.64, 0.088, 0.09, 0.88, wood)
      m.box(x, -0.081, 1.053, 0.055, 0.38, 0.04, 0xa15c36)
    }
    m.joint = metal
    m.box(0, 0.164, 1, w, 0.072, 0.19, brass)
    m.joint = diffuser
    m.box(0, -0.289, 0.56, w * 0.92, 0.038, 0.045, opal)
  } else if (style === 'tile') {
    m.joint = tile
    m.box(0, -0.05, 0.97, w, 0.53, 0.19, green)
    for (let i = 0; i < 6; i++)
      m.box(w * ((i + 0.5) / 6 - 0.5), -0.106, 1.076, 0.48, 0.21, 0.048, 0x61746a)
    m.joint = metal
    for (const y of [-0.28, 0.19]) m.box(0, y, 1.059, w, 0.045, 0.086, brass)
    m.joint = diffuser
    m.box(0, -0.325, 0.98, w, 0.036, 0.064, new T.Color(0.27, 0.75, 0.56))
  } else {
    m.joint = tile
    m.box(0, -0.016, 0.9, w, 0.5, 0.28, 0x1c3539)
    m.joint = metal
    for (let i = 0; i < 3; i++) m.box(0, 0.178 - i * 0.15, 1.046, w, 0.04, 0.065, brass)
    m.joint = diffuser
    m.box(0, -0.256, 1.036, w, 0.044, 0.058, opal)
  }
  return m.build()
}

/** One divider in the existing bracket footprint. Keep the tenant opening clear. */
export function shopPier(style: Finish) {
  const m = new Model()
  const middle = -height / 2
  m.joint = style === 'timber' ? timber : tile
  if (style === 'bow' || style === 'tile') {
    m.drum(0, middle, 0.103, 0.219, height, style === 'bow' ? dark : green, 0.196, 12)
    m.joint = metal
    for (const side of [-1, 1]) {
      const x = side * 0.128
      m.drum(x, middle, 0.264, 0.023, height - 0.12, brass)
      const sweep = new T.QuadraticBezierCurve3(
        new V(x, -1.23, 0.264),
        new V(x, -0.38, 0.264),
        new V(x, -0.29, 1.06),
      )
      m.part(new T.TubeGeometry(sweep, 8, 0.045, 5), brass, 0, 0, 0)
    }
  } else {
    m.box(0, middle, 0.12, 0.33, height, 0.33, style === 'iron' ? iron : wood)
    m.joint = metal
    m.rod(new V(0, -1.12, 0.22), new V(0, -0.29, 1.11), 0.063, style === 'iron' ? iron : brass)
    for (const side of [-1, 1]) m.box(side * 0.143, middle, 0.3, 0.043, height, 0.043, dark)
  }
  m.joint = metal
  for (const y of [-height + 0.18, -height + 0.4, -1.04])
    m.box(0, y, 0.131, 0.41, 0.069, 0.42, iron)
  if (style === 'iron') {
    m.drum(0.185, middle, 0.277, 0.057, height, iron)
    m.box(0, -1.55, 0.37, 0.31, 0.89, 0.23, dark)
    m.joint = diffuser
    m.box(0, -1.55, 0.487, 0.18, 0.72, 0.036, milk)
    m.joint = metal
    for (let i = -1; i <= 1; i++) m.box(0, -1.55 + i * 0.23, 0.524, 0.27, 0.024, 0.044, iron)
  } else {
    const width = style === 'bow' ? 0.112 : 0.158
    const h = style === 'bow' ? 1.1 : 0.61
    m.joint = glass
    m.drum(0, -1.59, 0.41, width, h, style === 'tile' ? milk : opal, width, 12)
    m.joint = metal
    for (const end of [-1, 1]) m.drum(0, -1.59 + (end * h) / 2, 0.41, width + 0.042, 0.078, brass)
    for (let j = 0; j < 6; j++) {
      const a = (j * Math.PI) / 3
      m.drum(width * Math.cos(a), -1.59, 0.41 + width * Math.sin(a), 0.014, h, iron)
    }
  }
  return m.build()
}

/** Lightweight folded sills for ordinary buildings, one window pitch in metres. */
export function streetSill(style: 'tile' | 'iron' | 'timber') {
  const m = new Model()
  m.joint = style === 'timber' ? timber : tile
  m.box(
    0,
    0,
    0.2,
    pitch - 0.025,
    0.47,
    0.45,
    style === 'timber' ? wood : style === 'iron' ? iron : green,
  )
  m.joint = metal
  m.box(0, 0.23, 0.26, pitch, 0.058, 0.61, style === 'iron' ? dark : brass)
  if (style === 'iron') {
    for (let j = -1; j <= 1; j++) m.box(0, j * 0.108, 0.467, pitch * 0.78, 0.051, 0.096, dark)
  } else if (style === 'timber') {
    for (const sign of [-1, 1]) m.box(sign * pitch * 0.36, -0.09, 0.28, 0.131, 0.46, 0.54, 0x4a3733)
  } else {
    for (let i = -2; i <= 2; i++) m.box(i * pitch * 0.18, 0, 0.44, 0.037, 0.39, 0.037, brass)
    m.joint = diffuser
    m.box(0, -0.21, 0.438, pitch - 0.08, 0.035, 0.038, new T.Color(0.16, 0.47, 0.36))
  }
  return m.build()
}
