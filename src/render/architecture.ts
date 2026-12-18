import { FacadeParts, hasDivider } from './facadeParts.ts'
import { frameRange } from './facadeModels.ts'
import { markets } from '../core/viaduct.ts'
import { castCityShadow } from './shadows.ts'
import { shopCode, shopBay } from '../core/cityLife.ts'
import * as T from 'three'
import type { Block } from '../core/buildings.ts'
import { worldgen as cfg, scenery } from '../core/config.ts'
import { boothFront } from '../core/refuges.ts'
import { frontage, type Frontage } from '../core/frontage.ts'
import type { World } from '../core/world.ts'
import { relief, reliefPalette, type Vent } from './relief.ts'
import { chunkSize } from '../core/roads.ts'
import { uploadInstances } from './batch.ts'
import { fraction } from '../core/seed.ts'
import { recordBranch } from './lettering.ts'
import { localTint } from './districts.ts'

// Shared with the roller in architecture.glsl. The phase is local to each door.
export const shiftEdges = [0, 0.025, 0.255, 0.28] as const
type Workshop = { p: T.Vector3; phase: number; kind: number }
const { facades, shops, visibility } = scenery
function palette() {
  if (!(shops.bay_width > 0)) throw new RangeError('Shop bay width must be positive')
  return {
    steel: new T.Color(facades.steel),
    canopy: shops.canopy_colors.map((c) => new T.Color(c)),
    ...reliefPalette(),
  }
}
type Display = { p: T.Vector3; tile: number; branch: number; closure: number; power: number }
export type Stall = T.Vector3 & { yaw: number }
export const counterTop = 1.525
type Detail = {
  x: number
  y: number
  z: number
  w: number
  h: number
  d: number
  c: T.Color
  closure?: number
  blade: number
  tier: 'aerial_end' | 'trim_end' | 'facade_end'
}

