import { collectionStop } from '../core/obstacles.ts'
import type { CameraVolumes } from './visibility.ts'
import { castCityShadow } from './shadows.ts'
import * as T from 'three'
import type { World, generate } from '../core/world.ts'
import type { Craft } from '../core/traffic.ts'
import { lampHead } from './lamp.ts'
import { streetGardens } from './streetGardens.ts'
import { Celebrations } from './celebrations.ts'
import { refuges, type Refuge } from '../core/refuges.ts'
import { serviceDetails } from './quarter.ts'
import { gathering, furnish } from './afterHours.ts'
import { fraction, hash } from '../core/seed.ts'
import { sidewalkTop } from '../core/crosswalks.ts'
import type { Pedestrians } from './pedestrians.ts'
import { harbour, sailing, jetty, type Route } from './harbour.ts'
import { RiverFleet } from './ferry.ts'
import { pier } from './vessels.ts'
import { pairAt } from '../core/waterways.ts'
import { scenery, core, worldgen } from '../core/config.ts'
import { chunkSize } from '../core/roads.ts'
import { V, StreetKit } from './streetKit.ts'
import { renovation, renovating } from './renovation.ts'
import { LampShafts } from './lampShafts.ts'
import { StreetAir, gutter } from './streetAir.ts'

export class CityLife {
  readonly boats: T.Vector3[] = []
  private rooftops: Refuge[] = []
  private celebrations: Celebrations
  private routes: Route[] = []
  private wakes: T.Vector4[]
  private wakeCount: T.IUniform<number>
  private fixed: StreetKit
  private shafts: LampShafts
  private air: StreetAir
  private fleet: RiverFleet
  readonly stops: T.Vector3[] = []
  private cups: T.Vector3[] = []
  private lamps: T.Vector3[] = []
  private lights: T.Vector3[] = []
  private cells?: World['cells']
  private details = new WeakMap<
    ReturnType<typeof generate>,
    { facade: boolean; aerial: boolean; append: () => void }
  >()
  invalidate() {
    this.cells = undefined
    this.details = new WeakMap()
  }
  constructor(scene: T.Scene, shared: string, uniforms: Record<string, T.IUniform>) {
    this.celebrations = new Celebrations(scene)
    this.wakes = uniforms.wakes.value
    this.wakeCount = uniforms.wakeCount
    this.fixed = new StreetKit(scene, shared, uniforms, 32768)
    this.fleet = new RiverFleet(scene, shared, uniforms)
    this.shafts = new LampShafts(scene, uniforms)
    this.air = new StreetAir(scene, uniforms)
    castCityShadow(this.fixed)
    this.fixed.name = 'Neighbourhood details'
  }
  private rebuild(world: World) {
    this.rooftops.length = 0
    this.cells = world.cells
    this.lamps.length = this.lights.length = this.cups.length = this.stops.length = 0
    const k = this.fixed
    k.reset()
    for (const cell of world.cells.values()) {
      const dist =
        Math.max(Math.abs(cell.i - world.center.x), Math.abs(cell.j - world.center.z)) * chunkSize
      const facade = dist <= scenery.visibility.facade_end + chunkSize
      const aerial = dist <= scenery.visibility.aerial_end + chunkSize
      if (!facade && !aerial) continue
      const saved = this.details.get(cell)
      if (saved && saved.facade === facade && saved.aerial === aerial) {
        saved.append()
        continue
      }
      // A cell can enter the aerial range before its street furniture.
      // Capture the matching effect anchors along with the static meshes.
      const lamps: T.Vector3[] = [],
        lights: T.Vector3[] = [],
        cups: T.Vector3[] = [],
        stops: T.Vector3[] = [],
        roofs: Refuge[] = []
      const appendEffects = () => {
        this.lamps.push(...lamps)
        this.lights.push(...lights)
        this.cups.push(...cups)
        this.stops.push(...stops)
        this.rooftops.push(...roofs)
      }
      const appendMeshes = k.record(() => {
        if (facade) {
          for (const p of cell.street!.lamps) {
            const { x, z } = lampHead(p.x, p.z)
            lamps.push(new V(x, worldgen.street_lights.light_height - 0.44, z))
          }
          k.range = scenery.visibility.facade_end
          for (const site of refuges(cell)) {
            furnish(k, site, cups, lights)
            if (site.roof) roofs.push(site)
          }
        }
        for (const [i, b] of cell.blocks.entries()) {
          const { min, max } = b.box
          if (aerial && renovating(b)) {
            k.range = scenery.visibility.aerial_end
            renovation(k, b)
          }
          if (!facade) continue
          k.range = scenery.visibility.facade_end
          gathering(k, b, cell.blocks, lights)
          serviceDetails(k, b, cell.blocks[i + 1]?.id !== b.id)
          if (collectionStop(b)) stops.push(new V((min.x + max.x) / 2, (b.seed % 13) / 13, min.z))
          if (min.y === 0 && max.x - min.x > 9 && b.seed % 3 === 0) {
            gutter(k, min.x + 0.65, min.z - 1.05)
            lights.push(new V((min.x + max.x) / 2, 3, min.z - 1.34))
          }
        }
      })
      appendEffects()
      this.details.set(cell, {
        facade,
        aerial,
        append: () => {
          appendMeshes()
          appendEffects()
        },
      })
    }
    streetGardens(k, world.center.x * chunkSize, world.center.z * chunkSize)
    this.routes.length = this.boats.length = 0
    k.range = core.graphics.waterways.detail_end
    const pad = k.range + chunkSize + 10,
      step = worldgen.roads.major_spacing
    const cx = world.center.x * chunkSize,
      cz = world.center.z * chunkSize
    for (let id = pairAt(cz - pad); id <= pairAt(cz + pad); id += 2) {
      for (let n = Math.floor((cx - pad) / step); n <= Math.floor((cx + pad) / step); n++) {
        const route = harbour(id, n)
        if (!route || route.high < cz - pad || route.low > cz + pad) continue
        this.routes.push(route)
        this.boats.push(new V())
        pier(k, route, id)
      }
    }
    k.flush()
  }
  private passenger = new V()
  private rotation = new T.Quaternion()
  private up = new V(0, 1, 0)
  passengers(people: Pedestrians | undefined, eye: T.Vector3, time: number) {
    if (!people || !scenery.street.pedestrian_chance) return
    for (const route of this.routes) {
      if (route.cargo || Math.abs(route.x - eye.x) > scenery.visibility.model_end + 5) continue
      for (const low of [false, true]) {
        const p = jetty(route, time, low)
        if (!p) continue
        const floor = sidewalkTop + 0.06
        const phase = (p.travel * Math.PI * 2) / 1.3
        const direction = p.returning ? -1 : 1
        const yaw = p.yaw + (p.returning && p.moving ? Math.PI : 0)
        people.walk(
          this.passenger.set(p.x, T.MathUtils.lerp(floor, 1, p.deck), p.z),
          this.rotation.setFromAxisAngle(this.up, yaw),
          p.moving ? 0.21 * Math.sin(phase) : 0,
          p.moving ? direction * Math.cos(phase) : 0,
          fraction(hash(route.x, route.low, +low), 903),
          0,
          time,
        )
      }
    }
  }
  update(world: World, eye: T.Vector3, traffic: Craft[], t: number, view: CameraVolumes) {
    if (this.cells !== world.cells) this.rebuild(world)
    this.celebrations.update(this.rooftops, eye, t)
    this.fixed.visibleRounds.filter(view, eye)
    this.fleet.begin()
    let count = 0
    this.routes.forEach((r, i) => {
      const p = sailing(r, t)
      const y = 0.05 * Math.sin(t * 1.6 + r.phase * 9)
      this.fleet.place(p.x, y, p.z, eye, r.cargo)
      this.boats[i].set(p.x, 1, p.z)
      if (
        count < this.wakes.length &&
        this.boats[i].distanceTo(eye) < core.graphics.waterways.detail_end + p.length / 2
      )
        this.wakes[count++].set(p.x, p.z, p.speed, p.length / 2)
    })
    this.fleet.flush()
    this.wakeCount.value = count
    this.shafts.update(eye, this.lamps, view)
    this.air.update(eye, traffic, this.lamps, this.lights, this.cups, this.fleet.exhaust, t)
  }
}
