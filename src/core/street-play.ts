// Player interaction with street traffic: riding on roofs, boarding buses,
// shuttles and aircraft, taking the wheel, courier and race runs, and the
// player's collisions with vehicle bodies.

import { nearestCourt } from './sky-courts.ts'
import { nearestPort } from './moonport.ts'
import { NightLines } from './night-lines.ts'
import { actions } from './actions.ts'
import { Box3, Ray, Vector3 as V } from 'three'

import { loopDistance } from './crosstown.ts'
import { roadTraffic, physics, worldgen } from './config.ts'
import { DriverCamera } from './driver-camera.ts'
import { rejoin, nearestLane } from './driving.ts'
import type { Game } from './game.ts'
import { roadHeight, type Lane } from './lanes.ts'
import { MotorTraffic, type Motor, type Controls } from './motor.ts'
import { PedestrianContacts } from './pedestrian-contacts.ts'
import { advanceThrown } from './pedestrian-motion.ts'
import { applyVehicleBlast } from './vehicle-blast.ts'
import { SkySeat } from './sky-seat.ts'
import type { Craft } from './traffic.ts'
import type { Platform, Shuttle } from './transit.ts'

/** What the crosshair rests on. `inRange` is whether the player can board from here. */
type Focus =
  | { craft: Craft; inRange: boolean }
  | { car: Motor; inRange: boolean }
  | { stop: Platform }
  | { air: Shuttle }

const up = new V(0, 1, 0)

// Scratch objects for the crosshair ray test in `focus`.
const focusRay = new Ray(),
  focusBox = new Box3(),
  focusHit = new V()

/** Distance in metres from `p` to the nearest point of the car's body box. */
function distanceToBody(v: Motor, p: V) {
  const local = v.local(p)
  return Math.hypot(
    Math.max(0, Math.abs(local.x) - v.width / 2),
    Math.max(0, Math.abs(local.z) - v.length / 2),
    Math.max(0, local.y - v.height, -local.y),
  )
}

/** Sort comparator by squared distance from `p`. */
function byDistanceFrom(p: V) {
  return (a: Motor, b: Motor) => a.p.distanceToSquared(p) - b.p.distanceToSquared(p)
}

/** The player's relationship with the street: what they ride, drive or wait for. */
export class StreetPlay {
  traffic = new MotorTraffic()
  readonly driverCamera = new DriverCamera()
  private readonly pedestrianContacts = new PedestrianContacts()

  /** The car the player sits on, and whether they drive it. */
  seat?: Controls

  /** The car whose roof the player last stood on, carried along with it. */
  surf?: Motor

  /** Courier target car for a delivery run. */
  courier?: Motor

  /** Remaining race gates. */
  race: V[] = []

  /** Game time in seconds when the current run expires. */
  deadline = 0

  /** Requested turn while driving in lane: 0 none, 1 right, 3 left (lane direction steps). */
  steering = 0

  /** Aircraft roof seat, if aboard one. */
  sky?: SkySeat

  readonly lines = new NightLines()

  /** Shuttle the player is riding, if any. */
  air?: Shuttle

  /** Platform where the player queues for a bus or shuttle. */
  waiting?: Platform

  /** The bus passenger has asked to get off at the next stop. */
  stopRequested = false

  /** The last roof landed on, for traffic chain bonuses. */
  private lastRoof?: Motor

  /** Seconds since the player last landed on a roof. */
  private airborne = 0

  /** Courier odometer reading in metres at which the run expires. */
  private targetDistance = 0

  /** Platform ID where the current shuttle ride began. */
  private origin?: string

  /** World-space entrance for a P04 or S30 walk-on service. */
  portGuide?: NonNullable<ReturnType<typeof nearestPort>> & { line: 'P04' | 'S30' }
  private selectedLine?: Platform['line']

  /** Current run target: the courier car or the next race gate. */
  get goal() {
    return this.courier?.p ?? this.race[0]
  }

  /** The vehicle carrying the player, if any. */
  get aboard() {
    return this.sky?.craft ?? this.air ?? this.seat?.car ?? this.lines.ride
  }

  /** Nitro intensity from 0 to 1 of the car the player drives. */
  get nitro() {
    return this.seat?.drive ? (this.seat.car.free?.nitro ?? 0) : 0
  }

