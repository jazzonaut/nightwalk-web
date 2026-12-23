// Indigo II castings in world metres. Straight and round bays share a tangent frame.
// Consolidate continuous surfaces, reveals and planting into indexed batches per tier.
import { BufferGeometry, Float32BufferAttribute, Matrix4, Vector3 } from 'three'
import { worldgen, scenery } from '../../core/config.ts'
import type { Block } from '../../core/buildings.ts'
import { Rng, hash } from '../../core/seed.ts'
import type { Point } from '../metalwork.ts'

const settings = scenery.indigo_tower
const {
  floor_height: floor,
  ground_floor_height: ground,
  window_spacing: spacing,
} = worldgen.facades
/** Height where the original interactive shops meet the stone podium, in metres. */
export const podiumHeight = ground + floor
const { sin, cos, PI } = Math
// Material lanes consumed in indigo.frag. Negative IDs are the botanical atlas.
const stone = 0,
  rib = 1,
  brass = 2,
  enamel = 3,
  amber = 4,
  pane = 5,
  room = 6,
  dark = 7,
  opal = 8,
  lanternGlass = 10,
  litBronze = 11
type Frame = (u: number, y: number, depth: number) => Point

/** Attachment transforms in world metres. +Z points out, with the origin on the glazing. */
export type IndigoSockets = { salon?: Matrix4; sashes: Matrix4[]; trees: Matrix4[] }

class Casting {
  // Lane 32 marks the fallback to cut away during the detailed salon transition.
  moduleLane = 0
  private xyz: number[] = []
  private coords: number[] = []
  private indices: number[] = []
  quad(m: number, a: Point, b: Point, c: Point, d: Point, repeat = 1, key = 0) {
    m += this.moduleLane
    const i = this.xyz.length / 3
    this.xyz.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], d[0], d[1], d[2])
    this.coords.push(0, 0, m, key, 1, 0, m, key, 1, repeat, m, key, 0, repeat, m, key)
    this.indices.push(i, i + 1, i + 2, i, i + 2, i + 3)
  }
  // Rectangular extrusion with a hidden back. Positive depth faces the street.
  slab(
    f: Frame,
    x: number,
    y: number,
    w: number,
    h: number,
    inset: number,
    out: number,
    m: number,
  ) {
    const l = x - w / 2,
      r = x + w / 2,
      t = y + h
    const a = f(l, y, out),
      b = f(r, y, out),
      c = f(r, t, out),
      d = f(l, t, out)
    this.quad(m, a, b, c, d)
    if (inset === out) return
    const A = f(l, y, inset),
      B = f(r, y, inset),
      C = f(r, t, inset),
      D = f(l, t, inset)
    this.quad(m, A, a, d, D)
    this.quad(m, b, B, C, c)
    this.quad(m, d, c, C, D)
    this.quad(m, A, B, b, a)
  }
  cap(a: Point, b: Point, center: Vector3) {
    const i = this.xyz.length / 3
    this.xyz.push(...a, ...b, center.x, a[1], center.z)
    this.coords.push(0, 0, stone, 0, 1, 0, stone, 0, 0, 1, stone, 0)
    this.indices.push(i, i + 1, i + 2)
  }
  build() {
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(this.xyz, 3))
    g.setAttribute('finish', new Float32BufferAttribute(this.coords, 4))
    g.setIndex(this.indices)
    g.computeVertexNormals()
    g.computeBoundingSphere()
    return g
  }
}

