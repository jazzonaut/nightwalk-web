// Facade relief above the shop level: utility risers, blade fins, sunshades,
// air-conditioning and plant units, and apartment balconies with planters.
// The geometry follows the wall shader's window grid and avoids signs.

import { Color } from 'three'

import { balconySlab, balconyReach } from '../core/massing.ts'
import type { Block } from '../core/buildings.ts'
import type { Neon } from '../core/neon.ts'
import { scenery, worldgen } from '../core/config.ts'
import type { Frontage } from '../core/frontage.ts'
import { fraction, hash } from '../core/seed.ts'

/**
 * Receives one axis-aligned box: centre (x, y, z) and size (w, h, d) in
 * metres. `fine` marks small trim; `artwork` selects a surface pattern.
 */
type AddBox = (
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

/**
 * Places a box relative to the current face: `u` along the face from its
 * centre, `y` absolute height and `out` the distance in front of the wall.
 * `w` runs along the face and `d` away from it.
 */
type PlaceOnFace = (
  u: number,
  y: number,
  out: number,
  w: number,
  h: number,
  d: number,
  tint: Color,
  fine?: boolean,
  artwork?: number,
) => void

type Palette = ReturnType<typeof addFacadeRelief>

const { floor_height: floorHeight, window_spacing: windowSpacing } = worldgen.facades
const { facades } = scenery

/** Clearance in metres between the roof edge and the top of the relief. */
const roofClearance = 0.65

/** Thickness in metres of a balcony slab. Shared with the facade frame placement. */
export const balconySlabHeight = 0.28

/** An outlet on a plant unit. `dx`/`dz` is the outward unit direction. */
export type Vent = {
  rise?: number
  x: number
  y: number
  z: number
  dx: number
  dz: number
  light: Color
}

/** Colours for facade relief, read from `scenery.facades`. `lights` are pre-scaled accents. */
export function addFacadeRelief() {
  return {
    alloy: new Color(facades.alloy),
    graphite: new Color(facades.graphite),
    enamel: new Color(facades.enamel),
    inlays: scenery.blocks.quarter_colors.map((c) =>
      new Color(c).multiplyScalar(facades.accent_strength * scenery.blocks.district_strength),
    ),
    lights: facades.accent_colors.map((c) => new Color(c).multiplyScalar(facades.accent_strength)),
  }
}

/**
 * True when a sign on this face overlaps a piece centred at `u` along the
 * face, `span` wide, extending `below` and `above` height `y` (metres).
 */
function signOverlaps(
  signs: Neon[] | undefined,
  facesX: boolean,
  mid: number,
  u: number,
  span: number,
  y: number,
  below: number,
  above: number,
) {
  return signs?.some(
    (s) =>
      Math.abs((facesX ? s.z : s.x) - mid - u) < (s.w + span) / 2 + 0.1 &&
      s.y + s.h / 2 > y - below &&
      s.y - s.h / 2 < y + above,
  )
}

/** A full-height service riser with a conduit and clamps on every other floor. */
function riserPipes(
  put: PlaceOnFace,
  riser: number,
  hand: number,
  base: number,
  height: number,
  { alloy, graphite, enamel }: Palette,
) {
  put(riser, base + height / 2, 0.18, 0.17, height, 0.19, alloy)
  put(riser - hand * 0.16, base + height / 2, 0.16, 0.064, height, 0.09, enamel, true)
  for (let level = 1; level * floorHeight < height; level += 2)
    put(riser - hand * 0.06, base + level * floorHeight, 0.2, 0.39, 0.092, 0.24, graphite, true)
}

/** Full-height blade fins on the seams between pairs of windows, skipping signs. */
function bladeFins(
  put: PlaceOnFace,
  signs: Neon[] | undefined,
  facesX: boolean,
  mid: number,
  width: number,
  base: number,
  height: number,
  { alloy, enamel }: Palette,
  light: Color,
) {
  const columns = Math.floor((width - 2) / windowSpacing)
  for (let i = 0; i <= columns; i += 2) {
    const u = (i - columns / 2) * windowSpacing
    if (signs?.some((s) => Math.abs((facesX ? s.z : s.x) - mid - u) < s.w / 2 + 0.3)) continue
    const depth = i % 4 === 0 ? 0.95 : 0.56
    put(u, base + height / 2, depth / 2, 0.29, height, depth, alloy)
    put(u, base + height / 2, depth, 0.13, height, 0.09, enamel, true)
    if (i % 6 === 0) put(u, base + height * 0.73, depth + 0.06, 0.085, height * 0.34, 0.035, light)
  }
}

/** A deep horizontal sunshade across the face with a lit recessed strip along the soffit. */
function sunshade(
  put: PlaceOnFace,
  y: number,
  width: number,
  { alloy, graphite }: Palette,
  light: Color,
) {
  put(0, y, 0.55, width + 0.45, 0.38, 1.22, alloy)
  put(0, y - 0.23, 0.88, width - 0.55, 0.09, 0.25, light)
  put(0, y + 0.28, 0.84, width, 0.14, 0.36, graphite, true)
}

/** A domestic split air-conditioning unit on two brackets. */
function splitUnit(put: PlaceOnFace, u: number, y: number, { alloy, enamel }: Palette) {
  put(u, y, 0.36, 0.9, 0.6, 0.5, enamel, false, 6)
  for (const s of [-1, 1]) put(u + s * 0.33, y - 0.346, 0.31, 0.075, 0.092, 0.68, alloy, true)
}

/** A shared office plant unit with a framed louvre grille. */
function plantUnit(put: PlaceOnFace, u: number, y: number, { alloy, graphite, enamel }: Palette) {
  put(u, y, 0.34, 2.36, 1.44, 0.76, graphite, false, 5)
  for (const s of [-1, 1]) {
    put(u + s * 1.14, y, 0.768, 0.094, 1.46, 0.14, enamel, true)
    put(u, y + s * 0.706, 0.77, 2.16, 0.087, 0.15, alloy, true)
    put(u + s * 0.83, y - 0.782, 0.418, 0.12, 0.11, 0.91, alloy, true)
  }
  for (let j = -2; j <= 2; j++) put(u, y + j * 0.227, 0.755, 2.21, 0.036, 0.12, alloy, true)
}

// Balcony section, in metres from the wall. All four pieces share the same
// outer width. Their ends butt together so no two materials compete for
// depth on the exposed side faces.
const { depth: slabDepth, centre: slabCenter } = balconySlab
const railHeight = 0.09
const railCenter = 1.05
const guardDepth = 0.14
const guardFront = balconyReach
const guardCenter = guardFront - guardDepth / 2
const guardHeight = railCenter - railHeight / 2 - balconySlabHeight / 2
const sideDepth = guardFront - guardDepth

/**
 * A balcony `w` metres wide centred at `u`, its slab centred on floor height `y`.
 * `tenant` is the per-balcony hash that decides planters and a laundry rack.
 */
function balcony(
  put: PlaceOnFace,
  u: number,
  y: number,
  w: number,
  tenant: number,
  area: number,
  { alloy, graphite, enamel }: Palette,
  light: Color,
) {
  const guardY = y + (balconySlabHeight + guardHeight) / 2
  put(u, y, slabCenter, w, balconySlabHeight, slabDepth, alloy)

  // Recessed door surround and threshold below the glazed opening.
  if (w >= windowSpacing) {
    for (const s of [-1, 1])
      put(u + s * windowSpacing * 0.478, y + 1.568, 0.068, 0.077, 2.856, 0.15, alloy, true)
    put(u, y + 0.349, 0.042, windowSpacing * 0.915, 0.418, 0.099, graphite, true)
    put(u, y + 2.985, 0.081, windowSpacing, 0.105, 0.19, alloy, true)
  }

  put(u, guardY, guardCenter, w, guardHeight, guardDepth, graphite, false, 7)
  for (const s of [-1, 1])
    put(u + s * (w * 0.5 - 0.085), guardY, guardCenter, 0.083, guardHeight, 0.19, enamel, true)
  put(u, y + railCenter, guardCenter, w, railHeight, 0.19, light)

  // Project the pilasters beyond the infill and cap the rail joints.
  for (const s of [-1, 1]) {
    const post = u + (s * w) / 3
    put(post, guardY, guardCenter, 0.098, guardHeight, 0.223, enamel, true)
    put(post, y + railCenter, guardCenter, 0.156, 0.153, 0.252, alloy, true)
    put(u + s * (w * 0.5 - 0.085), y + railCenter, guardCenter, 0.16, 0.16, 0.264, alloy, true)
  }

  // Planter and an optional laundry rack, skipped in district 1 and rarer outside district 2.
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
      for (const s of [-1, 1]) put(rack + s * 1.54, y + 1.34, 0.93, 0.043, 2.4, 0.043, alloy, true)
      put(rack, y + 2.55, 0.93, 3.14, 0.035, 0.035, alloy, true)
      put(rack, y + 1.94, 0.93, 3.05, 1.24, 0.018, graphite, true, -6)
    }
  }

  // Side guards close the ends between the wall and the front guard.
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

