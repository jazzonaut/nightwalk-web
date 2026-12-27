// Ambient neighbourhood detail around the eye: refuge furnishings, renovations,
// service details, street gardens, harbour piers and ferries, ferry passengers,
// rooftop celebrations, lamp shafts and the light caught in the rain.

import { streetElevation } from '../core/street-elevation.ts'
import * as T from 'three'

import { passages } from '../core/passages.ts'
import { dressPassage } from './laneways.ts'
import { entrance, expressPlatforms } from './night-platforms.ts'
import { ferryLanding } from '../core/night-lines.ts'
import { scenery, core, worldgen } from '../core/config.ts'
import { collectionStop } from '../core/obstacles.ts'
import { refuges, type Refuge } from '../core/refuges.ts'
import { chunkSize } from '../core/roads.ts'
import { ownerPadding } from '../core/regional-plan.ts'
import { fraction, hash } from '../core/seed.ts'
import type { Craft } from '../core/traffic.ts'
import { pairAt } from '../core/waterways.ts'
import type { World, generate } from '../core/world.ts'
import { coveredLane, furnishRefuge } from './after-hours.ts'
import { Celebrations } from './celebrations.ts'
import { RiverFleet } from './ferry.ts'
import {
  ferryRoute,
  sailing,
  jettyPassenger,
  passengerDeck,
  freightDeck,
  type Route,
} from './harbour.ts'
import { lampHead } from './lamp.ts'
import { LampShafts } from './lamp-shafts.ts'
import type { Pedestrians } from './pedestrians.ts'
import { serviceDetails } from './quarter.ts'
import { addRenovation, renovating } from './renovation.ts'
import type { CityShadows } from './shadows.ts'
import { StreetAir, gutter } from './street-air.ts'
import { streetGardens } from './street-gardens.ts'
import { V, StreetKit } from './street-kit.ts'
import { addFerryPiers } from './vessels.ts'
import { StaticInstances, type CameraVolumes } from './visibility.ts'

/** Instance capacity of the shared neighbourhood detail kit. */
const kitCapacity = 65536

/** Distance in metres a ferry passenger covers per full walk cycle. */
const passengerCycleLength = 1.3

/** Height in metres of a lamp's effect anchor below the configured light height. */
const lampAnchorDrop = 0.44

type Cell = ReturnType<typeof generate>

/**
 * Detail recorded for one cell at the range bands it was built for. `append`
 * replays the captured meshes and effect anchors into the current rebuild.
 */
type CellDetail = { facade: boolean; aerial: boolean; append: () => void }

/** Ambient city detail, rebuilt when the loaded cell set changes and animated every frame. */
export class CityLife {
  /** Current deck position of every streamed ferry, in route order. Read by the soundscape. */
  readonly boats: T.Vector3[] = []

  /** Rubbish collection stops; y holds a seeded phase in [0, 1). Read by the night crew. */
  readonly stops: T.Vector3[] = []

  private rooftops: Refuge[] = []
  private celebrations: Celebrations
  private routes: Route[] = []
  private wakes: T.Vector4[]
  private wakeCount: T.IUniform<number>
  private kit: StreetKit
  private boxes: StaticInstances
  readonly shafts: LampShafts
  private air: StreetAir
  private fleet: RiverFleet

  // Effect anchors collected from the loaded cells.
  private steamingCups: T.Vector3[] = []
  private lamps: T.Vector3[] = []
  private lightSources: T.Vector3[] = []

  /** Cell map of the last rebuild; a different map triggers the next one. */
  private cells?: World['cells']
  private cellDetails = new WeakMap<Cell, CellDetail>()

  // Scratch values for ferry passengers.
  private passenger = new V()
  private rotation = new T.Quaternion()
  private up = new V(0, 1, 0)