function salon(m: Casting, f: Frame, y: number, h: number, r: number, petals: number) {
  const spring = y + h * 0.51,
    rise = h * 0.448
  // Scalloped fan springs from a deep bronze transom. Three mouldings turn with the jambs.
  const shell = (a: number, t: number, offset = 0) => {
    const scallop = 0.105 * sin(petals * a) ** 2 * sin(a) * t
    return f(
      (r * (0.73 + 0.27 * t * t) + offset) * cos(a),
      spring + (rise * (0.22 + 0.78 * t * t) + offset) * sin(a) + scallop,
      -0.39 + 0.445 * t - 0.46 * scallop,
    )
  }
  const count = petals * 6
  for (let i = 0; i < count; i++) {
    const a = (i * PI) / count,
      b = ((i + 1) * PI) / count
    m.quad(
      stone,
      shell(a, 1),
      shell(b, 1),
      f(r * cos(b), y + h, -0.009),
      f(r * cos(a), y + h, -0.009),
    )
    for (let j = 0; j < 5; j++) {
      const t = j / 5,
        u = (j + 1) / 5
      m.quad(9, shell(a, t), shell(b, t), shell(b, u), shell(a, u), 1, t)
      if (i % 6 === 0) {
        const bead = (t: number, d: number) => {
          const point = shell(a, t)
          return f(r * (0.73 + 0.27 * t * t) * cos(a) + d, point[1] - 0.024, -0.36 + 0.445 * t)
        }
        m.quad(amber, bead(t, -0.024), bead(t, 0.024), bead(u, 0.024), bead(u, -0.024))
      }
    }
    for (const offset of [0, 0.124]) {
      m.quad(
        offset ? rib : brass,
        shell(a, 1, offset),
        shell(b, 1, offset),
        shell(b, 1, offset + 0.084),
        shell(a, 1, offset + 0.084),
      )
    }
    m.quad(amber, shell(a, 0), shell(b, 0), shell(b, 0.034), shell(a, 0.034))
  }
  const w = 0.735 * r
  m.quad(
    room,
    f(-w, y, -0.4),
    f(w, y, -0.4),
    f(w, spring + 0.23 * rise, -0.4),
    f(-w, spring + 0.23 * rise, -0.4),
  )
  m.slab(f, 0, spring - 0.33, w * 2, 0.34, -0.397, -0.29, dark)
  for (let i = -4; i <= 4; i++)
    m.slab(f, (w * i) / 4, y, 0.049, spring - y - 0.32, -0.399, -0.33, brass)
  for (const s of [-1, 1]) {
    for (let j = 0; j < 5; j++) {
      const a = shell(s > 0 ? 0 : PI, j / 5),
        b = shell(s > 0 ? 0 : PI, (j + 1) / 5)
      m.quad(stone, [a[0], y, a[2]], [b[0], y, b[2]], b, a)
    }
    m.slab(f, s * (r + 0.095), y, 0.205, h, -0.43, 0.037, rib)
    m.slab(f, s * r * 0.84, y + 1.25, 0.214, 1.34, -0.236, 0.008, brass)
    m.slab(f, s * r * 0.84, y + 1.38, 0.134, 1.08, 0.005, 0.024, opal)
    m.slab(f, s * 0.091, y + 1, 0.046, 0.74, -0.37, -0.25, brass)
  }
  for (let i = -2; i <= 2; i++)
    m.slab(f, i * 0.32, spring - 0.176, 0.115, 0.049, -0.292, -0.282, opal)
}

function botany(m: Casting, f: Frame, width: number, y: number, rng: Rng) {
  const sprays = Math.ceil(width / 0.4)
  for (let i = 0; i < sprays; i++) {
    const x = ((i + 0.5) / sprays - 0.5) * width
    const tile = 2 + rng.int(6),
      h = rng.range(0.39, 0.92)
    for (let j = 0; j < 3; j++) {
      const a = (j * PI) / 3 + rng.range(-0.35, 0.35),
        w = h * 0.55 * cos(a),
        d = h * 0.37 * sin(a)
      m.quad(
        -1 - tile,
        f(x - w, y, -0.31 - d),
        f(x + w, y, -0.31 + d),
        f(x + w, y + h, -0.31 + d),
        f(x - w, y + h, -0.31 - d),
      )
    }
    if (!rng.int(6)) {
      const bottom = y - rng.range(0.57, 1.36)
      m.quad(
        -1 - rng.int(2),
        f(x - 0.28, bottom, 0.084),
        f(x + 0.28, bottom, 0.084),
        f(x + 0.28, y, 0.069),
        f(x - 0.28, y, 0.069),
      )
    }
  }
}

