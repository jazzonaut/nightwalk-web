// Longitudinal steel box girders, suspended lamps and signalised junctions.
import { BufferGeometry, Float32BufferAttribute } from 'three'
import { worldgen } from '../../core/config.ts'
import { taper } from '../../core/skyway-access.ts'
import { corner } from '../../core/skyway-layout.ts'
import { type WayBlock, type RoadStrip } from '../../core/skyway-network.ts'
import { wayKit } from '../../core/skyway.ts'
import { Metalwork, sides, warm } from '../metalwork.ts'
import { bronze, lacquer, opal } from './moonport-fixtures.ts'

const { edge, lip } = wayKit
const paving = -38,
  stone = -35
// Vertices follow the same grade samples used by tyres. The two road halves
// meet at the paint edges, so road stripes have no coincident asphalt below.
function span(m: Metalwork, b: WayBlock, strip: RoadStrip) {
  const { points, across } = strip
  function surface(x: number, y: number, u: number, v: number, paint: number, guard = false) {
    const pos = [],
      index = []
    for (let i = 0; i < points.length; i++) {
      const p = points[i],
        a = p.x - b.x,
        c = p.z - b.z
      if (across) pos.push(a, p.y + y, c - x, a, p.y + v, c - u)
      else pos.push(a + x, p.y + y, c, a + u, p.y + v, c)
      const k = 2 * i
      if (i && !(guard && b.access && a > taper.join && a <= taper.fork))
        index.push(k - 2, k, k - 1, k - 1, k, k + 1)
    }
    const shape = new BufferGeometry()
    shape.setAttribute('position', new Float32BufferAttribute(pos, 3))
    shape.setIndex(index)
    shape.computeVertexNormals()
    m.part(shape, [0, 0, 0], [1, 1, 1], paint)
  }
  surface(-0.057, 0, 0.057, 0, across ? -42 : -39)
  surface(edge, -1.14, -edge, -1.14, stone)
  for (const s of sides) {
    const band = (a: number, y: number, c: number, v: number, color: number) =>
      s > 0
        ? surface(a, y, c, v, color, a >= edge - lip && c >= edge - lip)
        : surface(-c, v, -a, y, color, a >= edge - lip && c >= edge - lip)
    band(0.057, 0, edge - 0.53, 0, paving)
    band(edge - 0.53, 0, edge - 0.435, 0, 0xeac385)
    band(edge - 0.435, 0, edge - lip, 0, paving)
    if (b.access) band(edge - lip, -0.02, edge, -0.02, paving)
    band(edge - lip, 0, edge - lip, 0.36, stone)
    band(edge - lip, 0.36, edge, 0.36, bronze)
    band(edge, 0.36, edge, -0.85, stone)
    band(edge, -0.85, edge, -0.93, bronze)
    band(edge, -0.93, edge, -1.14, lacquer)
    band(edge - 0.12, 0.86, edge - 0.12, 0.95, lacquer)
    band(edge - 0.12, 0.95, edge, 0.95, bronze)
    band(edge, 0.95, edge, 0.86, lacquer)
    band(edge, 0.86, edge - 0.12, 0.86, bronze)
    for (let i = 0; i < points.length - 1; i += 2) {
      const p = points[i],
        offset = s * (edge - 0.07)
      if (b.access && p.x - b.x > taper.join && p.x - b.x < taper.fork) continue
      const x = p.x - b.x + (across ? 0 : offset),
        z = p.z - b.z - (across ? offset : 0)
      m.box([x, p.y + 0.6, z], [0.108, 0.63, 0.108], lacquer)
      if (i % 4 === 0 && (i % 24 < 12 || i === points.length - 2)) {
        m.box([x, p.y + 1.09, z], [0.19, 0.3, 0.19], opal)
        m.box([x, p.y + 1.26, z], [0.24, 0.06, 0.24], bronze)
      }
      if (i % 24 === 0) {
        m.box([x, p.y - 0.65, z], [0.26, 0.08, 0.26], warm)
      }
    }
  }
}

