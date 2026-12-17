import { planSkywalks, type Station } from './skywalks.ts'
import { motorwayContacts, oldEnd } from './motorways.ts'
import { fixtures, spans, type Contact } from './viaduct.ts'
import { shoreDistance, bridgeDistance } from './waterways.ts'
import { deckAt, terrainHit } from './terrain.ts'
import { Vector3 as V, Ray } from 'three'
import { worldgen as cfg, beacons, gameplay, scenery } from './config.ts'
import { chunkSize as step } from './roads.ts'
import { generate, type Block, type Site } from './buildings.ts'
export { generate, type Site } from './buildings.ts'
export function random(x: number, z: number, s = cfg.seed) {
  let v = Math.imul(x, 374761393) ^ Math.imul(z, 668265263) ^ s
  return () => {
    v = (v + 0x6d2b79f5) | 0
    let t = Math.imul(v ^ (v >>> 15), 1 | v)
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
export function pickup(s: Site) {
  return s.p
    .clone()
    .add(
      new V(
        0,
        s.p.y ? gameplay.collectibles.float_height : gameplay.collectibles.empty_plot_float_height,
        0,
      ),
    )
}
export class World {
  // Resolve frequency conflicts against already generated neighbors. Retain
  // the assignments when buildings stream out, including remote sync targets.
  private beaconCache = new Map<string, Site[]>()
  private beaconsIn(i: number, j: number, sites?: Site[]) {
    const key = i + ',' + j
    const known = this.beaconCache.get(key)
    if (known) {
      if (sites)
        for (const q of sites)
          if (q.frequency >= 0) q.frequency = known.find((p) => p.id === q.id)?.frequency ?? -1
      return known
    }
    const result: Site[] = []
    const minimum = beacons.beacon.min_same_frequency_distance
    const reach = Math.ceil(minimum / step)
    const n = beacons.beacon.frequencies.length
    this.beaconCache.set(key, result)
    for (const q of sites ?? generate(i, j, false).sites) {
      if (q.frequency < 0) continue
      const used = new Set<number>()
      for (let x = i - reach; x <= i + reach; x++)
        for (let z = j - reach; z <= j + reach; z++) {
          const neighbors = this.beaconCache.get(x + ',' + z)
          if (neighbors)
            for (const other of neighbors)
              if ((q.p.x - other.p.x) ** 2 + (q.p.z - other.p.z) ** 2 < minimum ** 2)
                used.add(other.frequency)
        }
      // Godot keeps the initial frequency when every channel is in use.
      for (let k = 0; k < n; k++) {
        const candidate = (q.frequency + k) % n
        if (!used.has(candidate)) {
          q.frequency = candidate
          break
        }
      }
      result.push(q)
    }
    return result
  }
  markers: Site[] = []
  markerFrequency = -1
  updateMarkers(frequency: number) {
    if (frequency === this.markerFrequency) return
    this.markerFrequency = frequency
    this.markers = []
    if (frequency < 0) return
    const radius = Math.ceil(beacons.interaction.active_frequency_despawn_distance / step) + 1
    const { x, z } = this.center
    for (let i = x - radius; i <= x + radius; i++)
      for (let j = z - radius; j <= z + radius; j++) {
        if (this.cells.has(i + ',' + j) || Math.hypot(x - i, z - j) > radius) continue
        for (const site of this.beaconsIn(i, j))
          if (site.frequency === frequency) this.markers.push(site)
      }
  }
  cells = new Map<string, ReturnType<typeof generate>>()
  sites: Site[] = []
  near: Block[] = []
  private railHeight = scenery.blocks.rail_height
  private furniture = new WeakMap<ReturnType<typeof generate>, Contact[]>()
  contacts(cell: ReturnType<typeof generate>) {
    let found = this.furniture.get(cell)
    if (!found) {
      found = fixtures(cell)
      if (cell.corridor?.length) found.push(...motorwayContacts(cell.corridor))
      if (Math.abs((cell.i + 0.5) * step) < oldEnd && (cell.j === 0 || cell.j === -1))
        found.push(
          ...spans(cell.i).filter(({ box }) => (cell.j === 0 ? box.max.z >= 0 : box.min.z <= 0)),
        )
      this.furniture.set(cell, found)
    }
    return found
  }
  skywalks: Station[] = []
  obstacles: Contact[] = []
  center = new V(Infinity, 0, Infinity)
  update(p: V) {
    const x = Math.floor(p.x / step),
      z = Math.floor(p.z / step)
    if (this.railHeight !== scenery.blocks.rail_height) {
      this.railHeight = scenery.blocks.rail_height
      this.furniture = new WeakMap()
    } else if (this.center.x === x && this.center.z === z) return false
    this.center.set(x, 0, z)
    this.markerFrequency = -2
    const next = new Map<string, ReturnType<typeof generate>>()
    this.sites = []
    this.near = []
    this.obstacles = []
    const radius = cfg.chunks.load_radius
    for (let i = x - radius; i <= x + radius; i++)
      for (let j = z - radius; j <= z + radius; j++) {
        const key = i + ',' + j,
          cell = this.cells.get(key) ?? generate(i, j, true)
        next.set(key, cell)
        this.sites.push(...cell.sites)
        if (Math.abs(i - x) <= 1 && Math.abs(j - z) <= 1) {
          this.near.push(...cell.blocks)
          this.obstacles.push(...this.contacts(cell))
        }
      }
    // Assign the nearest chunks first, independently of rendering traversal.
    for (let ring = 0; ring <= radius; ring++)
      for (let dx = -ring; dx <= ring; dx++)
        for (let dz = -ring; dz <= ring; dz++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue
          const i = x + dx,
            j = z + dz,
            key = i + ',' + j
          if (!this.cells.has(key)) this.beaconsIn(i, j, next.get(key)!.sites)
        }
    this.cells = next
    this.skywalks = planSkywalks(next, (x + 0.5) * step, (z + 0.5) * step, this.skywalks)
    return true
  }
  hit(origin: V, dir: V, range: number, normal?: V) {
    const ray = new Ray(origin, dir),
      point = new V()
    let distance = range
    if (dir.y < 0) {
      const street = -origin.y / dir.y
      const water = (-cfg.waterways.water_drop_m - origin.y) / dir.y
      if (street >= 0 && street < range) {
        const { x, z } = ray.at(street, point)
        if (shoreDistance(x, z) >= 0 || (bridgeDistance(x) <= 0 && !deckAt(x, z))) distance = street
      }
      if (water >= 0) distance = Math.min(distance, water)
    }
    normal?.set(0, distance < range ? 1 : 0, 0)
    // A 150 m beam crosses only a few cells. Reconstruct distant geometry
    // for older links when a prism camera moves beyond the streaming window.
    const end = ray.at(distance, new V())
    const minX = Math.floor(Math.min(origin.x, end.x) / step)
    const minZ = Math.floor(Math.min(origin.z, end.z) / step)
    const maxX = Math.floor(Math.max(origin.x, end.x) / step)
    const maxZ = Math.floor(Math.max(origin.z, end.z) / step)
    for (let x = minX; x <= maxX; x++)
      for (let z = minZ; z <= maxZ; z++) {
        const cell = this.cells.get(x + ',' + z) ?? generate(x, z, true)
        for (const group of [cell.blocks, this.contacts(cell)])
          for (const { box } of group)
            if (ray.intersectBox(box, point)) {
              const d = point.distanceTo(origin)
              if (d >= distance) continue
              distance = d
              if (normal) {
                const { min, max } = box
                const sides = [
                  point.x - min.x,
                  max.x - point.x,
                  point.y - min.y,
                  max.y - point.y,
                  point.z - min.z,
                  max.z - point.z,
                ]
                const face = sides.indexOf(Math.min(...sides))
                normal.setScalar(0).setComponent(Math.floor(face / 2), face % 2 ? 1 : -1)
              }
            }
      }
    return ray.at(terrainHit(ray, distance, normal), point)
  }
}