// Three receding drums use matching boundary vertices at every seam.
// Keep the original roof altitude clear at the central collectible.
function lanternBay(
  m: Casting,
  f: Frame,
  center: Vector3,
  half: number,
  y: number,
  height: number,
  round: boolean,
  seed: number,
) {
  const setback = 0.13 + 0.022 * (seed % 4)
  const levels = [0, 0.51, 0.81, 1]
  let previous = f
  for (let step = 0; step < 3; step++) {
    const scale = 1 - setback * step,
      base = y + height * levels[step],
      top = y + height * levels[step + 1]
    const span = scale * half
    const inset: Frame = (u, h, d) => {
      const [x, , z] = f(u / scale, h, d / scale)
      return [center.x + (x - center.x) * scale, h, center.z + (z - center.z) * scale]
    }
    if (step) {
      m.quad(
        stone,
        inset(-span, base, 0),
        inset(span, base, 0),
        previous(half, base, 0),
        previous(-half, base, 0),
      )
    }
    previous = (x, h, d) => inset(x * scale, h, d)
    const H = top - base
    m.slab(inset, 0, base, span * 2, H, 0, 0, dark)
    const count = round ? 1 : Math.max(1, Math.round(span * 2.45))
    const w = span / count
    for (let i = 0; i < count; i++) {
      const u = w * (2 * i + 1 - count)
      m.slab(inset, u, base + 0.14, w * 0.38, H * 0.74, 0, 0.033, lanternGlass)
      // Projecting paired jambs pick up the light behind each lancet.
      for (const sign of [-1, 1]) {
        m.slab(inset, u + sign * w * 0.82, base, w * 0.16, H - 0.29, 0, 0.112, litBronze)
        m.slab(inset, u + sign * w * 0.35, base + 0.14, w * 0.085, H * 0.74, 0, 0.054, brass)
      }
      const arc = (t: number, d: number) =>
        inset(u + w * cos(t) * 0.84, top - H * 0.36 + H * 0.27 * sin(t) + d, 0.119)
      for (let j = 0; j < 8; j++) {
        const a = (j * PI) / 8,
          b = a + PI / 8
        m.quad(litBronze, arc(a, 0), arc(b, 0), arc(b, 0.068), arc(a, 0.068))
        m.quad(brass, arc(a, -0.048), arc(b, -0.048), arc(b, -0.026), arc(a, -0.026))
      }
    }
    m.slab(inset, 0, top - 0.29, 2 * span, 0.29, 0, 0.125, rib)
    m.slab(inset, 0, top - 0.34, 2 * span, 0.054, 0, 0.128, amber)
    if (step === 2) m.cap(inset(-span, top, 0), inset(span, top, 0), center)
  }
}

/** Shared reach of a street rain hood in metres, leaving the kerb strip clear. */
export function canopyReach(avenue: boolean) {
  return avenue ? Math.min(worldgen.roads.sidewalk_width * 0.76, 2.4) : 1
}

// Brass-ribbed soffits share the street tenant grid. All castings sit above the doors.
function arcade(m: Casting, f: Frame, width: number, avenue: boolean) {
  const d = canopyReach(avenue),
    count = Math.max(1, Math.round(width / scenery.shops.bay_width))
  const w = width / count
  const y = podiumHeight
  m.slab(f, 0, y - 0.145, width, 0.18, d + 0.043, d + 0.092, enamel)
  m.slab(f, 0, y - 0.17, width, 0.042, d + 0.063, d + 0.113, brass)
  for (let k = 0; k < count; k++) {
    const x = w * (k + 0.5 - count / 2)
    const arch = (i: number, depth: number, offset: number) => {
      const a = (PI * i) / 32
      return f(x + (w / 2 - 0.078) * cos(a), y - 0.61 + 0.437 * sin(a) + offset, depth)
    }
    for (let i = 0; i < 32; i++) {
      m.quad(
        enamel,
        arch(i, 0.06, 0),
        arch(i + 1, 0.06, 0),
        arch(i + 1, d, 0.004),
        arch(i, d, 0.004),
      )
      m.quad(
        rib,
        arch(i, d, 0),
        arch(i + 1, d, 0),
        f(x + (w / 2 - 0.078) * cos((PI * (i + 1)) / 32), y - 0.127, d),
        f(x + (w / 2 - 0.078) * cos((PI * i) / 32), y - 0.127, d),
      )
      m.quad(
        brass,
        arch(i, d + 0.008, -0.042),
        arch(i + 1, d + 0.008, -0.042),
        arch(i + 1, d + 0.008, 0.026),
        arch(i, d + 0.008, 0.026),
      )
      if (i % 4 === 2)
        m.quad(
          brass,
          arch(i, 0.06, -0.018),
          arch(i + 0.27, 0.06, -0.018),
          arch(i + 0.27, d, -0.018),
          arch(i, d, -0.018),
        )
    }
    for (const side of [-1, 1]) {
      const u = x + side * w * 0.24
      m.slab(f, u, y - 0.56, 0.34, 0.15, d * 0.55, d * 0.55 + 0.33, brass)
      m.slab(f, u, y - 0.59, 0.29, 0.097, d * 0.55 + 0.012, d * 0.55 + 0.32, opal)
    }
    m.slab(f, x - w * 0.5 + 0.064, y - 0.72, 0.135, 0.59, 0.041, d + 0.015, brass)
  }
}