  /** The bus carrying the player as a passenger. */
  get publicBus() {
    return this.seat && !this.seat.drive && !this.seat.car.free && this.seat.car.kind === 'bus'
      ? this.seat.car
      : undefined
  }

  /** The platform within boarding radius of `p`. */
  nearbyStop(p: V) {
    return this.traffic.transit.closest(p, undefined, roadTraffic.platform_radius)
  }

  /** Cycle through available routes. Rail and river landings can lie outside the traffic stream. */
  private cycleService(g: Game) {
    const routes: readonly (Platform['line'] | 'R03' | 'F01' | 'P04' | 'S30')[] = g.keys.has(
      actions.run,
    )
      ? ['M05', 'X09', 'C01', 'R03', 'F01', 'P04', 'S30']
      : ['N07', 'A02']
    const current = this.selectedLine ?? this.lines.guide?.line ?? this.portGuide?.line
    this.portGuide = undefined
    const local = this.nearbyStop(g.position)?.line
    this.waiting = this.selectedLine = this.lines.guide = this.lines.queued = undefined
    for (let i = current ? routes.indexOf(current) + 1 : 0; i < routes.length; i++) {
      const line = routes[i]
      if (!current && local === line) continue
      if (line === 'P04' || line === 'S30') {
        const target = line === 'P04' ? nearestPort(g.position) : nearestCourt(g.position)
        if (target) {
          this.portGuide = { ...target, line }
          return
        }
        continue
      }
      if (line === 'R03' || line === 'F01') {
        this.lines.guide = this.lines.find(g.position, line)
        if (this.lines.guide) return
      } else if (this.traffic.transit.closest(g.position, line)) {
        this.selectedLine = line
        return
      }
    }
  }

  /** The platform to guide the player towards while on foot. */
  guide(p: V) {
    if (this.aboard) return
    return (
      this.waiting ??
      (this.selectedLine ? this.traffic.transit.closest(p, this.selectedLine) : undefined)
    )
  }

  /** The shuttle serving `stop`. */
  shuttle(stop: Platform) {
    return this.traffic.transit.shuttles.find((s) => s.stops.some((q) => q.id === stop.id))
  }

  private stopDistance(v: Motor, stop: Platform) {
    if (v.coach === 'C01') {
      const block = worldgen.roads.major_spacing
      if (
        v.loopNorth + block !== stop.lane.a.z ||
        v.loopWest !== Math.floor(stop.lane.b.x / block) * block
      )
        return Infinity
      const now = loopDistance(v.p.x, v.p.z, v.lane.direction, v.loopWest, v.loopNorth)
      const target = loopDistance(stop.p.x, stop.p.z, 2, v.loopWest, v.loopNorth)
      const d = target - now
      return d < -roadTraffic.platform_tolerance_m ? d + 4 * block : d
    }
    if (v.lane.direction !== stop.lane.direction) return Infinity
    if (v.lane.X) {
      if (v.lane.a.z !== stop.lane.a.z) return Infinity
      const distance = (stop.p.x - v.p.x) * stop.lane.X
      // Do not advertise vehicles on a disconnected stretch of the same avenue.
      if (distance > 0) {
        let lane = v.lane
        while ((stop.lane.a.x - lane.a.x) * lane.X > 0) {
          const next = this.traffic.network.lane(lane.b, lane.direction)
          if (!next || next.corridor !== v.coach) return Infinity
          lane = next
        }
      }
      return distance
    }
    return v.lane.a.x === stop.lane.a.x ? (stop.p.z - v.p.z) * stop.lane.Z : Infinity
  }

  /** The nearest bus approaching `stop` on its line, excluding a bus the player drives. */
  bus(stop: Platform) {
    if (stop.line === 'A02') return
    let best: Motor | undefined,
      range = Infinity
    for (const v of this.traffic.cars) {
      if (
        v.free ||
        v.burning ||
        v.kind !== 'bus' ||
        v.coach !== stop.line ||
        (this.seat?.drive && this.seat.car === v)
      )
        continue
      const distance = this.stopDistance(v, stop)
      if (distance >= -roadTraffic.platform_tolerance_m && distance < range) {
        best = v
        range = distance
      }
    }
    return best
  }

  /** The N07 platform a dwelling bus stands at. */
  busAt(v: Motor) {
    return v.dwell > 0
      ? this.traffic.transit.platforms.find((s) => s.line === v.coach && s.lane.key === v.lane.key)
      : undefined
  }