/**
 * Adds relief boxes to every street, front and service face of `block`
 * through `box`, and appends plant outlets to `vents`. The shop level, large
 * signs and the walkable roof surface stay unobstructed.
 */
export function relief(
  { box: { min, max }, seed, panels, gallery, stationFace }: Block,
  box: AddBox,
  palette: Palette,
  vents: Vent[],
  plan: Frontage,
) {
  const { area, front, service, streetMask, apartments } = plan
  const base = min.y === 0 ? worldgen.facades.ground_floor_height + floorHeight : min.y
  const height = max.y - base - roofClearance
  if (height < floorHeight) return
  const light = palette.lights[(seed >>> 8) % palette.lights.length]

  // `facesX` selects the faces normal to X, whose width runs along Z.
  for (const facesX of [false, true]) {
    const width = facesX ? max.z - min.z : max.x - min.x
    if (width < facades.min_width) continue
    const mid = facesX ? (max.z + min.z) / 2 : (max.x + min.x) / 2

    for (const outward of [-1, 1]) {
      if (facesX && outward === stationFace) continue
      const faceId = (facesX ? 0 : 2) + Number(outward < 0)
      const serviceFace = faceId === service
      const frontFace = faceId === front
      if (!serviceFace && !frontFace && !(streetMask & (1 << faceId))) continue
      const wall = facesX ? (outward > 0 ? max.x : min.x) : outward > 0 ? max.z : min.z
      const signAngle = facesX ? (outward * Math.PI) / 2 : outward > 0 ? 0 : Math.PI
      const signs = panels?.filter((s) => s.angle === signAngle)
      const put: PlaceOnFace = (u, y, out, w, h, d, tint, fine = false, artwork = 0) => {
        const across = wall + outward * out
        box(
          facesX ? across : mid + u,
          y,
          facesX ? mid + u : across,
          facesX ? d : w,
          h,
          facesX ? w : d,
          tint,
          fine,
          artwork,
        )
      }

      // A shared street wall wraps public corners. Carry its coping through
      // changes of tenant, stopping at setbacks and the mouths of alleys.
      const avenue = !!(plan.boulevardMask & (1 << faceId))
      const shoulder =
        worldgen.facades.ground_floor_height +
        worldgen.buildings.massing.podium_floors * floorHeight
      if (
        !serviceFace &&
        shoulder > base &&
        shoulder < max.y - 0.5 &&
        !signOverlaps(signs, facesX, mid, 0, width, shoulder, 0.56, 0.56)
      ) {
        const depth = avenue ? 0.65 : 0.37
        put(0, shoulder - 0.19, depth / 2, width, 0.45, depth, palette.graphite)
        put(0, shoulder + 0.08, depth / 2, width + 0.08, 0.11, depth + 0.13, palette.alloy)
        put(
          0,
          shoulder - 0.28,
          depth + 0.025,
          width - 0.12,
          0.095,
          0.064,
          palette.inlays[plan.quarter],
        )
      }
      if (gallery) continue
      if ((frontFace || avenue) && !serviceFace && height >= floorHeight * 3) {
        quarterFrame(
          put,
          plan.quarter,
          plan.streetBlock,
          width,
          base,
          height,
          palette,
          signs,
          facesX,
          mid,
        )
      }

      // One core per tower. Keep all utility hardware on the same vertical
      // line, with smaller split systems for homes and shared plant for offices.
      const hand = seed & 1 ? 1 : -1
      const riser = hand * (width / 2 - 0.55)
      if (
        serviceFace &&
        fraction(seed, 0x731c) < facades.pipe_chance &&
        !signs?.some((s) => Math.abs((facesX ? s.z : s.x) - mid - riser) < s.w / 2 + 0.25)
      )
        riserPipes(put, riser, hand, base, height, palette)

      const balconies = frontFace && apartments
      if (!serviceFace && !balconies && (apartments || seed % 4 !== 1)) {
        bladeFins(put, signs, facesX, mid, width, base, height, palette, light)
        continue
      }

      // Remaining faces get one repeated element every `step` floors.
      const step = serviceFace
        ? apartments
          ? 1
          : facades.vent_interval_floors
        : balconies
          ? facades.balcony_interval_floors
          : facades.shade_interval_floors
      if (!Number.isInteger(step) || step <= 0)
        throw new RangeError('Facade intervals must be positive whole floors')

      // Match the wall shader's centred grid. Select a bay once for this
      // elevation, so the slab always lines up with the same glazed opening.
      const columns = Math.floor((width - 2) / windowSpacing)
      const evenOffset = columns % 2 === 0 ? 0.5 : 0
      const balconyWidth = Math.min(
        facades.balcony_max_width,
        width * facades.balcony_width_fraction,
      )
      const bay = Math.max(0, Math.floor((width - balconyWidth) / 2 / windowSpacing - evenOffset))
      const balconyCenter = hand * (bay + evenOffset) * windowSpacing

      // Leave room above the top element: a balcony door needs 3.05 m, other pieces 1.6 m.
      const headroom = balconies ? 3.05 : 1.6
      for (let level = 1; level * floorHeight + headroom < height; level += step) {
        const y = base + level * floorHeight
        if (!serviceFace && !balconies) {
          if (signOverlaps(signs, facesX, mid, 0, width, y, 0.4, 0.4)) continue
          sunshade(put, y, width, palette, light)
        } else if (serviceFace) {
          const u = riser - hand * (apartments ? 0.91 : 1.56)
          if (apartments) {
            if (
              fraction(hash(seed, Math.round(y)), 0x51ae) >= facades.ac_chance_per_floor ||
              signOverlaps(signs, facesX, mid, u, 1, y, 0.47, 0.4)
            )
              continue
            splitUnit(put, u, y, palette)
            continue
          }
          if (signOverlaps(signs, facesX, mid, u, 2.44, y, 0.86, 0.86)) continue
          plantUnit(put, u, y, palette)
          const outlet = wall + outward * 0.89
          vents.push({
            x: facesX ? outlet : mid + u,
            y,
            z: facesX ? mid + u : outlet,
            dx: facesX ? outward : 0,
            dz: facesX ? 0 : outward,
            light,
          })
        } else {
          const u = Math.abs(balconyCenter) + balconyWidth / 2 <= width / 2 ? balconyCenter : 0
          if (signOverlaps(signs, facesX, mid, u, balconyWidth, y, 0.2, 3.05)) continue
          const tenant = hash(seed, Math.round(y), outward, Number(facesX))
          balcony(put, u, y, balconyWidth, tenant, area, palette, light)
        }
      }
    }
  }
}

