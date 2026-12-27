// Instanced facade detail around the physical eye: window surrounds, window boxes, shop eaves,
// brackets, street notices, corner columns, fan guards and balcony brackets. Placement follows
// the wall shader's window grid; meshes come from facade-models.ts.

import { streetElevation } from '../core/street-elevation.ts'
import * as T from 'three'
import { RoofSet } from './rain-cover.ts'

import type { Block } from '../core/buildings.ts'
import { scenery, worldgen } from '../core/config.ts'
import { sidewalkTop } from '../core/crosswalks.ts'
import type { Frontage } from '../core/frontage.ts'
import { boothFront } from '../core/refuges.ts'
import { homeSlots, type Home } from '../core/window-life.ts'
import { hash } from '../core/seed.ts'
import {
  windowSizes,
  frameRange,
  FRAME_CLEARANCE,
  frameModel,
  shopBracket,
  streetNotices,
  shopEave,
  eaveWidth,
  cornerModel,
  fanGuard,
  fanProfiles,
  hoopRadius,
  balconyBrace,
  windowBox,
} from './facade-models.ts'
import { streetStyle, shopStyles, nightOwlLot, type ShopStyle } from './street-style.ts'
import { boothScreen, canopySection, shopPier, streetSill } from './models/street-fronts.ts'
import { canopyReach } from './models/indigo-tower.ts'
import { avenueBay, avenuePier } from './models/avenue-bays.ts'
import { nightOwlFront } from './models/night-owl.ts'
import { balconySlabHeight } from './relief.ts'
import { StaticInstances, type CameraVolumes } from './visibility.ts'

const {
  floor_height: floorHeight,
  window_spacing: windowSpacing,
  ground_floor_height: groundFloorHeight,
} = worldgen.facades

/** Instances per InstancedMesh page. A casting adds pages as needed. */
const PAGE_SIZE = 1024

/** Converts a 32-bit unsigned hash to a fraction in [0, 1). */
const UINT32_RANGE = 4294967296

/** Fixture `blade` codes: 5 and 6 are wall fans (5 is a pair), 7 is a balcony. */
const PAIRED_FAN = 5
const BALCONY = 7

/**
 * Yaw in radians for each face index: 0 = +x (max.x), 1 = -x (min.x), 2 = +z (max.z),
 * 3 = -z (min.z). Faces 0 and 1 are the "side" faces whose normal runs along x.
 */
const faceAngles = [Math.PI / 2, -Math.PI / 2, 0, Math.PI]

/** A wall fixture box (fan unit or balcony) in world metres; `blade` is its kind code. */
type Fitting = { x: number; y: number; z: number; w: number; h: number; d: number; blade: number }

/** Callback for one window position: world position, face yaw and the window's hash. */
type Place = (x: number, y: number, z: number, angle: number, variation: number) => void

/**
 * Whether shop bay divider `index` of `bays` on face `face` is built.
 * A street cafe reserves the middle divider on the +z face for the door and its aisle.
 * Wall-mounted notices and their crates need the same clearance as the column.
 */
export function hasDivider(face: number, index: number, bays: number, width: number, seed: number) {
  return !(face === 2 && index * 2 === bays && boothFront(width, seed))
}

/**
 * One instanced model. All pages share an indexed mesh and the same shader.
 * Keep the padded set across uploads and filter it for both cameras each frame.
 */
class Casting {
  datum?: number
  private pages: { batch: T.InstancedMesh; visible: StaticInstances }[] = []
  private page = 0
  private matrix = new T.Matrix4()
  private scale = new T.Vector3()
  private parent: T.Object3D
  private material: T.ShaderMaterial
  private geometry: T.BufferGeometry
  private name: string

  /** Bounding radius about the instance origin in metres, including any wind sway. */
  readonly radius: number

  constructor(
    parent: T.Object3D,
    material: T.ShaderMaterial,
    geometry: T.BufferGeometry,
    name: string,
  ) {
    this.parent = parent
    this.material = material
    this.geometry = geometry
    this.name = name
    geometry.computeBoundingSphere()
    this.radius =
      geometry.boundingSphere!.radius +
      geometry.boundingSphere!.center.length() +
      (geometry.userData.windReach ?? 0)
  }

