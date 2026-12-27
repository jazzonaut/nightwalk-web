// Axis-aligned architectural detail for every block near the camera: shop hoods, bay dividers,
// hanging signs, takeaway counters, floor ledges, terrace cornices, roof aerials and the facade
// relief from relief.ts. Details are generated once per block, cached, and packed into paged
// instanced boxes whenever the camera moves one architecture step.

import type { Waypoint } from '../core/foot-traffic-graph.ts'
import { masonry, coping, copingDepth, plinthRuns, indexDoors, sameDoors } from './plinth.ts'
import { footing } from './footing.ts'
import { sidewalkTop } from '../core/crosswalks.ts'
import { streetElevation } from '../core/street-elevation.ts'
import * as T from 'three'

import type { Block } from '../core/buildings.ts'
import { shopCode, shopBay } from '../core/city-life.ts'
import { detailFraction, worldgen, scenery } from '../core/config.ts'
import { frontage, type Frontage } from '../core/frontage.ts'
import { boothFront, refuges } from '../core/refuges.ts'
import { chunkSize } from '../core/roads.ts'
import { ownerPadding } from '../core/regional-plan.ts'
import { fraction, hash } from '../core/seed.ts'
import { markets, marketLayout } from '../core/viaduct.ts'
import type { World } from '../core/world.ts'
import { uploadInstances } from './batch.ts'
import { residentialGallery } from './models/residential-gallery.ts'
import { nightOwlLot, shopEdition } from './street-style.ts'
import { frameRange } from './facade-models.ts'
import { FacadeParts, hasDivider } from './facade-parts.ts'
import { canopyReach } from './models/indigo-tower.ts'
import { recordBranch } from './lettering.ts'
import { relief, addFacadeRelief, type Vent } from './relief.ts'
import { castCityShadow } from './shadows.ts'

const { facades, shops, visibility } = scenery
// Height and projection in metres. Stay inside the original bracket reach.
const bladeSizes = [
  [2.22, 0.61],
  [1.84, 0.57],
  [2.12, 0.52],
  [1.55, 0.54],
  [1.96, 0.6],
] as const
const {
  floor_height: floorHeight,
  ground_floor_height: groundFloorHeight,
  ledge_depth: ledgeDepth,
  ledge_height: ledgeHeight,
  window_spacing: windowSpacing,
} = worldgen.facades

/** Shared with the roller in architecture.glsl. The phase is local to each door. */
export const rollerShiftEdges = [0, 0.025, 0.255, 0.28] as const

/** Height in metres of a takeaway stall's serving counter above the street. */
export const counterTop = 1.525

/** Instances per detail page. Dense districts spill into further pages. */
const PAGE_CAPACITY = 16384

/** Aerials rise up to 17 m above the roof; allow 18 m of reach when culling roof blocks. */
const AERIAL_REACH = 18

/** Projecting shop counters stand up to 3 m in front of the wall. */
const COUNTER_REACH = 3

const aerialBeacon = new T.Color(6, 0.035, 0.012)
const stallTimber = new T.Color('#432337')
const stallBrass = new T.Color('#754128')
const stallLamp = new T.Color(1.6, 0.48, 0.095)
const stallStrip = new T.Color(1.25, 0.27, 0.035)

/** A lit roller door in a shop bay. `kind` picks the workshop interior: the district area, or 3 for one shop in four. */
type Workshop = { p: T.Vector3; phase: number; kind: number }

/** An openable retail bay: display centre, atlas tile, sign branch, closure id and power. */
type Display = { p: T.Vector3; tile: number; branch: number; closure: number; power: number }

/** A takeaway or market stall position; `yaw` faces the customer side in radians. */
export type Stall = T.Vector3 & { yaw: number; vendor?: number; datum?: number }

/**
 * One axis-aligned detail box: centre and size in metres, colour, and the artwork code read
 * by the prop shader (`blade`; 1-4 are blade signs, 5 and 6 wall fans, 7 balcony guard panels, 8 masonry, 9 coping, negatives boards).
 * `tier` names the visibility setting that fades it out.
 */
type Detail = {
  x: number
  y: number
  z: number
  w: number
  h: number
  d: number
  color: T.Color
  datum?: number
  closure?: number
  blade: number
  tier: 'aerial_end' | 'trim_end' | 'facade_end'
}

