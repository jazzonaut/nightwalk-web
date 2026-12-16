import * as T from 'three'
import type { Block } from '../core/buildings.ts'
import { worldgen as cfg, scenery } from '../core/config.ts'
import { random, type World } from '../core/world.ts'
import { relief, reliefPalette, type Vent } from './relief.ts'
import { chunkSize } from '../core/roads.ts'
import { uploadInstances } from './batch.ts'
import { fraction } from '../core/seed.ts'
import { district, localTint } from './districts.ts'

const { facades, shops, visibility } = scenery
function palette() {
  if (!(shops.bay_width > 0)) throw new RangeError('Shop bay width must be positive')
  return {
    steel: new T.Color(facades.steel),
    canopy: shops.canopy_colors.map((c) => new T.Color(c)),
    ...reliefPalette(),
  }
}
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

function generate(block: Block, colors: ReturnType<typeof palette>) {
  const { steel, canopy } = colors
  const { box: bounds, seed, roof } = block
  const size = bounds.getSize(new T.Vector3()),
    v = bounds.getCenter(new T.Vector3())
  const tint = (seed & 65535) / 65535
  const area = district(v.x, v.z)
  const accent = localTint(area)
  const boxes: Detail[] = []
  const vents: Vent[] = []
  const stalls: T.Vector3[] = []
  const records: T.Vector3[] = []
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
      box(x, y + 0.65, z, 1, 1.3, 1, steel)
      box(x, y + h / 2, z, 0.19, h, 0.19, steel)
      for (const sign of [-1, 1]) {
        box(x + sign * 0.48, y + h * 0.68, z, 0.96, 0.12, 0.12, steel)
        box(x + sign * 0.89, y + h * 0.68, z, 0.23, 1.86, 0.32, steel)
      }
      box(x, y + h, z, 0.38, 0.42, 0.38, new T.Color(6, 0.035, 0.012))
    }
    return { boxes, vents, stalls, records }
  }

  const r = random(Math.floor(v.x), Math.floor(v.z))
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
        trim(0, start + cfg.facades.floor_height - 0.01, 0.48, width + 0.36, 0.24, 1.04, steel)
        trim(0, start + cfg.facades.floor_height - 0.05, 1.01, width - 0.38, 0.075, 0.045, neon)
        for (let k = 0; k <= bays; k++)
          trim(width * (k / bays - 0.5), 2.65, 0.08, 0.24, 4.5, 0.34, steel)
        // Match the face numbering and left-to-right bay order in shopfront().
        if (width < shops.min_retail_width || seed % 5 === 0 || width / bays < 5) continue
        const faceId = (side ? 0 : 2) + Number(sign < 0)
        const code = ((seed >>> 6) ^ Math.imul(faceId, 2654435761)) >>> 0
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
          const tile = ((code >>> 8) + k * (3 + 2 * (code % 2))) % 8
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
              new T.Vector3(v.x + (side ? out : center), 1.6, v.z + (side ? center : out)),
            )
            const timber = new T.Color('#432337'),
              brass = new T.Color('#934632')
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
            trim(center, 1.47, 1.93, 3.84, 0.11, 0.88, brass)
            trim(center, 1.478, 1.9, 3.88, 0.042, 0.91, timber)
            trim(center, 1.32, 2.22, 3.45, 0.04, 0.04, new T.Color(1.25, 0.27, 0.035))
            trim(center, 1, 2.232, 2.45, 0.56, 0.036, steel, -4)
            for (let i = 0; i < 6; i++) {
              const h = 0.22 + 0.085 * (i % 3)
              trim(
                center + 1.25 - i * 0.13,
                1.53 + h / 2,
                1.97,
                0.095,
                h,
                0.095,
                i % 2 ? colors.enamel : brass,
              )
            }
          }
          if ((tile > 2 && tile !== 4) || fraction(k + 17, code) >= scenery.interiors.sign_chance)
            continue
          const offset = sign * (side ? -1 : 1) * width * ((k + 0.22) / bays - 0.5)
          const art = tile === 4 ? 4 : tile + 1
          trim(offset, 4.55, 0.78, 0.09, 0.09, 1.18, steel)
          trim(offset, 3.52, 1.1, 0.14, 2.22, 0.61, steel, art)
          boxes[boxes.length - 1].closure = tile === 1 ? -1 : (code % 97) + 97 * k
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
    if (y > 6 && r() < facades.ac_chance_per_floor)
      box(v.x, y + 0.7, bounds.max.z + 0.24, 0.9, 0.6, 0.5, steel)
  }
  if (tint < facades.pipe_chance)
    box(bounds.min.x + 1, v.y, bounds.max.z + 0.12, 0.19, size.y, 0.19, steel)
  relief(block, box, colors, vents, area)
  return { boxes, vents, stalls, records }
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
  stalls: T.Vector3[] = []
  records: T.Vector3[] = []
  private cache = new WeakMap<Block, ReturnType<typeof generate>>()
  private anchor = new T.Vector3(Infinity, 0, 0)
  private world?: World
  private pages: T.InstancedMesh[] = []
  constructor(
    private scene: T.Scene,
    private material: T.ShaderMaterial,
  ) {
    this.addPage()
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
    this.pages.push(mesh)
    this.scene.add(mesh)
    return mesh
  }
  update(world: World, eye: T.Vector3) {
    // Buffer one step of camera travel beyond the last visible pixel.
    const { architecture_step: step, facade_end: silhouette, aerial_end: aerial } = visibility
    if (this.world === world && this.anchor.distanceToSquared(eye) < step * step) return
    this.world = world
    this.anchor.copy(eye)
    this.vents = []
    this.stalls = []
    this.records = []
    const radius = Math.max(aerial + 18, silhouette + 2) + step
    const minX = Math.floor((eye.x - radius) / chunkSize),
      maxX = Math.floor((eye.x + radius) / chunkSize)
    const minZ = Math.floor((eye.z - radius) / chunkSize),
      maxZ = Math.floor((eye.z + radius) / chunkSize)
    for (const mesh of this.pages) mesh.count = 0
    let page = 0,
      mesh = this.mesh
    for (const cell of world.cells.values()) {
      if (cell.i < minX || cell.i > maxX || cell.j < minZ || cell.j > maxZ) continue
      for (const block of cell.blocks) {
        // Aerials rise up to 17 m, all other boxes extend at most 2 m.
        if (block.box.distanceToPoint(eye) > (block.roof ? aerial + 18 : silhouette + 2) + step)
          continue
        let details = this.cache.get(block)
        if (!details) {
          details = generate(block, this.colors)
          this.cache.set(block, details)
        }
        this.vents.push(...details.vents)
        this.stalls.push(...details.stalls)
        this.records.push(...details.records)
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
    for (const m of this.pages) {
      if (!m.count) continue
      uploadInstances(m.instanceMatrix, m.count)
      uploadInstances(m.instanceColor!, m.count)
      uploadInstances(m.geometry.attributes.fadeEnd as T.InstancedBufferAttribute, m.count)
      uploadInstances(m.geometry.attributes.bladeId as T.InstancedBufferAttribute, m.count)
    }
  }
}