  reset() {
    this.page = 0
    for (const { batch } of this.pages) batch.count = 0
  }

  /** Append one instance. `scale` is the depth (z) scale; height and width default to it. */
  put(
    x: number,
    y: number,
    z: number,
    angle: number,
    scale = 1,
    height = scale,
    width = scale,
    datum = this.datum,
  ) {
    if (datum !== undefined) y += datum - streetElevation(x, z)
    if (!this.pages[this.page]) {
      const batch = new T.InstancedMesh(this.geometry, this.material, PAGE_SIZE)
      batch.frustumCulled = false
      batch.count = 0
      this.parent.add(batch)
      batch.name = this.name
      this.pages.push({ batch, visible: new StaticInstances(batch) })
    }
    const { batch } = this.pages[this.page]
    this.matrix
      .makeRotationY(angle)
      .scale(this.scale.set(width, height, scale))
      .setPosition(x, y, z)
    batch.setMatrixAt(batch.count++, this.matrix)
    if (batch.count === batch.instanceMatrix.count) this.page++
  }

  /** Register the same placement used by the last instance, before frustum culling. */
  shelter(roofs: RoofSet) {
    if (!this.geometry.boundingBox) this.geometry.computeBoundingBox()
    roofs.model(this.geometry.boundingBox!, this.matrix)
  }

  capture() {
    for (const { visible } of this.pages) visible.capture()
  }

  filter(view: CameraVolumes, eye: T.Vector3, end: number) {
    for (const { visible } of this.pages) visible.filter(view, eye, end)
  }
}

/**
 * Visit every visible window of `block` within `range` metres of `eye`, calling `place` with
 * its centre and `plant` (when given) at the sill of windows that get a window box.
 * Match the wall shader's centred grid and suppress its hidden apertures: openings behind
 * signs, the painted mural band and wall fixtures are skipped. Clip the floor and column
 * loops before visiting the windows of tall towers.
 */