/** Appends a world-space box; `fine` marks small trim that fades at `trim_end`. */
type AddBox = (
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  color: T.Color,
  fine?: boolean,
  blade?: number,
) => void

/**
 * Appends a box relative to one shop face: `offset` along the face from the block centre,
 * absolute `y`, and `out` metres in front of the wall. `w` runs along the face, `d` away.
 */
type FaceTrim = (
  offset: number,
  y: number,
  out: number,
  w: number,
  h: number,
  d: number,
  color: T.Color,
  blade?: number,
) => void

type Palette = ReturnType<typeof palette>

/** Everything generated for one block section, cached until the palette is rebuilt. */
type BlockDetails = {
  doorRevision?: number
  doors: number[][]
  boxes: Detail[]
  vents: Vent[]
  stalls: Stall[]
  displays: Display[]
  records: T.Vector3[]
  workshops: Workshop[]
  fixtures: Detail[]
}

/** Build the detail palette from the current scenery settings. */
function palette() {
  if (!(shops.bay_width > 0)) throw new RangeError('Shop bay width must be positive')
  return {
    steel: new T.Color(facades.steel),
    canopy: shops.canopy_colors.map((color) => new T.Color(color)),
    ...addFacadeRelief(),
  }
}

/** Keep aerials on the outside corner of a roof block, clear of the pickup. */
function addAerial(block: Block, size: T.Vector3, colors: Palette, box: AddBox) {
  const { box: bounds, seed } = block
  if (!(Math.min(size.x, size.z) > 7 && seed % 3 !== 0)) return
  const x = bounds.min.x + 0.75,
    z = bounds.min.z + 0.75,
    y = bounds.max.y
  const mastHeight = 5 + (seed % 13)
  const { steel, alloy, enamel } = colors
  box(x, y + 0.65, z, 1, 1.3, 1, steel, false, 6)
  box(x, y + 0.095, z, 1.27, 0.19, 1.27, alloy)
  box(x, y + 1.34, z, 1.1, 0.08, 1.1, enamel)
  for (const side of [-1, 1]) {
    box(x + side * 0.23, y + mastHeight * 0.34, z, 0.048, mastHeight * 0.68, 0.048, enamel)
    box(x, y + mastHeight * (0.44 + side * 0.18), z, 0.62, 0.092, 0.27, alloy)
  }
  box(x, y + mastHeight / 2, z, 0.19, mastHeight, 0.19, steel)
  for (const side of [-1, 1]) {
    box(x + side * 0.48, y + mastHeight * 0.68, z, 0.96, 0.12, 0.12, steel)
    box(x + side * 0.89, y + mastHeight * 0.68, z, 0.23, 1.86, 0.32, steel)
  }
  box(x, y + mastHeight, z, 0.38, 0.42, 0.38, aerialBeacon)
}

/** The takeaway counter extends an existing ramen kitchen, centred `center` along the face. */
function addTakeawayCounter(trim: FaceTrim, center: number, colors: Palette) {
  const { steel, alloy } = colors
  trim(center, 3.58, 1.15, 4.28, 0.17, 2.33, steel)
  trim(center, 3.48, 2.28, 4.32, 0.1, 0.095, stallBrass)
  trim(center, 3.08, 2.31, 4.06, 0.75, 0.024, steel, -5)
  trim(center, 2.48, 2.1, 3.55, 0.5, 0.02, steel, -8)
  for (let i = 0; i < 4; i++)
    trim(center + (i - 1.5) * 0.8875, 3.11, 2.1, 0.022, 0.79, 0.022, steel)
  trim(center, 2.77, 1.42, 3.86, 0.065, 0.11, stallLamp)
  for (const end of [-1, 1]) trim(center + end * 1.91, 1.94, 2.14, 0.11, 3.17, 0.11, stallTimber)
  trim(center, 0.94, 1.89, 3.6, 1, 0.64, stallTimber)
  trim(center, counterTop - 0.055, 1.93, 3.84, 0.11, 0.88, stallTimber)
  trim(center, counterTop - 0.087, 2.375, 3.87, 0.042, 0.032, stallBrass)
  for (const end of [-1, 1]) {
    for (const level of [0.54, 1.36, 2.61, 3.37])
      trim(center + end * 1.91, level, 2.14, 0.167, 0.084, 0.164, alloy)
    for (let j = 0; j < 4; j++)
      trim(center + end * (1.329 + j * 0.126), 0.897, 2.223, 0.101, 0.79, 0.066, stallBrass)
  }
  trim(center, 1.32, 2.22, 3.45, 0.04, 0.04, stallStrip)
  trim(center, 1, 2.232, 2.45, 0.56, 0.036, steel, -4)
}

