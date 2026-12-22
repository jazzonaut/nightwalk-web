// Articulated night liner. Side pods sit outside the four metre passenger saloon.
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { worldgen } from '../../core/config.ts'
import { courtKit } from '../../core/sky-courts.ts'
import { Metalwork, sides, warm, steel, slate, bulb, red } from '../metalwork.ts'
import { bronze, lacquer, opal, timber, coachLamp } from './moonport-fixtures.ts'

function shell(w: number, h: number, d: number, r: number) {
  const shape = new RoundedBoxGeometry(w, h, d, 2, r)
  shape.setIndex(Array.from({ length: shape.attributes.position.count }, (_, i) => i))
  return shape
}
const w = courtKit.lane,
  d = worldgen.moonport.car_length_m
const roof = shell(w, 0.48, d - 0.14, 0.22)
const skirt = shell(w, 0.49, d - 0.11, 0.22)
const turbine = shell(0.62, 0.95, d * 0.62, 0.29)
const lounge = shell(0.44, 0.8, d - 0.32, 0.17)
const seat = shell(0.62, 0.19, 1, 0.081)
const back = shell(0.14, 0.68, 1, 0.065)

/** Two open-ended cars share a centre aisle. Y zero is the passenger floor, in metres. */
export function skyLiner(style: number) {
  const m = new Metalwork(),
    paint = [0x304884, 0x16695d, 0x942a27][style]
  m.box([0, -0.17, 0], [w - 0.28, 0.34, d * 2], lacquer)
  m.box([0, 0.007, 0], [w - 1.42, 0.022, d * 2], timber)
  m.box([0, 3.33, 0], [w - 0.44, 0.26, d * 2], steel)
  for (const s of sides) {
    const z = (s * d) / 2
    m.part(roof, [0, 3.48, z], [1, 1, 1], paint)
    m.part(skirt, [0, -0.24, z], [1, 1, 1], paint)
    for (const a of sides) {
      const x = a * (w / 2 - 0.15)
      m.part(lounge, [x - a * 0.09, 0.36, z], [1, 1, 1], paint)
      m.part(turbine, [x + a * 0.39, -0.21, z], [1, 1, 1], slate)
      for (const offset of [-1, 1]) {
        const u = z + offset * d * 0.195
        m.drum([x + a * 0.38, -0.64, u], 0.32, 0.19, bronze)
        m.drum([x + a * 0.38, -0.74, u], 0.24, 0.19, bulb)
        m.drum([x + a * 0.38, -0.85, u], 0.16, 0.038, lacquer)
      }
      for (const y of [0.04, 0.18, 0.74, 2.88, 3.23])
        m.box(
          [x + a * 0.175, y, z],
          [0.07, 0.064, d - 0.48],
          y === 0.74 || y === 2.88 ? warm : bronze,
        )
      for (let j = 0; j <= 4; j++) {
        const u = z + (j * 0.25 - 0.5) * (d - 0.33)
        m.box([x, 1.96, u], [0.16, 2.52, 0.11], bronze)
        m.box([x, 2.84, u], [0.23, 0.17, 0.22], lacquer)
      }
      for (let j = 0; j < 4; j++) {
        const u = z + ((j - 1.5) * (d - 0.46)) / 4
        m.part(seat, [x - a * 0.35, 0.6, u], [1, 1, (d - 0.68) / 4], 0x733848)
        m.part(back, [x - a * 0.105, 0.97, u], [1, 1, (d - 0.68) / 4], 0x733848)
        m.box([x - a * 0.32, 0.3, u], [0.56, 0.6, (d - 0.62) / 4], lacquer)
        m.box([x - a * 0.59, 2.99, u], [0.064, 0.42, 0.071], bronze)
        coachLamp(m, x - a * 0.59, 2.74, u)
      }
      for (const t of sides) {
        const u = z + t * d * 0.38
        m.box([x - a * 0.44, 1.79, u], [0.06, 2.78, 0.057], bronze)
      }
      m.box([x - a * 0.6, 3.1, z], [0.81, 0.06, d - 0.2], timber)
      m.box([x - a * 0.74, 0.024, z], [0.04, 0.018, d], bronze)
      m.box([x, 0.32, s * d], [0.24, 0.17, 0.1], s > 0 ? bulb : red)
    }
    for (let k = -2; k <= 2; k++) m.box([0, 3.14, z + k * d * 0.176], [w * 0.32, 0.12, 0.19], opal)
    m.box([0, 0.022, s * (d - 0.08)], [w - 0.1, 0.03, 0.096], warm)
    m.box([0, 3.49, s * d], [2.62, 0.45, 0.16], lacquer)
    for (const a of sides) m.box([a * 0.99, 3.5, s * (d + 0.086)], [0.32, 0.091, 0.044], warm)
  }
  return m.build()
}
