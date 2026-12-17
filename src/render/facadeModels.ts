import * as T from 'three'
import { core, worldgen, scenery } from '../core/config.ts'
import { Rng } from '../core/seed.ts'
import { Model } from './nightModels.ts'

const f = worldgen.facades
export function profileSizes(cfg = f) {
  const sizes = [
    [cfg.window_width, cfg.window_height],
    ...cfg.window_size_fractions.map(([w, h]) => [w * cfg.window_spacing, h * cfg.floor_height]),
  ]
  if (
    !Number.isFinite(cfg.window_spacing) ||
    !Number.isFinite(cfg.floor_height) ||
    sizes.length !== 4 ||
    sizes.some(([w, h]) => !(w > 0.2 && w < cfg.window_spacing && h > 0.2 && h < cfg.floor_height))
  )
    throw new RangeError('Four window profiles must fit their facade cells')
  return sizes
}
export const windowSizes = profileSizes()
export const frameRange = () =>
  Math.min(
    scenery.facades.frame_range_m,
    scenery.visibility.trim_end,
    scenery.visibility.facade_end,
  )

const V = T.Vector3
const metal = 0x485366,
  recess = 0x171e2b,
  copper = 0xa56a40,
  stone = 0x83828c

// Sweep a folded metal section around a window. Each ring travels counterclockwise
// from the right jamb. The profile starts at the glass and ends at the wall.
function surround(w: number, h: number, round: number, lip: number) {
  const vertices: number[] = [],
    indices: number[] = []
  const section = [
    [0, 0.004],
    [0, 0.084],
    [lip * 0.32, 0.118],
    [lip * 0.78, 0.118],
    [lip, 0.087],
    [lip, -0.012],
  ]
  const stride = 12
  for (const [row, [out, z]] of section.entries()) {
    for (let corner = 0; corner < 4; corner++) {
      const x = (corner === 0 || corner === 3 ? 1 : -1) * (w / 2 - round)
      const y = (corner < 2 ? 1 : -1) * (h / 2 - round)
      for (let j = 0; j < 3; j++) {
        const angle = ((2 * corner + j) * Math.PI) / 4
        vertices.push(x + (round + out) * Math.cos(angle), y + (round + out) * Math.sin(angle), z)
        if (!row) continue
        const i = corner * 3 + j,
          a = (row - 1) * stride + i,
          b = (row - 1) * stride + ((i + 1) % stride)
        indices.push(a, a + stride, b, b, a + stride, b + stride)
      }
    }
  }
  const mesh = new T.BufferGeometry()
  mesh.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  mesh.setIndex(indices)
  mesh.computeVertexNormals()
  return mesh
}

// The wall's existing mullion and upper transom stay visible through the fade.
export function frameModel(style: number) {
  const [w, h] = windowSizes[style]
  const m = new Model(),
    lip = Math.min(0.106, (f.window_spacing - w) * 0.44)
  const radius = Math.min(style === 0 ? 0.14 : 0.055, w * 0.17, h * 0.17)
  m.part(surround(w, h, radius, lip), style === 0 ? stone : metal, 0, 0, 0)
  m.box(0, 0, 0.039, 0.049, h, 0.061, recess)
  m.box(0, h * 0.25, 0.044, w, 0.039, 0.072, metal)
  // Sloping weather cap and a rolled drip edge above a projecting sill.
  const span = Math.min(f.window_spacing - 0.032, w + lip * 2 + 0.09)
  const depth = style === 1 ? 0.43 : 0.29
  m.part(new T.BoxGeometry(span, 0.068, depth).rotateX(0.14), metal, 0, h / 2 + 0.089, depth * 0.48)
  m.part(
    new T.CylinderGeometry(0.033, 0.033, span, 8).rotateZ(Math.PI / 2),
    style === 1 ? copper : stone,
    0,
    h / 2 + 0.064,
    depth - 0.008,
  )
  m.box(0, -h / 2 - 0.071, 0.126, span, 0.113, 0.27, style === 2 ? copper : stone)
  m.box(0, -h / 2 - 0.139, 0.067, span * 0.9, 0.056, 0.149, recess)
  return m.finish()
}