/**
 * Ground-floor shopfronts on all four faces: workshop doors, projecting rain hoods,
 * illuminated lips, recessed bay dividers, address boards, retail displays, record shops,
 * takeaway counters and hanging signs. Face ids match facade-parts.ts and shopfront().
 */
function addShopfronts(
  block: Block,
  size: T.Vector3,
  centre: T.Vector3,
  plan: Frontage,
  colors: Palette,
  accent: T.Color,
  out: BlockDetails,
  box: AddBox,
) {
  const { seed } = block
  const { steel, canopy } = colors
  const { area } = plan
  const hoodTop = groundFloorHeight + floorHeight
  const tint = (seed & 65535) / 65535
  const neon = canopy[Math.floor(((tint * 3.1) % 1) * canopy.length)]
    .clone()
    .lerp(accent, scenery.blocks.district_strength)

  for (const side of [false, true]) {
    const width = side ? size.z : size.x
    const bays = Math.max(1, Math.round(width / shops.bay_width))
    for (const sign of [-1, 1]) {
      const face = (side ? size.x : size.z) / 2
      // Signed direction of increasing bay index along this face.
      const facing = sign * (side ? -1 : 1)
      // Tenants own horizontal floors. Sample the wall plane once per bay,
      // including its projecting signs, recessed details and drip rail.
      const level = (offset: number) =>
        streetElevation(
          centre.x + (side ? sign * face : offset),
          centre.z + (side ? offset : sign * face),
        )
      const bayWidth = width / bays
      const floorAt = (offset: number) =>
        level(
          (T.MathUtils.clamp(Math.floor((offset + width / 2) / bayWidth), 0, bays - 1) + 0.5) *
            bayWidth -
            width / 2,
        )
      const trim: FaceTrim = (offset, y, outward, w, h, d, color, blade = 0) => {
        const depth = sign * (face + outward)
        box(
          centre.x + (side ? depth : offset),
          y,
          centre.z + (side ? offset : depth),
          side ? d : w,
          h,
          side ? w : d,
          color,
          false,
          blade,
        )
        out.boxes[out.boxes.length - 1].datum = floorAt(offset)
      }
      const faceId = (side ? 0 : 2) + Number(sign < 0)
      const code = shopCode(seed, faceId)

      // Roller doors on service walls, non-retail frontages and the shutter tiles 3 and 7.
      if (seed % 25 !== 0 && width / bays > 5)
        for (let k = 0; k < bays; k++) {
          const { tile } = shopBay(code, k, plan, faceId)
          if (
            faceId !== plan.service &&
            width >= shops.min_retail_width &&
            seed % 5 !== 0 &&
            tile !== 3 &&
            tile !== 7
          )
            continue
          const offset = facing * width * ((k + 0.5) / bays - 0.5)
          if (faceId === 2 && boothFront(width, seed) && Math.abs(offset) < 4.2) continue
          const doorOut = sign * (face + 0.85)
          const shop = (code + k * 347) >>> 0
          out.workshops.push({
            p: new T.Vector3(
              centre.x + (side ? doorOut : offset),
              1.7,
              centre.z + (side ? offset : doorOut),
            ),
            phase: (shop % 101) / 101,
            kind: shop % 4 === 0 ? 3 : area,
          })
        }

      // Whole stone runs meet the jambs, with a projecting coping over
      // the exposed downhill foundation. End returns close both corners.
      const wall = side ? centre.x : centre.z
      const origin = side ? centre.z : centre.x
      for (let bay = 0; bay < bays; bay++) {
        const start = bay * bayWidth - width / 2
        const base = level(start + bayWidth / 2)
        plinthRuns(
          side,
          wall + sign * face,
          sign,
          origin + start,
          origin + start + bayWidth,
          base,
          out.doors[faceId],
          (u, span, bottom, top) => {
            const offset = u - origin
            const stone = copingDepth - 0.032
            trim(
              offset,
              (top + bottom) / 2 - base,
              stone / 2 - 0.005,
              span - 0.004,
              top - bottom,
              stone + 0.01,
              colors.alloy,
              masonry,
            )
            trim(
              offset,
              top - base + 0.035,
              copingDepth / 2 - 0.005,
              span - 0.003,
              0.07,
              copingDepth + 0.01,
              colors.enamel,
              coping,
            )
          },
        )
      }
      if (!side) {
        for (const end of [-1, 1]) {
          const offset = (end * width) / 2
          const x = centre.x + offset,
            z = centre.z + sign * face
          const { low, high } = footing(x, z, 0.53, 0.53)
          const base = floorAt(offset)
          const bottom = sidewalkTop + low - 0.07
          const returnWidth = size.z / Math.max(1, Math.round(size.z / shops.bay_width))
          const adjacent = streetElevation(x, z - (sign * returnWidth) / 2)
          const top = sidewalkTop + Math.max(high, base, adjacent) + facades.plinth_height_m + 0.14
          trim(
            offset,
            (bottom + top) / 2 - base,
            0,
            0.48,
            top - bottom,
            0.48,
            colors.graphite,
            masonry,
          )
          trim(offset, top - base + 0.045, 0, 0.53, 0.09, 0.53, colors.enamel, coping)
        }
      }

      if (faceId === plan.service) {
        for (let i = 0; i < bays; i++)
          trim((i + 0.5) * bayWidth - width / 2, hoodTop - 0.08, 0.19, bayWidth, 0.22, 0.5, steel)
        continue
      }

      // Projecting rain hood, its illuminated lip and the recessed bay dividers.
      const avenue = !!(plan.boulevardMask & (1 << faceId))
      const projection = canopyReach(avenue)
      const stepped = level(-width / 2) !== level(width / 2) || level(0) !== level(width / 2)
      for (let bay = 0; bay < bays; bay++) {
        const u = (bay + 0.5) * bayWidth - width / 2
        if (stepped || !bay) {
          const mid = stepped ? u : 0,
            span = stepped ? bayWidth : width
          trim(
            mid,
            hoodTop - 0.01,
            (projection - 0.04) / 2,
            span + (stepped ? 0 : 0.36),
            0.24,
            projection + 0.04,
            steel,
          )
          trim(mid, hoodTop - 0.05, projection + 0.01, span - 0.38, 0.075, 0.045, neon)
          if (avenue) {
            trim(mid, hoodTop + 0.17, projection - 0.08, span, 0.19, 0.23, colors.enamel)
            trim(mid, hoodTop + 0.28, projection - 0.08, span + 0.08, 0.06, 0.29, accent)
          }
        }
        if (avenue) {
          trim(u, hoodTop - 0.145, projection * 0.69, (width / bays) * 0.57, 0.052, 0.23, neon)
          trim(
            width * (bay / bays - 0.5) + 0.1,
            hoodTop - 0.21,
            projection * 0.48,
            0.18,
            0.18,
            projection,
            colors.alloy,
          )
        }
      }
      for (let k = 0; k <= bays; k++) {
        if (!hasDivider(faceId, k, bays, width, seed)) continue
        const offset = width * (k / bays - 0.5)
        const foot = level(offset)
        const head = Math.max(floorAt(offset - bayWidth / 2), floorAt(offset + bayWidth / 2))
        trim(offset, 2.65, 0.08, 0.24, 4.5, 0.34, steel)
        out.boxes[out.boxes.length - 1].datum = foot
        if (head > foot) {
          trim(offset, hoodTop - (head - foot) / 2, 0.08, 0.24, head - foot + 0.25, 0.34, steel)
          out.boxes[out.boxes.length - 1].datum = head
        }
      }

      // Match the face numbering and left-to-right bay order in shopfront().
      if (width < shops.min_retail_width || seed % 5 === 0 || width / bays < 5) continue

      // One enamel address board at the approach to a wide frontage.
      if (!block.indigo && width > 13 && code % 3 === 0 && scenery.blocks.district_strength > 0)
        trim(facing * (2.55 - width / 2), 5.56, 0.48, 3.88, 0.95, 0.26, steel, -1 - area)

      for (let k = 0; k < bays; k++) {
        const { tile, closure } = shopBay(code, k, plan, faceId)

        // Register only openable retail bays, using the same seed and face as shopfront().
        if (tile <= 2 || tile === 4) {
          const along = facing * width * ((k + 0.5) / bays - 0.5)
          const depth = sign * (face + 1.22)
          out.displays.push({
            p: new T.Vector3(
              centre.x + (side ? depth : along),
              2.38,
              centre.z + (side ? along : depth),
            ),
            tile,
            branch: recordBranch(faceId, seed, plan.streetMask),
            closure,
            power: ((code >>> 16) % 11) * 0.1,
          })
        }

        if (tile === 2) {
          const along = facing * width * ((k + 0.5) / bays - 0.5)
          out.records.push(
            new T.Vector3(
              centre.x + (side ? sign * face : along),
              2,
              centre.z + (side ? along : sign * face),
            ),
          )
        }

        // Keep the entrance and the opposing projecting sign unobstructed.
        if (
          area === 0 &&
          tile === 0 &&
          width / bays > 9 &&
          fraction(k + 83, code) < scenery.blocks.stall_chance
        ) {
          const center = facing * width * ((k + 0.74) / bays - 0.5)
          const stallOut = sign * (face + 1.8)
          // The takeaway projects several metres from its tenant. Survey the
          // counter itself so its serving shelf stays usable across the slope.
          const sx = centre.x + (side ? stallOut : center),
            sz = centre.z + (side ? center : stallOut)
          const { low, high } = footing(sx, sz, side ? 1.2 : 4, side ? 4 : 1.2)
          const datum = high
          out.stalls.push(
            Object.assign(new T.Vector3(sx, 1.6 + datum - streetElevation(sx, sz), sz), {
              datum,
              yaw: side ? (sign * Math.PI) / 2 : sign > 0 ? 0 : Math.PI,
            }),
          )
          const first = out.boxes.length
          addTakeawayCounter(trim, center, colors)
          if (high - low > 0.01) {
            const depth = high - low + 0.21
            trim(center, 0.45 - depth / 2, 1.91, 4, depth, 0.89, colors.graphite)
            trim(center, 0.41, 1.91, 4.04, 0.08, 0.92, colors.alloy)
          }
          for (let index = first; index < out.boxes.length; index++) out.boxes[index].datum = datum
        }

        // A projecting blade sign on its bracket; the sign carries the bay's closure id.
        if ((tile > 2 && tile !== 4) || fraction(k + 17, code) >= scenery.interiors.sign_chance)
          continue
        const edition = shopEdition(code, k)
        const inset = edition === 0 ? 0.22 : edition === 4 ? 0.87 : 0.12
        const offset = facing * width * ((k + inset) / bays - 0.5)
        const art = tile === 4 ? 4 : tile + 1
        trim(offset, 4.55, 0.78, 0.09, 0.09, 1.18, steel)
        // Eighths store the edition exactly while preserving the integer fixture ID.
        const [h, d] = bladeSizes[edition]
        trim(offset, 4.63 - h / 2, 1.1, 0.14, h, d, steel, art + edition / 8)
        out.boxes[out.boxes.length - 1].closure = closure
      }
    }
  }
}

