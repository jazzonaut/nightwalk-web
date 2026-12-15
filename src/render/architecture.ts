import * as T from 'three'
import type { Block } from '../core/buildings.ts'
import { worldgen as cfg, scenery } from '../core/config.ts'
import { random, type World } from '../core/world.ts'
import { relief, reliefPalette } from './relief.ts'
import { chunkSize } from '../core/roads.ts'
import { uploadInstances } from './batch.ts'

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
  tier: 'aerial_end' | 'trim_end' | 'facade_end'
}

function generate(block: Block, colors: ReturnType<typeof palette>) {
  const { steel, canopy } = colors
  const { box: bounds, seed, roof } = block
  const size = bounds.getSize(new T.Vector3()),
    v = bounds.getCenter(new T.Vector3())
  const tint = (seed & 65535) / 65535
  const boxes: Detail[] = []
  const box = (
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    c: T.Color,
    fine = false,
  ) => {
    boxes.push({
      x,
      y,
      z,
      w,
      h,
      d,
      c,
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
    return boxes
  }

  const r = random(Math.floor(v.x), Math.floor(v.z))
  const start = bounds.min.y + (bounds.min.y === 0 ? cfg.facades.ground_floor_height : 0)
  const lip = cfg.facades.ledge_depth * 2
  if (bounds.min.y === 0) {
    // Projecting rain hoods, illuminated lips and recessed bay dividers.
    const neon = canopy[Math.floor(((tint * 3.1) % 1) * canopy.length)]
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
          )
        }
        trim(0, start + cfg.facades.floor_height - 0.01, 0.48, width + 0.36, 0.24, 1.04, steel)
        trim(0, start + cfg.facades.floor_height - 0.05, 1.01, width - 0.38, 0.075, 0.045, neon)
        for (let k = 0; k <= bays; k++)
          trim(width * (k / bays - 0.5), 2.65, 0.08, 0.24, 4.5, 0.34, steel)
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
  relief(block, box, colors)
  return boxes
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
  private cache = new WeakMap<Block, Detail[]>()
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
        let boxes = this.cache.get(block)
        if (!boxes) {
          boxes = generate(block, this.colors)
          this.cache.set(block, boxes)
        }
        for (const b of boxes) {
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
          mesh.geometry.attributes.fadeEnd.setX(mesh.count++, end)
        }
      }
    }
    for (const m of this.pages) {
      if (!m.count) continue
      uploadInstances(m.instanceMatrix, m.count)
      uploadInstances(m.instanceColor!, m.count)
      uploadInstances(m.geometry.attributes.fadeEnd as T.InstancedBufferAttribute, m.count)
    }
  }
}