  /** The next N07 platform ahead of bus `v`. */
  nextBusStop(v: Motor) {
    let best: Platform | undefined,
      range = Infinity
    for (const stop of this.traffic.transit.platforms) {
      if (stop.line !== v.coach) continue
      const distance = this.stopDistance(v, stop)
      if (distance > roadTraffic.platform_tolerance_m && distance < range) {
        range = distance
        best = stop
      }
    }
    return best
  }

  /** Board whichever service is at `stop` now. Returns false if none is. */
  private board(g: Game, stop: Platform) {
    const shuttle = this.shuttle(stop),
      bus = this.bus(stop)
    if (shuttle?.at?.id === stop.id) {
      this.air = shuttle
      this.origin = stop.id
    } else if (bus && this.busAt(bus)?.id === stop.id) {
      this.seat = { car: bus, keys: g.keys, drive: false }
    } else return false
    this.surf = undefined
    this.selectedLine = this.waiting = undefined
    this.stopRequested = false
    this.leaveFoot(g)
    g.say(stop.line + '  ·  ' + stop.heading + 'bound')
    return true
  }

  /** Stop flying, riding or using a tool, as the player boards a vehicle. */
  private leaveFoot(g: Game) {
    g.flight = false
    g.riddenCable = undefined
    g.tool = ''
  }

  /** Step off a bus or shuttle onto the kerb at `stop`, facing away from the road. */
  private alight(g: Game, stop: Platform) {
    this.driverCamera.clear()
    this.seat = this.air = undefined
    this.stopRequested = false
    this.surf = undefined
    g.position.copy(stop.kerb)
    g.velocity.setScalar(0)
    g.pitch = 0
    g.yaw = Math.atan2(-stop.lane.Z, stop.lane.X)
    g.say(stop.line + '  ·  ' + stop.heading + ' platform')
  }

  /** Handle transit keys: alighting, stop requests, line guide and queueing. */
  private passengerKey(g: Game, key: string, aimed?: Motor) {
    if (this.air) {
      if (key === actions.board && this.air.at) this.alight(g, this.air.at)
      else if (key === actions.board) g.say('Exit on arrival')
      return true
    }
    if (this.seat) {
      if (this.publicBus && key === actions.interact) {
        const stop = this.busAt(this.publicBus)
        if (stop) this.alight(g, stop)
        else this.stopRequested = !this.stopRequested
        return true
      }
      return false
    }
    if (key === actions.transit) {
      this.cycleService(g)
      return true
    }
    if (key !== actions.board) return false
    if (this.waiting) {
      this.waiting = undefined
      g.say('Left the queue')
      return true
    }
    this.lines.guide = undefined
    if (aimed) return false
    const stop = this.nearbyStop(g.position)
    if (!stop) return false
    if (!this.board(g, stop)) {
      g.flight = false
      g.riddenCable = undefined
      g.velocity.setScalar(0)
      // Join the queue on the pavement, clear of an approaching coach.
      g.position.copy(stop.kerb)
      this.waiting = stop
      g.say('Waiting for ' + stop.line)
    }
    return true
  }

  /** Release the old seat and route when starting a new run at another location. */
  leaveVehicle() {
    this.driverCamera.clear()
    this.portGuide = undefined
    this.lines.ride = this.lines.queued = this.lines.guide = undefined
    this.seat = this.sky = this.air = this.waiting = this.surf = undefined
    this.steering = 0
    this.stopRequested = false
    this.selectedLine = undefined
  }

  /** Match the aimed vehicle, platform and nearest-body fallbacks of the board key. */
  canBoard(g: Game, focus: Focus | undefined) {
    if (this.lines.nearby(g.position)) return true
    if (focus && 'car' in focus && focus.car.burning) return false
    return !!(
      this.waiting ||
      (!focus && (this.nearest(g.position) || this.craftToBoard(g, focus))) ||
      (focus && 'inRange' in focus && focus.inRange && ('car' in focus || 'craft' in focus)) ||
      this.nearbyStop(g.position)
    )
  }