/**
 * Cap the exposed edges of the terrace where the next section (`above`) steps back.
 * Leave the centre of each landing free.
 */
function addTerraceCaps(
  block: Block,
  above: Block,
  size: T.Vector3,
  centre: T.Vector3,
  colors: Palette,
  accent: T.Color,
  box: AddBox,
) {
  const { box: bounds } = block
  const top = bounds.max.y
  for (const side of [true, false]) {
    const normal = side ? 'x' : 'z',
      along = side ? 'z' : 'x'
    const width = size[along]
    for (const sign of [-1, 1]) {
      const edge = sign > 0 ? 'max' : 'min'
      const face = bounds[edge][normal]
      const setback = sign * (face - above.box[edge][normal])
      if (setback < windowSpacing || width < 4) continue
      const trim = (
        offset: number,
        outward: number,
        y: number,
        w: number,
        h: number,
        d: number,
        color: T.Color,
        fine = false,
        artwork = 0,
      ) => {
        const u = centre[along] + offset,
          n = face + sign * outward
        box(
          side ? n : u,
          top + y,
          side ? u : n,
          side ? d : w,
          h,
          side ? w : d,
          color,
          fine,
          artwork,
        )
      }
      // Projecting cornice, patinated coping and an inset line of soffit lamps.
      trim(0, 0.12, -0.35, width - 0.14, 0.62, 0.43, colors.graphite)
      trim(0, 0.16, -0.071, width - 0.08, 0.135, 0.57, colors.alloy)
      trim(0, -0.18, 0.29, width - 0.74, 0.59, 0.237, colors.enamel)
      trim(0, -0.18, 0.615, width - 0.64, 0.087, 0.318, colors.steel)
      trim(0, 0.347, -0.49, width - 0.81, 0.077, 0.037, accent.clone().multiplyScalar(0.52))
      // Plant the edges of inhabited loggias and a seeded subset of
      // exposed terraces. Keep the centre of every landing unobstructed.
      const posts = Math.ceil(width / floorHeight)
      if (above.gallery || fraction(block.seed, Math.round(top)) < scenery.blocks.garden_chance) {
        const bay = (width - 0.86) / posts
        for (let i = 0; i < posts; i++) {
          if (
            i > 0 &&
            i < posts - 1 &&
            fraction(block.seed, i + 761) > scenery.blocks.garden_chance
          )
            continue
          const u = bay * (i + 0.5 - posts / 2)
          const leaves = 0.78 + 0.54 * fraction(block.seed, i + 489)
          trim(u, -0.52, 0.41, bay - 0.27, 0.49, 0.53, colors.graphite)
          trim(u, -0.52, 0.65, bay - 0.23, 0.095, 0.56, colors.alloy, true)
          trim(u, -0.42, 0.62 + leaves * 0.5, bay - 0.12, leaves, 0.023, colors.alloy, true, -7)
        }
      }
      for (let i = 0; i <= posts; i++)
        trim(
          (width - 0.86) * (i / posts - 0.5),
          -0.18,
          0.36,
          0.176,
          0.72,
          0.382,
          colors.graphite,
          true,
        )
    }
  }
}