export function visitWindows(
  block: Block,
  plan: Frontage,
  fixtures: Fitting[],
  eye: T.Vector3,
  range: number,
  place: Place,
  plant?: Place,
) {
  const { min, max } = block.box
  const style = block.seed & 3,
    [windowWidth, windowHeight] = windowSizes[style]
  const base = min.y + (min.y === 0 ? groundFloorHeight : 0)
  const firstFloor = Math.max(
    min.y === 0 ? 1 : 0,
    Math.ceil((eye.y - range - base) / floorHeight - 0.5),
  )
  const lastFloor = Math.floor(
    (Math.min(max.y - 1 - windowHeight / 2, eye.y + range) - base) / floorHeight - 0.5,
  )
  if (firstFloor > lastFloor) return

  for (const [faceId, angle] of faceAngles.entries()) {
    const side = faceId < 2,
      normal = side ? 'x' : 'z',
      along = side ? 'z' : 'x'
    const face = (faceId % 2 ? min : max)[normal]
    const delta = face - eye[normal]
    if (Math.abs(delta) > range) continue

    const width = max[along] - min[along],
      columns = Math.floor((width - 2) / windowSpacing)
    const origin = min[along] + (width - (columns - 1) * windowSpacing) / 2
    const firstColumn = Math.max(0, Math.ceil((eye[along] - range - origin) / windowSpacing))
    const lastColumn = Math.min(
      columns - 1,
      Math.floor((eye[along] + range - origin) / windowSpacing),
    )
    if (firstColumn > lastColumn) continue

    // Test both jambs so a stepped fascia never cuts through a window.
    const bays = Math.max(1, Math.round(width / scenery.shops.bay_width))
    const bayWidth = width / bays
    const datum = streetElevation((min.x + max.x) / 2, (min.z + max.z) / 2)
    const heights: number[] = []
    if (min.y === 0)
      for (let k = 0; k < bays; k++) {
        const centre = min[along] + (k + 0.5) * bayWidth
        heights.push(
          base + floorHeight + streetElevation(side ? face : centre, side ? centre : face) - datum,
        )
      }
    const hoodAt = (u: number) =>
      heights[T.MathUtils.clamp(Math.floor((u - min[along]) / bayWidth), 0, bays - 1)]
    const signs = block.panels?.filter((p) => p.angle === angle)
    const mural =
      faceId === 3 &&
      style === 3 &&
      min.y === 0 &&
      max.y < worldgen.buildings.heritage_max_height &&
      plan.area !== 1 &&
      width >= 10 &&
      scenery.blocks.masonry_detail > 0
    const obstacles = fixtures.filter(
      (p) =>
        Math.abs(p[normal] - face) < 2 &&
        (p.blade === BALCONY ? faceId === plan.front : faceId === plan.service),
    )

    for (let floor = firstFloor; floor <= lastFloor; floor++) {
      if (mural && floor === 1) continue
      const y = base + (floor + 0.5) * floorHeight
      const remaining = range * range - delta * delta - (eye.y - y) ** 2
      for (let column = firstColumn; column <= lastColumn; column++) {
        const u = origin + column * windowSpacing
        if ((u - eye[along]) ** 2 > remaining) continue
        if (
          min.y === 0 &&
          y - windowHeight / 2 <
            Math.max(hoodAt(u - windowWidth / 2), hoodAt(u + windowWidth / 2)) + FRAME_CLEARANCE
        )
          continue
        if (
          signs?.some(
            (p) =>
              Math.abs(p[along] - u) < (p.w + windowWidth) / 2 + FRAME_CLEARANCE &&
              Math.abs(p.y - y) <= (p.h + windowHeight) / 2 + FRAME_CLEARANCE,
          )
        )
          continue
        if (
          obstacles.some((p) =>
            p.blade === BALCONY
              ? Math.abs(p[along] - u) < windowSpacing / 2 && y > p.y && y < p.y + floorHeight
              : Math.abs(p[along] - u) < ((side ? p.d : p.w) + windowWidth) / 2 + FRAME_CLEARANCE &&
                Math.abs(p.y - y) < (p.h + windowHeight) / 2 + FRAME_CLEARANCE,
          )
        )
          continue

        const x = side ? face : u,
          z = side ? u : face
        const key = hash(block.seed, floor, column, faceId, 0x65b4)
        place(x, y, z, angle, key)
        if (plant && faceId !== plan.service && windowWidth >= 0.95) {
          const roll = key / UINT32_RANGE
          if (roll < scenery.facades.window_box_chance)
            plant(x, y - windowHeight / 2, z, angle, key)
        }
      }
    }
  }
}

/**
 * Owns every facade detail casting for the city. Call `reset` with the upload eye, `add` for
 * each block, then `capture`; `filter` then selects instances for both cameras each frame.
 */
export class FacadeParts {
  readonly roofs = new RoofSet()
  /** Potential acoustic sources, rebuilt with the actual unobstructed frames. */
  readonly homes: Home[] = []
  /** Selected first-storey window heads in the current padded upload, in world metres. */
  readonly lintels: T.Matrix4[] = []
  /** Mounts below the outer timber rafters of street-facing market eaves. */
  readonly drops: T.Matrix4[] = []
  /** Active café floor centre in metres, shared by the timber and pavement shaders. */
  cafe?: T.Vector3
  private fronts = new Map<ShopStyle, { roof: Casting; post: Casting; sill?: Casting }>()
  private styles: ShopStyle[] = []
  private screens: Casting[]
  private sillReach = 0
  private bay: Casting
  private cornice: Casting
  private pier: Casting
  private marquee: Casting
  private frames: Casting[]
  private brackets: Casting[]
  private notices: Casting[]
  private eaves: Casting[]
  private corners: Casting
  private guards: Casting
  private braces: Casting
  private planters: Casting[]
  private all: Casting[]
  private eye = new T.Vector3()

