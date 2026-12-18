import type { Frontage } from '../core/frontage.ts'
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
export const balconySlabHeight = 0.28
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
  plan: Frontage,
) {
  const { area, front, service, streetMask, apartments } = plan
  const base = min.y === 0 ? worldgen.facades.ground_floor_height + floor : min.y
  const height = max.y - base - 0.65
  if (height < floor) return
  const light = lights[(seed >>> 8) % lights.length]
  for (const side of [false, true]) {
    const width = side ? max.z - min.z : max.x - min.x
    if (width < facades.min_width) continue
    const mid = side ? (max.z + min.z) / 2 : (max.x + min.x) / 2
    for (const sign of [-1, 1]) {
      const faceId = (side ? 0 : 2) + Number(sign < 0)
      const plant = faceId === service
      const primary = faceId === front
      if (!plant && !primary && !(streetMask & (1 << faceId))) continue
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
      // One core per tower. Keep all utility hardware on the same vertical
      // line, with smaller split systems for homes and shared plant for offices.
      const hand = seed & 1 ? 1 : -1
      const riser = hand * (width / 2 - 0.55)
      if (
        plant &&
        fraction(seed, 0x731c) < facades.pipe_chance &&
        !signs?.some((s) => Math.abs((side ? s.z : s.x) - mid - riser) < s.w / 2 + 0.25)
      ) {
        put(riser, base + height / 2, 0.18, 0.17, height, 0.19, alloy)
        put(riser - hand * 0.16, base + height / 2, 0.16, 0.064, height, 0.09, enamel, true)
        for (let level = 1; level * floor < height; level += 2)
          put(riser - hand * 0.06, base + level * floor, 0.2, 0.39, 0.092, 0.24, graphite, true)
      }
      const balcony = primary && apartments
      const fins = !plant && !balcony && (apartments || seed % 4 !== 1)
      if (fins) {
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
      const step = plant
        ? apartments
          ? 1
          : facades.vent_interval_floors
        : balcony
          ? facades.balcony_interval_floors
          : facades.shade_interval_floors
      if (!Number.isInteger(step) || step <= 0)
        throw new RangeError('Facade intervals must be positive whole floors')
      // Match the wall shader's centred grid. Select a bay once for this
      // elevation, so the slab always lines up with the same glazed opening.
      const columns = Math.floor((width - 2) / spacing)
      const w = Math.min(facades.balcony_max_width, width * facades.balcony_width_fraction)
      const bay = Math.max(0, Math.floor((width - w) / 2 / spacing - (columns % 2 === 0 ? 0.5 : 0)))
      const center = hand * (bay + (columns % 2 === 0 ? 0.5 : 0)) * spacing
      for (let level = 1; level * floor + (balcony ? 3.05 : 1.6) < height; level += step) {
        const y = base + level * floor
        const blocked = (u: number, span: number, below: number, above: number) =>
          signs?.some(
            (s) =>
              Math.abs((side ? s.z : s.x) - mid - u) < (s.w + span) / 2 + 0.1 &&
              s.y + s.h / 2 > y - below &&
              s.y - s.h / 2 < y + above,
          )
        if (!plant && !balcony) {
          if (blocked(0, width, 0.4, 0.4)) continue
          // Deep horizontal sunshades with a recessed strip along the soffit.
          put(0, y, 0.55, width + 0.45, 0.38, 1.22, alloy)
          put(0, y - 0.23, 0.88, width - 0.55, 0.09, 0.25, light)
          put(0, y + 0.28, 0.84, width, 0.14, 0.36, graphite, true)
        } else if (plant) {
          const u = riser - hand * (apartments ? 0.91 : 1.56)
          if (apartments) {
            if (
              fraction(hash(seed, Math.round(y)), 0x51ae) >= facades.ac_chance_per_floor ||
              blocked(u, 1, 0.47, 0.4)
            )
              continue
            put(u, y, 0.36, 0.9, 0.6, 0.5, enamel, false, 6)
            for (const s of [-1, 1])
              put(u + s * 0.33, y - 0.346, 0.31, 0.075, 0.092, 0.68, alloy, true)
            continue
          }
          if (blocked(u, 2.44, 0.86, 0.86)) continue
          put(u, y, 0.34, 2.36, 1.44, 0.76, graphite, false, 5)
          for (const s of [-1, 1]) {
            put(u + s * 1.14, y, 0.768, 0.094, 1.46, 0.14, enamel, true)
            put(u, y + s * 0.706, 0.77, 2.16, 0.087, 0.15, alloy, true)
            put(u + s * 0.83, y - 0.782, 0.418, 0.12, 0.11, 0.91, alloy, true)
          }
          for (let j = -2; j <= 2; j++) put(u, y + j * 0.227, 0.755, 2.21, 0.036, 0.12, alloy, true)
          const outlet = face + sign * 0.89
          vents.push({
            x: side ? outlet : mid + u,
            y,
            z: side ? mid + u : outlet,
            dx: side ? sign : 0,
            dz: side ? 0 : sign,
            light,
          })
        } else {
          const u = Math.abs(center) + w / 2 <= width / 2 ? center : 0
          if (blocked(u, w, 0.2, 3.05)) continue
          // All four pieces share the same outer width. Butt their ends together
          // so no two materials compete for depth on the exposed side faces.
          const slabHeight = balconySlabHeight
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
          // Recessed door surround and threshold below the glazed opening.
          if (w >= spacing) {
            for (const s of [-1, 1])
              put(u + s * spacing * 0.478, y + 1.568, 0.068, 0.077, 2.856, 0.15, alloy, true)
            put(u, y + 0.349, 0.042, spacing * 0.915, 0.418, 0.099, graphite, true)
            put(u, y + 2.985, 0.081, spacing, 0.105, 0.19, alloy, true)
          }
          put(u, guardY, guardCenter, w, guardHeight, guardDepth, graphite, false, 7)
          for (const s of [-1, 1])
            put(
              u + s * (w * 0.5 - 0.085),
              guardY,
              guardCenter,
              0.083,
              guardHeight,
              0.19,
              enamel,
              true,
            )
          put(u, y + railCenter, guardCenter, w, railHeight, 0.19, light)
          // Project the pilasters beyond the infill and cap the rail joints.
          for (const s of [-1, 1]) {
            const post = u + (s * w) / 3
            put(post, guardY, guardCenter, 0.098, guardHeight, 0.223, enamel, true)
            put(post, y + railCenter, guardCenter, 0.156, 0.153, 0.252, alloy, true)
            put(
              u + s * (w * 0.5 - 0.085),
              y + railCenter,
              guardCenter,
              0.16,
              0.16,
              0.264,
              alloy,
              true,
            )
          }
          const tenant = hash(seed, Math.round(y), sign, Number(side))
          if (
            w > 3.8 &&
            area !== 1 &&
            fraction(tenant, 48) < scenery.blocks.balcony_chance * (area === 2 ? 1 : 0.42)
          ) {
            const end = tenant & 1 ? 1 : -1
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
