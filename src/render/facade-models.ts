// Merged meshes for facade detail: window surrounds, shop brackets and eaves, street notices,
// corner columns, fan guards, balcony brackets and planted window boxes. Each model is built
// once in local metres (z out of the wall) and instanced by facade-parts.ts.

import * as T from 'three'

import { core, worldgen, scenery } from '../core/config.ts'
import { Rng } from '../core/seed.ts'
import { Model } from './night-models.ts'

const V = T.Vector3
const facades = worldgen.facades

const metal = 0x485366,
  recess = 0x171e2b,
  copper = 0xa56a40,
  stone = 0x83828c

/**
 * Fan guard placement per fan kind. Elliptical radii and horizontal offsets are in the same
 * UV space as the animated condenser faces. Scale the guard to the housing when placing it.
 */
export const fanProfiles = [
  { offset: 0.225, axes: [2.54, 2.04] },
  { offset: 0.103, axes: [2.9, 1.94] },
]

/** Fan guard hoop radius in the condenser UV space of `fanProfiles`. */
export const hoopRadius = 0.462

/**
 * Amplitudes of the two sine waves that sway window-box leaves, in metres per unit of
 * `core.weather` wind (the shader multiplies them by the wind vector).
 */
export const leafWind = [0.009, 0.005]

/**
 * Length in metres of one shop eave section. Sections stretch only along the frontage.
 * The drip rail and the exposed rafter ends sit beyond the existing illuminated fascia.
 */
export const eaveWidth = 4

/**
 * The four window [width, height] profiles in metres: the base window size, then three
 * fractions of the column spacing and floor height. Throws a RangeError unless every opening
 * exceeds 0.2 m and fits inside its facade cell.
 */
export function profileSizes(settings = facades) {
  const sizes = [
    [settings.window_width, settings.window_height],
    ...settings.window_size_fractions.map(([w, h]) => [
      w * settings.window_spacing,
      h * settings.floor_height,
    ]),
  ]
  if (
    !Number.isFinite(settings.window_spacing) ||
    !Number.isFinite(settings.floor_height) ||
    sizes.length !== 4 ||
    sizes.some(
      ([w, h]) => !(w > 0.2 && w < settings.window_spacing && h > 0.2 && h < settings.floor_height),
    )
  )
    throw new RangeError('Four window profiles must fit their facade cells')
  return sizes
}

/** Window [width, height] in metres for each facade style (`block.seed & 3`). */
export const windowSizes = profileSizes()

/** Clearance in metres between a window frame and a sign, hood or fixture. */
export const FRAME_CLEARANCE = 0.15

/** Fade distance in metres for facade frames, capped by the trim and facade ranges. */
export const frameRange = () =>
  Math.min(
    scenery.facades.frame_range_m,
    scenery.visibility.trim_end,
    scenery.visibility.facade_end,
  )

/**
 * Sweep a folded metal section around a `w` x `h` window with corner radius `round` and
 * outward reach `lip`. Each ring travels counterclockwise from the right jamb. The profile
 * starts at the glass and ends at the wall.
 */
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
  // Four corners of three vertices each (0, 45 and 90 degrees round the corner arc).
  const ringSize = 12
  for (const [row, [out, z]] of section.entries()) {
    for (let corner = 0; corner < 4; corner++) {
      const x = (corner === 0 || corner === 3 ? 1 : -1) * (w / 2 - round)
      const y = (corner < 2 ? 1 : -1) * (h / 2 - round)
      for (let step = 0; step < 3; step++) {
        const angle = ((2 * corner + step) * Math.PI) / 4
        vertices.push(x + (round + out) * Math.cos(angle), y + (round + out) * Math.sin(angle), z)
        if (!row) continue
        const index = corner * 3 + step,
          current = (row - 1) * ringSize + index,
          next = (row - 1) * ringSize + ((index + 1) % ringSize)
        indices.push(current, current + ringSize, next, next, current + ringSize, next + ringSize)
      }
    }
  }
  const mesh = new T.BufferGeometry()
  mesh.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  mesh.setIndex(indices)
  mesh.computeVertexNormals()
  return mesh
}

/**
 * Window surround for facade style `style` (index into `windowSizes`), centred on the opening.
 * Also models a central mullion and an upper transom bar a quarter of the height above centre.
 */