  /** Placement radius in metres: the frame fade range plus one upload step of camera travel. */
  private range = 0

  constructor(parent: T.Object3D, material: T.ShaderMaterial) {
    const model = (geometry: T.BufferGeometry, name: string) =>
      new Casting(parent, material, geometry, name)
    this.bay = model(avenueBay(), 'Avenue bow windows')
    this.cornice = model(avenueBay(true), 'Avenue cornices')
    this.pier = model(avenuePier(), 'Avenue pilasters')
    this.marquee = model(nightOwlFront(), 'Night Owl marquee')
    this.frames = windowSizes.map((_, i) => model(frameModel(i), 'Window surrounds ' + i))
    this.brackets = [0, 1, 2].map((area) => model(shopBracket(area), 'Shop brackets ' + area))
    this.eaves = [0, 1, 2].map((area) => model(shopEave(area), 'Shop eaves ' + area))
    this.notices = [0, 1, 2].map((area) => model(streetNotices(area), 'Street notices ' + area))
    this.corners = model(cornerModel(), 'Corner columns')
    this.guards = model(fanGuard(), 'Fan guards')
    this.braces = model(balconyBrace(), 'Balcony brackets')
    this.planters = [0, 1].map((i) => model(windowBox(i), 'Window boxes'))
    this.screens = (['iron', 'tile', 'timber'] as const).map((style) =>
      model(boothScreen(style), 'Booth screen ' + style),
    )
    this.all = [
      ...this.screens,
      this.bay,
      this.pier,
      this.cornice,
      this.marquee,
      ...this.frames,
      ...this.brackets,
      ...this.notices,
      ...this.eaves,
      this.corners,
      this.guards,
      this.braces,
      ...this.planters,
    ]
    for (const style of shopStyles) {
      if (style === 'original') continue
      const roof = model(canopySection(style), 'Shop hood ' + style)
      const post = model(shopPier(style), 'Shop pier ' + style)
      const sill = style === 'bow' ? undefined : model(streetSill(style), 'Street sill ' + style)
      this.fronts.set(style, { roof, post, sill })
      this.all.push(roof, post)
      if (sill) {
        this.all.push(sill)
        this.sillReach = Math.max(this.sillReach, sill.radius + floorHeight / 2)
      }
    }
  }

  /** Clear all instances and start a new upload centred on `eye`. */
  reset(eye: T.Vector3) {
    this.roofs.reset()
    this.cafe = undefined
    this.homes.length = 0
    this.drops.length = 0
    this.lintels.length = 0
    this.eye.copy(eye)
    this.range = frameRange() + scenery.visibility.architecture_step
    for (const model of this.all) model.reset()
  }

  /** Fit each street refuge end independently, retaining some plain timber walls. */
  addBooth(center: T.Vector3, seed: number) {
    for (const side of [-1, 1]) {
      const screen = this.screens[hash(seed, side, 0x437a) % (this.screens.length + 1)]
      if (!screen) continue
      // Outside of quarter.ts's 120 mm wall at 3.99 m.
      const x = center.x + side * 4.05
      const d2 = (x - this.eye.x) ** 2 + (center.y - this.eye.y) ** 2 + (center.z - this.eye.z) ** 2
      if (d2 <= (this.range + screen.radius) ** 2)
        screen.put(
          x,
          center.y,
          center.z,
          (side * Math.PI) / 2,
          1,
          1,
          1,
          streetElevation(center.x, center.z),
        )
    }
  }

  /** Mount the café at the existing refuge, allowing for the full canopy and upload step. */
  addCafe(center: T.Vector3) {
    if (center.distanceToSquared(this.eye) > (this.range + this.marquee.radius) ** 2) return
    this.cafe = center
    this.marquee.put(center.x, center.y, center.z, 0)
    this.marquee.shelter(this.roofs)
  }

