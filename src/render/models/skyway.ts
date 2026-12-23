// Continuous sweep meshes for S30's curved residential galleries and motor decks.
import { BufferGeometry, Float32BufferAttribute } from 'three'
import { streetElevation, streetGarden, galleryBridges } from './gallery-exterior.ts'
import {
  axis,
  frontage,
  galleryBack,
  galleryBays,
  verge,
  wayKit,
  type Skyway,
} from '../../core/skyway.ts'
import { courtKit, type Court } from '../../core/sky-courts.ts'
import { Metalwork, sides, warm } from '../metalwork.ts'
import { bronze, lacquer, opal } from './moonport-fixtures.ts'
import type { PortGarden } from './port-garden.ts'
import { Rng, hash } from '../../core/seed.ts'

const masonry = -35,
  asphalt = -38,
  stripe = -39,
  apartments = -56
type Curve = (z: number) => number

// Each strip has a single exterior skin. Adjacent strips share their exact
// boundary rather than layering decals and coplanar boxes along the curve.
function ribbon(
  m: Metalwork,
  span: number,
  steps: number,
  a: Curve,
  b: Curve,
  y0: number,
  y1: number,
  paint: number,
) {
  const pos = [],
    index = []
  for (let j = 0; j <= steps; j++) {
    const z = ((j * 2) / steps - 1) * span
    pos.push(a(z), y0, z, b(z), y1, z)
    const i = 2 * j
    if (j < steps) index.push(i, i + 2, i + 1, i + 1, i + 2, i + 3)
  }
  const mesh = new BufferGeometry()
  mesh.setAttribute('position', new Float32BufferAttribute(pos, 3))
  mesh.setIndex(index)
  mesh.computeVertexNormals()
  m.part(mesh, [0, 0, 0], [1, 1, 1], paint)
}

function avenue(m: Metalwork, w: Skyway) {
  const y = w.floor
  const steps = Math.ceil(w.gap) * 2
  const strip = (a: Curve, b: Curve, h: number, k: number, finish: number) =>
    ribbon(m, w.gap, steps, a, b, y + h, y + k, finish)
  const edge =
    (side: number, inset = 0) =>
    (z: number) =>
      axis(w, z) + side * (verge(w, z) - inset)
  const centre = (s: number) => (z: number) => axis(w, z) + s * 0.057
  strip(centre(-1), centre(1), 0, 0, stripe)
  // Taper the underside into the kerbs. Keep the deck and road surface
  // at their full width and the central spine at its original depth.
  const shoulder = 1.16
  strip(edge(1, shoulder), edge(-1, shoulder), -wayKit.slab, -wayKit.slab, masonry)
  for (const s of sides) {
    const rim = edge(s),
      inner = edge(s, wayKit.lip)
    const horizontal = (a: Curve, b: Curve, h: number, paint: number) =>
      strip(s < 0 ? b : a, s < 0 ? a : b, h, h, paint)
    const wall = (curve: Curve, lo: number, hi: number, finish: number, sign = s) =>
      strip(curve, curve, sign > 0 ? hi : lo, sign > 0 ? lo : hi, finish)
    horizontal(centre(s), edge(s, 0.53), 0, asphalt)
    horizontal(edge(s, 0.53), edge(s, 0.435), 0, 0xeac385)
    horizontal(edge(s, 0.435), inner, 0, asphalt)
    if (s > 0) strip(rim, edge(s, shoulder), -0.39, -wayKit.slab, lacquer)
    else strip(edge(s, shoulder), rim, -wayKit.slab, -0.39, lacquer)
    wall(rim, -0.39, -0.33, bronze)
    wall(rim, -0.33, 0.26, masonry)
    wall(inner, 0, 0.26, masonry, -s)
    horizontal(inner, rim, 0.26, bronze)
    for (const h of [0.48, 0.91]) {
      const outer = edge(s, 0.034),
        back = edge(s, 0.11)
      wall(outer, h - 0.04, h + 0.04, lacquer)
      wall(back, h - 0.04, h + 0.04, lacquer, -s)
      horizontal(back, outer, h + 0.04, bronze)
      horizontal(outer, back, h - 0.04, bronze)
    }
    const posts = Math.ceil(w.gap / 1.35)
    for (let j = -posts; j <= posts; j++) {
      const z = (j * w.gap) / posts,
        x = rim(z) - s * 0.08
      m.box([x, 0.59 + y, z], [0.12, 0.73, 0.11], lacquer)
      if (j % 3 === 0 && (Math.abs(j) % 18 < 9 || Math.abs(j) > posts - 4)) {
        m.box([x, y + 1.06, z], [0.2, 0.27, 0.19], opal)
        m.box([x, y + 1.22, z], [0.23, 0.066, 0.23], bronze)
      }
    }
  }
}