  /** Pick the nearest solid body under the crosshair, unless a world surface is nearer. */
  focus(g: Game): Focus | undefined {
    if (this.aboard || this.waiting || g.overheadView) return
    const eye = g.eye,
      dir = g.dir
    let range = roadTraffic.hint_range,
      target: Focus | undefined

    // Ray test against a yawed box; on a hit, shorten `range` to it.
    function intersects(
      p: V,
      yaw: number,
      width: number,
      length: number,
      bottom: number,
      top: number,
    ) {
      if (eye.distanceToSquared(p) > (range + Math.max(width, length, top)) ** 2) return false
      focusRay.origin.subVectors(eye, p).applyAxisAngle(up, -yaw)
      focusRay.direction.copy(dir).applyAxisAngle(up, -yaw)
      focusBox.min.set(-width / 2, bottom, -length / 2)
      focusBox.max.set(width / 2, top, length / 2)
      if (!focusRay.intersectBox(focusBox, focusHit)) return false
      const distance = focusRay.origin.distanceTo(focusHit)
      if (distance >= range) return false
      range = distance
      return true
    }

    for (const fleet of [this.traffic.cars, this.traffic.express.cars, this.traffic.parked])
      for (const car of fleet)
        if (intersects(car.p, car.yaw, car.width, car.length, 0, car.height))
          target = { car, inRange: distanceToBody(car, g.position) < roadTraffic.boarding_range }

    for (const craft of g.aircraft.pool) {
      if (eye.distanceToSquared(craft.p) > (range + craft.length + Math.abs(craft.lift)) ** 2)
        continue
      const center = craft.p.clone().setY(craft.roof - craft.height / 2)
      if (
        intersects(
          center,
          craft.yaw,
          craft.width,
          craft.length,
          -craft.height / 2,
          craft.height / 2,
        )
      ) {
        const local = g.position.clone().sub(center).applyAxisAngle(up, -craft.yaw)
        target = {
          craft,
          inRange: focusBox.distanceToPoint(local) < roadTraffic.boarding_range,
        }
      }
    }

    for (const air of this.traffic.transit.shuttles)
      if (intersects(air.p, air.yaw, air.width, air.length, -air.width / 2, air.roof - air.p.y))
        target = air.at ? { stop: air.at } : { air }

    // Use the shelter roof and back wall extent around the boarding pole.
    const shelter = roadTraffic.shelter_target
    for (const stop of this.traffic.transit.platforms) {
      const { X, Z } = stop.lane
      if (
        intersects(
          stop.kerb,
          Math.atan2(X, Z),
          shelter.width_m,
          shelter.length_m,
          0,
          shelter.height_m,
        )
      )
        target = { stop }
    }

    if (target && g.world.hit(eye, dir, range).distanceTo(eye) + 1e-5 >= range) return target
  }

  /** The car body nearest to `p` within boarding range. */
  nearest(p: V) {
    let distance = roadTraffic.boarding_range,
      best: Motor | undefined
    for (const fleet of [this.traffic.cars, this.traffic.express.cars, this.traffic.parked])
      for (const v of fleet) {
        if (v.burning || v.p.distanceToSquared(p) > (roadTraffic.boarding_range + v.length) ** 2)
          continue
        const bodyDistance = distanceToBody(v, p)
        if (bodyDistance < distance) {
          best = v
          distance = bodyDistance
        }
      }
    return best
  }

  /** Collect the parcel carried by `v`, completing a courier contract if it is the target. */
  private collect(g: Game, v: Motor) {
    if (!v.cargo) return
    v.cargo = false
    const contract = v === this.courier
    if (contract) this.courier = undefined
    g.award(contract ? roadTraffic.delivery_points : roadTraffic.surf_points)
    g.say(contract ? 'Courier intercepted' : 'Parcel collected')
    g.cues.push('Collectible')
  }

  /** Handle a key press. Returns whether street play consumed it. */
  key(g: Game, key: string) {
    if (key === actions.board) this.portGuide = undefined
    if (this.lines.ride) {
      if (key === actions.board) g.say('Exit at the next stop')
      return true
    }
    if (key === actions.board && !this.aboard && !this.waiting) {
      const stop = this.lines.nearby(g.position)
      if (stop) {
        this.selectedLine = this.lines.guide = undefined
        if (!this.lines.queued) this.leaveFoot(g)
        this.lines.queued = this.lines.queued ? undefined : stop
        g.say(this.lines.queued ? 'Waiting for ' + stop.line : 'Left the queue')
        return true
      }
    }
    const focus = key === actions.board || key === actions.race ? this.focus(g) : undefined
    const aimed = focus && 'car' in focus && focus.inRange ? focus.car : undefined
    if (this.sky) {
      this.skySeatKey(g, this.sky, key)
      return true
    }

    const craft =
      key === actions.board && !this.aboard && !this.waiting
        ? this.craftToBoard(g, focus)
        : undefined
    if (craft) {
      this.boardCraft(g, craft)
      return true
    }

    if (this.passengerKey(g, key, aimed)) return true
    if (key === actions.board) {
      this.toggleRoofSeat(g, focus, aimed)
      return true
    }
    if (key === actions.courier || key === actions.race) {
      if (this.goal) this.cancelRun(g)
      else if (key === actions.courier) this.startCourier(g)
      else this.startRace(g, aimed)
      return true
    }
    if (!this.seat) return false
    this.seatKey(g, this.seat, key)
    return true
  }