// A flush sunburst lens marks the collectible without placing a finial through it.
function roofLens(m: Casting, center: Vector3, y: number, r: number) {
  const point = (i: number, radius: number): Point => [
    center.x + radius * cos((i * PI) / 48),
    y + 0.008,
    center.z + radius * sin((i * PI) / 48),
  ]
  for (let i = 0; i < 96; i++) {
    for (const [a, b, id] of [
      [0.28, 0.86, i % 4 === 0 ? brass : enamel],
      [0.86, 0.92, brass],
      [0.92, 0.946, amber],
    ]) {
      m.quad(id, point(i, a * r), point(i + 1, a * r), point(i + 1, b * r), point(i, b * r))
    }
  }
}

// Plant only the portions of the lower roof exposed by the fitted upper footprint.
function terrace(
  m: Casting,
  f: Frame,
  half: number,
  top: number,
  rng: Rng,
  curved: boolean,
  setback: number,
  index: number,
  sockets?: IndigoSockets,
) {
  botany(m, f, half * 2, top - 0.058, rng)
  m.slab(f, 0, top + 0.87, 2 * half, 0.045, -0.198, -0.15, brass)
  m.slab(f, 0, top, 0.048, 0.88, -0.198, -0.15, brass)
  if (!curved && setback > 1.85 && Math.abs(index) % 3 === 2) {
    const trunk = -Math.min(1.43, setback * 0.54)
    m.slab(f, 0, top, 0.82, 0.39, trunk - 0.41, trunk + 0.41, enamel)
    m.slab(f, 0, top + 0.39, 0.77, 0.007, trunk - 0.385, trunk + 0.385, dark)
    for (const sign of [-1, 1]) {
      const z = trunk + sign * 0.405
      m.slab(f, 0, top + 0.36, 0.86, 0.06, z - 0.025, z + 0.025, brass)
      m.slab(f, sign * 0.405, top + 0.36, 0.05, 0.06, trunk - 0.38, trunk + 0.38, brass)
    }
    const root = f(0, top + 0.4, trunk)
    const variation = hash(Math.round(root[0] * 100), Math.round(root[2] * 100))
    const scale = 0.8 + 0.23 * ((variation & 255) / 255)
    sockets?.trees.push(
      new Matrix4()
        .makeRotationY(((variation >>> 8) * PI) / 8388608)
        .scale(new Vector3(scale, scale, scale))
        .setPosition(...root),
    )
    m.moduleLane = 64
    m.slab(f, 0, top + 0.39, 0.105, 1.42, trunk - 0.05, trunk + 0.05, stone)
    for (let branch = 0; branch < 15; branch++) {
      const a = branch * 2.4,
        x = 0.59 * cos(a),
        z = trunk + 0.38 * sin(a),
        h = top + 1.25 + rng.range(0, 0.71)
      const w = 0.61 * sin(2 * a),
        d = 0.39 * cos(2 * a)
      m.quad(
        -3 - rng.int(2),
        f(x - w, h, z - d),
        f(x + w, h, z + d),
        f(x + w, h + 0.94, z + d),
        f(x - w, h + 0.94, z - d),
      )
      m.quad(
        dark,
        f(-0.04, top + 0.88, trunk),
        f(0.04, top + 0.88, trunk),
        f(x + 0.023, h + 0.23, z),
        f(x - 0.023, h + 0.23, z),
      )
    }
    m.moduleLane = 0
  }
}