// The road slab stops at the inner wall. A folded skirt covers its ends
// down to the bearing, with a bronze drip edge above the market arch.
function motorPortal(m: Metalwork, w: Skyway, s: number) {
  const { edge, apron, portalHalfWidth, portalRise, slab } = wayKit
  const face = s * (w.hall + courtKit.half)
  const span = portalHalfWidth - edge
  const centre = (portalHalfWidth + edge) / 2
  const teal = 0x256065
  function panel(
    x: number,
    y: number,
    offset: number,
    width: number,
    height: number,
    depth: number,
    finish: number,
  ) {
    m.box([x, w.floor + y, face + s * offset], [width, height, depth], finish)
  }

  // A stepped lintel masks the seam between the headhouse and its soffit.
  panel(0, portalRise + 0.2, 0.04, 2 * portalHalfWidth, 0.4, 0.32, lacquer)
  panel(0, portalRise + 0.39, 0.1, 2 * portalHalfWidth, 0.07, 0.36, bronze)
  panel(0, portalRise + 0.06, 0.21, 2 * edge, 0.1, 0.12, bronze)
  for (const a of sides) {
    const u = a * centre
    panel(u, -slab / 2, 0.01, span, slab, 0.18, masonry)
    // Return the skirt on the court side beneath the wider turn apron.
    panel(
      (a * (apron + portalHalfWidth)) / 2,
      -slab / 2,
      -2 * courtKit.half + 0.06,
      portalHalfWidth - apron,
      slab,
      0.16,
      masonry,
    )
    panel(u, 0.11 - slab, 0.08, span, 0.09, 0.16, bronze)
    panel(u, 0.16, 0.09, span, 0.37, 0.22, lacquer)
    panel(u, 0.38, 0.11, span, 0.075, 0.24, bronze)
    // Deep green glazed returns frame a recessed brass ventilation screen.
    for (const end of sides) {
      const x = u + end * (span / 2 - 0.37)
      panel(x, 2.29, 0.1, 0.74, 3.8, 0.26, teal)
      panel(x, 2.29, 0.24, 0.43, 3.64, 0.12, lacquer)
      panel(x, 2.29, 0.31, 0.22, 3.25, 0.075, bronze)
      panel(x, 2.29, 0.36, 0.115, 2.74, 0.06, opal)
    }
    const opening = span - 1.48
    panel(u, 2.29, 0.02, opening, 3.78, 0.13, lacquer)
    panel(u, 2.28, 0.095, opening - 0.26, 3.27, 0.065, teal)
    for (let i = -5; i <= 5; i++) {
      const height = 2.98 - 0.17 * Math.abs(i)
      panel(u + (i * (opening - 0.64)) / 10, 2.28, 0.14, 0.08, height, 0.13, bronze)
    }
    for (const level of [0.64, 3.92]) panel(u, level, 0.15, opening - 0.18, 0.09, 0.11, bronze)

    // Continue the dado and ribs down the inside of the hall.
    const z = s * w.hall
    for (const height of [0.41, 3.87]) {
      m.box([a * apron, w.floor + height, z], [0.16, 0.13, 2 * courtKit.half - 0.16], bronze)
    }
    for (let i = -2; i <= 2; i++) {
      const v = z + 2 * i
      m.box([a * apron, w.floor + portalRise / 2, v], [0.22, 3.4, 0.28], lacquer)
      m.box([a * (apron - 0.115), w.floor + portalRise / 2, v], [0.06, 2.47, 0.085], opal)
    }
  }
}