  /** Fit up to six floors to the existing windows on bowed elevations.
   * End bays span three windows each, with the remaining windows in the middle bay. */
  private avenue(block: Block, face: number) {
    const { min, max } = block.box
    const side = face < 2,
      axis = side ? 'z' : 'x'
    const width = max[axis] - min[axis]
    const columns = Math.floor((width - 2) / windowSpacing)
    if (columns < 4) return
    const base = groundFloorHeight + floorHeight
    // Stop at a complete capital below the lowest sign. The curved cornice
    // projects farther from the wall than the neon tubing.
    let ceiling = max.y
    for (const panel of block.panels ?? []) {
      if (panel.angle === faceAngles[face])
        ceiling = Math.min(ceiling, panel.y - panel.h / 2 - FRAME_CLEARANCE)
    }
    const levels = 3 * Math.min(2, Math.floor((ceiling - base - 0.5) / (3 * floorHeight)))
    if (levels < 3) return
    const groups = columns >= 9 ? [3, columns - 6, 3] : [columns]
    const plane = (face % 2 ? min : max)[side ? 'x' : 'z']
    const mid = (min[axis] + max[axis]) / 2
    const place = (model: Casting, u: number, y: number, scale = 1) => {
      const x = side ? plane : mid + u,
        z = side ? mid + u : plane
      if (
        (x - this.eye.x) ** 2 + (z - this.eye.z) ** 2 + (y - this.eye.y) ** 2 <=
        (this.range + model.radius * Math.max(1, scale)) ** 2
      )
        model.put(x, y, z, faceAngles[face], 1, 1, scale)
    }
    for (let i = 0; i <= levels; i++) {
      let start = (-columns * windowSpacing) / 2
      const y = base + i * floorHeight
      const pier = i % 3 === 0 && i + 3 <= levels
      if (pier) place(this.pier, start, y)
      for (const count of groups) {
        const span = count * windowSpacing
        place(i === levels ? this.cornice : this.bay, start + span / 2, y, count / 3)
        start += span
        if (pier) place(this.pier, start, y)
      }
    }
  }

  /** Add the detail for one block section within range of the upload eye. */
  add(block: Block, plan: Frontage, fixtures: Fitting[], datum?: number) {
    for (const casting of this.all) casting.datum = datum
    // Only the ground section owns the shop row. Reuse these four choices
    // for the canopy, bay dividers and the unobstructed windows above.
    for (let face = 0; face < 4; face++) {
      const style = streetStyle(block, plan, face)
      this.styles[face] = style
      if (
        style === 'bow' &&
        (block.id === nightOwlLot || !(plan.apartments && face === plan.front))
      )
        this.avenue(block, face)
    }
    if (block.indigo) {
      if (block.box.min.y === 0) this.addShopfronts(block, plan)
      for (const casting of this.all) casting.datum = undefined
      return
    }
    const frames = this.frames[block.seed & 3]
    const plantBounds =
      windowSizes[block.seed & 3][1] * 0.5 +
      Math.max(this.planters[0].radius, this.planters[1].radius)
    visitWindows(
      block,
      plan,
      fixtures,
      this.eye,
      this.range + Math.max(frames.radius, plantBounds, this.sillReach),
      (x, y, z, angle, key) => {
        if (plan.apartments && block.seed % 25 !== 0 && (key & 255) < homeSlots)
          this.homes.push({ x, y, z, key })
        frames.put(x, y, z, angle)
        const face = faceAngles.indexOf(angle)
        const sill =
          y <= groundFloorHeight + 4 * floorHeight
            ? this.fronts.get(this.styles[face])?.sill
            : undefined
        if (sill && !(plan.apartments && face === plan.front)) {
          const line = y + floorHeight / 2
          if (
            line + 0.5 < block.box.max.y &&
            !block.panels?.some((p) => p.angle === angle && Math.abs(line - p.y) < p.h / 2 + 0.5)
          )
            sill.put(x, line, z, angle)
        }
        // Keep the decorative course on street elevations and clear of balcony brackets.
        const first = block.box.min.y || groundFloorHeight + floorHeight
        if (Math.abs(y - first - floorHeight / 2) > 0.01 || block.stationFace || block.gallery)
          return
        if (face === plan.service || !(plan.streetMask & (1 << face))) return
        const [width, height] = windowSizes[block.seed & 3]
        const room = (floorHeight - height) / 2 - 0.24
        if (room < 0.18) return
        this.lintels.push(
          new T.Matrix4()
            .makeRotationY(angle)
            .scale(new T.Vector3((width + 0.14) / 2, Math.min(1, room / 0.47), 0.87))
            .setPosition(
              x,
              y + height / 2 + 0.116 + (datum ?? streetElevation(x, z)) - streetElevation(x, z),
              z,
            ),
        )
      },
      (x, y, z, angle, key) =>
        this.planters[key & 1].put(x, y, z, angle, 0.84 + (0.16 * ((key >>> 8) & 255)) / 255),
    )
    if (block.box.min.y === 0) this.addShopfronts(block, plan)
    this.addCornerColumns(block)
    this.addFixtureTrim(block, plan, fixtures)
    for (const casting of this.all) casting.datum = undefined
  }