  /** G toggles piloting, F steps off onto the roof. */
  private skySeatKey(g: Game, sky: SkySeat, key: string) {
    if (key === actions.drive) sky.toggle()
    if (key === actions.board) {
      sky.craft.hover()
      this.sky = undefined
      g.say('On the roof')
    }
  }

  /** The aircraft to board with F: the one aimed at, or else a hovering one underfoot. */
  private craftToBoard(g: Game, focus: Focus | undefined) {
    if (focus) return 'craft' in focus && focus.inRange ? focus.craft : undefined
    return g.aircraft.pool.find(
      (c) =>
        c.phase === 'hover' &&
        g.ground &&
        Math.abs(g.position.y - c.roof) < 1e-5 &&
        Math.hypot(g.position.x - c.p.x, g.position.z - c.p.z) <= c.length / 2,
    )
  }

  private boardCraft(g: Game, craft: Craft) {
    this.sky = new SkySeat(craft)
    g.renderOffset.setScalar(0)
    this.surf = this.selectedLine = undefined
    this.leaveFoot(g)
    this.sky.advance(g, 0)
  }

  /** F with no transit action: step off the car, or sit on the roof of the one aimed at or nearest. */
  private toggleRoofSeat(g: Game, focus: Focus | undefined, aimed: Motor | undefined) {
    if (this.seat) {
      this.driverCamera.clear()
      this.seat = undefined
      this.stopRequested = false
      this.steering = 0
      g.say('On the roof')
      return
    }
    const car = focus ? aimed : this.nearest(g.position)
    if (!car) {
      g.say(
        focus && ('air' in focus || 'stop' in focus)
          ? 'Move to the platform'
          : 'Move closer to traffic',
      )
      return
    }
    if (car.burning) {
      g.say('Vehicle on fire')
      return
    }
    this.collect(g, car)
    this.leaveFoot(g)
    this.seat = { car, keys: g.keys, drive: false }
    this.surf = car
  }

  private cancelRun(g: Game) {
    this.courier = undefined
    this.race = []
    g.say('Run cancelled')
  }

  /** Mark the nearest parcel carrier beyond boarding range as a courier target. */
  private startCourier(g: Game) {
    const target = this.traffic.cars
      .filter((v) => v.cargo && v.p.distanceTo(g.position) > roadTraffic.boarding_range)
      .sort(byDistanceFrom(g.position))[0]
    if (!target) {
      g.say('No couriers nearby')
      return
    }
    this.courier = target
    this.targetDistance = target.distance + roadTraffic.contract_distance
    this.deadline = g.time + roadTraffic.contract_seconds
    g.say('Intercept the gold parcel')
  }

  /** Lay out race gates along the street network ahead of the player's, aimed or nearest car. */
  private startRace(g: Game, aimed: Motor | undefined) {
    const car =
      this.seat?.car ??
      aimed ??
      this.nearest(g.position) ??
      this.traffic.cars.slice().sort(byDistanceFrom(g.position))[0]
    if (!car) {
      g.say('Find a street first')
      return
    }
    if (car.journey) {
      g.say('Leave the motorway to start a street run')
      return
    }
    let edge: Lane = car.free ? (nearestLane(car, this.traffic)?.lane ?? car.next) : car.next
    for (let i = 0; i < roadTraffic.race_blocks; i++) {
      const point = edge.point(edge.length / 2)
      point.y = roadHeight(point)
      this.race.push(point)
      // Mostly the first exit, with the last exit every third block.
      const exits = this.traffic.network.exits(edge, car.heavy)
      edge = exits[i % 3 === 1 ? exits.length - 1 : 0]
    }
    this.deadline = g.time + roadTraffic.race_seconds
    g.say('Follow the cyan gates')
  }

