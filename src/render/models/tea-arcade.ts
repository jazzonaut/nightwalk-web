// Swept timber, canvas and brass trim in local metres for the west market.
import { BoxGeometry, CatmullRomCurve3, TubeGeometry, Vector3 } from 'three'
import { courtKit, teaBays, type Court } from '../../core/sky-courts.ts'
import { Metalwork, sides, type Point } from '../metalwork.ts'
import { bronze, lacquer, opal, timber } from './moonport-fixtures.ts'

const { teaBay: bay, teaPost: post } = courtKit
const unit: Point = [1, 1, 1]
const bow = (z: number) => 0.13 - 0.25 * ((2 * z) / bay) ** 2

// Keep the rear edge fixed inside the cabinets. Only the public edge bows out.
function curvedBoard(width: number, height: number, depth: number, solid = false) {
  const board = new BoxGeometry(width, height, depth, 1, 1, 24)
  const p = board.attributes.position
  for (let i = 0; i < p.count; i++) {
    const shift = solid && p.getX(i) < 0 ? 0 : bow(p.getZ(i))
    p.setX(i, p.getX(i) + shift)
  }
  board.computeVertexNormals()
  return board
}
const base = curvedBoard(1.8, 1.12, bay - 0.08, true)
const slab = curvedBoard(2.05, 0.12, bay - 0.03, true)
const cove = curvedBoard(0.052, 0.045, bay - 0.09)
const shelf = curvedBoard(1.04, 0.073, 5.68, true)
const edge = curvedBoard(0.05, 0.074, 5.68)

/** Align the front of a stall with the nominal contact face to within 13 cm. */
export function teaCounter(m: Metalwork, y: number, z: number) {
  m.part(base, [-12, y + 0.56, z], unit, lacquer)
  m.part(slab, [-12, y + 1.12, z], unit, timber)
  m.part(cove, [-11.085, y + 0.99, z], unit, opal)
  m.part(cove, [-10.978, y + 1.094, z], unit, bronze)
}

/** Bowed shelf with a contrasting brass lip, aligned with its stock. */
export function displayShelf(m: Metalwork, y: number, z: number) {
  m.part(shelf, [-12.37, y, z], unit, timber)
  m.part(edge, [-11.84, y, z], unit, bronze)
}

const stripes = 17,
  pitch = (bay - 0.05) / stripes
// A continuous quarter-round awning with a scalloped drop at each stripe.
function canvas(index: number, hem: boolean) {
  const piece = new BoxGeometry(0.034, 1, pitch, 1, hem ? 1 : 10, hem ? 8 : 1)
  const p = piece.attributes.position
  for (let i = 0; i < p.count; i++) {
    const t = 0.5 - p.getY(i),
      u = p.getZ(i),
      v = u + index * pitch
    const radius = 0.91 + p.getX(i),
      a = (t * Math.PI) / 2
    const scallop = 0.109 * Math.cos((Math.PI * u) / pitch)
    const start = -11.13 + bow(v)
    if (hem) p.setXYZ(i, start + radius, 2.77 - t * (0.12 + scallop), v)
    else
      p.setXYZ(
        i,
        start + radius * Math.sin(a),
        2.77 + 0.49 * Math.cos(a) + p.getX(i) * Math.cos(a),
        v,
      )
  }
  // Increasing local Y traverses the profile toward the building.
  piece.computeVertexNormals()
  return piece
}
const fabric = Array.from({ length: stripes }, (_, k) => {
  const j = k - (stripes - 1) / 2
  return { j, cloth: canvas(j, false), drop: canvas(j, true) }
})

/** Striped silk, fluted bar fronts and gilt canvas seams in each six-metre bay. */
export function valance(m: Metalwork, y: number, z: number, tint: number) {
  for (const { j, cloth, drop } of fabric) {
    const finish = j % 2 ? tint : 0xf4cb8a
    m.part(cloth, [0, y, z], unit, finish)
    m.part(drop, [0, y, z], unit, finish)
    const v = j * pitch
    m.box([-11.081 + bow(v), y + 0.54, z + v], [0.049, 0.87, 0.027], bronze)
  }
  m.part(cove, [-10.22, y + 2.775, z], unit, bronze)
}

function arch(radius: number, rise: number, thickness: number) {
  const points = Array.from({ length: 33 }, (_, i) => {
    const angle = (Math.PI * i) / 32
    return new Vector3(0, 2.26 + rise * Math.sin(angle), radius * Math.cos(angle))
  })
  return new TubeGeometry(new CatmullRomCurve3(points), 32, thickness, 8)
}
const outer = arch(bay / 2, 1.66, 0.073),
  inner = arch(bay / 2 - 0.16, 1.38, 0.034)

/** Brass voussoirs follow a pair of nested ellipses between consecutive columns. */
export function arcadeArch(m: Metalwork, y: number, z: number) {
  const root: Point = [post, y, z]
  m.part(outer, root, unit, bronze)
  m.part(inner, root, unit, bronze)
  for (let i = 1; i < 16; i++) {
    const angle = (Math.PI * i) / 16,
      h = Math.sin(angle),
      u = Math.cos(angle)
    m.rod(
      [post, y + 2.26 + h * 1.38, z + u * (bay / 2 - 0.16)],
      [post, y + 2.26 + h * 1.66, z + (u * bay) / 2],
      0.019,
      bronze,
    )
  }
  for (const s of sides) {
    m.box([post + s * 0.044, y + 3.777, z], [0.12, 0.315, 0.315], bronze, Math.PI / 4)
    m.box([post + s * 0.11, y + 3.777, z], [0.027, 0.203, 0.203], opal, Math.PI / 4)
  }
}

/** Continuous curving brass border. Keep both ends within the two handrails. */
export function fanWalk(m: Metalwork, c: Court) {
  const count = teaBays(c)
  if (!count) return
  const span = count * bay,
    y = c.market + 0.014
  const axis = (z: number) => -courtKit.walk - 0.4 + 0.67 * Math.cos((z * Math.PI * 2) / span)
  for (const s of sides) {
    const steps = count * 12
    const strip = new BoxGeometry(0.033, 0.016, span, 1, 1, steps)
    const p = strip.attributes.position
    for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) + axis(p.getZ(i)) + s * 0.445)
    strip.computeVertexNormals()
    m.part(strip, [0, y, 0], unit, bronze)
  }
  for (let i = 0; i < count * 3; i++) {
    const z = ((i + 0.5) * bay) / 3 - span / 2
    const heading = Math.atan2(axis(z + 0.01) - axis(z - 0.01), 0.02)
    for (let k = -4; k <= 4; k++) {
      const a = heading + k * 0.29
      m.box(
        [axis(z) + 0.19 * Math.sin(a), y, z + 0.19 * Math.cos(a)],
        [0.044, 0.02, 0.38],
        bronze,
        0,
        a,
      )
    }
  }
}
