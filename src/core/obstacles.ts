import { MathUtils } from 'three'
import { scenery, worldgen } from './config.ts'
import { supports, pierOffset } from './viaduct.ts'
import { hash, fraction } from './seed.ts'
import { kioskAt, shelterAt, sidewalkTop } from './crosswalks.ts'
import { chunkSize } from './roads.ts'
import type { Block } from './buildings.ts'
import type { World } from './world.ts'

export function renovating({ seed, box, roof }: Block) {
  const { min, max } = box
  return (
    !roof &&
    min.y === 0 &&
    max.x - min.x >= 14 &&
    max.z - min.z >= 14 &&
    max.y > 35 &&
    fraction(seed, 818) < worldgen.buildings.renovation_chance
  )
}

export function collectionStop(b: Block) {
  const { min, max } = b.box
  const road = worldgen.roads
  const frontage = min.z - road.major_width / 2 - road.sidewalk_width
  return (
    !min.y &&
    max.x - min.x >= 18 &&
    b.seed % 7 === 3 &&
    Math.abs(frontage % road.major_spacing) < 0.01 &&
    !renovating(b)
  )
}
export const workerX = 2.5,
  workerZ = -1.88
export function cleanerX(center: number, z: number) {
  const x = center + workerX
  return Math.abs(z - pierOffset) < 2 &&
    supports(Math.floor(x / chunkSize)).some((s) => Math.abs(s - x) < 2)
    ? x + 3.4
    : x
}
type Prop = 'vending' | 'cabinet' | 'bin' | 'sacks' | 'parcels'
export function kerbProps(
  { seed, box: { min, max } }: Block,
  put: (kind: Prop, x: number, y: number, z: number, angle: number) => void,
) {
  const w = max.x - min.x,
    d = max.z - min.z
  // Keep the central doors, corner cabinets and vending spots clear.
  // Independent hashes preserve the layout as the density changes.
  if (min.y === 0) {
    const present = (purpose: number) =>
      hash(seed, purpose) % 100 < scenery.street.clutter_chance * 100
    if (d >= 14 && present(2718))
      put('bin', min.x - 0.62, sidewalkTop, min.z + d * 0.31, -Math.PI / 2)
    if (w >= 14 && present(1102))
      put('parcels', max.x - 4.25, sidewalkTop, min.z - 0.59, Math.PI - 0.12)
    if (d >= 12 && present(178)) put('sacks', max.x + 0.57, sidewalkTop, max.z - 3.6, Math.PI / 2)
  }
  if (min.y === 0 && w >= 10 && seed % 2 === 1)
    put('cabinet', max.x - 1.65, sidewalkTop, min.z - 0.79, Math.PI)
  if (min.y === 0 && seed % 3 !== 0) {
    // Place against a wall near its end, clear of the central doors.
    const west = !!(seed & 1)
    if (west ? d >= 9 : w >= 9) {
      const x = west ? min.x - 0.77 : min.x + 1.65
      const z = west ? min.z + 1.65 : min.z - 0.77
      put('vending', x, sidewalkTop, z, west ? -Math.PI / 2 : Math.PI)
    }
  }
}
type Footprint = { x: number; z: number; w: number; d: number }
type Position = { x: number; z: number }
const tile = 8
const index = (x: number, z: number) => Math.floor(x / tile) * 65536 + Math.floor(z / tile)
// A metre of padding lets both walking and cycling use a single lookup.
export class Obstacles {
  private bins = new Map<number, Footprint[]>()
  add(x: number, z: number, w: number, d: number) {
    const box = { x, z, w, d }
    for (let i = Math.floor((x - w - 1) / tile); i <= Math.floor((x + w + 1) / tile); i++)
      for (let j = Math.floor((z - d - 1) / tile); j <= Math.floor((z + d + 1) / tile); j++) {
        const key = index(i * tile, j * tile)
        if (!this.bins.has(key)) this.bins.set(key, [])
        this.bins.get(key)!.push(box)
      }
  }
  private cells?: World['cells']
  update(world: World) {
    if (this.cells === world.cells) return
    this.cells = world.cells
    this.bins.clear()
    for (const cell of world.cells.values()) {
      if (
        Math.max(Math.abs(cell.i - world.center.x), Math.abs(cell.j - world.center.z)) >
        Math.ceil(worldgen.roads.major_spacing / chunkSize) +
          Math.ceil(scenery.visibility.model_end / chunkSize) +
          1
      )
        continue
      for (const {
        box: { min, max },
      } of world.contacts(cell)) {
        if (min.y >= sidewalkTop + 1.9 || max.y <= sidewalkTop + 0.05) continue
        this.add((min.x + max.x) / 2, (min.z + max.z) / 2, (max.x - min.x) / 2, (max.z - min.z) / 2)
      }
      for (const [x, z, X, Z] of cell.plots) {
        const s = shelterAt(x, z, X, Z, cell.chunkSeed),
          k = kioskAt(x, z, X, Z, cell.chunkSeed)
        if (s) {
          this.add(s.x, s.z, 0.54, 1.45)
          this.add(s.x - 0.69, s.z + 1.81, 0.24, 0.24)
          this.add(s.x - 0.46, s.z + 0.81, 0.28, 0.28)
        }
        if (k) this.add(k.x, k.z, 0.6, 0.53)
      }
      for (const block of cell.blocks) {
        if (block.box.min.y !== 0) continue
        const { min, max } = block.box
        this.add((min.x + max.x) / 2, (min.z + max.z) / 2, (max.x - min.x) / 2, (max.z - min.z) / 2)
        if (collectionStop(block)) {
          const z = min.z + workerZ
          this.add(cleanerX((min.x + max.x) / 2, z), z - 0.22, 0.6, 0.63)
        }
        if (renovating(block)) {
          const width = max.x - min.x - 2,
            bays = Math.ceil(width / 3.4)
          for (let i = 0; i <= bays; i++)
            this.add(min.x + 1 + (width * i) / bays, min.z - 1.55, 0.05, 0.05)
          this.add(min.x + 2, min.z - 2.55, 0.64, 0.11)
        }
        kerbProps(block, (name, x, _, z, angle) => {
          const width = scenery.model_scale[name] * 0.52,
            depth = width * 0.76
          const west = Math.abs(Math.sin(angle)) > 0.5
          this.add(x, z, west ? depth : width, west ? width : depth)
        })
      }
    }
  }
  // Return the first occupied footprint along a segment. The sample
  // interval is shorter than a body radius, even for a narrow post.
  hit(a: Position, b: Position, r: number) {
    // Most pavement segments are clear. Reject their entire bounding box
    // before sampling, keeping the original sample order for possible hits.
    const left = Math.min(a.x, b.x),
      right = Math.max(a.x, b.x)
    const top = Math.min(a.z, b.z),
      bottom = Math.max(a.z, b.z)
    if (right - left <= tile && bottom - top <= tile) {
      let possible = false
      for (let i = Math.floor(left / tile); i <= Math.floor(right / tile); i++)
        for (let j = Math.floor(top / tile); j <= Math.floor(bottom / tile); j++) {
          const list = this.bins.get(i * 65536 + j)
          if (!list) continue
          for (const f of list)
            if (
              left - f.x <= f.w + r &&
              f.x - right <= f.w + r &&
              top - f.z <= f.d + r &&
              f.z - bottom <= f.d + r
            ) {
              possible = true
              break
            }
        }
      if (!possible) return
    }
    const count = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.25)
    for (let i = 0; i <= count; i++) {
      const t = i / Math.max(1, count)
      const x = a.x + (b.x - a.x) * t,
        z = a.z + (b.z - a.z) * t
      const list = this.bins.get(index(x, z))
      if (list)
        for (const f of list)
          if (Math.abs(x - f.x) < f.w + r && Math.abs(z - f.z) < f.d + r) return f
    }
  }
  // Test both ways round each side. Leave room for a rounded turn.
  detour(a: Position, b: Position) {
    const hit = this.hit(a, b, 0.38)
    if (!hit) return []
    const dx = hit.w + 0.62,
      dz = hit.d + 0.62
    const corners = [
      [-dx, -dz],
      [dx, -dz],
      [dx, dz],
      [-dx, dz],
    ].map(([x, z]) => ({ x: hit.x + x, z: hit.z + z }))
    const distance = (p: Position, q: Position) => Math.hypot(q.x - p.x, q.z - p.z)
    let best = Infinity,
      result: Position[] | undefined
    for (const p of corners) {
      if (this.hit(a, p, 0.34)) continue
      for (const q of corners) {
        const length = distance(a, p) + distance(p, q) + distance(q, b)
        if (
          length >= best ||
          length > distance(a, b) + 4 ||
          this.hit(q, b, 0.34) ||
          this.hit(p, q, 0.34)
        )
          continue
        best = length
        result = p === q ? [p] : [p, q]
      }
    }
    return result
  }
  clear(x: number, z: number, r: number) {
    const list = this.bins.get(index(x, z))
    if (list)
      for (const b of list)
        if (Math.abs(x - b.x) < b.w + r && Math.abs(z - b.z) < b.d + r) return false
    return true
  }
  // Push a point to the nearest free side of an expanded footprint.
  // The inset bounds keep the routed path on its own pavement.
  project(
    p: Position,
    r: number,
    minX = -Infinity,
    maxX = Infinity,
    minZ = -Infinity,
    maxZ = Infinity,
  ) {
    const list = this.bins.get(index(p.x, p.z))
    if (!list) return
    for (const b of list) {
      const dx = p.x - b.x,
        dz = p.z - b.z
      const a = b.w + r - Math.abs(dx),
        c = b.d + r - Math.abs(dz)
      if (a <= 0 || c <= 0) continue
      const x = p.x + (dx < 0 ? -a : a),
        z = p.z + (dz < 0 ? -c : c)
      if (x >= minX && x <= maxX && (a < c || z < minZ || z > maxZ)) p.x = x
      else if (z >= minZ && z <= maxZ) p.z = z
      else if (Math.abs(dx) < Math.abs(dz))
        p.x = MathUtils.clamp(b.x - Math.sign(dx || 1) * (b.w + r), minX, maxX)
      else p.z = MathUtils.clamp(b.z - Math.sign(dz || 1) * (b.d + r), minZ, maxZ)
    }
  }
}
