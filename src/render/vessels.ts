import { Color } from 'three'
import { StreetKit, amber, teal, iron, concrete, wood, signPier, V } from './streetKit.ts'
import { landing, pierOffset, pierHalfWidth, type Route } from './harbour.ts'
import { waterY } from '../core/waterways.ts'
const hazard = new Color('#ff9033'),
  rope = new Color('#c5ae80'),
  cap = new Color('#aac5d4')
const hull = new Color('#282f48'),
  paint = new Color('#798392'),
  warm = amber.clone().multiplyScalar(0.58)
export function pier(k: StreetKit, r: Route) {
  const x = r.x + pierOffset
  for (const low of [false, true]) {
    const { shore: z, sign: s, gate, top, rampStart, rampEnd } = landing(r, low)
    const box = (
      a: number,
      y: number,
      b: number,
      w: number,
      h: number,
      d: number,
      c: Color,
      kind = 0,
      rise = 0,
    ) => k.box(x + a, y, z + s * b, w, h, d, c, kind, rise * s)
    const cylinder = (a: number, y: number, b: number, d: number, h: number, color: Color) =>
      k.cylinder(x + a, y, z + s * b, d, h, color)
    // Deck beams, edge strips and boards follow the same grade as feet.
    function run(
      a: number,
      offset: number,
      start: number,
      end: number,
      width: number,
      h: number,
      c: Color,
    ) {
      const left = top(start),
        right = top(end)
      box(
        a,
        (left + right) / 2 + offset,
        (start + end) / 2,
        width,
        h,
        end - start,
        c,
        0,
        right - left,
      )
    }
    for (const [start, end] of [
      [-0.7, rampStart],
      [rampStart, rampEnd],
      [rampEnd, 13.5],
    ]) {
      run(0, -0.23, start, end, pierHalfWidth * 2, 0.32, iron)
      for (const side of [-1, 1]) {
        run(side * 1.85, -0.126, start, end, 0.22, 0.115, paint)
        run(side * 1.85, 0.004, Math.max(0, start), Math.min(end, 13.2), 0.095, 0.014, hazard)
      }
    }
    for (let i = 0; i < 52; i++) {
      const b = 0.17 + i * 0.255
      run(0, -0.04, b - 0.122, b + 0.122, 3.82, 0.08, wood)
      if (i % 2 === 0)
        for (const a of [-1.46, 1.46]) box(a, top(b) + 0.006, b, 0.083, 0.013, 0.057, cap)
    }
    // Short nosing beside the boarding door stays clear of the passing hull.
    if (!r.cargo) box(-pierHalfWidth + 0.02, top(gate) - 0.03, gate, 0.12, 0.06, 1.06, paint)
    const posts = [1, 5.9, 12.8]
    const tie = (b: number) => top(b) + 0.91
    for (const [start, end] of [
      [posts[0], posts[1]],
      [posts[1], posts[2]],
    ]) {
      let prev = new V(x + 1.74, tie(start), z + s * start)
      for (let i = 1; i <= 8; i++) {
        const u = i / 8,
          b = start + (end - start) * u
        const next = new V(
          x + 1.74,
          tie(start) + (tie(end) - tie(start)) * u - 1.38 * u * (1 - u),
          z + s * b,
        )
        k.bar(prev, next, 0.046, rope)
        prev = next
      }
    }
    for (const b of posts) {
      const deck = top(b)
      for (const a of [-1.74, 1.74]) {
        const base = waterY - 0.2,
          head = deck + 1.02
        cylinder(a, (base + head) / 2, b, 0.315, head - base, hull)
        cylinder(a, deck + 0.21, b, 0.43, 0.13, iron)
        cylinder(a, deck + 0.85, b, 0.35, 0.065, hazard)
        cylinder(a, deck + 1.05, b, 0.295, 0.14, warm)
        cylinder(a, deck + 1.15, b, 0.36, 0.07, paint)
      }
    }
    const floor = top(0)
    for (const a of [-1.58, 1.58]) box(a, floor + 1.6, 5, 0.14, 3.2, 0.14, concrete)
    box(0, floor + 2.92, 5, 3.4, 0.87, 0.16, teal, signPier)
    box(0, floor + 3.46, 5, 3.83, 0.17, 1.13, iron)
    box(0, floor + 3.35, 5, 3.51, 0.05, 1.04, warm)
    // Slatted waiting bench and ticket validator on the level section.
    for (const b of [2.34, 3.86]) {
      box(1.23, floor + 0.195, b, 0.52, 0.39, 0.078, iron)
      box(1.47, floor + 0.6, b, 0.069, 0.72, 0.08, paint)
    }
    for (let i = 0; i < 4; i++) {
      box(1.03 + i * 0.12, floor + 0.43, 3.1, 0.107, 0.07, 1.84, wood)
      box(1.41, floor + 0.56 + i * 0.114, 3.1, 0.058, 0.098, 1.84, wood)
    }
    cylinder(-1.29, floor + 0.53, 4.51, 0.123, 1.06, paint)
    box(-1.29, floor + 1.1, 4.51, 0.42, 0.51, 0.24, hull)
    box(-1.29, floor + 1.17, 4.38, 0.32, 0.19, 0.035, teal)
    box(-1.29, floor + 0.99, 4.38, 0.19, 0.035, 0.04, hazard)
    for (let i = 0; i < 13; i++)
      box((i - 6) * 0.276, top(13.19) + 0.01, 13.19, 0.272, 0.02, 0.18, i % 2 ? iron : hazard)
    for (const a of [-1.56, 1.56]) {
      box(a, top(13.4) - 0.175, 13.4, 0.42, 0.35, 0.19, hull)
      box(a, floor + 0.97, 5, 0.24, 0.13, 0.24, hazard)
      k.bar(
        new V(x + a, floor + 1.97, z + s * 5),
        new V(x + a * 0.53, floor + 2.56, z + s * 5),
        0.094,
        paint,
      )
    }
    // Seat the skiff hull below the surface and tie its bow to the pier.
    if (!r.cargo && !low) {
      const keel = waterY - 0.12
      box(3, keel + 0.255, 9, 1.6, 0.51, 4.4, hull)
      for (const side of [-1, 1]) {
        box(3 + side * 0.76, keel + 0.61, 9, 0.12, 0.24, 4.5, wood)
        box(3, keel + 0.58, 9 + side * 1.1, 1.44, 0.12, 0.42, concrete)
      }
      box(3, keel + 0.78, 11, 0.59, 0.82, 0.4, iron)
      box(3, keel + 2, 8, 0.065, 3.1, 0.065, paint)
      k.bar(
        new V(x + 3, keel + 3.4, z + s * 8),
        new V(x + 3, keel + 0.7, z + s * 11),
        0.028,
        concrete,
      )
      k.bar(
        new V(x + 2.24, keel + 0.72, z + s * 7),
        new V(x + 1.74, top(posts[1]) + 0.2, z + s * posts[1]),
        0.035,
        rope,
      )
    }
  }
}
