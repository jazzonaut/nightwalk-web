import { Color, MathUtils, Vector3 as V } from 'three'
import { scenery, worldgen } from '../core/config.ts'
import { StreetKit, amber, iron, wood, concrete } from './streetKit.ts'
import { sidewalkTop } from './pavement.ts'

const coat = new Color('#ce641e'),
  rubber = new Color('#201c29'),
  paint = new Color('#687984'),
  glass = new Color('#213148'),
  red = new Color(0.95, 0.033, 0.026)
// A curbside loading stop. Keep both the van and the sweeping arc
// within the straight middle section of a major road frontage.
export function nightShift(k: StreetKit, stop: V, time: number) {
  const cycle = scenery.blocks.night_cycle_seconds
  const t = MathUtils.euclideanModulo(time / cycle + stop.y, 1)
  const travel = MathUtils.smoothstep(t, 0.25, 0.33) - MathUtils.smoothstep(t, 0.69, 0.77)
  const z = stop.z - worldgen.roads.sidewalk_width - 1.35
  const h = worldgen.roads.road_height
  const x = stop.x - 2
  const van = (a: number, b: number, c: number, w: number, y: number, d: number, color: Color) =>
    k.box(x + a, h + b, z + c, w, y, d, color)
  van(0, 0.6, 0, 4.36, 0.57, 1.86, iron)
  van(0.61, 1.41, 0, 3.01, 1.36, 1.87, paint)
  van(-1.44, 1.22, 0, 1.23, 0.78, 1.72, glass)
  van(-1.34, 1.66, 0, 1.54, 0.12, 1.81, paint)
  van(-1.22, 1.78, 0, 0.44, 0.14, 0.31, amber)
  for (const s of [-1, 1]) {
    van(-2.19, 0.66, s * 0.66, 0.075, 0.15, 0.33, amber)
    van(2.19, 0.67, s * 0.72, 0.074, 0.22, 0.19, red)
    van(0.61, 1.08, s * 0.94, 3.02, 0.13, 0.025, coat)
    van(-1.41, 1.23, s * 0.873, 0.068, 0.76, 0.045, paint)
    van(-0.98, 0.951, s * 0.894, 0.19, 0.048, 0.04, concrete)
    van(-1.85, 1.18, s * 0.988, 0.132, 0.21, 0.218, rubber)
    van(0.6, 1.94, s * 0.941, 2.91, 0.058, 0.036, concrete)
    for (const a of [-1.4, 1.4]) {
      k.cylinder(x + a, h + 0.327, z + s * 0.91, 0.65, 0.215, rubber, 'z')
      k.cylinder(x + a, h + 0.327, z + s * 0.91, 0.398, 0.24, paint, 'z')
      k.cylinder(x + a, h + 0.327, z + s * 0.91, 0.24, 0.265, iron, 'z')
      k.cylinder(x + a, h + 0.327, z + s * 0.91, 0.135, 0.28, concrete, 'z')
    }
  }
  const lift = travel * 1.23
  van(0.61, 1.4, -0.945, 1.6, 1.22, 0.035, rubber)
  for (const a of [-0.36, 1.58]) van(a, 1.42, -0.97, 0.079, 1.29, 0.05, iron)
  for (const a of [0.19, 0.98]) {
    van(a, 1.07, -0.95, 0.7, 0.49, 0.04, wood)
    van(a, 1.07, -0.976, 0.095, 0.49, 0.016, concrete)
  }
  van(0.61, 1.4 + lift / 2, -0.98, 1.65, 1.26 - lift, 0.05, paint)
  for (let i = 0; i < 2; i++) {
    van(2.98, 0.31 + 0.58 * i, 0.37, 0.84, 0.57, 0.78, wood)
    van(2.98, 0.31 + 0.58 * i, 0.37, 0.12, 0.58, 0.8, concrete)
  }
  const a = stop.x + 2.5,
    b = stop.z - 1.88
  const pt = (u: number, v: number, w = 0) => new V(a + u, sidewalkTop + v, b + w)
  const box = (u: number, v: number, w: number, l: number, y: number, d: number, c: Color) =>
    k.box(a + u, sidewalkTop + v, b + w, l, y, d, c)
  const swing = 0.49 * Math.sin(time * 3) * travel
  for (const side of [-1, 1]) {
    k.bar(pt(side * 0.22, 0.09), pt(side * 0.11, 0.89), 0.17, iron)
    box(side * 0.21, 0.085, -0.07, 0.2, 0.17, 0.32, rubber)
    k.bar(pt(side * 0.23, 1.42), pt(0.12 + swing * 0.31, 1.18 + side * 0.15, -0.35), 0.135, coat)
  }
  box(0, 1.18, 0, 0.49, 0.68, 0.34, coat)
  box(0, 1.25, 0, 0.51, 0.069, 0.36, amber)
  box(0.03, 1.69, 0, 0.29, 0.33, 0.29, wood)
  box(0, 1.86, -0.04, 0.35, 0.14, 0.43, iron)
  k.bar(pt(0.14, 1.61, -0.33), pt(0.16 + swing, 0.12, -0.67), 0.045, concrete)
  box(0.16 + swing, 0.09, -0.67, 0.54, 0.18, 0.16, iron)
}