function terminal(m: Metalwork, w: Skyway, s: number) {
  motorPortal(m, w, s)
  const y = w.floor,
    z = s * w.hall
  // Light the two through lanes below the old station lintel.
  for (const a of sides) {
    m.box([a * 5.61, y + 2.06, z - s * 5.82], [0.28, 4.12, 0.39], bronze)
    m.box([a * 5.6, y + 1.91, z - s * 6.03], [0.092, 3.63, 0.045], warm)
    for (let j = -2; j <= 2; j++) {
      m.box([a * 1.76, y + 4.21, z + j * 2], [2.12, 0.12, 0.43], lacquer)
      m.box([a * 1.76, y + 4.12, z + j * 2], [1.83, 0.07, 0.29], opal)
    }
    for (let j = 0; j < 6; j++) {
      const angle = ((j + 0.5) * Math.PI) / 12
      m.box(
        [a * (4.15 + 1.48 * Math.cos(angle)), y + 2.75 + 1.48 * Math.sin(angle), z - s * 5.84],
        [0.28, 0.405, 0.48],
        masonry,
        0,
        0,
        a * angle,
      )
    }
  }
  m.box([0, y + 4.17, z - s * 5.94], [8.46, 0.21, 0.38], bronze)
  m.box([0, y + 4.07, z - s * 6.11], [8.18, 0.066, 0.085], warm)
}

function gallery(m: Metalwork, w: Skyway) {
  const { extent, low, high } = w
  const steps = galleryBays(w) * 12
  const face = (offset: number) => (z: number) => frontage(w, z) + offset
  const rear = (z: number) => galleryBack(w, z)
  const sheet = (a: Curve, b: Curve, lo: number, hi: number, paint: number) =>
    ribbon(m, extent, steps, a, b, lo, hi, paint)
  const y = w.floor,
    outer = face(-wayKit.walk),
    inner = face(-wayKit.walk + 0.1)
  const saved = m.pivot
  const n = Math.ceil(extent / 3.3)
  m.pivot = [(extent - 0.29) / n, low + 0.38]
  sheet(face(0), face(0), low, y, apartments)
  m.pivot = [w.gap, y]
  sheet(face(0), face(0), y, y + 3.4, -40)
  m.pivot = [(extent - 0.29) / n, y + 3.4]
  sheet(face(0), face(0), y + 3.4, high, apartments)
  m.pivot = saved
  sheet(outer, face(0), y, y, masonry)
  sheet(face(0), outer, y - 0.72, y - 0.72, lacquer)
  sheet(outer, outer, y - 0.72, y, masonry)
  sheet(outer, outer, y + 0.94, y + 1.02, bronze)
  sheet(inner, inner, y + 1.02, y + 0.94, lacquer)
  sheet(outer, inner, y + 1.02, y + 1.02, bronze)
  sheet(face(-1.48), face(0), y + 3.46, y + 3.46, bronze)
  sheet(face(0), face(-1.48), y + 3.26, y + 3.26, lacquer)
  sheet(face(-1.48), face(-1.48), y + 3.26, y + 3.46, masonry)
  const posts = Math.ceil(extent / 1.82)
  for (let j = -posts; j <= posts; j++) {
    const z = (j * (extent - 0.065)) / posts,
      x = outer(z) + 0.05
    m.box([x, y + 0.48, z], [0.084, 0.96, 0.092], lacquer)
    if (j % 3 === 0 && (j % 2 === 0 || Math.abs(j) < 5)) {
      m.box([x, y + 1.15, z], [0.14, 0.28, 0.15], opal)
      m.box([x, y + 1.31, z], [0.19, 0.06, 0.19], bronze)
      m.box([x + 1.21, y + 3.22, z], [0.44, 0.09, 0.38], warm)
    }
  }

  m.pivot = [w.extent, 3 * galleryBays(w)]
  sheet(rear, rear, high, low, -51)
  m.pivot = saved
  streetElevation(m, w)
  galleryBridges(m, w)
  sheet(rear, face(0), low, low, masonry)
  sheet(face(0), rear, high, high, masonry)
  sheet(face(0), face(0), high, high + 0.36, lacquer)
  sheet(face(0), face(0.23), high + 0.36, high + 0.36, bronze)
  sheet(face(0.23), face(0.23), high + 0.36, high, masonry)
  for (const side of sides) {
    const x = frontage(w, side * extent)
    for (const h of [0.46, 0.99])
      m.box(
        [x - wayKit.walk / 2, y + h, side * (extent - 0.06)],
        [wayKit.walk, 0.065, 0.09],
        bronze,
      )
  }
  for (let h = low + 0.38; h <= high; h += 4.2) {
    if (h > y - 1.6 && h < y + 3.8) continue
    const wide = Math.round((h - low) / 4.2) % 2 === 0
    const lip = face(wide ? -0.82 : -0.26)
    sheet(lip, lip, h - 0.34, h, masonry)
    sheet(face(0), lip, h - 0.34, h - 0.34, lacquer)
    sheet(lip, face(0), h, h, bronze)
    if (wide) {
      sheet(lip, lip, h, h + 0.26, lacquer)
      sheet(lip, lip, h + 0.26, h + 0.32, bronze)
      for (let j = -5; j <= 5; j++) {
        if ((j + Math.round(h / 4.2)) % 3 !== 0) continue
        const z = (extent * j) / 6
        m.box([lip(z) + 0.28, h - 0.383, z], [0.25, 0.078, 0.42], opal)
      }
    }
  }
  for (let j = -n; j <= n; j++) {
    const z = (j / n) * (extent - 0.29),
      x = frontage(w, z)
    m.box([x, (high + low) / 2, z], [0.45, high - low, 0.39], masonry)
    m.box([x - 0.238, (high + low) / 2, z], [0.05, high - low - 0.14, 0.052], bronze)
  }
}