export function frameModel(style: number) {
  const [w, h] = windowSizes[style]
  const model = new Model(),
    lip = Math.min(0.106, (facades.window_spacing - w) * 0.44)
  const radius = Math.min(style === 0 ? 0.14 : 0.055, w * 0.17, h * 0.17)
  model.part(surround(w, h, radius, lip), style === 0 ? stone : metal, 0, 0, 0)
  model.box(0, 0, 0.039, 0.049, h, 0.061, recess)
  model.box(0, h * 0.25, 0.044, w, 0.039, 0.072, metal)
  // Sloping weather cap and a rolled drip edge above a projecting sill.
  const span = Math.min(facades.window_spacing - 0.032, w + lip * 2 + 0.09)
  const depth = style === 1 ? 0.43 : 0.29
  model.part(
    new T.BoxGeometry(span, 0.068, depth).rotateX(0.14),
    metal,
    0,
    h / 2 + 0.089,
    depth * 0.48,
  )
  model.part(
    new T.CylinderGeometry(0.033, 0.033, span, 8).rotateZ(Math.PI / 2),
    style === 1 ? copper : stone,
    0,
    h / 2 + 0.064,
    depth - 0.008,
  )
  model.box(0, -h / 2 - 0.071, 0.126, span, 0.113, 0.27, style === 2 ? copper : stone)
  model.box(0, -h / 2 - 0.139, 0.067, span * 0.9, 0.056, 0.149, recess)
  return model.build()
}

/**
 * Ground-floor bracket with a downpipe and a lit lantern for district area `area` (0, 1 or 2).
 * The origin sits at the top of the shop storey on the wall face.
 */
export function shopBracket(area = 0) {
  const model = new Model()
  // A curved knee runs from the pilaster to the canopy's outer lip.
  const path = new T.QuadraticBezierCurve3(
    new V(0, -0.95, 0.27),
    new V(0, -0.18, 0.29),
    new V(0, -0.13, 0.96),
  )
  model.part(new T.TubeGeometry(path, 10, 0.059, 8), copper, 0, 0, 0)
  model.part(new T.TorusGeometry(0.163, 0.022, 6, 18).rotateY(Math.PI / 2), metal, 0, -0.325, 0.475)
  model.drum(0, -1.95, 0.25, 0.101, 3.42, metal, 0.071, 12)
  for (const y of [-3.58, -2.01, -1.18, -0.89, -0.32])
    model.drum(0, y, 0.25, 0.127, 0.075, copper, 0.119, 16)

  // The three wards reuse the downpipe and the canopy mounting points.
  const lamp = (paint: T.Color, shape: T.BufferGeometry, y: number, z: number) => {
    model.joint = 3
    model.part(shape, paint, 0, y, z)
    model.joint = 0
  }
  if (area === 0) {
    // Ribbed paper shade, lacquer end caps and a short silk tassel.
    model.rod(new V(0, -0.93, 0.26), new V(0, -0.93, 0.68), 0.034, copper)
    model.drum(0, -1.04, 0.63, 0.018, 0.24, recess)
    lamp(
      new T.Color(3.1, 0.61, 0.105),
      new T.SphereGeometry(1, 18, 12).scale(0.272, 0.405, 0.272),
      -1.59,
      0.63,
    )
    for (let i = -4; i <= 4; i++) {
      const ribRadius = 0.272 * Math.sqrt(1 - (i * 0.19) ** 2)
      model.part(
        new T.TorusGeometry(ribRadius, 0.009, 4, 18).rotateX(Math.PI / 2),
        0x682617,
        0,
        -1.59 + i * 0.077,
        0.63,
      )
    }
    for (const y of [-1.21, -1.97]) model.drum(0, y, 0.63, 0.145, 0.084, recess, 0.145, 16)
    model.drum(0, -2.13, 0.63, 0.054, 0.25, 0xb72a22, 0.012)
    model.ball(0, -2.046, 0.63, 0.042, 0.047, 0.042, copper)
  } else if (area === 1) {
    // Swept stainless fins over a double strip of blue-white opal.
    for (let i = 0; i < 3; i++) {
      const finDepth = 0.97 - i * 0.14
      model.part(
        new T.BoxGeometry(0.23, 0.068, finDepth).rotateX(-0.21),
        metal,
        0,
        -0.27 - i * 0.135,
        0.27 + finDepth / 2,
      )
    }
    model.box(0, -1.56, 0.395, 0.33, 1.56, 0.18, recess)
    model.joint = 3
    for (const side of [-1, 1])
      model.box(side * 0.083, -1.56, 0.495, 0.092, 1.35, 0.072, new T.Color(0.17, 1.43, 2.25))
    model.joint = 0
    for (const y of [-1.12, -2]) model.box(0, y, 0.536, 0.34, 0.034, 0.042, stone)
  } else {
    // Bellflower pendant with a folded copper hood and curved cage.
    model.rod(new V(0, -0.9, 0.29), new V(0, -0.9, 0.72), 0.032, copper)
    model.drum(0, -1.07, 0.69, 0.024, 0.34, metal)
    model.drum(0, -1.32, 0.69, 0.342, 0.234, 0x48827f, 0.081, 12)
    model.drum(0, -1.447, 0.69, 0.354, 0.035, copper, 0.35, 12)
    lamp(
      new T.Color(1.75, 1.08, 2.28),
      new T.SphereGeometry(1, 16, 10).scale(0.238, 0.313, 0.238),
      -1.591,
      0.69,
    )
    for (let i = 0; i < 6; i++) {
      const bearing = (i * Math.PI) / 3
      const point = (radius: number, y: number) =>
        new V(radius * Math.cos(bearing), y, 0.69 + radius * Math.sin(bearing))
      const path = new T.QuadraticBezierCurve3(
        point(0.24, -1.45),
        point(0.32, -1.77),
        point(0.04, -1.92),
      )
      model.part(new T.TubeGeometry(path, 6, 0.014, 5), copper, 0, 0, 0)
    }
    model.ball(0, -1.932, 0.69, 0.076, 0.084, 0.076, copper)
  }
  return model.build()
}

