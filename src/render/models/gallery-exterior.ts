// Street elevation and load-bearing links of the S30 residential ribbon.
import { BoxGeometry, CatmullRomCurve3, TubeGeometry, Vector3 } from 'three'
import {
  archSpring,
  frontage,
  galleryBack,
  galleryProfile,
  galleryBays,
  gallerySpan,
  wayKit,
  type Skyway,
} from '../../core/skyway.ts'
import { hash, Rng } from '../../core/seed.ts'
import type { Court } from '../../core/sky-courts.ts'
import { Metalwork, sides, type Point } from '../metalwork.ts'
import { bronze, lacquer, opal } from './moonport-fixtures.ts'
import type { PortGarden } from './port-garden.ts'

const masonry = -35,
  stone = -11
const unit: Point = [1, 1, 1]
const { linkX, linkWidth, linkDepth, linkHeight } = wayKit

/** Match the cheek returns and parapets to the same curve as the window skin. */
export function streetElevation(m: Metalwork, w: Skyway) {
  const { low, high, extent } = w
  const bays = galleryBays(w),
    pitch = (2 * extent) / bays,
    mid = (high + low) / 2
  // The section is shared by all floors. Depth grows outward from the cladding.
  const rail = new BoxGeometry(1, 1, 2 * extent, 1, 1, bays * 12)
  const pos = rail.attributes.position
  for (let i = 0; i < pos.count; i++)
    pos.setX(i, galleryBack(w, pos.getZ(i)) + galleryProfile.courseDepth * pos.getX(i))
  rail.computeVertexNormals()
  const course = (y: number, h: number, finish: number, out = 0) =>
    m.part(rail, [out, y, 0], [1, h, 1], finish)
  course(high + 0.18, 0.37, lacquer, -0.16)
  course(high + 0.37, 0.068, bronze, -0.16)
  const end = galleryBack(w, extent)
  const cheek = frontage(w, extent)
  for (const s of sides) {
    const z = s * (extent - 0.065)
    m.box([(end + cheek) / 2, high + 0.18, z], [end - cheek, 0.38, 0.23], lacquer)
    m.box([(end + cheek) / 2, high + 0.37, z], [end - cheek, 0.06, 0.25], bronze)
    m.box([(end + cheek) / 2, mid, z], [end - cheek, high - low - 0.04, 0.13], -30)
    for (const x of [cheek + 0.16, end - 0.18]) {
      m.box([x, mid, z + s * 0.08], [0.28, high - low, 0.21], masonry)
      m.box([x, mid, z + s * 0.19], [0.068, high - low, 0.036], bronze)
    }
  }
  for (let floor = Math.ceil((low + 0.65) / 4.2); floor * 4.2 < high - 0.62; floor++) {
    const y = floor * 4.2
    course(y - 0.12, 0.36, masonry)
    course(y + 0.095, 0.07, bronze, 0.032)
    const planted = floor % 3 === 0
    if (planted) {
      course(y + 0.28, 0.29, lacquer, 0.046)
      course(y + 0.45, 0.057, bronze, 0.063)
    }
    for (const s of sides) {
      m.box([(end + cheek) / 2, y - 0.12, s * extent], [end - cheek + 0.24, 0.36, 0.33], masonry)
      m.box([(end + cheek) / 2, y + 0.09, s * extent], [end - cheek + 0.26, 0.068, 0.37], bronze)
    }
  }
  // Stepped fluted piers separate the three-window bays. Capitals carry the roof line.
  for (let i = 0; i <= bays; i++) {
    const z = -extent + i * pitch
    const x = galleryBack(w, z)
    const main = i === 0 || i === bays || i % 3 === 0
    const width = main ? galleryProfile.pierWidth : 0.49
    m.box([x + 0.24, mid, z], [0.76, high - low + 0.3, width], masonry)
    m.box([x + 0.62, mid, z], [0.092, high - low + 0.19, width * 0.64], lacquer)
    for (const s of sides)
      m.box([x + 0.68, mid, z + s * width * 0.26], [0.063, high - low + 0.22, 0.046], bronze)
    for (const [h, scale] of [
      [low + 0.51, 1.42],
      [high - 0.73, galleryProfile.capitalScale],
    ]) {
      m.box([x + 0.28, h, z], [0.93, 1.14, width * scale], masonry)
      m.box([x + 0.75, h, z], [0.062, 0.74, width * 0.34], bronze)
      m.box([x + 0.79, h, z], [0.032, 0.57, 0.079], opal)
    }
    if (i === bays) continue
    for (const f of [1 / 3, 2 / 3]) {
      const v = z + pitch * f
      m.box([galleryBack(w, v) + 0.044, mid, v], [0.17, high - low, 0.115], lacquer)
    }
  }
  for (const y of [low + 0.27, high - 0.27]) {
    course(y, 0.59, stone, 0.043)
    course(y - 0.27, 0.072, bronze, galleryProfile.lip)
    course(y + 0.27, 0.072, bronze, galleryProfile.lip)
  }
  // Run low roof lanterns along the broad lobes, clear of the narrow waists.
  for (let i = 0; i < bays; i++) {
    const z = (i + 0.5) * pitch - extent
    const inside = Math.max(frontage(w, z - 1.6), frontage(w, z), frontage(w, z + 1.6))
    const width = end - inside - 1.42
    if (width < 1.6) continue
    const x = (end + inside) / 2
    m.box([x, high + 0.12, z], [width, 0.26, 3.35], lacquer)
    m.box([x, high + 0.27, z], [width - 0.18, 0.11, 3.08], bronze)
    m.box([x, high + 0.33, z], [width - 0.3, 0.08, 2.95], -40)
    for (let j = -2; j <= 2; j++)
      m.box([x, high + 0.38, z + j * 0.68], [width - 0.22, 0.068, 0.065], bronze)
  }
  // Coffered underside. Each crossbeam travels from the sinuous front to the street wall.
  for (let j = 0; j < bays * 3; j++) {
    const z = ((j + 0.5) * pitch) / 3 - extent
    const inner = frontage(w, z),
      outer = galleryBack(w, z)
    const centre = (inner + outer) / 2,
      width = outer - inner
    m.box([centre, low - 0.095, z], [width, 0.24, 0.31], lacquer)
    m.box([centre, low - 0.217, z], [width, 0.047, 0.085], bronze)
    if (j % 3 === 1) {
      m.box([centre, low - 0.176, z], [width * 0.67, 0.23, 0.62], masonry)
      m.box([centre, low - 0.301, z], [width * 0.57, 0.04, 0.39], bronze)
      m.box([centre, low - 0.326, z], [width * 0.47, 0.029, 0.19], opal)
    }
  }
}