function generate(block: Block, colors: ReturnType<typeof palette>, plan: Frontage, above?: Block) {
  const { steel, canopy } = colors
  const { box: bounds, seed, roof } = block
  const size = bounds.getSize(new T.Vector3()),
    v = bounds.getCenter(new T.Vector3())
  const tint = (seed & 65535) / 65535
  const { area } = plan
  const accent = localTint(area)
  const boxes: Detail[] = []
  const vents: Vent[] = []
  const stalls: Stall[] = []
  const displays: Display[] = []
  const records: T.Vector3[] = []
  const workshops: Workshop[] = []
  const box = (
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    c: T.Color,
    fine = false,
    blade = 0,
  ) => {
    boxes.push({
      x,
      y,
      z,
      w,
      h,
      d,
      c,
      blade,
      tier: roof ? 'aerial_end' : fine ? 'trim_end' : 'facade_end',
    })
  }
  if (roof) {
    // Keep aerials on the outside corner, away from the central prism.
    if (Math.min(size.x, size.z) > 7 && seed % 3 !== 0) {
      const x = bounds.min.x + 0.75,
        z = bounds.min.z + 0.75,
        y = bounds.max.y
      const h = 5 + (seed % 13)
      box(x, y + 0.65, z, 1, 1.3, 1, steel, false, 6)
      box(x, y + 0.095, z, 1.27, 0.19, 1.27, colors.alloy)
      box(x, y + 1.34, z, 1.1, 0.08, 1.1, colors.enamel)
      for (const s of [-1, 1]) {
        box(x + s * 0.23, y + h * 0.34, z, 0.048, h * 0.68, 0.048, colors.enamel)
        box(x, y + h * (0.44 + s * 0.18), z, 0.62, 0.092, 0.27, colors.alloy)
      }
      box(x, y + h / 2, z, 0.19, h, 0.19, steel)
      for (const sign of [-1, 1]) {
        box(x + sign * 0.48, y + h * 0.68, z, 0.96, 0.12, 0.12, steel)
        box(x + sign * 0.89, y + h * 0.68, z, 0.23, 1.86, 0.32, steel)
      }
      box(x, y + h, z, 0.38, 0.42, 0.38, new T.Color(6, 0.035, 0.012))
    }
    return { boxes, vents, stalls, displays, records, workshops, fixtures: [] }
  }

  const start = bounds.min.y + (bounds.min.y === 0 ? cfg.facades.ground_floor_height : 0)
  const lip = cfg.facades.ledge_depth * 2
  if (bounds.min.y === 0) {
    // Projecting rain hoods, illuminated lips and recessed bay dividers.
    const neon = canopy[Math.floor(((tint * 3.1) % 1) * canopy.length)]
      .clone()
      .lerp(accent, scenery.blocks.district_strength)
    for (const side of [false, true]) {
      const width = side ? size.z : size.x
      const bays = Math.max(1, Math.round(width / shops.bay_width))
      for (const sign of [-1, 1]) {
        const face = (side ? size.x : size.z) / 2
        const trim = (
          offset: number,
          y: number,
          out: number,
          w: number,
          h: number,
          d: number,
          c: T.Color,
          blade = 0,
        ) => {
          const depth = sign * (face + out)
          box(
            v.x + (side ? depth : offset),
            y,
            v.z + (side ? offset : depth),
            side ? d : w,
            h,
            side ? w : d,
            c,
            false,
            blade,
          )
        }
        const faceId = (side ? 0 : 2) + Number(sign < 0)
        const code = shopCode(seed, faceId)
        if (seed % 25 !== 0 && width / bays > 5)
          for (let k = 0; k < bays; k++) {
            const { tile } = shopBay(code, k)
            if (
              faceId !== plan.service &&
              width >= shops.min_retail_width &&
              seed % 5 !== 0 &&
              tile !== 3 &&
              tile !== 7
            )
              continue
            const offset = sign * (side ? -1 : 1) * width * ((k + 0.5) / bays - 0.5)
            if (faceId === 2 && boothFront(width, seed) && Math.abs(offset) < 4.2) continue
            const out = sign * (face + 0.85)
            const shop = (code + k * 347) >>> 0
            workshops.push({
              p: new T.Vector3(v.x + (side ? out : offset), 1.7, v.z + (side ? offset : out)),
              phase: (shop % 101) / 101,
              kind: shop % 4 === 0 ? 3 : area,
            })
          }
        if (faceId === plan.service) {
          trim(0, start + cfg.facades.floor_height - 0.08, 0.19, width, 0.22, 0.5, steel)
          continue
        }
        trim(0, start + cfg.facades.floor_height - 0.01, 0.48, width + 0.36, 0.24, 1.04, steel)
        trim(0, start + cfg.facades.floor_height - 0.05, 1.01, width - 0.38, 0.075, 0.045, neon)
        for (let k = 0; k <= bays; k++) {
          if (!hasDivider(faceId, k, bays, width, seed)) continue
          trim(width * (k / bays - 0.5), 2.65, 0.08, 0.24, 4.5, 0.34, steel)
        }
        // Match the face numbering and left-to-right bay order in shopfront().
        if (width < shops.min_retail_width || seed % 5 === 0 || width / bays < 5) continue
        // One enamel address board at the approach to a wide frontage.
        if (width > 13 && code % 3 === 0 && scenery.blocks.district_strength > 0) {
          trim(
            sign * (side ? -1 : 1) * (2.55 - width / 2),
            5.56,
            0.48,
            3.88,
            0.95,
            0.26,
            steel,
            -1 - area,
          )
        }
        for (let k = 0; k < bays; k++) {
          const { tile } = shopBay(code, k)
          // Register only openable retail bays, using the same seed and face as shopfront().
          if (tile <= 2 || tile === 4) {
            const a = sign * (side ? -1 : 1) * width * ((k + 0.5) / bays - 0.5)
            const depth = sign * (face + 1.22)
            displays.push({
              p: new T.Vector3(v.x + (side ? depth : a), 2.38, v.z + (side ? a : depth)),
              tile,
              branch: recordBranch(faceId, seed, plan.streetMask),
              closure: shopBay(code, k).closure,
              power: ((code >>> 16) % 11) * 0.1,
            })
          }
          if (tile === 2) {
            const along = sign * (side ? -1 : 1) * width * ((k + 0.5) / bays - 0.5)
            records.push(
              new T.Vector3(
                v.x + (side ? sign * face : along),
                2,
                v.z + (side ? along : sign * face),
              ),
            )
          }
          // The takeaway counter extends an existing ramen kitchen. Keep
          // the entrance and the opposing projecting sign unobstructed.
          if (
            area === 0 &&
            tile === 0 &&
            width / bays > 9 &&
            fraction(k + 83, code) < scenery.blocks.stall_chance
          ) {
            const center = sign * (side ? -1 : 1) * width * ((k + 0.74) / bays - 0.5)
            const out = sign * (face + 1.8)
            stalls.push(
              Object.assign(
                new T.Vector3(v.x + (side ? out : center), 1.6, v.z + (side ? center : out)),
                { yaw: side ? (sign * Math.PI) / 2 : sign > 0 ? 0 : Math.PI },
              ),
            )
            const timber = new T.Color('#432337'),
              brass = new T.Color('#754128')
            trim(center, 3.58, 1.15, 4.28, 0.17, 2.33, steel)
            trim(center, 3.48, 2.28, 4.32, 0.1, 0.095, brass)
            trim(center, 3.08, 2.31, 4.06, 0.75, 0.024, steel, -5)
            trim(center, 2.48, 2.1, 3.55, 0.5, 0.02, steel, -8)
            for (let i = 0; i < 4; i++)
              trim(center + (i - 1.5) * 0.8875, 3.11, 2.1, 0.022, 0.79, 0.022, steel)
            trim(center, 2.77, 1.42, 3.86, 0.065, 0.11, new T.Color(1.6, 0.48, 0.095))
            for (const end of [-1, 1])
              trim(center + end * 1.91, 1.94, 2.14, 0.11, 3.17, 0.11, timber)
            trim(center, 0.94, 1.89, 3.6, 1, 0.64, timber)
            trim(center, counterTop - 0.055, 1.93, 3.84, 0.11, 0.88, timber)
            trim(center, counterTop - 0.087, 2.375, 3.87, 0.042, 0.032, brass)
            for (const end of [-1, 1]) {
              for (const level of [0.54, 1.36, 2.61, 3.37])
                trim(center + end * 1.91, level, 2.14, 0.167, 0.084, 0.164, colors.alloy)
              for (let j = 0; j < 4; j++)
                trim(center + end * (1.329 + j * 0.126), 0.897, 2.223, 0.101, 0.79, 0.066, brass)
            }
            trim(center, 1.32, 2.22, 3.45, 0.04, 0.04, new T.Color(1.25, 0.27, 0.035))
            trim(center, 1, 2.232, 2.45, 0.56, 0.036, steel, -4)
          }
          if ((tile > 2 && tile !== 4) || fraction(k + 17, code) >= scenery.interiors.sign_chance)
            continue
          const offset = sign * (side ? -1 : 1) * width * ((k + 0.22) / bays - 0.5)
          const art = tile === 4 ? 4 : tile + 1
          trim(offset, 4.55, 0.78, 0.09, 0.09, 1.18, steel)
          trim(offset, 3.52, 1.1, 0.14, 2.22, 0.61, steel, art)
          boxes[boxes.length - 1].closure = shopBay(code, k).closure
        }
      }
    }
  }
  for (
    let y = start + (bounds.min.y === 0 ? cfg.facades.floor_height : 0);
    y < bounds.max.y - 1;
    y += cfg.facades.floor_height
  ) {
    box(v.x, y, v.z, size.x + lip, cfg.facades.ledge_height, size.z + lip, steel)
  }
  if (above && above.id === block.id && !above.roof) {
    // Cap exposed terrace edges only. Leave the centre of each landing free.
    const top = bounds.max.y
    for (const side of [true, false]) {
      const normal = side ? 'x' : 'z',
        along = side ? 'z' : 'x'
      const width = size[along]
      for (const sign of [-1, 1]) {
        const edge = sign > 0 ? 'max' : 'min'
        const face = bounds[edge][normal]
        const depth = sign * (face - above.box[edge][normal])
        if (depth < cfg.facades.window_spacing || width < 4) continue
        const trim = (
          offset: number,
          out: number,
          h: number,
          w: number,
          t: number,
          d: number,
          c: T.Color,
          fine = false,
        ) => {
          const a = v[along] + offset,
            b = face + sign * out
          box(side ? b : a, top + h, side ? a : b, side ? d : w, t, side ? w : d, c, fine)
        }
        // Projecting cornice, patinated coping and an inset line of soffit lamps.
        trim(0, 0.12, -0.35, width - 0.14, 0.62, 0.43, colors.graphite)
        trim(0, 0.16, -0.071, width - 0.08, 0.135, 0.57, colors.alloy)
        trim(0, -0.18, 0.29, width - 0.74, 0.59, 0.237, colors.enamel)
        trim(0, -0.18, 0.615, width - 0.64, 0.087, 0.318, steel)
        trim(0, 0.347, -0.49, width - 0.81, 0.077, 0.037, accent.clone().multiplyScalar(0.52))
        const bays = Math.ceil(width / cfg.facades.floor_height)
        for (let i = 0; i <= bays; i++)
          trim(
            (width - 0.86) * (i / bays - 0.5),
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
  relief(block, box, colors, vents, plan)
  return {
    boxes,
    displays,
    vents,
    stalls,
    records,
    workshops,
    fixtures: boxes.filter((b) => b.blade >= 5 && b.blade <= 7),
  }
}

function nearby(eye: T.Vector3, b: Detail, range: number) {
  // Distance to the nearest point, including very tall fins and long ledges.
  const x = Math.max(0, Math.abs(eye.x - b.x) - b.w * 0.5)
  const y = Math.max(0, Math.abs(eye.y - b.y) - b.h * 0.5)
  const z = Math.max(0, Math.abs(eye.z - b.z) - b.d * 0.5)
  return x * x + y * y + z * z <= range ** 2
}

export class Architecture {
  private colors = palette()
  invalidate(rebuild: boolean) {
    this.anchor.x = Infinity
    if (rebuild) {
      this.colors = palette()
      this.cache = new WeakMap()
    }
  }
  vents: Vent[] = []
  displays: Display[] = []
  stalls: Stall[] = []
  workshops: Workshop[] = []
  records: T.Vector3[] = []
  private cache = new WeakMap<Block, ReturnType<typeof generate>>()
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
  get mesh() {
    return this.pages[0]
  }
  private addPage() {
    const capacity = 16384
    const geometry = new T.BoxGeometry()
    geometry.setAttribute('fadeEnd', new T.InstancedBufferAttribute(new Float32Array(capacity), 1))
    geometry.setAttribute(
      'bladeId',
      new T.InstancedBufferAttribute(new Float32Array(capacity * 2), 2),
    )
    const mesh = new T.InstancedMesh(geometry, this.material, capacity)
    mesh.count = 0
    mesh.frustumCulled = false
    castCityShadow(mesh)
    const parent = this.pages[0] ?? this.scene
    parent.add(mesh)
    this.pages.push(mesh)
    return mesh
  }
  update(world: World, eye: T.Vector3) {
    // Buffer one step of camera travel beyond the last visible pixel.
    const { architecture_step: step, facade_end: silhouette, aerial_end: aerial } = visibility
    if (this.world === world && this.anchor.distanceToSquared(eye) < step * step) return
    this.world = world
    this.anchor.copy(eye)
    this.parts.reset(eye)
    this.vents = []
    this.stalls = []
    this.displays = []
    this.records = []
    this.workshops = []
    const radius = Math.max(aerial + 18, silhouette + 3) + step
    const minX = Math.floor((eye.x - radius) / chunkSize),
      maxX = Math.floor((eye.x + radius) / chunkSize)
    const minZ = Math.floor((eye.z - radius) / chunkSize),
      maxZ = Math.floor((eye.z + radius) / chunkSize)
    for (const mesh of this.pages) mesh.count = 0
    let page = 0,
      mesh = this.mesh
    for (const cell of world.cells.values()) {
      if (cell.i < minX || cell.i > maxX || cell.j < minZ || cell.j > maxZ) continue
      for (const { x, z, side } of markets(cell))
        for (const k of [-1, 0, 1]) {
          const p = new T.Vector3(x - side * 2.08, 1.6, z + k * 4.6)
          if (p.distanceTo(eye) < Math.min(silhouette, scenery.motorway.market_visibility_m) + step)
            this.stalls.push(Object.assign(p, { yaw: (-side * Math.PI) / 2 }))
        }
      let ground = cell.blocks[0]
      for (const [index, block] of cell.blocks.entries()) {
        if (block.box.min.y === 0) ground = block
        // Aerials rise up to 17 m, allow 3 m for projecting shop counters.
        if (block.box.distanceToPoint(eye) > (block.roof ? aerial + 18 : silhouette + 3) + step)
          continue
        let details = this.cache.get(block)
        if (!details) {
          details = generate(block, this.colors, frontage(ground), cell.blocks[index + 1])
          this.cache.set(block, details)
        }
        if (!block.roof && block.box.distanceToPoint(eye) <= frameRange() + step + 3)
          this.parts.add(block, frontage(ground), details.fixtures)
        this.vents.push(...details.vents)
        this.stalls.push(...details.stalls)
        this.displays.push(...details.displays)
        this.records.push(...details.records)
        this.workshops.push(...details.workshops)
        for (const b of details.boxes) {
          const end = visibility[b.tier]
          if (!nearby(eye, b, end + step)) continue
          // Dense districts can spill into a second batch without losing a facade.
          if (mesh.count === mesh.instanceMatrix.count) mesh = this.pages[++page] ?? this.addPage()
          // All boxes are axis aligned. The rest of the identity matrix is constant.
          const a = mesh.instanceMatrix.array,
            k = mesh.count * 16
          a[k] = b.w
          a[k + 5] = b.h
          a[k + 10] = b.d
          a[k + 12] = b.x
          a[k + 13] = b.y
          a[k + 14] = b.z
          mesh.setColorAt(mesh.count, b.c)
          mesh.geometry.attributes.bladeId.setXY(mesh.count, b.blade, b.closure ?? -1)
          mesh.geometry.attributes.fadeEnd.setX(mesh.count++, end)
        }
      }
    }
    this.parts.capture()
    for (const m of this.pages) {
      if (!m.count) continue
      uploadInstances(m.instanceMatrix, m.count)
      uploadInstances(m.instanceColor!, m.count)
      uploadInstances(m.geometry.attributes.fadeEnd as T.InstancedBufferAttribute, m.count)
      uploadInstances(m.geometry.attributes.bladeId as T.InstancedBufferAttribute, m.count)
    }
  }
}