/**
 * Generate every detail box and gameplay anchor for one block section. `plan` is the
 * frontage of the block's ground section and `above` the next section in the same cell.
 * Box order is the instance order, so keep the phases in sequence.
 */
function generate(
  block: Block,
  colors: Palette,
  plan: Frontage,
  doors: number[][],
  above?: Block,
): BlockDetails {
  const { box: bounds, roof } = block
  const size = bounds.getSize(new T.Vector3()),
    centre = bounds.getCenter(new T.Vector3())
  const accent = colors.inlays[plan.quarter]
  const out: BlockDetails = {
    doors,
    boxes: [],
    vents: [],
    stalls: [],
    displays: [],
    records: [],
    workshops: [],
    fixtures: [],
  }
  const box: AddBox = (x, y, z, w, h, d, color, fine = false, blade = 0) => {
    out.boxes.push({
      x,
      y,
      z,
      w,
      h,
      d,
      color,
      blade,
      tier: roof ? 'aerial_end' : fine ? 'trim_end' : 'facade_end',
    })
  }

  if (roof) {
    addAerial(block, size, colors, box)
    return out
  }

  if (bounds.min.y === 0) addShopfronts(block, size, centre, plan, colors, accent, out, box)
  if (block.indigo) return out

  // A ledge at every floor line above the shop storey.
  const start = bounds.min.y + (bounds.min.y === 0 ? groundFloorHeight : 0)
  const lip = ledgeDepth * 2
  for (
    let y = start + (bounds.min.y === 0 ? floorHeight : 0);
    y < bounds.max.y - 1;
    y += floorHeight
  ) {
    // A continuous cornice through a stepped tenant would bisect its sign.
    if (
      bounds.min.y === 0 &&
      y === groundFloorHeight + floorHeight &&
      (streetElevation(bounds.min.x, bounds.min.z) !==
        streetElevation(bounds.max.x, bounds.max.z) ||
        streetElevation(bounds.max.x, bounds.min.z) !== streetElevation(bounds.min.x, bounds.max.z))
    )
      continue
    const attached = block.stationFace ?? 0
    box(
      centre.x - (attached * ledgeDepth) / 2,
      y,
      centre.z,
      size.x + (attached ? ledgeDepth : lip),
      ledgeHeight,
      size.z + lip,
      colors.steel,
    )
  }

  if (above && above.id === block.id && !above.roof)
    addTerraceCaps(block, above, size, centre, colors, accent, box)

  if (block.gallery && above?.id === block.id) residentialGallery(block, above, colors, accent, box)
  relief(block, box, colors, out.vents, plan)
  out.fixtures = out.boxes.filter((b) => b.blade >= 5 && b.blade <= 7)
  return out
}

