// Shallow lit displays set into the blind wall of a walkable service passage.
import { Color, Vector3 as V } from 'three'
import { caseSize, type Passage } from '../core/passages.ts'
import { streetElevation } from '../core/street-elevation.ts'
import { footing } from './footing.ts'
import { fraction, hash } from '../core/seed.ts'
import { type StreetKit, iron, wood, amber, teal } from './street-kit.ts'

const cream = new Color(0.72, 0.49, 0.27),
  pearl = new Color(1.41, 0.92, 0.56),
  bronze = new Color('#ac7448')
const stock = [
  '#bd5a37',
  '#167e74',
  '#dba242',
  '#8273aa',
  '#b25d77',
  '#72a1aa',
  '#9b795e',
  '#629158',
].map((s) => new Color(s).multiplyScalar(1.35))
const record = new Color('#101223')
const signs = [1, 1, 1, 0, 1, 2, 1, 2]

/** Build the quarter's display with local U along the wall and depth towards the lane. */
export function windowCase(k: StreetKit, lane: Passage, u: number, lights: V[], steam: V[]) {
  const { line, across, width, ward, seed } = lane,
    wall = line - width / 2
  const { height, depth, length } = caseSize
  const point = (a: number, y: number, d: number) =>
    across ? new V(u + a, y, wall + d) : new V(wall + d, y, u + a)
  const box = (
    a: number,
    y: number,
    d: number,
    w: number,
    h: number,
    t: number,
    c: Color,
    tag = 0,
  ) => {
    k.box(
      across ? u + a : wall + d,
      y,
      across ? wall + d : u + a,
      across ? w : t,
      h,
      across ? t : w,
      c,
      tag,
    )
  }
  const drum = (
    a: number,
    y: number,
    d: number,
    r: number,
    h: number,
    c: Color,
    front = false,
    finish = 0,
  ) => {
    const p = point(a, y, d)
    k.cylinder(p.x, p.y, p.z, r, h, c, front ? (across ? 'z' : 'x') : 'y', finish, true)
  }
  // Keep the header, glass, merchandise and frame on one level shelf.
  const previous = k.datum
  const center = point(0, 0, depth / 2)
  const { low, high } = footing(
    center.x,
    center.z,
    across ? length : depth,
    across ? depth : length,
  )
  k.datum = high
  function source(a: number, y: number, d: number) {
    const p = point(a, y, d)
    p.y += high - streetElevation(p.x, p.z)
    return p
  }
  const frame = ward === 1 || ward === 3 || ward === 6 ? wood : iron
  if (high > low) box(0, (low - high) / 2, depth / 2, length, high - low, depth, frame)
  box(0, height / 2, 0.068, length, height, 0.136, frame)
  box(0, 0.39, 0.33, length, 0.78, 0.66, frame)
  // Recessed base panels, brass rails and paired drawer pulls.
  for (const side of [-1, 1]) {
    const a = side * 0.65
    box(a, 0.386, 0.666, 1.23, 0.59, 0.012, iron)
    box(a, 0.386, 0.676, 1.16, 0.51, 0.012, frame)
    box(a, 0.49, 0.69, 0.31, 0.09, 0.025, bronze)
    box(a, 0.486, 0.705, 0.225, 0.049, 0.012, iron)
    for (const y of [0.19, 0.25, 0.31]) box(a, y, 0.69, 0.83, 0.024, 0.017, bronze)
  }
  box(0, 0.78, depth / 2, length, 0.085, depth, bronze)
  box(0, height - 0.055, depth / 2, length, 0.11, depth, frame)
  for (const s of [-1, 1]) {
    box(s * (length / 2 - 0.069), height / 2, depth / 2, 0.138, height, depth, frame)
    box(s * (length / 2 - 0.069), 1.53, depth - 0.025, 0.037, 1.49, 0.058, bronze)
  }
  box(0, 2.42, 0.57, 2.65, 0.51, 0.19, iron)
  box(0, 2.42, 0.683, 2.52, 0.46, 0.036, cream, 42 + ward * 4 + signs[ward])
  for (const y of [0.83, 2.14]) box(0, y, 0.59, 2.46, 0.048, 0.093, ward === 5 ? teal : pearl)
  lights.push(source(0, 1.6, 0.81))
  for (let row = 0; row < 2; row++) {
    const base = 0.84 + row * 0.66
    if (row) {
      box(0, base - 0.025, 0.373, 2.59, 0.052, 0.52, frame)
      box(0, base - 0.033, 0.625, 2.6, 0.034, 0.042, bronze)
    }
    const count = [5, 6, 4, 5, 4, 5, 16, 5][ward]
    const step = 2.49 / count
    for (let i = 0; i < count; i++) {
      const id = hash(seed, i, row)
      // The four prints in each column of the atlas face the clear side of the lane.
      const door = (1 - row) * count + (across ? i : count - 1 - i)
      const edition =
        ward === 5 ? door % 4 : ward === 6 ? hash(id, 31) % 4 : (i + row * 2 + (seed % 4)) % 4
      const print = 74 + ward * 4 + edition + (across ? 0 : 32)
      const tint = stock[id % stock.length]
      const a = step * (i + 0.5) - 1.245
      const y = base + 0.012
      const h = 0.32 + fraction(id, 7) * 0.255
      switch (ward) {
        case 0: // Post office cubbies and wrapped parcels.
          box(a, y + 0.29, 0.32, step - 0.017, 0.58, 0.34, iron)
          box(a, y + h * 0.46, 0.46, step - 0.052, h * 0.91, 0.19, tint, print)
          if (h < 0.43) box(a, y + h * 0.92 + 0.054, 0.395, step - 0.11, 0.105, 0.32, wood)
          break
        case 1: // Tea tins and steaming stacked bamboo baskets.
          if (row) {
            drum(a, y + h / 2, 0.38, 0.29, h, tint)
            drum(a, y + h, 0.38, 0.31, 0.044, bronze)
            drum(a, y + h * 0.47, 0.38, 0.298, h * 0.81, tint, false, print)
            drum(a, y + 0.014, 0.38, 0.3, 0.025, bronze)
            drum(a, y + h + 0.026, 0.38, 0.21, 0.018, iron)
          } else {
            for (let j = 0; j < 3; j++) {
              drum(a, y + 0.073 + j * 0.134, 0.38, 0.37, 0.13, bronze, false, 139)
              drum(a, y + 0.016 + j * 0.134, 0.38, 0.378, 0.024, wood)
            }
            drum(a, y + 0.43, 0.38, 0.39, 0.057, bronze)
            drum(a, y + 0.477, 0.38, 0.08, 0.042, wood)
            if (i === 2) steam.push(source(a, y + 0.48, 0.51))
          }
          break
        case 2: // Pressure regulators and old motor coils.
          drum(a, y + 0.31, 0.35, 0.5, 0.36, iron, true)
          drum(a, y + 0.31, 0.55, 0.439, 0.07, bronze, true)
          drum(a, y + 0.31, 0.597, 0.389, 0.038, row ? cream : tint, true, row ? print : 138)
          if (row) {
            box(a, y + 0.04, 0.38, 0.19, 0.08, 0.21, bronze)
            drum(a, y + 0.585, 0.35, 0.116, 0.057, bronze)
          } else {
            drum(a, y + 0.31, 0.64, 0.17, 0.077, iron, true)
            drum(a, y + 0.31, 0.687, 0.095, 0.024, bronze, true)
            box(a, y + 0.047, 0.385, 0.4, 0.09, 0.32, iron)
          }
          break
        case 3: // Seedlings in glazed pots.
          drum(a, y + 0.115, 0.37, 0.298, 0.23, tint, false, 140)
          drum(a, y + 0.218, 0.37, 0.34, 0.062, bronze)
          drum(a, y + 0.256, 0.37, 0.295, 0.022, record)
          drum(a, y + 0.056, 0.37, 0.302, 0.021, cream)
          box(a, y + 0.397, 0.35, 0.5, 0.413, 0.013, wood, print)
          box(a, y + 0.374, 0.41, 0.392, 0.325, 0.013, wood, print + (edition === 3 ? -3 : 1))
          box(a + 0.11, y + 0.297, 0.49, 0.012, 0.15, 0.012, wood)
          box(a + 0.11, y + 0.37, 0.49, 0.091, 0.054, 0.017, cream)
          break
        case 4: // Record sleeves and discs with printed centre labels.
          box(a, y + 0.29, 0.28, 0.57, 0.57, 0.076, tint)
          drum(a, y + 0.29, 0.38, 0.51, 0.046, record, true, print)
          drum(a, y + 0.29, 0.413, 0.021, 0.022, bronze, true)
          box(a, y + 0.038, 0.426, 0.54, 0.062, 0.075, wood)
          break
        case 5: // Station lockers with brass latches and occupancy lamps.
          box(
            a,
            y + 0.308,
            0.37,
            step - 0.032,
            0.6,
            0.43,
            tint,
            print + Math.floor(door / 4) * 0.25,
          )
          drum(a + 0.14, y + 0.155, 0.599, 0.055, 0.031, iron, true)
          box(a + 0.14, y + 0.27, 0.602, 0.047, 0.16, 0.022, bronze)
          box(a - 0.16, y + 0.512, 0.601, 0.041, 0.041, 0.028, id % 3 ? teal : amber)
          break
        case 6: // Two long shelves of uneven book spines.
          box(a, y + h / 2, 0.37, step - 0.009, h, 0.355, tint, print)
          box(a, y + h - 0.006, 0.37, step - 0.021, 0.013, 0.324, cream)
          break
        case 7: // Corked bottles and brass float racks.
          const glass = stock[(id + row) % stock.length]
          drum(a, y + 0.157, 0.39, 0.247, 0.314, glass, false, 140)
          drum(a, y + 0.024, 0.39, 0.253, 0.03, iron)
          drum(a, y + 0.337, 0.39, 0.247, 0.046, glass, false, 141)
          drum(a, y + 0.435, 0.39, 0.1, 0.154, glass, false, 140)
          drum(a, y + 0.504, 0.39, 0.121, 0.046, bronze)
          drum(a, y + 0.182, 0.39, 0.252, 0.209, cream, false, print)
          break
      }
    }
  }
  k.datum = previous
}