/** One storey of a cast corner column, centred on the building corner. */
export function cornerModel() {
  const model = new Model(),
    height = facades.floor_height
  // The post is inset into the corner. Leave the collars proud of the wall.
  model.drum(0, 0, 0, 0.215, height, metal, 0.215, 16)
  for (const end of [-1, 1]) {
    model.drum(0, end * (height / 2 - 0.21), 0, 0.253, 0.092, recess, 0.253, 16)
    model.drum(0, end * (height / 2 - 0.29), 0, 0.227, 0.046, copper, 0.227, 16)
  }
  model.drum(0, 0, 0.195, 0.049, height - 0.49, copper, 0.049, 10)
  return model.build()
}

/**
 * Hooped guard of unit radius in the plane of a wall fan. The collar and spokes stand clear
 * of the spinning rotor and the horizontal grille; instances scale x and y to the opening.
 */
export function fanGuard() {
  const model = new Model()
  model.part(
    new T.CylinderGeometry(1, 1, 0.38, 28, 1, true).rotateX(Math.PI / 2),
    recess,
    0,
    0,
    -0.19,
  )
  model.part(new T.TorusGeometry(1, 0.06, 6, 28), metal, 0, 0, 0)
  model.part(new T.TorusGeometry(0.71, 0.024, 5, 24), copper, 0, 0, 0.07)
  for (let i = 0; i < 4; i++) {
    const angle = (i * Math.PI) / 4
    model.part(new T.CylinderGeometry(0.021, 0.021, 2, 5).rotateZ(angle), metal, 0, 0, 0.046)
  }
  model.part(
    new T.CylinderGeometry(0.156, 0.189, 0.14, 16).rotateX(Math.PI / 2),
    copper,
    0,
    0,
    0.084,
  )
  return model.build()
}
/**
 * A trough with a rolled rim, trailing stems and folded leaves, hung below a sill.
 * `variant` 0 or 1 picks the planting. Bake the foliage once, with its own seed so it cannot
 * affect city generation. `userData.windReach` holds the peak sway in metres.
 */