/** Whether any point of `detail` lies within `range` metres of `eye`. */
function nearby(eye: T.Vector3, detail: Detail, range: number) {
  // Distance to the nearest point, including very tall fins and long ledges.
  const x = Math.max(0, Math.abs(eye.x - detail.x) - detail.w * 0.5)
  const y = Math.max(0, Math.abs(eye.y - detail.y) - detail.h * 0.5)
  const z = Math.max(0, Math.abs(eye.z - detail.z) - detail.d * 0.5)
  return x * x + y * y + z * z <= range ** 2
}

/**
 * Streams block detail around the camera into paged instanced boxes and exposes the
 * generated vents, displays, stalls, workshops and record shops to other systems.
 */
export class Architecture {
  private colors = palette()
  private detailScale = 1

  vents: Vent[] = []
  displays: Display[] = []
  stalls: Stall[] = []
  workshops: Workshop[] = []
  records: T.Vector3[] = []

  private doorRevision = 0
  private doors = indexDoors([])
  private entrances?: readonly Waypoint[]
  private cache = new WeakMap<Block, BlockDetails>()

  /** Eye position of the last upload; x = Infinity forces the next update. */
  private anchor = new T.Vector3(Infinity, 0, 0)
  private world?: World
  private pages: T.InstancedMesh[] = []
  readonly parts: FacadeParts

