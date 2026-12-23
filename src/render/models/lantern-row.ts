// Lantern Row's six walk-in shops and the two residential stacks sharing their back wall.
import { worldgen } from '../../core/config.ts'
import { Matrix4, Vector3 } from 'three'
import { courtKit, terraceLevels, type Court } from '../../core/sky-courts.ts'
import { type Metalwork, type Point, sides } from '../metalwork.ts'
import { bronze, lacquer, opal } from './moonport-fixtures.ts'

const granite = -35
// The rear screen spans six counters with two lights per counter.
const lights = 12

/** Fill only the storeys between projecting slabs. The landing remains walkable. */
export function rowApartments(m: Metalwork, c: Court, at: Point, size: Point) {
  const [x, y, z] = at,
    [w, h, d] = size
  const low = y - h / 2,
    high = y + h / 2
  const levels = terraceLevels(c)
    .filter((t) => t.top > low && t.top - 1.04 < high)
    .sort((a, b) => a.top - b.top)
  const saved = m.pivot
  let bottom = low
  for (const { top } of [...levels, { top: high + 1.04 }]) {
    if (bottom >= high) break
    const head = top - 1.04
    const rise = head - bottom
    if (rise > 1) {
      const floors = Math.max(1, Math.round(rise / worldgen.facades.floor_height))
      const pitch = rise / floors
      m.pivot = [bottom, pitch]
      m.box([x, bottom + rise / 2, z], [w, rise, d], -59)
      for (const sign of sides) {
        // The inner market has its own awnings and shopfronts at this height.
        if (sign > 0 && bottom < c.market + courtKit.marketTerraceRise && head > c.market) continue
        const face = x + (sign * w) / 2
        for (let i = 0; i <= lights; i++) {
          const u = (i / lights - 0.5) * d
          const major = i % 2 === 0
          m.box(
            [face + sign * 0.063, bottom + rise / 2, u],
            [major ? 0.21 : 0.14, rise, major ? 0.31 : 0.14],
            major ? granite : lacquer,
          )
          if (major)
            m.box([face + sign * 0.176, bottom + rise / 2, u], [0.033, rise, 0.044], bronze)
        }
        for (let floor = 0; floor < floors; floor++) {
          const sill = bottom + pitch * (floor + 0.17)
          for (let bay = 0; bay < lights / 2; bay++) {
            const u = (((bay + 0.5) * 2) / lights - 0.5) * d
            m.box([face + sign * 0.135, sill, u], [0.32, 0.12, (2 * d) / lights - 0.35], granite)
            m.box(
              [face + sign * 0.299, sill - 0.026, u],
              [0.023, 0.031, (2 * d) / lights - 0.41],
              bronze,
            )
          }
        }
        // Short returns between the rounded end posts.
        m.box([x, bottom + rise / 2, (sign * d) / 2], [0.24, rise, 0.33], lacquer)
        m.box([x, bottom + rise / 2, sign * (d / 2 + 0.17)], [0.047, rise, 0.029], bronze)
      }
    } else if (rise > 0.001) m.box([x, bottom + rise / 2, z], [w, rise, d], granite)
    // Continue the core through the terrace so a close underside never opens onto sky.
    const lip = Math.min(high, top) - Math.max(low, head)
    if (lip > 0.001) m.box([x, Math.min(high, top) - lip / 2, z], [w - 0.06, lip, d - 0.1], granite)
    bottom = top
  }
  m.pivot = saved
}

/** The counter side keeps its timber shelves. The public rear gets recessed pairs of windows. */
export function shopReturn(m: Metalwork, at: Point, size: Point) {
  const [x, y, z] = at,
    [w, h, d] = size
  if (w > d) {
    m.box(at, size, lacquer)
    for (const s of sides) {
      const u = x + s * (w / 2 - 0.16)
      m.box([u, y, z], [0.32, h, d + 0.12], granite)
      m.box([u, y, z + Math.sign(z) * (d / 2 + 0.064)], [0.056, h, 0.028], bronze)
    }
    for (const dy of [-1.52, 1.52]) m.box([x, y + dy, z], [w - 0.32, 0.084, d + 0.074], bronze)
    return
  }
  const face = x - w / 2,
    bottom = y - h / 2
  const saved = m.pivot
  m.pivot = [bottom, d / lights]
  m.box(at, size, -60)
  m.pivot = saved
  for (const [dy, height, depth, paint] of [
    [0.24, 0.48, 0.21, granite],
    [0.53, 0.1, 0.33, lacquer],
    [0.59, 0.036, 0.34, bronze],
    [2.86, 0.13, 0.18, lacquer],
    [3.16, 0.5, 0.085, granite],
  ]) {
    m.box([face - depth / 2 + 0.01, bottom + dy, 0], [depth, height, d], paint)
  }
  for (let i = 0; i <= lights; i++) {
    const u = d * (i / lights - 0.5)
    const pier = i % 2 === 0
    m.box(
      [face - 0.103, y, u],
      [pier ? 0.32 : 0.22, h, pier ? 0.43 : 0.19],
      pier ? granite : lacquer,
    )
    if (pier) {
      for (const side of sides)
        m.box([face - 0.272, y, u + side * 0.139], [0.037, h, 0.035], bronze)
      m.box([face - 0.306, y + 0.32, u], [0.18, 1.28, 0.19], lacquer)
      m.box([face - 0.405, y + 0.32, u], [0.046, 0.96, 0.092], opal)
      for (const side of sides)
        m.box([face - 0.311, y + 0.32 + side * 0.52, u], [0.24, 0.062, 0.24], bronze)
    }
    if (i === lights) continue
    const mid = u + d / lights / 2
    m.box([face - 0.062, y, mid], [0.135, 2.24, 0.061], bronze)
    m.box([face - 0.067, bottom + 2.35, mid], [0.158, 0.059, d / lights - 0.18], lacquer)
  }
}

/** World transforms for cast lintels centred over each light on the long shop wall. */
export function rowLintels(c: Court) {
  const mounts: Matrix4[] = []
  for (const {
    role,
    box: { min, max },
  } of c.contacts) {
    if (role === 'teaHouse') {
      const halfBay = courtKit.teaBay / 2
      for (let u = min.z + halfBay / 2; u < max.z; u += halfBay)
        mounts.push(
          new Matrix4()
            .makeRotationY(-Math.PI / 2)
            .scale(new Vector3((halfBay - 0.46) / 2, 1, 1))
            .setPosition(min.x - 0.13, min.y + 4.04, u),
        )
    }
    if (role !== 'shops' || max.z - min.z < max.x - min.x) continue
    const width = (max.z - min.z) / lights
    for (let i = 0; i < lights; i++) {
      mounts.push(
        new Matrix4()
          .makeRotationY(-Math.PI / 2)
          .scale(new Vector3((width - 0.46) / 2, 1, 1))
          .setPosition(min.x - 0.087, min.y + 2.94, min.z + width * (i + 0.5)),
      )
    }
  }
  return mounts
}
