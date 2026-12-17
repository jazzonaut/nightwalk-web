import { SkySeat } from './skySeat.ts'
import type { Craft } from './traffic.ts'
import { rejoin, nearestLane } from './driving.ts'
import type { Platform, Shuttle } from './transit.ts'
import { Box3, Ray, Vector3 as V } from 'three'
import { MotorTraffic, type Motor, type Controls } from './motor.ts'
import { roadTraffic as cfg, physics } from './config.ts'
import { roadHeight, type Lane } from './lanes.ts'
import type { Game } from './game.ts'

type Focus =
  | { craft: Craft; inRange: boolean }
  | { car: Motor; inRange: boolean }
  | { stop: Platform }
  | { air: Shuttle }
function distanceToBody(v: Motor, p: V) {
  const q = v.local(p)
  return Math.hypot(
    Math.max(0, Math.abs(q.x) - v.width / 2),
    Math.max(0, Math.abs(q.z) - v.length / 2),
    Math.max(0, q.y - v.height, -q.y),
  )
}
const up = new V(0, 1, 0)
export class StreetPlay {
  traffic = new MotorTraffic()
  seat?: Controls
  surf?: Motor
  private last?: Motor
  private airborne = 0
  private targetDistance = 0
  courier?: Motor
  race: V[] = []
  deadline = 0
  steering = 0
  get goal() {
    return this.courier?.p ?? this.race[0]
  }
  sky?: SkySeat
  air?: Shuttle
  private origin?: string
  private selected?: Platform['line']
  waiting?: Platform
  stopRequested = false
  get aboard() {
    return this.sky?.craft ?? this.air ?? this.seat?.car
  }
  get nitro() {
    return this.seat?.drive ? (this.seat.car.free?.nitro ?? 0) : 0
  }
  get publicBus() {
    return this.seat && !this.seat.drive && this.seat.car.kind === 'bus' ? this.seat.car : undefined
  }
  nearbyStop(p: V) {
    return this.traffic.transit.closest(p, undefined, cfg.platform_radius)
  }
  guide(p: V) {
    if (this.aboard) return
    return (
      this.waiting ?? (this.selected ? this.traffic.transit.closest(p, this.selected) : undefined)
    )
  }
  shuttle(stop: Platform) {
    return this.traffic.transit.shuttles.find((s) => s.stops.some((q) => q.id === stop.id))
  }
  bus(stop: Platform) {
    if (stop.line !== 'N07') return
    let best: Motor | undefined,
      range = Infinity
    for (const v of this.traffic.cars) {
      if (
        v.free ||
        v.kind !== 'bus' ||
        v.lane.d !== stop.lane.d ||
        v.lane.a.x !== stop.lane.a.x ||
        (this.seat?.drive && this.seat.car === v)
      )
        continue
      const distance = (stop.p.z - v.p.z) * stop.lane.Z
      if (distance >= -cfg.platform_tolerance_m && distance < range) {
        best = v
        range = distance
      }
    }
    return best
  }
  busAt(v: Motor) {
    return v.dwell > 0
      ? this.traffic.transit.platforms.find((s) => s.line === 'N07' && s.lane.key === v.lane.key)
      : undefined
  }
  nextBusStop(v: Motor) {
    let best: Platform | undefined,
      range = Infinity
    for (const s of this.traffic.transit.platforms) {
      if (s.line !== 'N07' || v.lane.d !== s.lane.d || v.lane.a.x !== s.lane.a.x) continue
      const d = (s.p.z - v.p.z) * v.lane.Z
      if (d > cfg.platform_tolerance_m && d < range) {
        range = d
        best = s
      }
    }
    return best
  }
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
    this.selected = this.waiting = undefined
    this.stopRequested = false
    g.flight = false
    g.ride = undefined
    g.release()
    g.tool = ''
    g.say(stop.line + '  ·  ' + stop.heading + 'bound')
    return true
  }
  private alight(g: Game, stop: Platform) {
    this.seat = this.air = undefined
    this.stopRequested = false
    this.surf = undefined
    g.p.copy(stop.kerb)
    g.velocity.setScalar(0)
    g.pitch = 0
    g.yaw = Math.atan2(-stop.lane.Z, stop.lane.X)
    g.say(stop.line + '  ·  ' + stop.heading + ' platform')
  }
  private passengerKey(g: Game, key: string, aimed?: Motor) {
    if (this.air) {
      if (key === 'KeyF' && this.air.at) this.alight(g, this.air.at)
      else if (key === 'KeyF') g.say('Exit on arrival')
      return true
    }
    if (this.seat) {
      if (this.publicBus && key === 'KeyE') {
        const stop = this.busAt(this.publicBus)
        if (stop) this.alight(g, stop)
        else this.stopRequested = !this.stopRequested
        return true
      }
      return false
    }
    if (key === 'KeyT') {
      this.waiting = undefined
      this.selected =
        this.selected === 'N07'
          ? 'A02'
          : this.selected === 'A02'
            ? undefined
            : this.nearbyStop(g.p)?.line === 'N07'
              ? 'A02'
              : 'N07'
      if (this.selected && !this.guide(g.p)) g.say('No local ' + this.selected + ' service')
      return true
    }
    if (key !== 'KeyF') return false
    if (this.waiting) {
      this.waiting = undefined
      g.say('Left the queue')
      return true
    }
    if (aimed) return false
    const stop = this.nearbyStop(g.p)
    if (!stop) return false
    if (!this.board(g, stop)) {
      g.flight = false
      g.ride = undefined
      g.velocity.setScalar(0)
      // Join the queue on the pavement, clear of an approaching coach.
      g.p.copy(stop.kerb)
      this.waiting = stop
      g.say('Waiting for ' + stop.line)
    }
    return true
  }

  // Pick the first solid body under the crosshair.
  focus(g: Game): Focus | undefined {
    if (this.aboard || this.waiting || g.bird || g.pov || g.flyby) return
    const eye = g.eye,
      dir = g.dir
    const ray = new Ray(),
      box = new Box3(),
      hit = new V()
    let range = cfg.hint_range,
      target: Focus | undefined
    function intersects(
      p: V,
      yaw: number,
      width: number,
      length: number,
      bottom: number,
      top: number,
    ) {
      if (eye.distanceToSquared(p) > (range + Math.max(width, length, top)) ** 2) return false
      ray.origin.subVectors(eye, p).applyAxisAngle(up, -yaw)
      ray.direction.copy(dir).applyAxisAngle(up, -yaw)
      box.min.set(-width / 2, bottom, -length / 2)
      box.max.set(width / 2, top, length / 2)
      if (!ray.intersectBox(box, hit)) return false
      const distance = ray.origin.distanceTo(hit)
      if (distance >= range) return false
      range = distance
      return true
    }
    for (const fleet of [this.traffic.cars, this.traffic.express.cars, this.traffic.parked])
      for (const car of fleet)
        if (intersects(car.p, car.yaw, car.width, car.length, 0, car.height))
          target = { car, inRange: distanceToBody(car, g.p) < cfg.boarding_range }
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
        const local = g.p.clone().sub(center).applyAxisAngle(up, -craft.yaw)
        target = { craft, inRange: box.distanceToPoint(local) < cfg.boarding_range }
      }
    }
    for (const air of this.traffic.transit.shuttles)
      if (intersects(air.p, air.yaw, air.width, air.length, -air.width / 2, air.roof - air.p.y))
        target = air.at ? { stop: air.at } : { air }
    // Use the shelter roof and back wall extent around the boarding pole.
    const shelter = cfg.shelter_target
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
  nearest(p: V) {
    let distance = cfg.boarding_range,
      best: Motor | undefined
    for (const v of [...this.traffic.cars, ...this.traffic.express.cars, ...this.traffic.parked]) {
      if (v.p.distanceToSquared(p) > (cfg.boarding_range + v.length) ** 2) continue
      const d = distanceToBody(v, p)
      if (d < distance) {
        best = v
        distance = d
      }
    }
    return best
  }
  private collect(g: Game, v: Motor) {
    if (!v.cargo) return
    v.cargo = false
    const contract = v === this.courier
    if (contract) this.courier = undefined
    g.award(contract ? cfg.delivery_points : cfg.surf_points)
    g.say(contract ? 'Courier intercepted' : 'Parcel collected')
    g.cues.push('Collectible')
    g.mode?.ping(v.p.clone())
  }
  key(g: Game, key: string) {
    const focus = key === 'KeyF' || key === 'KeyR' ? this.focus(g) : undefined
    const aimed = focus && 'car' in focus && focus.inRange ? focus.car : undefined
    if (this.sky) {
      if (key === 'KeyG') this.sky.toggle()
      if (key === 'KeyF') {
        this.sky.craft.hover()
        this.sky = undefined
        g.say('On the roof')
      }
      return true
    }
    const craft =
      key === 'KeyF' && !this.aboard && !this.waiting
        ? focus
          ? 'craft' in focus && focus.inRange
            ? focus.craft
            : undefined
          : g.aircraft.pool.find(
              (c) =>
                c.phase === 'hover' &&
                g.ground &&
                Math.abs(g.p.y - c.roof) < 1e-5 &&
                Math.hypot(g.p.x - c.p.x, g.p.z - c.p.z) <= c.length / 2,
            )
        : undefined
    if (craft) {
      this.sky = new SkySeat(craft)
      g.renderOffset.setScalar(0)
      this.surf = this.selected = undefined
      g.flight = false
      g.ride = undefined
      g.release()
      g.tool = ''
      this.sky.advance(g, 0)
      return true
    }
    if (this.passengerKey(g, key, aimed)) return true
    if (key === 'KeyF') {
      if (this.seat) {
        this.seat = undefined
        this.stopRequested = false
        this.steering = 0
        g.say('On the roof')
      } else {
        const car = focus ? aimed : this.nearest(g.p)
        if (!car) {
          g.say(
            focus && ('air' in focus || 'stop' in focus)
              ? 'Move to the platform'
              : 'Move closer to traffic',
          )
          return true
        }
        this.collect(g, car)
        g.flight = false
        g.ride = undefined
        g.release()
        g.tool = ''
        this.seat = { car, keys: g.keys, drive: false }
        this.surf = car
      }
      return true
    }
    if (key === 'KeyC' || key === 'KeyR') {
      if (this.goal) {
        this.courier = undefined
        this.race = []
        g.say('Run cancelled')
        return true
      }
      if (key === 'KeyC') {
        const target = this.traffic.cars
          .filter((v) => v.cargo && v.p.distanceTo(g.p) > cfg.boarding_range)
          .sort((a, b) => a.p.distanceToSquared(g.p) - b.p.distanceToSquared(g.p))[0]
        if (!target) g.say('No couriers nearby')
        else {
          this.courier = target
          this.targetDistance = target.distance + cfg.contract_distance
          this.deadline = g.time + cfg.contract_seconds
          g.say('Intercept the gold parcel')
        }
      } else {
        const car =
          this.seat?.car ??
          aimed ??
          this.nearest(g.p) ??
          this.traffic.cars
            .slice()
            .sort((a, b) => a.p.distanceToSquared(g.p) - b.p.distanceToSquared(g.p))[0]
        if (!car) {
          g.say('Find a street first')
          return true
        }
        if (car.journey) {
          g.say('Leave the motorway to start a street run')
          return true
        }
        let edge: Lane = car.free ? (nearestLane(car, this.traffic)?.lane ?? car.next) : car.next
        for (let i = 0; i < cfg.race_blocks; i++) {
          const point = edge.point(edge.length / 2)
          point.y = roadHeight(point)
          this.race.push(point)
          const exits = this.traffic.network.exits(edge, car.heavy)
          edge = exits[i % 3 === 1 ? exits.length - 1 : 0]
        }
        this.deadline = g.time + cfg.race_seconds
        g.say('Follow the cyan gates')
      }
      return true
    }
    if (!this.seat) return false
    const v = this.seat.car
    if (!this.seat.drive && key === 'KeyE') {
      v.cycleGarage()
      return true
    }
    if (key === 'KeyG') {
      const guided = g.keys.has('ShiftLeft')
      if (
        (v.parked && guided) ||
        (v.free && (this.seat.drive || guided) && !rejoin(v, this.traffic))
      ) {
        g.say('Line up with an open traffic lane first')
        return true
      }
      this.stopRequested = false
      this.seat.drive = !this.seat.drive
      if (this.seat.drive && !guided && !v.journey) this.traffic.takeWheel(v)
      v.requestedInner = undefined
      this.steering = 0
      v.dwell = 0
      v.served = true
    }
    if (this.seat.drive && key === 'KeyM') {
      if (v.kind === 'bus') {
        g.say('Bus route only')
        return true
      }
      if (v.free && !rejoin(v, this.traffic)) {
        g.say('Line up with an open traffic lane first')
        return true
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
      return true
    }
    if (v.free) {
      if (this.seat.drive && key === 'Space') v.free.jump(v, g.keys.has('KeyQ'))
      if (this.seat.drive && key === 'KeyE' && v.free.overturned && v.free.touching) {
        g.say(v.free.right(v) ? 'Back on wheels' : 'Wait for the car to stop')
      } else if (this.seat.drive && key === 'KeyE') v.free.special(v, g.keys)
      return true
    }
    if (v.journey) {
      if (this.seat.drive && (key === 'KeyA' || key === 'KeyD')) {
        v.motorwayRequested = false
        v.journey.pass = key === 'KeyA'
      }
      return true
    }
    if (this.seat.drive && (key === 'KeyA' || key === 'KeyD')) {
      if (g.keys.has('ShiftLeft')) {
        if (!this.traffic.canChangeLane(v)) g.say('No room to change lanes here')
        else {
          const inner = key === 'KeyA'
          v.requestedInner = v.inner === inner ? undefined : inner
          g.say(v.requestedInner === undefined ? 'Already in lane' : 'Waiting for a gap')
        }
        return true
      }
      v.requestedInner = undefined
      this.steering = key === 'KeyA' ? 3 : 1
      if (!this.setTurn(v)) {
        this.steering = 0
        g.say('Turn unavailable here')
      }
    }
    return true
  }
  private setTurn(v: Motor) {
    if (v.turn || this.traffic.committed(v)) return false
    const next = this.traffic.network
      .exits(v.lane, v.heavy)
      .find((l) => l.d === (v.lane.d + this.steering) % 4)
    if (next) v.next = next
    return !!next
  }
  advance(g: Game, dt: number) {
    if (this.waiting) {
      if (
        g.bird ||
        g.pov ||
        g.flight ||
        g.ride ||
        this.waiting.kerb.distanceTo(g.p) > cfg.platform_radius
      )
        this.waiting = undefined
      else this.board(g, this.waiting)
    }
    const v = this.seat?.car
    if (v && !v.free && !v.journey && this.seat?.drive && !v.turn && !this.traffic.committed(v))
      this.setTurn(v)
    this.traffic.tick(dt, g.p, this.seat, this.aboard ? undefined : g.p)
    for (const car of this.traffic.cars) {
      if (!car.free) continue
      const driving = car === v && this.seat?.drive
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
    }
    if (this.air) {
      const s = this.air
      if (s.at && s.at.id !== this.origin) {
        this.alight(g, s.at)
        return
      }
      g.p.copy(s.p)
      g.p.y = s.roof
      g.yaw = s.index ? Math.PI / 2 : -Math.PI / 2
      g.pitch = -cfg.driver_pitch_radians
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
    if (v) {
      if (v.turn) this.steering = 0
      this.surf = v
      g.yaw = Math.atan2(-Math.sin(v.yaw), -Math.cos(v.yaw))
      g.pitch =
        -cfg.driver_pitch_radians -
        (v.free ? Math.sin(v.pitch) * cfg.driver_pitch_radians : v.pitch)
      g.velocity.setScalar(0)
      g.p.copy(v.p)
      g.p.y = v.roof
      g.ground = true
      return
    }
    if (g.flight || g.bird || g.pov || g.ride) this.surf = undefined
    if (this.surf && g.ground && !g.flight && !g.ride && !g.bird && !g.pov) {
      const m = this.surf
      g.p
        .sub(m.prev)
        .applyAxisAngle(up, m.yaw - m.lastYaw)
        .add(m.p)
      // The suspension moves the roof independently of the chassis.
      g.p.y = m.roof
    }
    this.airborne += dt
  }
  // Sweep against stationary and moving body footprints after the world
  // sweep. A downward crossing from above is a roof landing instead.
  separate(g: Game, previous: number) {
    if (g.ride) return
    for (const fleet of [
      this.traffic.cars,
      this.traffic.express.cars,
      this.traffic.parked,
      this.traffic.transit.shuttles,
    ])
      for (const v of fleet) {
        if (
          previous >= v.roof - 0.01 ||
          g.p.y + physics.body.height <= v.p.y - ('shuttle' in v ? v.width / 2 : 0) ||
          Math.abs(g.p.x - v.p.x) > v.length ||
          Math.abs(g.p.z - v.p.z) > v.length
        )
          continue
        const q = v.local(g.p)
        const x = v.width / 2 + physics.body.radius - Math.abs(q.x),
          z = v.length / 2 + physics.body.radius - Math.abs(q.z)
        if (x <= 0 || z <= 0) continue
        const n = (
          x < z ? new V(Math.sign(q.x) || 1, 0, 0) : new V(0, 0, Math.sign(q.z) || 1)
        ).applyAxisAngle(up, v.yaw)
        g.p.addScaledVector(n, Math.min(x, z))
        g.velocity.addScaledVector(n, -Math.min(0, g.velocity.dot(n)))
      }
  }
  floor(g: Game, previous: number, floor: number) {
    this.surf = undefined
    if (g.flight || g.ride) return floor
    for (const fleet of [this.traffic.cars, this.traffic.express.cars, this.traffic.parked])
      for (const v of fleet) {
        if (
          Math.abs(g.p.x - v.p.x) > v.length ||
          previous < v.roof - 0.01 ||
          g.p.y > v.roof + 0.001 ||
          v.roof <= floor
        )
          continue
        const local = v.local(g.p)
        if (
          Math.abs(local.x) > v.width / 2 + physics.body.radius / 2 ||
          Math.abs(local.z) > v.length / 2
        )
          continue
        if (
          !v.parked &&
          v !== this.last &&
          this.last &&
          !this.last.parked &&
          this.airborne < cfg.surf_window_seconds
        ) {
          g.award(cfg.surf_points)
          g.say('Traffic chain')
        }
        this.last = this.surf = v
        this.airborne = 0
        this.collect(g, v)
        return v.roof
      }
    return floor
  }
  update(g: Game) {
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
      this.race[0].distanceTo(g.p) < cfg.boarding_range
    ) {
      this.race.shift()
      g.cues.push('Collectible')
      if (!this.race.length) {
        g.award(cfg.race_points)
        g.say('Street run complete')
      }
    }
  }
}