/** A parcel keeps its quarter's construction and one of three bay rhythms over all setbacks. */
function quarterFrame(
  put: PlaceOnFace,
  ward: number,
  seed: number,
  width: number,
  base: number,
  height: number,
  p: Palette,
  signs: Neon[] | undefined,
  facesX: boolean,
  mid: number,
) {
  const variant = (seed >>> 9) % 3
  const trim = p.inlays[ward]
  const span = width / 2 - 0.36
  const top = base + height
  const blocked = (u: number, w: number) => signOverlaps(signs, facesX, mid, u, w, base, 0, height)
  const beam = (y: number, w: number, depth: number) => {
    if (signOverlaps(signs, facesX, mid, 0, w, y, 0.45, 0.45)) return
    put(0, y, depth * 0.5, w, 0.46, depth, p.enamel)
    put(0, y - 0.17, depth + 0.018, w, 0.061, 0.042, trim)
  }
  // Exchange, museum and rail buildings use different pilaster proportions.
  if (ward === 0 || ward === 6 || ward === 5) {
    const count = 2 + variant
    const thick = ward === 6 ? 0.58 : ward === 5 ? 0.38 : 0.18
    for (let i = 0; i <= count; i++) {
      const u = span * ((2 * i) / count - 1)
      if (blocked(u, thick)) continue
      put(u, base + height / 2, 0.26, thick, height, 0.56, p.enamel)
      if (ward === 6) {
        for (const y of [base + 0.45, top - 0.45]) put(u, y, 0.4, thick + 0.29, 0.89, 0.85, p.alloy)
      } else put(u, base + height / 2, 0.56, 0.056, height * 0.96, 0.044, trim)
    }
    beam(top - 0.23, width, 0.89)
    if (ward === 5) beam(top - 0.98, width, 0.75)
    return
  }
  // Deep slab shadows, paired nautical rails and alternating residential balconies.
  if (ward === 7 || ward === 3) {
    for (let i = 1; i <= 3; i++) {
      const y = base + (Math.floor(height / floorHeight) - (i - 1) * (variant + 2)) * floorHeight
      if (y <= base) break
      beam(y, ward === 7 ? width : width * 0.78, 1.04)
      if (ward === 7) beam(y - 0.48, width, 0.75)
    }
    return
  }
  // Factory piers, market timber frames and stepped theatre marquees.
  if (ward === 2) {
    for (const s of [-1, 1]) {
      const u = s * (span - 0.17)
      if (blocked(u, 0.91)) continue
      put(u, base + height * 0.5, 0.25, 0.88, height, 0.49, p.graphite)
      for (let j = 0; j <= variant; j++)
        put(
          u + s * (j - variant / 2) * 0.28,
          base + height * 0.5,
          0.52,
          0.154,
          height,
          0.18,
          p.alloy,
        )
    }
    beam(top - 0.42, width, 0.76)
  } else {
    const y = ward === 4 ? base + floorHeight : top - 1.97
    for (let j = 0; j < variant + 2; j++)
      beam(y + j * 0.52, width - j * 0.69, ward === 4 ? 1.6 - j * 0.28 : 0.87 - j * 0.12)
    if (ward === 1)
      for (const side of [-1, 1]) {
        const u = side * (span - 0.15)
        if (!blocked(u, 0.35)) put(u, base + height * 0.5, 0.26, 0.33, height, 0.49, p.alloy)
      }
  }
}
