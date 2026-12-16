import { Color } from 'three'
import { StreetKit, amber, teal, iron, concrete, wood, signPier, V } from './streetKit.ts'
import { type Route, sailing } from './harbour.ts'
import { sidewalkTop } from './pavement.ts'
import { banksAt } from '../core/waterways.ts'
const hull = new Color('#282f48'),
  paint = new Color('#798392'),
  port = new Color(1.25, 0.038, 0.014),
  starboard = new Color(0.03, 0.84, 0.37),
  warm = amber.clone().multiplyScalar(0.58)
export function pier(k: StreetKit, r: Route, id: number) {
  const x = r.x + 4.25
  const banks = banksAt(id, x)
  for (const s of [-1, 1]) {
    const z = s === 1 ? banks.low : banks.high
    const box = (
      a: number,
      y: number,
      b: number,
      w: number,
      h: number,
      d: number,
      c: Color,
      kind = 0,
    ) => k.box(x + a, y, z + s * b, w, h, d, c, kind)
    box(0, sidewalkTop - 0.18, 6.4, 3.9, 0.38, 14.2, iron)
    for (let i = 0; i < 26; i++) box(0, sidewalkTop, 0.3 + i * 0.51, 3.82, 0.08, 0.48, wood)
    for (const b of [1, 6, 12.8]) {
      for (const a of [-1.74, 1.74]) {
        box(a, 0.68, b, 0.31, 1.36, 0.31, hull)
        box(a, 1.39, b, 0.33, 0.14, 0.33, warm)
      }
    }
    for (const a of [-1.58, 1.58]) box(a, 2, 5, 0.14, 3.2, 0.14, concrete)
    box(0, 3.26, 5, 3.4, 0.87, 0.16, teal, signPier)
    box(0, 3.8, 5, 3.83, 0.17, 1.13, iron)
    box(0, 3.69, 5, 3.51, 0.05, 1.04, warm)
    box(1.74, 1.23, 7, 0.1, 0.1, 11.9, concrete)
    // Tied skiff on the outside of the passenger jetty.
    if (!r.cargo && s < 0) {
      box(3, 0.28, 9, 1.6, 0.51, 4.4, hull)
      for (const side of [-1, 1]) {
        box(3 + side * 0.76, 0.61, 9, 0.12, 0.24, 4.5, wood)
        box(3, 0.58, 9 + side * 1.1, 1.44, 0.12, 0.42, concrete)
      }
      box(3, 0.78, 11, 0.59, 0.82, 0.4, iron)
      box(3, 2, 8, 0.065, 3.1, 0.065, paint)
      k.bar(new V(x + 3, 3.4, z + s * 8), new V(x + 3, 0.7, z + s * 11), 0.028, concrete)
    }
  }
}
export function vessel(k: StreetKit, r: Route, t: number) {
  const p = sailing(r, t)
  const y = 0.05 * Math.sin(t * 1.6 + r.phase * 9)
  const part = (a: number, b: number, c: number, w: number, h: number, d: number, color: Color) =>
    k.box(p.x + a, y + b, p.z + c, w, h, d, color)
  // Double-ended ferries reverse without turning in the narrow berth.
  const long = p.length
  part(0, 0.39, 0, 4.2, 1.02, long, hull)
  part(0, 0.96, 0, 4.34, 0.14, long, paint)
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++)
      part(0, 0.56, s * (long / 2 + 0.23 + i * 0.46), 3.96 - i * 0.86, 0.87, 0.47, hull)
    part(s * 2.11, 0.66, 0, 0.1, 0.12, long, teal)
    part(s * 1.78, 1.1, -long * 0.46, 0.13, 0.39, 0.13, iron)
    part(s * 1.78, 1.37, -long * 0.46, 0.22, 0.36, 0.23, s > 0 ? port : starboard)
  }
  const z = r.cargo ? 4.9 : 0,
    d = r.cargo ? 3.1 : 8.15
  part(0, 1.46, z, 3.5, 0.86, d, paint)
  part(0, 2.43, z, 3.4, 1.13, d - 0.14, iron)
  for (const s of [-1, 1]) {
    const count = r.cargo ? 3 : 8
    for (let i = 0; i < count; i++)
      part(
        1.71 * s,
        2.43,
        z + d * ((i + 0.5) / count - 0.5),
        0.07,
        0.77,
        d / count - 0.17,
        i % 4 === 1 ? concrete : warm,
      )
    for (let i = -1; i <= 1; i++) part(i, 2.43, z + s * (d / 2 - 0.05), 0.86, 0.78, 0.085, warm)
  }
  part(0, 3.08, z, 3.89, 0.23, d + 0.27, hull)
  part(0, 3.27, z, 3.4, 0.14, d, paint)
  part(0, 4.14, z, 0.12, 1.74, 0.12, concrete)
  part(0, 4.54, z, 1.77, 0.13, 0.14, paint)
  part(0, 5, z, 0.24, 0.26, 0.24, amber)
  if (r.cargo)
    for (let i = 0; i < 3; i++) {
      const offset = -5.1 + i * 2.9
      part(0, 2.04, offset, 3.48, 2, 2.78, i === 1 ? concrete : wood)
      for (let j = -2; j <= 2; j++) part(0, 2.06, offset + j * 0.51, 3.56, 1.89, 0.08, iron)
    }
  return p
}