  constructor(
    scene: T.Scene,
    atmosphereShader: string,
    uniforms: Record<string, T.IUniform>,
    shadows: CityShadows,
  ) {
    this.celebrations = new Celebrations(scene)
    this.wakes = uniforms.wakes.value
    this.wakeCount = uniforms.wakeCount
    this.kit = new StreetKit(scene, atmosphereShader, uniforms, kitCapacity)
    this.fleet = new RiverFleet(scene, atmosphereShader, uniforms)
    this.shafts = new LampShafts(scene, uniforms)
    this.air = new StreetAir(scene, uniforms)
    this.boxes = new StaticInstances(this.kit, this.kit.details)
    shadows.addCasters(scene, this.kit, this.boxes)
    this.kit.name = 'Neighbourhood details'
  }

  /** Discards all cached cell detail so the next update rebuilds from scratch. */
  invalidate() {
    this.cells = undefined
    this.cellDetails = new WeakMap()
  }

  /** Walks ferry passengers between the pier and the cabin of each nearby passenger route. */
  passengers(people: Pedestrians | undefined, eye: T.Vector3, time: number) {
    if (!people || !scenery.street.pedestrian_chance) return
    for (const route of this.routes) {
      if (route.cargo || Math.abs(route.x - eye.x) > scenery.visibility.model_end + 5) continue
      for (const low of [false, true]) {
        const step = jettyPassenger(route, time, low)
        if (!step) continue
        const phase = (step.travel * Math.PI * 2) / passengerCycleLength
        const direction = step.returning ? -1 : 1
        const yaw = step.yaw + (step.returning && step.moving ? Math.PI : 0)
        people.walk(
          this.passenger.set(step.x, step.y, step.z),
          this.rotation.setFromAxisAngle(this.up, yaw),
          step.moving ? 0.21 * Math.sin(phase) : 0,
          step.moving ? direction * Math.cos(phase) : 0,
          fraction(hash(route.x, route.low, +low), 903),
          0,
          time,
        )
      }
    }
  }

  /** Rebuilds on a new cell set, then advances ferries, wakes, celebrations and air effects. */
  update(
    world: World,
    eye: T.Vector3,
    traffic: Craft[],
    time: number,
    view: CameraVolumes,
    streetView: CameraVolumes,
  ) {
    if (this.cells !== world.cells) this.rebuild(world)
    this.celebrations.update(this.rooftops, eye, time)
    this.boxes.filter(streetView, eye)
    this.kit.filterFittings(streetView, eye)

    this.fleet.begin()
    let wakeCount = 0
    for (let i = 0; i < this.routes.length; i++) {
      const route = this.routes[i]
      const boat = sailing(route, time)
      this.fleet.place(boat.x, boat.y, boat.z, eye, route.cargo)
      this.boats[i].set(boat.x, boat.y + (route.cargo ? freightDeck : passengerDeck), boat.z)
      if (
        wakeCount < this.wakes.length &&
        this.boats[i].distanceTo(eye) < core.graphics.waterways.detail_end + boat.length / 2
      )
        this.wakes[wakeCount++].set(boat.x, boat.z, boat.speed, boat.length / 2)
    }
    this.fleet.flush()
    this.wakeCount.value = wakeCount

    this.shafts.update(eye, this.lamps, view)
    this.air.update(
      eye,
      traffic,
      this.lamps,
      this.lightSources,
      this.steamingCups,
      this.fleet.exhaust,
      time,
    )
  }

  private rebuild(world: World) {
    this.rooftops.length = 0
    this.cells = world.cells
    this.lamps.length = this.lightSources.length = this.steamingCups.length = this.stops.length = 0
    this.kit.reset()

    for (const cell of world.cells.values()) {
      const distance =
        Math.max(Math.abs(cell.i - world.center.x), Math.abs(cell.j - world.center.z)) * chunkSize
      const facade = distance <= scenery.visibility.facade_end + chunkSize + ownerPadding()
      const aerial = distance <= scenery.visibility.aerial_end + chunkSize + ownerPadding()
      if (!facade && !aerial) continue
      const saved = this.cellDetails.get(cell)
      if (saved && saved.facade === facade && saved.aerial === aerial) {
        saved.append()
        continue
      }
      this.cellDetails.set(cell, this.buildCell(cell, facade, aerial))
    }

    streetGardens(this.kit, world.center.x * chunkSize, world.center.z * chunkSize)
    expressPlatforms(this.kit, world.center.x * chunkSize, world.center.z * chunkSize)
    this.buildHarbour(world)
    this.kit.flush(this.boxes)
  }

