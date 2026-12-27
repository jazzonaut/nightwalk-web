// Five-metre shop bays and overhead services in existing narrow passages.
import { Color, Vector3 as V } from 'three'
import { caseSize, type Passage } from '../core/passages.ts'
import { streetElevation } from '../core/street-elevation.ts'
import { footing } from './footing.ts'
import { fraction } from '../core/seed.ts'
import { windowCase } from './window-cases.ts'
import { lantern } from './night-galleries.ts'
import { type StreetKit, wood, iron, amber, teal } from './street-kit.ts'

const glow = [
  new Color(0.47, 0.86, 1.17),
  new Color(2, 0.41, 0.09),
  amber,
  new Color(0.13, 0.92, 0.64),
  new Color(1.78, 0.19, 0.94),
  teal,
  new Color(1.24, 0.78, 0.34),
  new Color(0.08, 1.23, 1.12),
]
const curtains = ['#aa4330', '#245364', '#61567c', '#3b784e'].map((s) => new Color(s))
const copper = new Color('#ad6c43')

/** Hang shop blades and dress the walls above clear walking height. Record pools for mist. */
export function dressPassage(k: StreetKit, lane: Passage, lights: V[], steam: V[]) {
  const { across, line, start, end, width, ward, seed, covered } = lane
  const previous = k.datum
  const color = glow[ward]
  const point = (u: number, y: number, d: number) =>
    across ? new V(u, y, line + d) : new V(line + d, y, u)
  const box = (
    u: number,
    y: number,
    d: number,
    w: number,
    h: number,
    depth: number,
    c: Color,
    tag = 0,
  ) => {
    k.box(
      across ? u : line + d,
      y,
      across ? line + d : u,
      across ? w : depth,
      h,
      across ? depth : w,
      c,
      tag,
    )
  }
  if (lane.display !== undefined) windowCase(k, lane, lane.display, lights, steam)
  const n = Math.max(1, Math.floor((end - start) / 5))
  const half = width / 2
  const bladeOffset = 0.85,
    bladeWidth = 1.6
  // Leave the opposite rail and display cabinet clear even in a three-metre passage.
  const available = width - bladeOffset - bladeWidth / 2 - caseSize.depth
  const lightWidth = Math.min(1.42, available - 0.1)
  const lampOffset = caseSize.depth + (lightWidth + 0.1) / 2
  for (let i = 0; i < n; i++) {
    const u = start + ((end - start) * (i + 0.5)) / n
    const variant = (seed + i) % 4,
      side = i % 2 ? 1 : -1
    // The span, both hangers, enamel faces and opposite lantern are one
    // level assembly. Step at the next bay, never within a fitting.
    const center = point(u, 0, 0)
    const base = streetElevation(center.x, center.z)
    k.datum = base
    const y = covered ? 4.61 : 4.94 + 0.41 * Math.sin(seed + i)
    const support = ward === 1 || ward === 3 ? wood : iron
    box(u, y, 0, 0.14, 0.13, width, support)
    // Projecting enamel blade on twin hangers.
    const d = side * (half - bladeOffset)
    for (const dx of [-0.56, 0.56]) box(u, y - 0.44, d + dx, 0.04, 0.91, 0.04, copper)
    box(u, y - 0.96, d, 0.18, 0.55, bladeWidth, iron)
    for (const hand of [-1, 1])
      box(u + hand * 0.098, y - 0.96, d, 0.02, 0.4, 1.48, color, 42 + ward * 4 + variant)
    const lamp = -side * (half - lampOffset)
    const p = point(u, y - 0.91, lamp)
    if (ward === 1 || ward === 4 || variant === 2) {
      k.cylinder(p.x, y - 0.22, p.z, 0.042, 0.46, iron)
      lantern(k, p.x, p.y + 0.1, p.z, 0.53, color)
    } else {
      box(u, y - 0.23, lamp, 0.19, 0.39, 0.06, support)
      box(u, y - 0.5, lamp, 0.23, 0.19, lightWidth, color)
    }
    lights.push(point(u, 3.21, 0))
    // Fit the wall rail above the uphill end of its full projection.
    const rail = point(u, 0, -side * (half - 0.32))
    k.datum = footing(rail.x, rail.z, across ? 4.12 : 0.61, across ? 0.61 : 4.12).high
    // Noren, trailing vines, steam gantries or station louvers.
    if (ward === 1 || ward === 4 || variant === 1) {
      box(u, 3.46, -side * (half - 0.32), 4.12, 0.14, 0.61, wood)
      for (let j = -2; j <= 2; j++)
        box(
          u + j * 0.77,
          3.01,
          -side * (half - 0.58),
          0.72,
          0.77,
          0.04,
          curtains[(ward + variant) % 4],
          11,
        )
    } else if (ward === 3 || variant === 3) {
      box(u, 3.04, -side * (half - 0.31), 3.72, 0.34, 0.61, wood)
      for (let j = -1; j <= 1; j++)
        box(u + j * 1.1, 3.59, -side * (half - 0.48), 1.27, 1.07, 0.04, iron, 25)
    } else {
      for (let j = 0; j < 3; j++)
        box(u, 2.94 + j * 0.21, -side * (half - 0.27), 3.74, 0.09, 0.48, j === 1 ? copper : iron)
      box(u, 3.47, -side * (half - 0.32), 3.69, 0.05, 0.16, color)
      const vent = point(u, 3.45, -side * (half - 0.52))
      k.cylinder(vent.x, vent.y, vent.z, 0.28, 0.35, iron)
      vent.y += k.datum - streetElevation(vent.x, vent.z)
      steam.push(vent)
    }
    if (!covered) {
      k.datum = base
      let last = point(u - 1, y + 1.87, -half)
      for (let j = 1; j <= 6; j++) {
        const t = j / 6
        const here = point(u + 2 * t - 1, y + 1.87 - 0.65 * Math.sin(Math.PI * t), width * t - half)
        k.bar(last, here, 0.028, iron)
        if (j < 6) {
          if (ward === 3 || ward === 7)
            k.box(here.x, here.y - 0.38, here.z, 0.42, 0.77, 0.052, curtains[j % 4], 11)
          else
            k.cylinder(
              here.x,
              here.y - 0.096,
              here.z,
              0.1,
              0.17,
              fraction(seed, j) > 0.44 ? color : amber,
            )
        }
        last = here
      }
    }
  }
  k.datum = previous
}