// Recess the spandrel behind the two ribs and close its underside with a continuous vault.
function spanArch(m: Metalwork, w: Skyway, z: number) {
  const { run, deck } = gallerySpan(w)
  const steps = 32,
    top = deck - linkDepth / 2 + 0.02
  const body = new BoxGeometry(linkWidth - 0.23, 1, run, 1, 1, steps)
  const p = body.attributes.position
  for (let i = 0; i < p.count; i++) {
    p.setY(i, p.getY(i) > 0 ? top : archSpring(w, (2 * p.getZ(i)) / run))
  }
  body.computeVertexNormals()
  m.part(body, [linkX, 0, z], unit, masonry)
  const path = Array.from({ length: steps + 1 }, (_, i) => {
    const u = (2 * i) / steps - 1
    return new Vector3(0, archSpring(w, u), (u * run) / 2)
  })
  const rib = new TubeGeometry(new CatmullRomCurve3(path), 48, 0.144, 10)
  for (const s of sides) {
    const x = linkX + s * (linkWidth / 2 - 0.085)
    m.part(rib, [x, 0, z], unit, bronze)
    for (let j = 2; j < steps; j += 2) {
      const { y, z: v } = path[j]
      m.box([x, (top + y) / 2, z + v], [0.18, top - y, 0.115], lacquer)
      m.box([x + s * 0.093, (top + y) / 2, z + v], [0.028, top - y, 0.046], bronze)
    }
  }
}