  /**
   * Builds the detail of one cell for the given range bands and returns a
   * replayable record of it. A cell can enter the aerial range before its
   * street furniture, so the matching effect anchors are captured along with
   * the static meshes.
   */
  private buildCell(cell: Cell, facade: boolean, aerial: boolean): CellDetail {
    const kit = this.kit
    const lamps: T.Vector3[] = [],
      lightSources: T.Vector3[] = [],
      steamingCups: T.Vector3[] = [],
      stops: T.Vector3[] = [],
      roofs: Refuge[] = []
    const appendEffects = () => {
      this.lamps.push(...lamps)
      this.lightSources.push(...lightSources)
      this.steamingCups.push(...steamingCups)
      this.stops.push(...stops)
      this.rooftops.push(...roofs)
    }

    const appendMeshes = kit.record(() => {
      if (facade) {
        for (const lamp of cell.street!.lamps) {
          const { x, z } = lampHead(lamp.x, lamp.z)
          lamps.push(new V(x, worldgen.street_lights.light_height - lampAnchorDrop, z))
        }
        kit.range = scenery.visibility.facade_end
        for (const lane of passages(cell.blocks)) {
          if (lane.covered) coveredLane(kit, lane, lightSources)
          dressPassage(kit, lane, lightSources, steamingCups)
        }
        for (const site of refuges(cell)) {
          furnishRefuge(kit, site, steamingCups, lightSources)
          if (site.roof) roofs.push(site)
        }
      }
      let datum = -1
      for (const [i, block] of cell.blocks.entries()) {
        const { min, max } = block.box
        if (min.y === 0) datum = streetElevation((min.x + max.x) / 2, (min.z + max.z) / 2)
        if (aerial && renovating(block)) {
          kit.range = scenery.visibility.aerial_end
          addRenovation(kit, block)
        }
        if (!facade) continue
        kit.range = scenery.visibility.facade_end
        kit.datum = datum
        serviceDetails(kit, block, cell.blocks[i + 1]?.id !== block.id)
        kit.datum = -1
        if (collectionStop(block))
          stops.push(new V((min.x + max.x) / 2, (block.seed % 13) / 13, min.z))
        if (min.y === 0 && max.x - min.x > 9 && block.seed % 3 === 0) {
          gutter(kit, min.x + 0.65, min.z - 1.05)
          lightSources.push(new V((min.x + max.x) / 2, 3, min.z - 1.34))
        }
      }
    })
    appendEffects()

    return {
      facade,
      aerial,
      append: () => {
        appendMeshes()
        appendEffects()
      },
    }
  }

  /** Collects the ferry routes in range of the loaded area and adds their piers. */
  private buildHarbour(world: World) {
    const kit = this.kit
    this.routes.length = this.boats.length = 0
    kit.range = core.graphics.waterways.detail_end
    const pad = kit.range + chunkSize + 10,
      spacing = worldgen.roads.major_spacing
    const centerX = world.center.x * chunkSize,
      centerZ = world.center.z * chunkSize
    // Channel pairs advance in steps of two.
    for (let id = pairAt(centerZ - pad); id <= pairAt(centerZ + pad); id += 2) {
      const first = Math.floor((centerX - pad) / spacing),
        last = Math.floor((centerX + pad) / spacing)
      for (let n = first; n <= last; n++) {
        const route = ferryRoute(id, n)
        if (!route || route.high < centerZ - pad || route.low > centerZ + pad) continue
        this.routes.push(route)
        this.boats.push(new V())
        addFerryPiers(kit, route)
        if (!route.cargo) for (const low of [true, false]) entrance(kit, ferryLanding(route, low))
      }
    }
  }
}