export function shopBracket() {
  const m = new Model()
  // A curved knee runs from the pilaster to the canopy's outer lip.
  const path = new T.QuadraticBezierCurve3(
    new V(0, -0.95, 0.27),
    new V(0, -0.18, 0.29),
    new V(0, -0.13, 0.96),
  )
  m.part(new T.TubeGeometry(path, 10, 0.059, 8), copper, 0, 0, 0)
  m.part(new T.TorusGeometry(0.163, 0.022, 6, 18).rotateY(Math.PI / 2), metal, 0, -0.325, 0.475)
  m.drum(0, -1.95, 0.25, 0.101, 3.42, metal, 0.071, 12)
  for (const y of [-3.58, -2.01, -1.18, -0.89, -0.32])
    m.drum(0, y, 0.25, 0.127, 0.075, copper, 0.119, 16)
  // Opal sleeve with a pair of protective brass ribs.
  m.joint = 1
  m.drum(0, -1.59, 0.296, 0.11, 0.73, stone, 0.11, 16)
  m.joint = 0
  for (const sign of [-1, 1]) m.drum(sign * 0.078, -1.59, 0.38, 0.012, 0.77, copper)
  for (const y of [-1.98, -1.2]) m.drum(0, y, 0.29, 0.151, 0.088, recess, 0.133, 16)
  return m.finish()
}

export function cornerModel() {
  const m = new Model(),
    height = f.floor_height
  // The post is inset into the corner. Leave the collars proud of the wall.
  m.drum(0, 0, 0, 0.215, height, metal, 0.215, 16)
  for (const s of [-1, 1]) {
    m.drum(0, s * (height / 2 - 0.21), 0, 0.253, 0.092, recess, 0.253, 16)
    m.drum(0, s * (height / 2 - 0.29), 0, 0.227, 0.046, copper, 0.227, 16)
  }
  m.drum(0, 0, 0.195, 0.049, height - 0.49, copper, 0.049, 10)
  return m.finish()
}

// Elliptical radii and horizontal offsets are in the same UV space as the
// animated condenser faces. Scale the guard to the housing when placing it.
export const fanProfiles = [
  { offset: 0.225, axes: [2.54, 2.04] },
  { offset: 0.103, axes: [2.9, 1.94] },
]
export const hoopRadius = 0.462

