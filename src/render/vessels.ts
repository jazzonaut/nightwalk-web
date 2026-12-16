import { Color } from 'three'
import { StreetKit, amber, teal, iron, concrete, wood, signPier, V } from './streetKit.ts'
import { type Route } from './harbour.ts'
import { sidewalkTop } from './pavement.ts'
import { banksAt } from '../core/waterways.ts'
const hazard = new Color('#ff9033'),
  rope = new Color('#c5ae80'),
  cap = new Color('#aac5d4')
const hull = new Color('#282f48'),
  paint = new Color('#798392'),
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
    const cylinder = (a: number, y: number, b: number, d: number, h: number, color: Color) =>
      k.cylinder(x + a, y, z + s * b, d, h, color)
    for (let i = 0; i < 52; i++) {
      const b = 0.17 + i * 0.255
      box(0, sidewalkTop, b, 3.82, 0.08, 0.244, wood)
      if (i % 2 === 0) for (const a of [-1.46, 1.46]) box(a, 0.496, b, 0.083, 0.013, 0.057, cap)
    }
    for (const a of [-1.85, 1.85]) {
      box(a, 0.52, 6.6, 0.095, 0.06, 13.2, hazard)
      box(a, 0.22, 6.6, 0.22, 0.115, 13.36, paint)
    }
    // Sagging hawsers leave both passenger gates open on the ferry side.
    for (const [start, end] of [
      [1, 6],
      [6, 12.8],
    ]) {
      let prev = new V(x + 1.74, 1.25, z + s * start)
      for (let i = 1; i <= 8; i++) {
        const u = i / 8
        const next = new V(x + 1.74, 1.25 - 1.38 * u * (1 - u), z + s * (start + (end - start) * u))
        k.bar(prev, next, 0.046, rope)
        prev = next
      }
    }
    for (const b of [1, 6, 12.8]) {
      for (const a of [-1.74, 1.74]) {
        cylinder(a, 0.68, b, 0.315, 1.36, hull)
        cylinder(a, 0.55, b, 0.43, 0.13, iron)
        cylinder(a, 1.19, b, 0.35, 0.065, hazard)
        cylinder(a, 1.39, b, 0.295, 0.14, warm)
        cylinder(a, 1.49, b, 0.36, 0.07, paint)
      }
    }
    for (const a of [-1.58, 1.58]) box(a, 2, 5, 0.14, 3.2, 0.14, concrete)
    box(0, 3.26, 5, 3.4, 0.87, 0.16, teal, signPier)
    box(0, 3.8, 5, 3.83, 0.17, 1.13, iron)
    box(0, 3.69, 5, 3.51, 0.05, 1.04, warm)
    // Slatted waiting bench, ticket validator and non-slip end nosing.
    for (const b of [2.34, 3.86]) {
      box(1.23, 0.685, b, 0.52, 0.39, 0.078, iron)
      box(1.47, 1.09, b, 0.069, 0.72, 0.08, paint)
    }
    for (let i = 0; i < 4; i++) {
      box(1.03 + i * 0.12, 0.92, 3.1, 0.107, 0.07, 1.84, wood)
      box(1.41, 1.05 + i * 0.114, 3.1, 0.058, 0.098, 1.84, wood)
    }
    cylinder(-1.29, 1.03, 4.51, 0.123, 1.06, paint)
    box(-1.29, 1.6, 4.51, 0.42, 0.51, 0.24, hull)
    box(-1.29, 1.67, 4.38, 0.32, 0.19, 0.035, teal)
    box(-1.29, 1.49, 4.38, 0.19, 0.035, 0.04, hazard)
    for (let i = 0; i < 13; i++)
      box((i - 6) * 0.276, 0.5, 13.19, 0.272, 0.02, 0.18, i % 2 ? iron : hazard)
    for (const a of [-1.56, 1.56]) {
      box(a, 0.26, 13.4, 0.42, 0.35, 0.19, hull)
      box(a, 1.31, 5, 0.24, 0.13, 0.24, hazard)
      k.bar(new V(x + a, 2.31, z + s * 5), new V(x + a * 0.53, 2.9, z + s * 5), 0.094, paint)
    }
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