  /** Eaves, bay brackets and street notices along every non-service ground-floor face. */
  private addShopfronts(block: Block, plan: Frontage) {
    const { min, max } = block.box,
      eye = this.eye
    const shopTop = groundFloorHeight + floorHeight
    for (const [faceId, angle] of faceAngles.entries()) {
      if (faceId === plan.service) continue
      const side = faceId < 2,
        along = side ? 'z' : 'x',
        normal = side ? 'x' : 'z'
      const width = max[along] - min[along],
        bays = Math.max(1, Math.round(width / scenery.shops.bay_width))
      const face = (faceId % 2 ? min : max)[normal]

      // Eaves are split into equal sections no wider than the modelled eave.
      const kit =
        block.id === nightOwlLot && faceId === 2 ? undefined : this.fronts.get(this.styles[faceId])
      const eave = kit?.roof ?? this.eaves[plan.area]
      const depth = kit ? Math.max(1.34, canopyReach(!!(plan.boulevardMask & (1 << faceId)))) : 1
      const level = (u: number) => streetElevation(side ? face : u, side ? u : face)
      const stepped =
        level(min[along]) !== level(max[along]) ||
        level((min[along] + max[along]) / 2) !== level(max[along])
      const sections = stepped
          ? bays * Math.ceil(width / bays / eaveWidth)
          : Math.ceil(width / eaveWidth),
        sectionWidth = width / sections
      for (let i = 0; i < sections; i++) {
        const u = min[along] + (i + 0.5) * sectionWidth
        const datum = level(
          min[along] + ((Math.floor(((i + 0.5) * bays) / sections) + 0.5) * width) / bays,
        )
        if (
          (eye[along] - u) ** 2 +
            (eye[normal] - face) ** 2 +
            (eye.y - groundFloorHeight - floorHeight) ** 2 <=
          (this.range + eave.radius * depth) ** 2
        ) {
          eave.put(
            side ? face : u,
            shopTop,
            side ? u : face,
            angle,
            depth,
            1,
            sectionWidth / eaveWidth,
            datum,
          )
          eave.shelter(this.roofs)
          if (!kit && plan.area === 0 && plan.streetMask & (1 << faceId) && i % 3 === 1) {
            const outward = faceId % 2 ? -1 : 1
            const lip = face + outward * 1.11
            this.drops.push(
              new T.Matrix4()
                .makeScale(0.61, 0.61, 0.61)
                .setPosition(
                  side ? lip : u,
                  shopTop - 0.21 + datum - streetElevation(side ? lip : u, side ? u : lip),
                  side ? u : lip,
                ),
            )
          }
        }
      }

      // A bracket on every bay divider; a notice on street-facing dividers by chance. The divider
      // behind a café booth door is open, so it carries neither.
      const bracket = kit?.post ?? this.brackets[plan.area],
        notice = this.notices[plan.area]
      for (let i = 0; i <= bays; i++) {
        if (!hasDivider(faceId, i, bays, width, block.seed)) continue
        const u = min[along] + (width * i) / bays
        const x = side ? face : u,
          z = side ? u : face
        const horizontal = (eye.x - x) ** 2 + (eye.z - z) ** 2
        if (horizontal + (eye.y - shopTop) ** 2 <= (this.range + bracket.radius) ** 2)
          bracket.put(
            x,
            shopTop,
            z,
            angle,
            1,
            1,
            1,
            Math.max(
              level(min[along] + ((Math.max(0, i - 1) + 0.5) * width) / bays),
              level(min[along] + ((Math.min(bays - 1, i) + 0.5) * width) / bays),
            ),
          )
        if (
          plan.streetMask & (1 << faceId) &&
          horizontal + (eye.y - sidewalkTop) ** 2 <= (this.range + notice.radius) ** 2 &&
          hash(block.seed, faceId, i, 0x8ac1) / UINT32_RANGE < scenery.street.clutter_chance
        )
          notice.put(x, sidewalkTop, z, angle, 1, 1, 1, level(u))
      }
    }
  }