/** Structural surfaces use the same local alignment as the traffic and contacts. */
export function wayShell(m: Metalwork, c: Court) {
  avenue(m, c.way)
  for (const s of sides) terminal(m, c.way, s)
  gallery(m, c.way)
}

/** Close-range foliage follows the curved lip and has its own decoration stream. */
export function wayGarden(garden: PortGarden, c: Court) {
  streetGarden(garden, c)
  const rng = new Rng(hash(c.seed, 6713))
  const w = c.way
  for (let h = w.low + 0.38; h < w.high - 0.6; h += 8.4) {
    if (h > w.floor - 1.6 && h < w.floor + 3.8) continue
    // Each household tends a different length of the common planter.
    const centre = rng.range(-w.extent * 0.7, w.extent * 0.7)
    for (let z = -w.extent + 0.55; z < w.extent - 0.4; z += rng.range(0.56, 1.05)) {
      const lush = Math.abs(z - centre) < w.extent * 0.22
      if (!lush && Math.abs(z) < w.extent * 0.84) continue
      const x = frontage(w, z)
      const a = Math.atan2(1, (frontage(w, z + 0.1) - frontage(w, z - 0.1)) * 5)
      garden.spray(
        rng.int(3),
        [x - 0.56, h + 0.19, z],
        [-0.14, lush ? rng.range(1.05, 1.88) : rng.range(0.32, 0.91), 0],
        1.34,
        a,
        0.94,
      )
      if (lush || rng.int(4) === 0)
        garden.spray(
          3,
          [x - 0.87, h + 0.28, z],
          [-0.09, -rng.range(0.53, lush ? 2.36 : 1.28), 0],
          1.02,
          a,
          0.8,
        )
    }
  }
}