  /** Keys while seated on or driving a car. */
  private seatKey(g: Game, seat: Controls, key: string) {
    const v = seat.car
    if (v.burning) return
    if (!seat.drive && key === actions.interact) {
      v.cycleGarage()
      return
    }

    // G toggles driving. Shift+G keeps the car on its lane (guided).
    if (key === actions.drive) {
      const guided = g.keys.has(actions.run)
      if ((v.parked && guided) || (v.free && (seat.drive || guided) && !rejoin(v, this.traffic))) {
        g.say('Line up with an open traffic lane first')
        return
      }
      this.stopRequested = false
      seat.drive = !seat.drive
      if (seat.drive && !guided && (!v.journey || v.journey.edge.sky)) this.traffic.takeWheel(v)
      v.requestedInner = undefined
      this.steering = 0
      v.dwell = 0
      v.served = true
    }

    if (v.journey?.edge.sky && seat.drive) {
      if (key === actions.motorway) {
        v.motorwayRequested = !v.motorwayRequested
        g.say(v.motorwayRequested ? 'Taking next street exit' : 'Street exit cancelled')
        return
      }
      if (key === actions.left || key === actions.right) {
        const side = key === actions.left ? -1 : 1
        const turn = v.journey.turn === side ? 0 : side
        v.journey.turn = turn
        g.say(
          turn === 0
            ? 'Continuing straight'
            : turn < 0
              ? 'Next elevated left'
              : 'Next elevated right',
        )
      }
      return
    }
    if (seat.drive && key === actions.motorway) {
      this.toggleMotorway(g, v)
      return
    }

    if (v.free) {
      if (seat.drive && key === actions.jump) v.free.jump(v, g.keys.has(actions.overhead))
      if (seat.drive && key === actions.interact && v.free.overturned && v.free.touching) {
        g.say(v.free.setUpright(v) ? 'Back on wheels' : 'Wait for the car to stop')
      } else if (seat.drive && key === actions.interact) v.free.special(v, g.keys)
      return
    }

    if (v.journey) {
      if (seat.drive && (key === actions.left || key === actions.right)) {
        v.motorwayRequested = false
        v.journey.pass = key === actions.left
      }
      return
    }

    if (seat.drive && (key === actions.left || key === actions.right)) this.laneKey(g, v, key)
  }

  /** M requests (or cancels) the next motorway entrance or ramp. */
  private toggleMotorway(g: Game, v: Motor) {
    if (v.kind === 'bus') {
      g.say('Bus route only')
      return
    }
    if (v.free && !rejoin(v, this.traffic)) {
      g.say('Line up with an open traffic lane first')
      return
    }
    v.requestedInner = undefined
    v.motorwayRequested = !v.motorwayRequested
    g.say(
      v.motorwayRequested
        ? v.journey
          ? 'Taking next ramp'
          : 'Taking next motorway entrance'
        : 'Ramp cancelled',
    )
  }

  /** A/D turn at the next junction; with Shift they request a lane change. */
  private laneKey(g: Game, v: Motor, key: typeof actions.left | typeof actions.right) {
    if (g.keys.has(actions.run)) {
      if (!this.traffic.canChangeLane(v)) g.say('No room to change lanes here')
      else {
        const inner = key === actions.left
        v.requestedInner = v.inner === inner ? undefined : inner
        g.say(v.requestedInner === undefined ? 'Already in lane' : 'Waiting for a gap')
      }
      return
    }
    v.requestedInner = undefined
    this.steering = key === actions.left ? 3 : 1
    if (!this.setTurn(v)) {
      this.steering = 0
      g.say('Turn unavailable here')
    }
  }

  /** Route the driven car through the requested turn. Returns false if unavailable. */
  private setTurn(v: Motor) {
    if (v.turn || this.traffic.committed(v)) return false
    const next = this.traffic.network
      .exits(v.lane, v.heavy)
      .find((l) => l.direction === (v.lane.direction + this.steering) % 4)
    if (next) v.next = next
    return !!next
  }