/** Build only this fitted tier. The shopping floor and flat playable roof retain their original heights. */
export function indigoGeometry(
  block: Block,
  above: Block | undefined,
  near = false,
  sockets?: IndigoSockets,
) {
  const plan = block.indigo!,
    { min, max } = block.box,
    center = block.box.getCenter(new Vector3())
  const m = new Casting()
  const halfX = (max.x - min.x) * 0.5,
    halfZ = (max.z - min.z) * 0.5
  const base = min.y || podiumHeight,
    top = max.y,
    last = top === plan.top
  const rng = new Rng(hash(plan.seed, Math.round(base * 100)))
  // A common fillet prevents an offset upper storey overhanging a flush lower corner.
  const radius = Math.min(
    settings.corner_radius_m * (0.84 + (0.16 * (plan.seed % 7)) / 6),
    plan.narrowest * 0.285,
  )
  const upper = above?.id === block.id ? above.box : undefined
  const terraces = upper
    ? [max.z - upper.max.z, max.x - upper.max.x, upper.min.z - min.z, upper.min.x - min.x]
    : [0, 0, 0, 0]
  const lantern = last
    ? Math.min(
        settings.lantern_height_m * (0.81 + (0.19 * (plan.seed % 5)) / 4),
        (top - base) * 0.35,
      )
    : 0
  const cornice = top - lantern - 0.92
  const floors = Math.max(2, Math.round((cornice - base) / floor)),
    pitch = (cornice - base) / floors
  if (near && last) roofLens(m, center, top, plan.narrowest * 0.21)
  const faces = [2, 0, 3, 1]
  // Trace a closed fillet clockwise from +Z. Positive u runs towards the next corner.
  for (let side = 0; side < 4; side++) {
    const a = (side * PI) / 2,
      span = (side % 2 ? halfZ : halfX) - radius,
      reach = side % 2 ? halfX : halfZ
    const frame = (u: number, v: number, t: number): Frame => {
      const x = center.x + u * cos(a) + v * sin(a),
        z = center.z - u * sin(a) + v * cos(a)
      const c = cos(a + t),
        s = sin(a + t)
      return (i, y, d) => [x + i * c + d * s, y, z - i * s + d * c]
    }
    const flat = frame(0, reach, 0)
    const bayPitch = spacing * (0.924 + ((plan.seed >>> 8) % 5) * 0.038)
    const n = Math.max(1, 2 * Math.round(((span * 2) / bayPitch - 1) / 2) + 1)
    const width = (span * 2) / n
    const hall = faces[side] === plan.salonFace && n >= 3 && floors >= 3
    const isPublic = !!(plan.publicMask & (1 << faces[side]))
    if (near && !min.y && isPublic)
      arcade(m, flat, 2 * (span + radius), !!(plan.boulevardMask & (1 << faces[side])))
    const hallH = 2 * pitch
    if (!near && hall) {
      // The reference GLB spans three 2 m bays and two 3.75 m floors.
      if (sockets)
        sockets.salon = new Matrix4()
          .makeRotationY(a)
          .scale(new Vector3(width / 2, hallH / 7.5, 1))
          .setPosition(...flat(0, base, 0))
      m.moduleLane = 32
      salon(m, flat, base, hallH, width * 1.5 - 0.195, 7 + 2 * (plan.seed % 3))
      m.moduleLane = 0
    }
    // Subdivide the turn into narrow panes and continuous stone bands.
    const facets = 6
    for (let j = 0; j < n + facets; j++) {
      const curved = j >= n,
        angle = PI / (2 * facets),
        index = j - (n - 1) / 2
      const b = curved
        ? frame(span, reach - radius, (j - n + 0.5) * angle)
        : frame(index * width, reach, 0)
      const half = curved ? radius * Math.tan(angle / 2) : width / 2
      const f: Frame = curved ? (x, y, d) => b(x, y, d + radius) : (x, y, d) => b(x, y, d)
      const lobby = hall && Math.abs(index) <= 1
      const foot = lobby ? base + hallH : base
      const flank = curved ? 0.058 : Math.min(0.235, half * 0.24)
      const inside = half - flank

      // Actual inset glass with continuous vertical returns and projecting stone flutes.
      const depth = curved ? -0.076 : -0.176
      if (near) {
        if (!curved) {
          for (const s of [-1, 1]) {
            m.slab(f, s * (half - 0.085), foot, 0.075, cornice - foot, -0.024, 0.018, stone)
            m.slab(f, s * (half - 0.048), foot, 0.019, cornice - foot, 0.018, 0.024, brass)
          }
        }
        if (!curved) {
          for (let k = lobby ? 2 : 0; k < floors; k++) {
            const cy = base + (k + 0.5) * pitch
            sockets?.sashes.push(
              new Matrix4()
                .makeRotationY(a)
                .scale(new Vector3(inside * 2, pitch * 0.588, 1))
                .setPosition(...f(0, cy, depth + 0.005)),
            )
            for (const s of [-1, 1])
              m.slab(
                f,
                0,
                cy + s * pitch * 0.293 - 0.051,
                inside * 2,
                0.102,
                depth - 0.018,
                -0.028,
                rib,
              )
          }
        }
        const arches = curved ? 1 : Math.max(1, Math.round(half * 2))
        for (let k = 0; k < arches; k++) {
          const arc = (i: number, d: number) =>
            f(
              -half + ((2 * k + 1 + cos((PI * i) / 10)) * half) / arches,
              cornice + 0.14 + (0.49 + d) * sin((PI * i) / 10),
              0.026,
            )
          // Radiating inlays sit between the enamel and the raised outer arc.
          const hub = (dx: number) =>
            f((-1 + (2 * k + 1) / arches) * half + dx, cornice + 0.14, 0.016)
          for (let ray = 2; ray <= 8; ray += 2) {
            const tip = arc(ray, 0)
            m.quad(brass, hub(-0.004), hub(0.004), tip, arc(ray + 0.12, 0))
          }
          for (let i = 0; i < 10; i++)
            m.quad(brass, arc(i, 0), arc(i + 1, 0), arc(i + 1, 0.066), arc(i, 0.066))
        }
        if (!min.y && isPublic && !lobby) {
          // Fanlights sit on the shop lintel, below the first residential sill.
          const arc = (t: number, d: number) =>
            f((half - 0.038) * cos(t), base + 0.24 + (0.36 + d) * sin(t), 0.063)
          for (let i = 0; i < 12; i++) {
            const a = (PI * i) / 12,
              b = a + PI / 12
            m.quad(brass, arc(a, 0), arc(b, 0), arc(b, 0.064), arc(a, 0.064))
            if (!curved && i % 2 === 1)
              m.quad(
                brass,
                f(-0.016, base + 0.24, 0.06),
                f(0.016, base + 0.24, 0.06),
                arc(a + 0.029, 0),
                arc(a, 0),
              )
          }
          m.slab(f, 0, base + 0.22, 0.125, 0.11, 0.041, 0.092, opal)
        }

        if (terraces[side] > 0.74 && (!curved || terraces[(side + 1) % 4] > 0.74))
          terrace(m, f, half, top, rng, curved, terraces[side], index, sockets)
        continue
      }
      const key = rng.range(0.01, 0.99)
      m.quad(
        pane,
        f(-inside, foot, depth),
        f(inside, foot, depth),
        f(inside, cornice, depth),
        f(-inside, cornice, depth),
        floors - (lobby ? 2 : 0),
        key,
      )
      for (const s of [-1, 1]) {
        const u = s * (half - flank * 0.5)
        m.slab(f, u, foot, flank, cornice - foot, depth - 0.01, -0.015, rib)
      }
      const band = (y: number, h: number, d: number, id: number) => {
        const w = curved ? half * (1 + d / radius) : half
        m.quad(id, f(-w, y, d), f(w, y, d), f(w, y + h, d), f(-w, y + h, d))
      }
      // Close the recess at its head and sill.
      for (const h of [foot + 0.006, cornice])
        m.quad(stone, f(-half, h, depth), f(half, h, depth), f(half, h, 0), f(-half, h, 0))
      band(cornice, 0.92, 0, enamel)
      band(cornice + 0.06, 0.058, 0.022, brass)
      band(cornice + 0.75, 0.12, 0.034, rib)
      band(cornice + 0.866, 0.043, 0.039, amber)
      if (!curved && index % 3 === 0) {
        const length = (cornice - foot) * 0.33
        for (let line = 0; line < 3; line++) {
          const drop = length * (1 - line * 0.23)
          m.slab(
            f,
            half - 0.065 - line * 0.053,
            cornice - drop,
            0.033,
            drop,
            0.019,
            0.052,
            line ? brass : amber,
          )
        }
      }
      if (!min.y) {
        band(base, 0.22, 0.025, enamel)
        band(base + 0.208, 0.046, 0.048, brass)
      }
      if (!last) m.cap(f(-half, top, 0), f(half, top, 0), center)
      else lanternBay(m, f, center, half, top - lantern, lantern, curved, plan.seed)
    }
  }
  return m.build()
}