  /** One column segment per floor on each vertical corner, above the shop storey. */
  private addCornerColumns(block: Block) {
    const { min, max } = block.box,
      eye = this.eye
    const base = min.y === 0 ? groundFloorHeight + floorHeight : min.y
    const limit = this.range + this.corners.radius
    for (const signX of [-1, 1])
      for (const signZ of [-1, 1]) {
        const x = signX > 0 ? max.x : min.x,
          z = signZ > 0 ? max.z : min.z
        if ((x - eye.x) ** 2 + (z - eye.z) ** 2 > limit ** 2) continue
        for (let y = base + floorHeight / 2; y <= max.y - floorHeight / 2; y += floorHeight)
          if (Math.abs(y - eye.y) <= limit) this.corners.put(x, y, z, Math.atan2(signX, signZ))
      }
  }

  /** Brackets under balconies on the front face and guards over fans on the service face. */
  private addFixtureTrim(block: Block, plan: Frontage, fixtures: Fitting[]) {
    const { min, max } = block.box
    for (const part of fixtures) {
      const balcony = part.blade === BALCONY
      const faceId = balcony ? plan.front : plan.service
      if (faceId < 0 || Math.abs(part.y - this.eye.y) > this.range + 3) continue
      const side = faceId < 2,
        sign = faceId % 2 ? -1 : 1
      const width = side ? part.d : part.w
      const mid = side ? part.z : part.x
      if (balcony) {
        this.roofs.add(
          part.x,
          part.z,
          part.w,
          part.d,
          part.y - part.h / 2 + (this.braces.datum ?? streetElevation(part.x, part.z)),
        )
        const face = (sign > 0 ? max : min)[side ? 'x' : 'z']
        for (const u of [mid - width * 0.37, mid + width * 0.37])
          this.braces.put(
            side ? face : u,
            part.y - part.h / 2 - balconySlabHeight,
            side ? u : face,
            faceAngles[faceId],
          )
        continue
      }

      // Scale the hoop guard to the fan opening; it stands slightly proud of the unit.
      const pair = part.blade === PAIRED_FAN
      const { offset, axes } = fanProfiles[part.blade - 5]
      const radiusX = (hoopRadius * width) / axes[0],
        radiusY = (hoopRadius * part.h) / axes[1]
      const face = (side ? part.x : part.z) + sign * ((side ? part.w : part.d) / 2 + radiusX * 0.32)
      for (const position of pair ? [-offset, offset] : [-offset]) {
        const u = mid + (side ? -sign : sign) * position * width
        this.guards.put(
          side ? face : u,
          part.y,
          side ? u : face,
          faceAngles[faceId],
          radiusX,
          radiusY,
        )
      }
    }
  }

  /** Snapshot the current instances as the padded candidate set for per-frame filtering. */
  capture() {
    for (const model of this.all) model.capture()
  }

  /** Select the instances visible to either camera, fading by distance from `eye`. */
  filter(view: CameraVolumes, eye: T.Vector3) {
    for (const model of this.all) model.filter(view, eye, frameRange())
  }
}