  constructor(
    private scene: T.Scene,
    private material: T.ShaderMaterial,
    trim: T.ShaderMaterial,
  ) {
    this.addPage()
    // The primary page owns visibility for all facade decorations.
    this.parts = new FacadeParts(this.mesh, trim)
  }

  /** Force a re-upload on the next update; `rebuild` also regenerates palette and cache. */
  invalidate(rebuild: boolean) {
    this.anchor.x = Infinity
    if (rebuild) {
      this.colors = palette()
      this.cache = new WeakMap()
    }
  }

  /** The primary page. Later pages and all facade parts are its children. */
  get mesh() {
    return this.pages[0]
  }

  private addPage() {
    const geometry = new T.BoxGeometry()
    geometry.setAttribute(
      'fadeEnd',
      new T.InstancedBufferAttribute(new Float32Array(PAGE_CAPACITY), 1),
    )
    geometry.setAttribute(
      'bladeId',
      new T.InstancedBufferAttribute(new Float32Array(PAGE_CAPACITY * 2), 2),
    )
    const mesh = new T.InstancedMesh(geometry, this.material, PAGE_CAPACITY)
    mesh.count = 0
    mesh.frustumCulled = false
    castCityShadow(mesh)
    const parent = this.pages[0] ?? this.scene
    parent.add(mesh)
    this.pages.push(mesh)
    return mesh
  }