/** Enclose the long station links in a glazed arcade. Short infill spans share the same cornices. */
export function galleryBridges(m: Metalwork, w: Skyway) {
  const { run, centre, base, deck, long } = gallerySpan(w)
  const saved = m.pivot
  for (const sign of sides) {
    const z = sign * centre
    for (const h of [base, deck]) {
      m.box([linkX, h, z], [linkWidth, linkDepth, run + 0.16], lacquer)
      for (const s of sides) {
        m.box([linkX, h + s * 0.36, z], [linkWidth + 0.21, 0.13, run + 0.2], bronze)
        m.box([linkX + s * (linkWidth / 2), h, z], [0.086, 0.42, run + 0.17], masonry)
        m.box([linkX + s * (linkWidth / 2 + 0.05), h, z], [0.036, 0.058, run + 0.18], opal)
      }
    }
    if (!long) continue
    spanArch(m, w, z)
    // A continuous planted sill and open guard give the bottom tie a human scale.
    const sill = base + linkDepth / 2
    const bed = linkX + linkWidth / 2 - 0.32
    m.box([bed, sill + 0.145, z], [0.61, 0.3, run - 0.96], masonry)
    m.box([bed, sill + 0.31, z], [0.66, 0.062, run - 0.94], bronze)
    const guard = linkX - linkWidth / 2 + 0.12
    for (const h of [0.35, 0.82, 0.96]) m.box([guard, sill + h, z], [0.073, 0.064, run], bronze)
    for (let j = -6; j <= 6; j++)
      m.box([guard, sill + 0.49, z + (j * run) / 14], [0.081, 1, 0.081], lacquer)
    // The station landing wraps the wing jambs at both floor lines.
    for (const h of [base, deck]) {
      m.box([linkX, h, sign * w.gap], [linkWidth + 1.08, 0.69, 0.65], masonry)
      m.box([linkX, h + 0.33, sign * w.gap], [linkWidth + 1.14, 0.09, 0.72], bronze)
    }
    const y = w.floor
    m.box([linkX, y - 0.05, z], [linkWidth, 0.12, run], bronze)
    m.pivot = [w.gap, y]
    m.box([linkX, y + linkHeight / 2, z], [linkWidth - 0.35, linkHeight, run + 0.12], -40)
    m.pivot = saved
    m.box([linkX, y + linkHeight, z], [linkWidth + 0.28, 0.42, run + 0.22], masonry)
    m.box([linkX, y + linkHeight + 0.235, z], [linkWidth + 0.38, 0.083, run + 0.23], bronze)
    const panels = Math.ceil(run / 1.48)
    for (const side of sides) {
      const x = linkX + side * (linkWidth / 2 - 0.075)
      for (const h of [0.31, 2.52, 3.01]) m.box([x, y + h, z], [0.12, 0.092, run], bronze)
      for (let i = 0; i <= panels; i++) {
        const v = z + (i / panels - 0.5) * run
        m.box([x, y + 1.56, v], [0.21, 3.29, 0.095], lacquer)
        m.box([x + side * 0.11, y + 1.56, v], [0.04, 3.29, 0.042], bronze)
      }
    }
    // Pilasters return into both host walls and carry the two chords past the joint.
    for (const end of sides) {
      const v = z + end * (run / 2 - wayKit.jambInset)
      const top = y + linkHeight + 0.22,
        bottom = base - linkDepth / 2
      m.box(
        [linkX, (top + bottom) / 2, v],
        [linkWidth + 0.31, top - bottom, wayKit.jambDepth],
        masonry,
      )
      for (const s of sides) {
        const x = linkX + s * (linkWidth / 2 + 0.18)
        m.box([x, (top + bottom) / 2, v], [0.086, top - bottom, 0.38], bronze)
        m.box([x + s * 0.05, y + 1.58, v], [0.034, 2.35, 0.147], opal)
      }
      for (const h of [base, deck, top - 0.24])
        m.box([linkX, h, v], [linkWidth + 0.54, 0.31, 1.21], bronze)
    }
    for (let j = -2; j <= 2; j++) {
      const v = z + (j * run) / 5
      m.box([linkX, base - 0.48, v], [linkWidth - 0.16, 0.16, 0.49], bronze)
      m.box([linkX, base - 0.572, v], [1.84, 0.045, 0.23], opal)
    }
  }
}

/** Plant on the raised parapets only, using an independent stream for the outward face. */
export function streetGarden(garden: PortGarden, c: Court) {
  const w = c.way,
    bays = galleryBays(w),
    pitch = (2 * w.extent) / bays
  const rng = new Rng(hash(c.seed, 6287))
  const { long, base, centre, run } = gallerySpan(w)
  if (long)
    for (const s of sides) {
      const sill = base + linkDepth / 2 + 0.3
      for (let j = -10; j <= 10; j++) {
        const v = s * centre + (j * (run - 2)) / 20
        const x = linkX + linkWidth / 2
        garden.spray(
          rng.int(3),
          [x - 0.3, sill, v],
          [0.15, rng.range(0.52, 1.32), 0.17],
          1.22,
          1.57,
          1.17,
        )
        if (j % 2 === 0)
          garden.spray(3, [x, sill, v], [0.19, -rng.range(0.85, 2.34), 0.22], 0.97, 1.57, 1.05)
      }
    }
  for (let j = -bays * 3 + 1; j < bays * 3; j++) {
    const v = (j * pitch) / 6
    garden.spray(
      rng.int(3),
      [galleryBack(w, v) - 0.44, w.high + 0.31, v],
      [0.08, rng.range(0.43, 1.02), 0.09],
      1.15,
      1.57,
      1.06,
    )
  }
  for (let floor = Math.ceil((w.low + 0.65) / 4.2); floor * 4.2 < w.high - 0.62; floor++) {
    if (floor % 3 !== 0) continue
    for (let i = 0; i < bays; i++) {
      if (rng.int(5) === 0) continue
      const z = (i + 0.5) * pitch - w.extent
      for (let k = -3; k <= 3; k++) {
        const v = z + (k * pitch) / 9,
          x = galleryBack(w, v)
        garden.spray(
          rng.int(3),
          [x + 0.19, floor * 4.2 + 0.4, v],
          [0.08, rng.range(0.48, 1.21), 0.09],
          1.22,
          1.57,
          1.17,
        )
        if (k % 2 === 0)
          garden.spray(
            3,
            [x + 0.35, floor * 4.2 + 0.46, v],
            [0.06, -rng.range(0.65, 1.91), 0.22],
            0.91,
            1.57,
            1.05,
          )
      }
    }
  }
}