function ramps(m: Metalwork, b: WayBlock) {
  const rows = b.access!.rows
  const sign = (x: number, y: number, z: number, post: number, paint: number) => {
    const saved = m.pivot
    m.pivot = [z, y + 4.8]
    m.box([x, y + 2.55, post], [0.16, 5.1, 0.16], bronze)
    m.box([x, y + 5.19, z], [0.26, 0.12, 4.85], lacquer)
    m.box([x, y + 4.8, z], [0.17, 0.68, 4.6], paint)
    m.box([x, y + 4.43, z], [0.21, 0.06, 4.72], bronze)
    m.pivot = saved
  }
  const ramp = rows[9]
  sign(ramp.x, ramp.y, ramp.lane, ramp.outer, -43)
  sign(taper.fork + 10, worldgen.motorway.height_m, -wayKit.lane, -edge + 0.08, -44)
  for (const s of sides) {
    // Use the surface strip winding on one side and mirror the opposite side.
    function face(
      outerA: boolean,
      h: number,
      outerB: boolean,
      k: number,
      finish: number,
      rail = false,
    ) {
      const pos = [],
        indices = []
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i]
        const a = s * (outerA ? r.outer : r.inner),
          q = s * (outerB ? r.outer : r.inner)
        pos.push(r.x, r.y + h, a, r.x, r.y + k, q)
        if (!i || (rail && (i < 4 || (!outerA && r.x > taper.join)))) continue
        const n = i * 2
        if (s > 0) indices.push(n - 2, n - 1, n, n - 1, n + 1, n)
        else indices.push(n - 2, n, n - 1, n - 1, n, n + 1)
      }
      const shape = new BufferGeometry()
      shape.setAttribute('position', new Float32BufferAttribute(pos, 3))
      shape.setIndex(indices)
      shape.computeVertexNormals()
      m.part(shape, [0, 0, 0], [1, 1, 1], finish)
    }
    face(false, 0, true, 0, paving)
    face(true, -0.7, false, -0.7, stone)
    for (const outer of [true, false]) {
      face(outer, outer ? 0 : -0.7, outer, outer ? -0.7 : 0, stone)
      face(outer, 0, outer, 0.8, stone, true)
      face(outer, 0.8, outer, 0, stone, true)
      face(outer, 0.8, outer, 0.88, bronze, true)
      face(outer, 0.88, outer, 0.8, bronze, true)
      for (let i = 5; i < rows.length; i += 6) {
        const r = rows[i]
        if (!outer && r.x > taper.join) break
        const z = s * (outer ? r.outer : r.inner)
        m.box([r.x, r.y + 0.46, z], [0.16, 0.94, 0.16], lacquer)
        m.box([r.x, r.y + 1, z], [0.19, 0.18, 0.19], opal)
      }
    }
  }
}

function junction(m: Metalwork) {
  const y = worldgen.motorway.height_m
  m.box([0, y - 0.57, 0], [corner * 2, 1.14, corner * 2], paving)
  for (const a of sides)
    for (const d of sides) {
      const mid = (corner + edge) / 2
      for (const across of [false, true]) {
        const x = a * (across ? mid : corner),
          z = d * (across ? corner : mid)
        const w = across ? corner - edge : 0.16,
          h = across ? 0.16 : corner - edge
        m.box([x, y + 0.42, z], [w, 0.84, h], stone)
        m.box([x, y + 0.89, z], [w + 0.03, 0.1, h + 0.03], bronze)
      }
      m.box([a * corner, y + 1, d * corner], [0.24, 0.35, 0.24], opal)
    }
  for (const a of sides) {
    // Stop bars on the inbound lanes only.
    m.box([a * (corner - 0.21), y + 0.015, -a * wayKit.lane], [0.23, 0.03, 2.7], 0xf2dfa0)
    m.box([a * wayKit.lane, y + 0.015, a * (corner - 0.21)], [2.7, 0.03, 0.23], 0xf2dfa0)
  }
}
/** One reusable mesh in local block metres. Heights remain in world metres. */
export function wayMesh(b: WayBlock) {
  const m = new Metalwork()
  for (const strip of b.strips) span(m, b, strip)
  if (b.access) ramps(m, b)
  if (b.crossing) junction(m)
  return m.build()
}