  /** Advance traffic by `dt` seconds and carry the player with whatever they ride. */
  advance(g: Game, dt: number) {
    const lines = this.lines
    if (lines.queued) {
      if (
        this.aboard ||
        this.waiting ||
        g.overheadView ||
        g.flight ||
        g.riddenCable ||
        g.resting ||
        g.vertical.riding ||
        lines.queued.p.distanceTo(g.position) > roadTraffic.platform_radius
      )
        lines.queued = undefined
      else if (lines.board(g.railTime)) {
        this.leaveFoot(g)
        this.surf = undefined
        g.pitch = -roadTraffic.driver_pitch_radians
        g.yaw = lines.ride?.from.line === 'F01' && !lines.ride.from.low ? 0 : Math.PI
      }
    }
    if (this.waiting) {
      if (
        g.overheadView ||
        g.flight ||
        g.riddenCable ||
        this.waiting.kerb.distanceTo(g.position) > roadTraffic.platform_radius
      )
        this.waiting = undefined
      else this.board(g, this.waiting)
    }

    let v = this.seat?.car
    if (v && !v.free && !v.journey && this.seat?.drive && !v.turn && !this.traffic.committed(v))
      this.setTurn(v)
    this.traffic.tick(dt, g.position, this.seat, this.aboard ? undefined : g.position)
    const blasts = this.traffic.explosions
    if (dt > 0 && blasts.at(-1)?.time === this.traffic.time) {
      g.cues.push('Explosion')
      for (let i = blasts.length - 1; i >= 0 && blasts[i].time === this.traffic.time; i--)
        applyVehicleBlast(g, blasts[i].p)
      // A lethal blast can unseat the player even if their own vehicle survives.
      v = this.seat?.car
    }
    if (v?.destroyed || this.surf?.destroyed) {
      this.leaveVehicle()
      v = undefined
      g.ground = false
      g.say('Vehicle destroyed')
    }
    if (g.powers.active) g.powers.attract(g, dt)
    g.kinesis.pull(g, dt)
    this.advanceFreeCars(g, dt, v)
    if (v && this.seat?.drive && dt > 0) this.pedestrianContacts.resolve(g, v, dt)
    advanceThrown(g, dt)

    if (lines.ride) {
      const destination = lines.advance(g.position, g.railTime)
      g.ground = true
      g.velocity.setScalar(0)
      if (destination) g.say(destination.line + '  ·  Arrived')
      return
    }
    if (this.air) {
      const shuttle = this.air
      if (shuttle.at && shuttle.at.id !== this.origin) {
        this.alight(g, shuttle.at)
        return
      }
      g.position.copy(shuttle.p)
      g.position.y = shuttle.roof
      g.yaw = shuttle.index ? Math.PI / 2 : -Math.PI / 2
      g.pitch = -roadTraffic.driver_pitch_radians
      g.ground = true
      g.velocity.setScalar(0)
      return
    }

    if (v && this.stopRequested) {
      const stop = this.busAt(v)
      if (stop) {
        this.alight(g, stop)
        return
      }
    }

    // The roof anchors the chase camera independently of the driver's gaze.
    if (v && this.seat) {
      if (v.turn) this.steering = 0
      this.surf = v
      this.driverCamera.advance(g, this.seat, dt)
      g.velocity.setScalar(0)
      g.position.copy(v.p)
      g.position.y = v.roof
      g.ground = true
      return
    }

    // Standing on a roof: move and turn with the car.
    if (g.flight || g.overheadView || g.riddenCable) this.surf = undefined
    if (this.surf && g.ground && !g.flight && !g.riddenCable && !g.overheadView) {
      const car = this.surf
      g.position
        .sub(car.prev)
        .applyAxisAngle(up, car.yaw - car.lastYaw)
        .add(car.p)
      // The suspension moves the roof independently of the chassis.
      g.position.y = car.roof
    }
    this.airborne += dt
  }

  /** Step free-driving cars. Settled unattended cars are skipped. */
  private advanceFreeCars(g: Game, dt: number, seated: Motor | undefined) {
    let audible = false
    for (const car of this.traffic.cars) {
      if (!car.free) continue
      const driving = !car.burning && car === seated && this.seat?.drive
      if (
        !driving &&
        !car.speed &&
        car.free.ready &&
        Math.abs(car.free.vertical) < 0.001 &&
        car.free.spin.lengthSq() < 1e-6
      ) {
        car.prev.copy(car.p)
        car.lastYaw = car.yaw
        car.step = 0
        continue
      }
      car.free.advance(car, driving ? g.keys : undefined, this.traffic, g.world, dt)
      const { speed, point, normal } = car.free.impact
      if (!speed || !dt) continue
      const power = Math.min(1, speed / roadTraffic.driving.wreck_mps)
      this.traffic.crashes.push({
        p: point.clone(),
        normal: normal.clone(),
        time: this.traffic.time,
        power,
      })
      if (
        car === seated ||
        point.distanceToSquared(g.position) < (roadTraffic.driving.blast_radius_m * 2) ** 2
      )
        audible = true
    }
    if (audible) g.cues.push('Crash')
  }