export function fanGuard() {
  const m = new Model()
  // Unit radius in the plane of the fan. The collar and spokes stand
  // clear of the spinning rotor and the horizontal grille.
  m.part(new T.CylinderGeometry(1, 1, 0.38, 28, 1, true).rotateX(Math.PI / 2), recess, 0, 0, -0.19)
  m.part(new T.TorusGeometry(1, 0.06, 6, 28), metal, 0, 0, 0)
  m.part(new T.TorusGeometry(0.71, 0.024, 5, 24), copper, 0, 0, 0.07)
  for (let i = 0; i < 4; i++) {
    const angle = (i * Math.PI) / 4
    m.part(new T.CylinderGeometry(0.021, 0.021, 2, 5).rotateZ(angle), metal, 0, 0, 0.046)
  }
  m.part(new T.CylinderGeometry(0.156, 0.189, 0.14, 16).rotateX(Math.PI / 2), copper, 0, 0, 0.084)
  return m.finish()
}
// A trough with a rolled rim, trailing stems and folded leaves. Bake the
// foliage once, with its own seed so it cannot affect city generation.
export const leafWind = [0.009, 0.005]
export function windowBox(variant = 0) {
  const m = new Model(),
    rng = new Rng(0x3fc62 + variant * 1163)
  m.box(0, 0.077, 0.235, 0.89, 0.18, 0.24, 0x764433)
  m.box(0, 0.173, 0.235, 0.93, 0.04, 0.27, copper)
  for (const x of [-0.34, 0.34]) {
    m.box(x, 0.028, 0.358, 0.047, 0.29, 0.047, metal)
    m.box(x, -0.097, 0.2, 0.047, 0.05, 0.33, metal)
  }
  const positions: number[] = [],
    indices: number[] = [],
    colors: number[] = []
  function leaf(
    x: number,
    y: number,
    z: number,
    dx: number,
    dy: number,
    dz: number,
    width: number,
  ) {
    const i = positions.length / 3,
      angle = rng.range(-0.85, 0.85)
    const c = width * Math.cos(angle),
      s = width * Math.sin(angle)
    const cx = x + dx * 0.5,
      cy = y + dy * 0.5,
      cz = z + dz * 0.5
    positions.push(
      x,
      y,
      z,
      cx - c,
      cy + 0.026,
      cz - s,
      cx,
      cy + 0.062,
      cz + 0.021,
      cx + c,
      cy + 0.026,
      cz + s,
      x + dx,
      y + dy,
      z + dz,
    )
    // Wound on both sides so the silhouettes hold from above and below.
    for (const [a, b, d] of [
      [0, 1, 2],
      [0, 2, 3],
      [2, 1, 4],
      [2, 4, 3],
    ])
      indices.push(i + a, i + b, i + d, i + d, i + b, i + a)
    const shade = rng.range(0.46, 1.1)
    for (const t of [0.38, 0.74, 1, 0.65, 0.82])
      colors.push(
        (variant ? 0.32 : 0.15) * t * shade,
        0.39 * t * shade,
        (variant ? 0.12 : 0.24) * t * shade,
      )
  }
  for (let i = 0; i < 42; i++)
    leaf(
      rng.range(-0.42, 0.42),
      0.193,
      rng.range(0.18, 0.31),
      rng.range(-0.12, 0.12),
      rng.range(0.025, 0.34),
      rng.range(-0.12, 0.2),
      rng.range(0.035, 0.083),
    )
  for (const x of variant ? [-0.21, -0.04] : [-0.29, 0.14, 0.32]) {
    const length = rng.range(0.29, 0.63)
    const stem = new T.QuadraticBezierCurve3(
      new V(x, 0.19, 0.29),
      new V(x + 0.045, 0.45, 0.53),
      new V(x - 0.09, 0.19 - length, 0.433),
    )
    m.part(new T.TubeGeometry(stem, 8, 0.009, 4), 0x516d44, 0, 0, 0)
    for (let j = 0; j < 8; j++) {
      const p = stem.getPoint(0.33 + 0.09 * j)
      leaf(p.x, p.y, p.z, j % 2 ? 0.084 : -0.088, -0.116, 0.046, 0.047)
    }
  }
  const leaves = new T.BufferGeometry()
  leaves.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  leaves.setAttribute(
    'normal',
    new T.Float32BufferAttribute(
      positions.map((_, i) => (i % 3 === 1 ? 0.8 : i % 3 === 2 ? 0.6 : 0)),
      3,
    ),
  )
  leaves.setIndex(indices)
  m.joint = 2
  m.part(leaves, 0xffffff, 0, 0, 0).setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  const model = m.finish()
  // Both sine waves can peak together. Include that displacement in the
  // streamed set and the per-pass visibility bounds.
  const reach =
    leafWind.reduce((a, b) => a + b) * Math.hypot(core.weather.wind_x, core.weather.wind_z)
  model.computeBoundingBox()
  model.boundingBox!.expandByScalar(reach)
  model.userData.windReach = reach
  return model
}

export function balconyBrace() {
  const m = new Model()
  const arc = new T.QuadraticBezierCurve3(
    new V(0, -0.36, 0.04),
    new V(0, -0.045, 0.38),
    new V(0, -0.044, 1.41),
  )
  m.part(new T.TubeGeometry(arc, 10, 0.053, 8), copper, 0, 0, 0)
  m.box(0, -0.178, 0.063, 0.154, 0.416, 0.13, metal)
  m.box(0, -0.029, 1.13, 0.159, 0.076, 0.68, metal)
  m.part(new T.TorusGeometry(0.094, 0.017, 6, 14).rotateY(Math.PI / 2), copper, 0, -0.11, 0.244)
  return m.finish()
}
