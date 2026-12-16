import { Color } from 'three'
import type { Block } from '../core/buildings.ts'
import { worldgen, scenery } from '../core/config.ts'
import { hash, fraction } from '../core/seed.ts'

type Box = (
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  color: Color,
  fine?: boolean,
  artwork?: number,
) => void
const { floor_height: floor, window_spacing: spacing } = worldgen.facades
const { facades } = scenery
export type Vent = { x: number; y: number; z: number; dx: number; dz: number; light: Color }
export function reliefPalette() {
  return {
    alloy: new Color(facades.alloy),
    graphite: new Color(facades.graphite),
    enamel: new Color(facades.enamel),
    lights: facades.accent_colors.map((c) => new Color(c).multiplyScalar(facades.accent_strength)),
  }
}

// Leave the shop level, large signs and the walkable roof surface unobstructed.
export function relief(
  { box: { min, max }, seed, panels }: Block,
  box: Box,
  { alloy, graphite, enamel, lights }: ReturnType<typeof reliefPalette>,
  vents: Vent[],
  area: number,
) {
  const base = min.y === 0 ? worldgen.facades.ground_floor_height + floor : min.y
  const height = max.y - base - 0.65
  if (height < floor) return
  const light = lights[(seed >>> 8) % lights.length]
  for (const side of [false, true]) {
    const width = side ? max.z - min.z : max.x - min.x
    if (width < facades.min_width) continue
    const mid = side ? (max.z + min.z) / 2 : (max.x + min.x) / 2
    const style = (seed + Number(side)) % 4
    for (const sign of [-1, 1]) {
      const face = side ? (sign > 0 ? max.x : min.x) : sign > 0 ? max.z : min.z
      const signs = panels?.filter(
        (s) => s.angle === (side ? (sign * Math.PI) / 2 : sign > 0 ? 0 : Math.PI),
      )
      const put = (
        u: number,
        y: number,
        out: number,
        w: number,
        h: number,
        d: number,
        tint: Color,
        fine = false,
        artwork = 0,
      ) => {
        const f = face + sign * out
        box(
          side ? f : mid + u,
          y,
          side ? mid + u : f,
          side ? d : w,
          h,
          side ? w : d,
          tint,
          fine,
          artwork,
        )
      }
      if (style === 0) {
        // Blade fins line up with the seams between pairs of windows.
        const columns = Math.floor((width - 2) / spacing)
        for (let i = 0; i <= columns; i += 2) {
          const u = (i - columns / 2) * spacing
          if (signs?.some((s) => Math.abs((side ? s.z : s.x) - mid - u) < s.w / 2 + 0.3)) continue
          const depth = i % 4 === 0 ? 0.95 : 0.56
          put(u, base + height / 2, depth / 2, 0.29, height, depth, alloy)
          put(u, base + height / 2, depth, 0.13, height, 0.09, enamel, true)
          if (i % 6 === 0)
            put(u, base + height * 0.73, depth + 0.06, 0.085, height * 0.34, 0.035, light)
        }
        continue
      }
      const step =
        style === 1
          ? facades.shade_interval_floors
          : style === 2
            ? facades.vent_interval_floors
            : facades.balcony_interval_floors
      if (!Number.isInteger(step) || step <= 0)
        throw new RangeError('Facade intervals must be positive whole floors')
      for (let level = 1; level * floor + 1.6 < height; level += step) {
        const y = base + level * floor
        if (signs?.some((s) => Math.abs(s.y - y) < s.h / 2 + 1.6)) continue
        const odd = (Math.floor(level / step) + seed) % 2
        if (style === 1) {
          // Deep horizontal sunshades with a recessed strip along the soffit.
          put(0, y, 0.55, width + 0.45, 0.38, 1.22, alloy)
          put(0, y - 0.23, 0.88, width - 0.55, 0.09, 0.25, light)
          put(0, y + 0.28, 0.84, width, 0.14, 0.36, graphite, true)
        } else if (style === 2) {
          const u = (odd ? 1 : -1) * (width * 0.5 - 2.15)
          put(u, y, 0.45, 3.3, 2.65, 0.98, graphite)
          for (let j = -2; j <= 2; j++) put(u, y + j * 0.43, 0.99, 3, 0.16, 0.29, alloy, true)
          put(u, y + 1.23, 1, 2.8, 0.068, 0.1, light)
          // Exhaust starts just beyond the louvres, in the direction of the wall normal.
          const outlet = face + sign * 1.16
          vents.push({
            x: side ? outlet : mid + u,
            y,
            z: side ? mid + u : outlet,
            dx: side ? sign : 0,
            dz: side ? 0 : sign,
            light,
          })
        } else {
          const w = Math.min(facades.balcony_max_width, width * facades.balcony_width_fraction)
          const u = (odd ? 1 : -1) * (width - w) * 0.39
          // All four pieces share the same outer width. Butt their ends together
          // so no two materials compete for depth on the exposed side faces.
          const slabHeight = 0.28
          const slabDepth = 1.62
          const slabCenter = 0.78
          const railHeight = 0.09
          const railCenter = 1.05
          const guardDepth = 0.14
          const guardFront = slabCenter + slabDepth / 2
          const guardCenter = guardFront - guardDepth / 2
          const guardHeight = railCenter - railHeight / 2 - slabHeight / 2
          const guardY = y + (slabHeight + guardHeight) / 2
          const sideDepth = guardFront - guardDepth
          put(u, y, slabCenter, w, slabHeight, slabDepth, alloy)
          put(u, guardY, guardCenter, w, guardHeight, guardDepth, graphite)
          put(u, y + railCenter, guardCenter, w, railHeight, 0.19, light)
          const tenant = hash(seed, Math.round(y), sign, Number(side))
          if (
            w > 3.8 &&
            area !== 1 &&
            fraction(tenant, 48) < scenery.blocks.balcony_chance * (area === 2 ? 1 : 0.42)
          ) {
            const end = odd ? 1 : -1
            const planter = u + end * (w / 2 - 1.14)
            put(planter, y + 1.27, 1.45, 1.88, 0.32, 0.49, enamel, true)
            put(planter, y + 1.81, 1.48, 2.15, 0.91, 0.018, alloy, true, -7)
            if (w > 5.4 && fraction(tenant, 182) < 0.7) {
              const rack = u - end * (w / 2 - 1.77)
              for (const s of [-1, 1])
                put(rack + s * 1.54, y + 1.34, 0.93, 0.043, 2.4, 0.043, alloy, true)
              put(rack, y + 2.55, 0.93, 3.14, 0.035, 0.035, alloy, true)
              put(rack, y + 1.94, 0.93, 3.05, 1.24, 0.018, graphite, true, -6)
            }
          }
          for (const end of [-1, 1])
            put(
              u + (end * (w - 0.16)) / 2,
              guardY,
              sideDepth / 2,
              0.16,
              guardHeight,
              sideDepth,
              enamel,
              true,
            )
        }
      }
    }
  }
}