  /**
   * Push the player out of vehicle bodies after the world sweep. A downward
   * crossing from above (`previous` is the last feet height) is a roof
   * landing instead and is left to {@link floor}.
   */
  separate(g: Game, previous: number) {
    if (g.riddenCable) return
    for (const fleet of [
      this.traffic.cars,
      this.traffic.express.cars,
      this.traffic.parked,
      this.traffic.transit.shuttles,
    ])
      for (const v of fleet) {
        if (
          previous >= v.roof - 0.01 ||
          g.position.y + physics.body.height <= v.p.y - ('shuttle' in v ? v.width / 2 : 0) ||
          Math.abs(g.position.x - v.p.x) > v.length ||
          Math.abs(g.position.z - v.p.z) > v.length
        )
          continue
        const local = v.local(g.position)
        const overlapX = v.width / 2 + physics.body.radius - Math.abs(local.x),
          overlapZ = v.length / 2 + physics.body.radius - Math.abs(local.z)
        if (overlapX <= 0 || overlapZ <= 0) continue
        // Push out along the axis of least overlap.
        const normal = (
          overlapX < overlapZ
            ? new V(Math.sign(local.x) || 1, 0, 0)
            : new V(0, 0, Math.sign(local.z) || 1)
        ).applyAxisAngle(up, v.yaw)
        g.position.addScaledVector(normal, Math.min(overlapX, overlapZ))
        g.velocity.addScaledVector(normal, -Math.min(0, g.velocity.dot(normal)))
      }
  }

  /**
   * Floor height in metres under the player, raised to a car roof they land
   * on from above. Landing on a different moving car soon after leaving one
   * scores a traffic chain.
   */
  floor(g: Game, previous: number, floor: number) {
    this.surf = undefined
    if (g.flight || g.riddenCable) return floor
    for (const fleet of [this.traffic.cars, this.traffic.express.cars, this.traffic.parked])
      for (const v of fleet) {
        if (
          Math.abs(g.position.x - v.p.x) > v.length ||
          previous < v.roof - 0.01 ||
          g.position.y > v.roof + 0.001 ||
          v.roof <= floor
        )
          continue
        const local = v.local(g.position)
        if (
          Math.abs(local.x) > v.width / 2 + physics.body.radius / 2 ||
          Math.abs(local.z) > v.length / 2
        )
          continue
        if (
          !v.parked &&
          v !== this.lastRoof &&
          this.lastRoof &&
          !this.lastRoof.parked &&
          this.airborne < roadTraffic.surf_window_seconds
        ) {
          g.award(roadTraffic.surf_points)
          g.say('Traffic chain')
        }
        this.lastRoof = this.surf = v
        this.airborne = 0
        this.collect(g, v)
        return v.roof
      }
    return floor
  }

  /** Expire runs past their deadline or lost couriers, and pass race gates. */
  update(g: Game) {
    if (
      this.portGuide &&
      (this.aboard ||
        this.portGuide.p.distanceToSquared(g.position) < worldgen.moonport.car_width_m ** 2)
    )
      this.portGuide = undefined
    if (!this.goal) return
    if (
      g.time > this.deadline ||
      (this.courier &&
        ((!this.traffic.cars.includes(this.courier) &&
          !this.traffic.express.cars.includes(this.courier)) ||
          this.courier.distance >= this.targetDistance))
    ) {
      this.courier = undefined
      this.race = []
      g.say('Run expired')
      return
    }
    if (
      this.race.length &&
      !this.sky &&
      !g.flight &&
      this.race[0].distanceTo(g.position) < roadTraffic.boarding_range
    ) {
      this.race.shift()
      g.cues.push('Collectible')
      if (!this.race.length) {
        g.award(roadTraffic.race_points)
        g.say('Street run complete')
      }
    }
  }
}