export function windowBox(variant = 0) {
  const model = new Model(),
    rng = new Rng(0x3fc62 + variant * 1163)
  model.box(0, 0.077, 0.235, 0.89, 0.18, 0.24, 0x764433)
  model.box(0, 0.173, 0.235, 0.93, 0.04, 0.27, copper)
  for (const x of [-0.34, 0.34]) {
    model.box(x, 0.028, 0.358, 0.047, 0.29, 0.047, metal)
    model.box(x, -0.097, 0.2, 0.047, 0.05, 0.33, metal)
  }
  const positions: number[] = [],
    indices: number[] = [],
    colors: number[] = []
  /** A folded leaf from (x, y, z) to (x + dx, y + dy, z + dz); `width` is its half-width. */
  function leaf(
    x: number,
    y: number,
    z: number,
    dx: number,
    dy: number,
    dz: number,
    width: number,
  ) {
    const first = positions.length / 3,
      angle = rng.range(-0.85, 0.85)
    const spreadX = width * Math.cos(angle),
      spreadZ = width * Math.sin(angle)
    const midX = x + dx * 0.5,
      midY = y + dy * 0.5,
      midZ = z + dz * 0.5
    positions.push(
      x,
      y,
      z,
      midX - spreadX,
      midY + 0.026,
      midZ - spreadZ,
      midX,
      midY + 0.062,
      midZ + 0.021,
      midX + spreadX,
      midY + 0.026,
      midZ + spreadZ,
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
      indices.push(first + a, first + b, first + d, first + d, first + b, first + a)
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
    model.part(new T.TubeGeometry(stem, 8, 0.009, 4), 0x516d44, 0, 0, 0)
    for (let j = 0; j < 8; j++) {
      const point = stem.getPoint(0.33 + 0.09 * j)
      leaf(point.x, point.y, point.z, j % 2 ? 0.084 : -0.088, -0.116, 0.046, 0.047)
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
  model.joint = 2
  model
    .part(leaves, 0xffffff, 0, 0, 0)
    .setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  const geometry = model.build()
  // Both sine waves can peak together. Include that displacement in the
  // streamed set and the per-pass visibility bounds.
  const reach =
    leafWind.reduce((a, b) => a + b) * Math.hypot(core.weather.wind_x, core.weather.wind_z)
  geometry.computeBoundingBox()
  geometry.boundingBox!.expandByScalar(reach)
  geometry.userData.windReach = reach
  return geometry
}

/** Curved bracket under a balcony slab, projecting along +z from the wall. */
export function balconyBrace() {
  const model = new Model()
  const arc = new T.QuadraticBezierCurve3(
    new V(0, -0.36, 0.04),
    new V(0, -0.045, 0.38),
    new V(0, -0.044, 1.41),
  )
  model.part(new T.TubeGeometry(arc, 10, 0.053, 8), copper, 0, 0, 0)
  model.box(0, -0.178, 0.063, 0.154, 0.416, 0.13, metal)
  model.box(0, -0.029, 1.13, 0.159, 0.076, 0.68, metal)
  model.part(new T.TorusGeometry(0.094, 0.017, 6, 14).rotateY(Math.PI / 2), copper, 0, -0.11, 0.244)
  return model.build()
}

/**
 * A cast notice case bolted to a pilaster, with a district-specific item at its foot.
 * The colour channels of the printed face carry its UV and district `area`, leaving the
 * common trim mesh layout intact. The origin sits on the pavement at the wall face.
 */
export function streetNotices(area: number) {
  const model = new Model()
  model.box(0, 1.56, 0.395, 0.63, 0.92, 0.112, recess)
  for (const x of [-0.295, 0.295]) model.box(x, 1.56, 0.46, 0.036, 0.91, 0.047, copper)
  for (const y of [1.12, 2]) model.box(0, y, 0.46, 0.612, 0.034, 0.049, metal)
  model.box(0, 2.036, 0.48, 0.69, 0.058, 0.23, metal)
  model.joint = 1
  model.box(0, 2, 0.538, 0.5, 0.018, 0.026, stone)
  const paper = new T.PlaneGeometry(0.55, 0.84)
  const uv = paper.attributes.uv
  model.joint = 4
  model.part(paper, stone, 0, 1.56, 0.457)
  for (let i = 0; i < uv.count; i++) paper.attributes.color.setXYZ(i, uv.getX(i), uv.getY(i), area)
  model.joint = 0
  if (area === 0) {
    // Returnable bottles in an open slatted delivery crate.
    model.box(0, 0.064, 0.416, 0.61, 0.1, 0.37, 0x572820)
    for (const x of [-0.28, 0.28]) model.box(x, 0.207, 0.416, 0.05, 0.31, 0.38, 0xb84e2c)
    for (const y of [0.152, 0.256, 0.355]) model.box(0, y, 0.609, 0.62, 0.064, 0.037, 0xb84e2c)
    for (let i = -2; i <= 2; i++) {
      const x = i * 0.106
      model.drum(x, 0.276, 0.48, 0.048, 0.32, 0x1e5043)
      model.drum(x, 0.461, 0.48, 0.047, 0.061, 0x286654, 0.023)
      model.drum(x, 0.536, 0.48, 0.023, 0.095, 0x27594a)
      model.drum(x, 0.585, 0.48, 0.026, 0.017, stone)
      model.drum(x, 0.311, 0.48, 0.049, 0.125, 0xd7b676)
    }
  } else if (area === 1) {
    // Umbrellas left at the last train.
    model.drum(0, 0.24, 0.438, 0.163, 0.46, metal, 0.198, 16)
    for (const y of [0.04, 0.458]) model.drum(0, y, 0.438, 0.205, 0.032, stone, 0.205, 16)
    for (const i of [-1, 0, 1]) {
      const x = 0.118 * i,
        y = 0.87 - 0.062 * i,
        z = i ? 0.471 : 0.375
      model.drum(
        x,
        (y + 0.273) / 2,
        z,
        0.033,
        y - 0.327,
        [0xac493a, 0x366383, 0xb8b3a6][i + 1],
        0.065,
      )
      model.drum(x, y + 0.124, z, 0.012, 0.12, stone)
      model.part(new T.TorusGeometry(0.046, 0.015, 6, 10, Math.PI), copper, x + 0.046, y + 0.18, z)
    }
  } else {
    model.drum(0, 0.172, 0.41, 0.155, 0.33, 0x9a4935, 0.219, 16)
    model.drum(0, 0.324, 0.41, 0.235, 0.073, 0xb96941, 0.235, 16)
    model.drum(0, 0.364, 0.41, 0.21, 0.016, recess)
    // Seventeen leaves spiral out of a potted plant; every third carries a flower.
    for (let i = 0; i < 17; i++) {
      const bearing = i * 2.4,
        leafLength = 0.19 + 0.104 * Math.sin(i * 4)
      const x = Math.cos(bearing),
        z = Math.sin(bearing)
      model.part(
        new T.SphereGeometry(1, 6, 4)
          .scale(0.055, leafLength, 0.033)
          .rotateZ(-0.69)
          .rotateY(-bearing),
        i % 2 ? 0x51865e : 0x80aa56,
        0.137 * x,
        0.358 + leafLength * 0.67,
        0.41 + 0.137 * z,
      )
      if (i % 3 === 0)
        model.ball(0.18 * x, 0.39 + leafLength * 1.42, 0.41 + 0.18 * z, 0.05, 0.048, 0.05, 0xe89ac7)
    }
  }
  return model.build()
}

/** One `eaveWidth` section of shop canopy for district area `area` (0, 1 or 2). */
export function shopEave(area: number) {
  const model = new Model()
  const span = eaveWidth
  if (area === 0) {
    model.box(0, 0.095, 1.097, span, 0.102, 0.282, 0x773427)
    model.box(0, -0.177, 1.113, span, 0.076, 0.146, 0x9c5033)
    for (let j = 0; j < 10; j++) {
      const x = span * ((j + 0.5) / 10 - 0.5)
      model.part(new T.BoxGeometry(0.127, 0.141, 0.76).rotateX(0.14), 0x9f4d2a, x, -0.201, 1.012)
      model.box(x, -0.25, 1.394, 0.119, 0.113, 0.026, copper)
      model.part(
        new T.CylinderGeometry(0.073, 0.073, 0.69, 10).rotateX(Math.PI / 2 + 0.19),
        metal,
        x,
        0.155,
        0.974,
      )
    }
  } else if (area === 1) {
    for (let i = 0; i < 3; i++) {
      const z = 1.23 + i * 0.135
      model.part(
        new T.BoxGeometry(span, 0.061, 0.34).rotateX(-0.32),
        stone,
        0,
        0.026 + i * 0.056,
        z,
      )
      model.box(0, 0.068 + i * 0.056, z + 0.159, span, 0.04, 0.032, metal)
    }
    model.joint = 3
    model.box(0, -0.022, 1.143, span, 0.027, 0.035, new T.Color(0.072, 0.69, 1.2))
  } else {
    model.part(new T.BoxGeometry(span, 0.065, 0.74).rotateX(0.42), 0x407779, 0, 0.045, 1.165)
    for (let j = 0; j < 8; j++) {
      const x = span * ((j + 0.5) / 8 - 0.5)
      const drop = new T.CylinderGeometry(0.25, 0.25, 0.052, 16, 1, false, -Math.PI / 2, Math.PI)
      model.part(drop.rotateX(Math.PI / 2), j % 2 ? 0x547e77 : 0x375c64, x, -0.093, 1.49)
      model.part(
        new T.TorusGeometry(0.215, 0.011, 4, 12, Math.PI).rotateZ(Math.PI),
        copper,
        x,
        -0.093,
        1.522,
      )
    }
    model.box(0, -0.096, 1.505, span, 0.047, 0.051, copper)
  }
  return model.build()
}