  /** Rebuild the instance pages once the eye has moved an architecture step since the last upload. */
  update(world: World, eye: T.Vector3, entrances: readonly Waypoint[]) {
    const changed = this.entrances !== entrances
    // Buffer one step of camera travel beyond the last visible pixel.
    const { architecture_step: step, facade_end: silhouette, aerial_end: aerial } = visibility
    const scale = detailFraction()
    if (
      !changed &&
      scale === this.detailScale &&
      this.world === world &&
      this.anchor.distanceToSquared(eye) < step * step
    )
      return
    if (changed) {
      this.entrances = entrances
      this.doors = indexDoors(entrances)
      this.doorRevision++
    }
    this.detailScale = scale
    this.world = world
    this.anchor.copy(eye)
    this.parts.reset(eye)
    this.vents = []
    this.stalls = []
    this.displays = []
    this.records = []
    this.workshops = []
    const radius =
      Math.max(aerial + AERIAL_REACH, silhouette + COUNTER_REACH) + step + ownerPadding()
    const minX = Math.floor((eye.x - radius) / chunkSize),
      maxX = Math.floor((eye.x + radius) / chunkSize)
    const minZ = Math.floor((eye.z - radius) / chunkSize),
      maxZ = Math.floor((eye.z + radius) / chunkSize)
    for (const mesh of this.pages) mesh.count = 0
    let page = 0,
      mesh = this.mesh

    for (const cell of world.cells.values()) {
      if (cell.i < minX || cell.i > maxX || cell.j < minZ || cell.j > maxZ) continue

      // Only the original junction's Night Owl, and only when its street booth exists.
      const cafe =
        cell.i === 0 &&
        cell.j === -1 &&
        cell.blocks.find((b) => b.id === nightOwlLot && b.box.min.y === 0)
      for (const site of refuges(cell)) {
        if (site.roof) continue
        if (cafe && site.seed === cafe.seed) this.parts.addCafe(site.center)
        else this.parts.addBooth(site.center, site.seed)
      }

      // Three stalls per market bay under the viaduct.
      for (const { x, z, side, levels } of markets(cell))
        for (const k of [-1, 0, 1]) {
          const position = new T.Vector3(
            x - side * marketLayout.counter,
            1.6 +
              levels[k + 1] -
              streetElevation(x - side * marketLayout.counter, z + k * marketLayout.pitch),
            z + k * marketLayout.pitch,
          )
          if (
            position.distanceTo(eye) <
            Math.min(silhouette, scenery.motorway.market_visibility_m) + step
          )
            this.stalls.push(
              Object.assign(position, {
                yaw: (-side * Math.PI) / 2,
                datum: levels[k + 1],
                vendor: fraction(hash(worldgen.seed, x * 100, z * 100, k), 927),
              }),
            )
        }

      let ground = cell.blocks[0]
      for (const [index, block] of cell.blocks.entries()) {
        if (block.box.min.y === 0) ground = block
        const reach = block.roof ? aerial + AERIAL_REACH : silhouette + COUNTER_REACH
        if (block.box.distanceToPoint(eye) > reach + step) continue
        let details = this.cache.get(block)
        const datum = streetElevation(
          (ground.box.min.x + ground.box.max.x) / 2,
          (ground.box.min.z + ground.box.max.z) / 2,
        )
        const doors =
          block === ground && details?.doorRevision !== this.doorRevision
            ? this.doors(block)
            : (details?.doors ?? [])
        if (!details || !sameDoors(details.doors, doors)) {
          details = generate(block, this.colors, frontage(ground), doors, cell.blocks[index + 1])
          for (const d of details.boxes) d.y += (d.datum ?? datum) - streetElevation(d.x, d.z)
          for (const vent of details.vents) vent.rise = datum - streetElevation(vent.x, vent.z)
          this.cache.set(block, details)
        }
        details.doorRevision = this.doorRevision
        if (!block.roof && block.box.distanceToPoint(eye) <= frameRange() + step + 3)
          this.parts.add(block, frontage(ground), details.fixtures, datum)
        this.vents.push(...details.vents)
        this.stalls.push(...details.stalls)
        this.displays.push(...details.displays)
        this.records.push(...details.records)
        this.workshops.push(...details.workshops)

        for (const detail of details.boxes) {
          const end = visibility[detail.tier] * scale
          if (!nearby(eye, detail, end + step)) continue
          // Dense districts spill into further pages without losing a facade.
          if (mesh.count === mesh.instanceMatrix.count) mesh = this.pages[++page] ?? this.addPage()
          // All boxes are axis aligned. The rest of the identity matrix is constant.
          const matrices = mesh.instanceMatrix.array,
            offset = mesh.count * 16
          matrices[offset] = detail.w
          matrices[offset + 5] = detail.h
          matrices[offset + 10] = detail.d
          matrices[offset + 12] = detail.x
          matrices[offset + 13] = detail.y
          matrices[offset + 14] = detail.z
          mesh.setColorAt(mesh.count, detail.color)
          mesh.geometry.attributes.bladeId.setXY(mesh.count, detail.blade, detail.closure ?? -1)
          mesh.geometry.attributes.fadeEnd.setX(mesh.count++, end)
        }
      }
    }

    this.parts.capture()
    for (const pageMesh of this.pages) {
      if (!pageMesh.count) continue
      uploadInstances(pageMesh.instanceMatrix, pageMesh.count)
      uploadInstances(pageMesh.instanceColor!, pageMesh.count)
      uploadInstances(
        pageMesh.geometry.attributes.fadeEnd as T.InstancedBufferAttribute,
        pageMesh.count,
      )
      uploadInstances(
        pageMesh.geometry.attributes.bladeId as T.InstancedBufferAttribute,
        pageMesh.count,
      )
    }
  }
}
