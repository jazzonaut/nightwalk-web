// Projecting window bays and fluted piers on the Night Owl avenue.
// Models face +Z. The origin is at the bottom of the first window row.
import * as T from 'three'
import { worldgen } from '../../core/config.ts'
import { Model } from '../night-models.ts'

const { floor_height: h, window_spacing: pitch } = worldgen.facades
const bronze = 0x625448,
  gold = 0x976e4d,
  green = 0x344442,
  slate = 0x222836
const amber = new T.Color(0.47, 0.218, 0.074)
const half = 1.5 * pitch
const V = T.Vector3
// A common outward stretch keeps the capitals seated against the balcony edges.
const projection = 1.42

// A folded sill with a round return at each end. Each ring follows the
// casting from the left wall anchor, across the front, back to the wall.
function sill(m: Model, y: number, offset: number, height: number, paint: number | T.Color) {
  const radius = 0.69 + offset
  const points: number[] = [],
    indices: number[] = []
  // The diffuser is a recessed strip, not a luminous underside.
  const inner = m.joint === 9 ? -0.055 : 0.02 - radius
  const profile = [
    [0, -0.5],
    [0.048, -0.34],
    [0.048, 0.33],
    [0, 0.5],
    [inner, 0.5],
    [inner, -0.5],
    [0, -0.5],
  ]
  const steps = 10
  for (const sign of [-1, 1]) {
    for (let i = 0; i <= steps; i++) {
      const a = ((sign === 1 ? i : steps - i) * Math.PI) / (2 * steps)
      for (const [j, [out, up]] of profile.entries()) {
        const r = radius + out
        const next = points.length / 3,
          prev = next - profile.length
        points.push(sign * (half - 0.77 + r * Math.sin(a)), y + up * height, 0.07 + r * Math.cos(a))
        if (j && prev >= 0) indices.push(prev - 1, next - 1, next, prev - 1, next, prev)
      }
    }
  }
  const mesh = new T.BufferGeometry()
  mesh.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  mesh.setIndex(indices)
  mesh.computeVertexNormals()
  m.part(mesh, paint, 0, 0, 0)
}

/** Bowed spandrel and narrow metal glazing bars. X scales to the wall's window grid. */
export function avenueBay(cap = false) {
  const m = new Model()
  m.joint = 7
  sill(m, 0, 0, 0.79, green)
  m.joint = 5
  for (const sign of [-1, 1]) {
    sill(m, sign * 0.34, 0.046, 0.078, gold)
    sill(m, sign * 0.21, 0.014, 0.028, bronze)
  }
  m.joint = 9
  sill(m, -0.404, -0.09, 0.043, amber)
  m.joint = 5
  for (const side of [-1, 1]) {
    if (!cap)
      for (let i = 0; i < 3; i++) {
        const a = 0.43 + i * 0.28
        m.drum(
          side * (half - 0.77 + 0.68 * Math.sin(a)),
          h * 0.5,
          0.07 + 0.68 * Math.cos(a),
          0.038,
          h - 0.7,
          bronze,
        )
      }
    // Vent grille at one end. The opposite end is plain glazed tile.
    if (side === 1 && !cap) {
      m.joint = 7
      m.box(1.34, 0, 0.812, 0.84, 0.34, 0.037, 0x151d20)
      m.joint = 5
      for (let j = -2; j <= 2; j++) m.box(1.34, j * 0.063, 0.847, 0.8, 0.024, 0.067, bronze)
    }
  }
  m.joint = 7
  m.box(0, 0, 0.18, half * 2, 0.77, 0.42, slate)
  // Bring the returns beyond the existing full-height vertical blade fins.
  return m.build().scale(1, 1, projection)
}

/** Three storeys of black faience with a recessed opal light and swept brass capital. */
export function avenuePier() {
  const m = new Model()
  const top = h * 3
  m.joint = 7
  m.drum(0, top * 0.5, 0.25, 0.435, top, green, 0.405, 22)
  m.box(0, top * 0.5, 0.2, 0.87, top, 0.45, slate)
  m.joint = 5
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const x = (0.135 + i * 0.112) * side,
        z = 0.714 - i * 0.064
      const rise = top - (1.26 + i * 0.27)
      m.drum(x, rise * 0.5, z, 0.042, rise, bronze)
      const span = (0.93 + i * 0.16) * side
      const curve = new T.QuadraticBezierCurve3(
        new V(x, rise, z),
        new V(x, top - 0.12 - i * 0.105, z),
        new V(x + span, top - 0.12 - i * 0.105, 0.89),
      )
      m.part(new T.TubeGeometry(curve, 12, 0.043, 7), gold, 0, 0, 0)
    }
  }
  for (const y of [0.14, 0.39, top - 0.16]) {
    m.drum(0, y, 0.25, 0.525, 0.14, bronze, 0.525, 24)
    m.drum(0, y + 0.045, 0.25, 0.543, 0.039, gold, 0.543, 24)
  }
  m.joint = 9
  m.drum(0, h * 0.59, 0.697, 0.103, h * 0.89, amber, 0.09, 14)
  m.joint = 5
  for (const y of [0.39, 0.69, h * 1.03]) m.box(0, y, 0.76, 0.27, 0.059, 0.12, bronze)
  return m.build().scale(1, 1, projection)
}
