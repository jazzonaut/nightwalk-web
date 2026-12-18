import * as T from 'three'
import type { Block } from '../core/buildings.ts'
import { scenery, worldgen } from '../core/config.ts'
import { balconySlabHeight } from './relief.ts'
import { sidewalkTop } from '../core/crosswalks.ts'
import { boothFront } from '../core/refuges.ts'
import { hash } from '../core/seed.ts'
import { StaticInstances, type CameraVolumes } from './visibility.ts'
import type { Frontage } from '../core/frontage.ts'
import {
  windowSizes,
  frameRange,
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
} from './facadeModels.ts'

const {
  floor_height: floor,
  window_spacing: spacing,
  ground_floor_height: ground,
} = worldgen.facades
// A street café reserves the middle divider for the door and its aisle.
// Wall-mounted notices and their crates need the same clearance as the column.
export function hasDivider(face: number, index: number, bays: number, width: number, seed: number) {
  return !(face === 2 && index * 2 === bays && boothFront(width, seed))
}
const angles = [Math.PI / 2, -Math.PI / 2, 0, Math.PI]
type Fitting = { x: number; y: number; z: number; w: number; h: number; d: number; blade: number }
type Place = (x: number, y: number, z: number, angle: number, variation: number) => void

// All pages for one casting share an indexed mesh and the same shader.
// Keep the padded set across uploads and filter it for both cameras each frame.
class Casting {
  private pages: { batch: T.InstancedMesh; visible: StaticInstances }[] = []
  private page = 0
  private matrix = new T.Matrix4()
  private scale = new T.Vector3()
  private parent: T.Object3D
  private material: T.ShaderMaterial
  private geometry: T.BufferGeometry
  private name: string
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
  put(x: number, y: number, z: number, angle: number, scale = 1, height = scale, width = scale) {
    if (!this.pages[this.page]) {
      const batch = new T.InstancedMesh(this.geometry, this.material, 1024)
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
  capture() {
    for (const { visible } of this.pages) visible.capture()
  }
  filter(view: CameraVolumes, eye: T.Vector3, end: number) {
    for (const { visible } of this.pages) visible.filter(view, eye, end)
  }
}

// Match the wall shader's centred grid and suppress its hidden apertures.
// Clip the floor and column loops before visiting the windows of tall towers.
export function windows(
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
    [w, h] = windowSizes[style]
  const base = min.y + (min.y === 0 ? ground : 0)
  const first = Math.max(min.y === 0 ? 1 : 0, Math.ceil((eye.y - range - base) / floor - 0.5))
  const last = Math.floor((Math.min(max.y - 1 - h / 2, eye.y + range) - base) / floor - 0.5)
  if (first > last) return
  for (const [id, angle] of angles.entries()) {
    const side = id < 2,
      normal = side ? 'x' : 'z',
      along = side ? 'z' : 'x'
    const face = (id % 2 ? min : max)[normal]
    const delta = face - eye[normal]
    if (Math.abs(delta) > range) continue
    const width = max[along] - min[along],
      columns = Math.floor((width - 2) / spacing)
    const origin = min[along] + (width - (columns - 1) * spacing) / 2
    const lo = Math.max(0, Math.ceil((eye[along] - range - origin) / spacing))
    const hi = Math.min(columns - 1, Math.floor((eye[along] + range - origin) / spacing))
    if (lo > hi) continue
    const signs = block.panels?.filter((p) => p.angle === angle)
    const mural =
      id === 3 &&
      style === 3 &&
      min.y === 0 &&
      max.y < worldgen.buildings.heritage_max_height &&
      plan.area !== 1 &&
      width >= 10 &&
      scenery.blocks.masonry_detail > 0
    const obstacles = fixtures.filter(
      (p) =>
        Math.abs(p[normal] - face) < 2 && (p.blade === 7 ? id === plan.front : id === plan.service),
    )
    for (let j = first; j <= last; j++) {
      if (mural && j === 1) continue
      const y = base + (j + 0.5) * floor
      const remaining = range * range - delta * delta - (eye.y - y) ** 2
      for (let i = lo; i <= hi; i++) {
        const u = origin + i * spacing
        if ((u - eye[along]) ** 2 > remaining) continue
        if (
          signs?.some(
            (p) =>
              Math.abs(p[along] - u) < (p.w + w) / 2 + 0.15 &&
              Math.abs(p.y - y) <= (p.h + h) / 2 + 0.15,
          )
        )
          continue
        if (
          obstacles.some((p) =>
            p.blade === 7
              ? Math.abs(p[along] - u) < spacing / 2 && y > p.y && y < p.y + floor
              : Math.abs(p[along] - u) < ((side ? p.d : p.w) + w) / 2 + 0.15 &&
                Math.abs(p.y - y) < (p.h + h) / 2 + 0.15,
          )
        )
          continue
        const x = side ? face : u,
          z = side ? u : face
        const key = hash(block.seed, j, i, id, 0x65b4)
        place(x, y, z, angle, key)
        if (plant && id !== plan.service && w >= 0.95) {
          const roll = key / 4294967296
          if (roll < scenery.facades.window_box_chance) plant(x, y - h / 2, z, angle, key)
        }
      }
    }
  }
}

export class FacadeParts {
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
  private range = 0
  constructor(parent: T.Object3D, material: T.ShaderMaterial) {
    const model = (g: T.BufferGeometry, name: string) => new Casting(parent, material, g, name)
    this.frames = windowSizes.map((_, i) => model(frameModel(i), 'Window surrounds ' + i))
    this.brackets = [0, 1, 2].map((area) => model(shopBracket(area), 'Shop brackets ' + area))
    this.eaves = [0, 1, 2].map((area) => model(shopEave(area), 'Shop eaves ' + area))
    this.notices = [0, 1, 2].map((area) => model(streetNotices(area), 'Street notices ' + area))
    this.corners = model(cornerModel(), 'Corner columns')
    this.guards = model(fanGuard(), 'Fan guards')
    this.braces = model(balconyBrace(), 'Balcony brackets')
    this.planters = [0, 1].map((i) => model(windowBox(i), 'Window boxes'))
    this.all = [
      ...this.frames,
      ...this.brackets,
      ...this.notices,
      ...this.eaves,
      this.corners,
      this.guards,
      this.braces,
      ...this.planters,
    ]
  }
  reset(eye: T.Vector3) {
    this.eye.copy(eye)
    this.range = frameRange() + scenery.visibility.architecture_step
    for (const model of this.all) model.reset()
  }
  add(block: Block, plan: Frontage, fixtures: Fitting[]) {
    const { min, max } = block.box,
      eye = this.eye
    const frames = this.frames[block.seed & 3]
    const plantBounds =
      windowSizes[block.seed & 3][1] * 0.5 +
      Math.max(this.planters[0].radius, this.planters[1].radius)
    windows(
      block,
      plan,
      fixtures,
      eye,
      this.range + Math.max(frames.radius, plantBounds),
      (x, y, z, angle) => frames.put(x, y, z, angle),
      (x, y, z, angle, key) =>
        this.planters[key & 1].put(x, y, z, angle, 0.84 + (0.16 * ((key >>> 8) & 255)) / 255),
    )
    if (min.y === 0) {
      for (const [id, angle] of angles.entries()) {
        if (id === plan.service) continue
        const side = id < 2,
          along = side ? 'z' : 'x',
          normal = side ? 'x' : 'z'
        const width = max[along] - min[along],
          bays = Math.max(1, Math.round(width / scenery.shops.bay_width))
        const face = (id % 2 ? min : max)[normal]
        const eave = this.eaves[plan.area]
        const sections = Math.ceil(width / eaveWidth),
          span = width / sections
        for (let i = 0; i < sections; i++) {
          const u = min[along] + (i + 0.5) * span
          if (
            (eye[along] - u) ** 2 + (eye[normal] - face) ** 2 + (eye.y - ground - floor) ** 2 <=
            (this.range + eave.radius) ** 2
          )
            eave.put(
              side ? face : u,
              ground + floor,
              side ? u : face,
              angle,
              1,
              1,
              span / eaveWidth,
            )
        }
        const bracket = this.brackets[plan.area],
          notice = this.notices[plan.area]
        for (let i = 0; i <= bays; i++) {
          const u = min[along] + (width * i) / bays
          const y = ground + floor
          const x = side ? face : u,
            z = side ? u : face
          const horizontal = (eye.x - x) ** 2 + (eye.z - z) ** 2
          if (horizontal + (eye.y - y) ** 2 <= (this.range + bracket.radius) ** 2)
            bracket.put(x, y, z, angle)
          if (
            plan.streetMask & (1 << id) &&
            hasDivider(id, i, bays, width, block.seed) &&
            horizontal + (eye.y - sidewalkTop) ** 2 <= (this.range + notice.radius) ** 2 &&
            hash(block.seed, id, i, 0x8ac1) / 4294967296 < scenery.street.clutter_chance
          )
            notice.put(x, sidewalkTop, z, angle)
        }
      }
    }
    const base = min.y === 0 ? ground + floor : min.y
    const limit = this.range + this.corners.radius
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const x = sx > 0 ? max.x : min.x,
          z = sz > 0 ? max.z : min.z
        if ((x - eye.x) ** 2 + (z - eye.z) ** 2 > limit ** 2) continue
        for (let y = base + floor / 2; y <= max.y - floor / 2; y += floor)
          if (Math.abs(y - eye.y) <= limit) this.corners.put(x, y, z, Math.atan2(sx, sz))
      }
    for (const part of fixtures) {
      const balcony = part.blade === 7
      const id = balcony ? plan.front : plan.service
      if (id < 0 || Math.abs(part.y - eye.y) > this.range + 3) continue
      const side = id < 2,
        sign = id % 2 ? -1 : 1
      const width = side ? part.d : part.w
      const mid = side ? part.z : part.x
      if (balcony) {
        const face = (sign > 0 ? max : min)[side ? 'x' : 'z']
        for (const u of [mid - width * 0.37, mid + width * 0.37])
          this.braces.put(
            side ? face : u,
            part.y - part.h / 2 - balconySlabHeight,
            side ? u : face,
            angles[id],
          )
        continue
      }
      const pair = part.blade === 5
      const { offset, axes } = fanProfiles[part.blade - 5]
      const rx = (hoopRadius * width) / axes[0],
        ry = (hoopRadius * part.h) / axes[1]
      const face = (side ? part.x : part.z) + sign * ((side ? part.w : part.d) / 2 + rx * 0.32)
      for (const pos of pair ? [-offset, offset] : [-offset]) {
        const u = mid + (side ? -sign : sign) * pos * width
        this.guards.put(side ? face : u, part.y, side ? u : face, angles[id], rx, ry)
      }
    }
  }
  capture() {
    for (const model of this.all) model.capture()
  }
  filter(view: CameraVolumes, eye: T.Vector3) {
    for (const model of this.all) model.filter(view, eye, frameRange())
  }
}
