// Shared street targeting. Rifle fire uses swept contacts and Kinesis can also catch a moving body.
import { Box3, Euler, Quaternion, Ray, Vector3 } from 'three'
import { cityCombat, scenery, roadTraffic } from './config.ts'
import { walkAt, type Walk } from './crosswalks.ts'
import type { Walker } from './foot-traffic.ts'
import type { Motor, MotorTraffic } from './motor.ts'
import type { Craft } from './traffic.ts'
import type { Game } from './game.ts'
import { fallenCentre, fallAngle, type FallenPedestrian } from './pedestrian-motion.ts'
import { solidDistance } from './solid-distance.ts'
import { pedestrianSize } from './wardrobe.ts'

/** Reusable nearest-contact query for the rifle and Kinesis. All distances are in metres. */
export class StreetShots {
  private ray = new Ray()
  private sight = new Ray()
  private box = new Box3()
  private local = new Vector3()
  private size = new Vector3()
  private rotation = new Quaternion()
  private angles = new Euler()
  private before = new Vector3()
  private after = new Vector3()
  private fallen?: FallenPedestrian
  private car?: Motor
  private walker?: Walker
  private crossing?: Walk
  private zone = 0
  private nearest = Infinity
  private contact = new Vector3()

  /** Trace along a unit direction. A zero tick fraction surveys stationary poses for the scope. */
  trace(
    traffic: MotorTraffic,
    origin: Vector3,
    unit: Vector3,
    metres: number,
    tickFraction: number,
    dt = 0,
    eye = origin,
    requireVehicle = false,
    vehicleCover = false,
  ) {
    this.nearest = Infinity
    this.clear()
    if (!tickFraction) this.sight.set(origin, unit)
    for (const fleet of [traffic.cars, traffic.parked, traffic.express.cars]) {
      for (const car of fleet) {
        if (
          !tickFraction &&
          !car.free &&
          this.sight.distanceSqToPoint(car.p) >
            car.height ** 2 + (car.width ** 2 + car.length ** 2) / 4
        )
          continue
        if (
          car.p.distanceToSquared(origin) >
          (metres + Math.max(car.length, car.width, car.height) + car.p.distanceTo(car.prev)) ** 2
        )
          continue
        const half = car.height / 2
        if (car.free) this.rotation.copy(car.free.orientation)
        else this.rotation.setFromEuler(this.angles.set(car.pitch, car.yaw, 0, 'YXZ'))
        this.rotation.invert()
        this.relative(origin, unit, metres, car.prev, car.p, tickFraction)
        if (car.free) this.ray.origin.y -= half
        this.ray.origin.applyQuaternion(this.rotation)
        if (!car.free) this.ray.origin.y -= half
        this.ray.direction.applyQuaternion(this.rotation)
        const hit = this.test(metres, car.width, car.height, car.length)
        if (!this.visible(hit, origin, unit, eye, roadTraffic.fade_end)) continue
        this.car = car
        this.zone = car.panel(this.local)
      }
    }
    if (vehicleCover) return this.nearest
    if ((requireVehicle && !this.car) || !scenery.street.pedestrian_chance) return this.nearest
    return this.people(traffic, origin, unit, metres, tickFraction, dt, eye)
  }

  private people(
    traffic: MotorTraffic,
    origin: Vector3,
    unit: Vector3,
    metres: number,
    tickFraction: number,
    dt: number,
    eye: Vector3,
    margin = 0,
  ) {
    const peopleEnd = Math.min(scenery.visibility.model_end, scenery.blocks.activity_range)
    for (const walker of traffic.foot.walkers) {
      if (walker.indoors) continue
      this.relative(
        origin,
        unit,
        metres,
        walker.beforeStep,
        walker.threshold ?? walker.p,
        tickFraction,
      )
      if (this.visible(this.person(metres, walker.variant, margin), origin, unit, eye, peopleEnd)) {
        this.car = undefined
        this.walker = walker
      }
    }
    for (const crossing of traffic.walkers) {
      if (traffic.foot.crossingDown(crossing)) continue
      this.before.copy(walkAt(crossing, traffic.time - dt))
      this.after.copy(walkAt(crossing, traffic.time))
      this.relative(origin, unit, metres, this.before, this.after, tickFraction)
      if (
        this.visible(this.person(metres, crossing.offset, margin), origin, unit, eye, peopleEnd)
      ) {
        this.car = this.walker = undefined
        this.crossing = crossing
      }
    }
    return this.nearest
  }

  /** Exact contacts win. On a near miss, allow a margin in metres and verify cover to the torso. */
  grab(game: Game, eye: Vector3, unit: Vector3, reach: number, margin: number) {
    const traffic = game.street.traffic
    const limit = solidDistance(game, eye, unit, reach)
    this.trace(traffic, eye, unit, limit, 0)
    this.bodies(traffic, eye, unit, limit, 0)
    const aircraft = this.aircraft(game, eye, unit, limit)
    if (aircraft) {
      this.clear()
      return aircraft
    }
    if (this.nearest < Infinity) return

    if (scenery.street.pedestrian_chance) this.people(traffic, eye, unit, limit, 0, 0, eye, margin)
    this.bodies(traffic, eye, unit, limit, margin)
    const { walker, crossing, fallen } = this
    const centre = this.after
    if (fallen) fallenCentre(fallen, centre)
    else if (walker || crossing) {
      centre.copy(walker ? (walker.threshold ?? walker.p) : walkAt(crossing!, traffic.time))
      const scale = pedestrianSize(walker?.variant ?? crossing!.offset, this.size)
      centre.y += (cityCombat.height_m * scale.y) / 2
    } else return

    // A wide catch must never reach around a wall, through a vehicle or beyond the tool range.
    const direction = centre.sub(eye)
    const distance = direction.length()
    direction.normalize()
    this.clear()
    if (distance > reach || solidDistance(game, eye, direction, distance) < distance - 1e-6) return
    if (
      this.cover(traffic, eye, direction, distance) < distance ||
      this.aircraft(game, eye, direction, distance)
    )
      return
    this.walker = walker
    this.crossing = crossing
    this.fallen = fallen
  }

  // Match the visible hull including landing gear travel and bridge/rail lift.
  // Run only for Kinesis so aircraft don't change rifle target selection.
  private aircraft(game: Game, eye: Vector3, unit: Vector3, reach: number) {
    let best: Craft | undefined
    for (const craft of game.aircraft.pool) {
      const dx = craft.p.x - eye.x,
        dz = craft.p.z - eye.z
      if (dx * dx + dz * dz > (reach + craft.length) ** 2) continue
      this.rotation
        .setFromEuler(this.angles.set(craft.pitch, craft.yaw + Math.PI, 0, 'YXZ'))
        .invert()
      this.ray.origin
        .set(-dx, eye.y - craft.roof + craft.height / 2, -dz)
        .applyQuaternion(this.rotation)
      this.ray.direction.copy(unit).multiplyScalar(reach).applyQuaternion(this.rotation)
      const hit = this.test(reach, craft.width, craft.height, craft.length)
      if (hit < this.nearest) {
        this.nearest = hit
        best = craft
      }
    }
    return best
  }

  private bodies(
    traffic: MotorTraffic,
    eye: Vector3,
    unit: Vector3,
    metres: number,
    margin: number,
  ) {
    const end = Math.min(scenery.visibility.model_end, scenery.blocks.activity_range)
    for (const person of traffic.foot.fallen) {
      if (person.ragdoll) {
        // Catch individual limbs, including hands extending beyond the tipped torso.
        this.sight.set(eye, unit)
        for (const joint of person.ragdoll.joints) {
          this.after.subVectors(joint.p, eye)
          const along = this.after.dot(unit)
          const radius = joint.radius + margin
          const d2 = this.sight.distanceSqToPoint(joint.p)
          if (d2 > radius * radius || along < 0) continue
          const distance = Math.max(0, along - Math.sqrt(radius * radius - d2))
          if (distance > metres || !this.visible(distance, eye, unit, eye, end)) continue
          this.car = this.walker = this.crossing = undefined
          this.fallen = person
        }
        continue
      }
      const centre = fallenCentre(person, this.after)
      this.relative(eye, unit, metres, centre, centre, 0)
      // Match the tipped model about its centre of mass, including a motionless landing.
      this.rotation.setFromEuler(this.angles.set(fallAngle(person), person.yaw, 0, 'YXZ')).invert()
      this.ray.origin.applyQuaternion(this.rotation)
      this.ray.direction.applyQuaternion(this.rotation)
      const hit = this.person(metres, person.variant, margin, true)
      if (!this.visible(hit, eye, unit, eye, end)) continue
      this.car = this.walker = this.crossing = undefined
      this.fallen = person
    }
  }

  /** Nearest vehicle obstruction in metres without retaining the streamed chassis. */
  cover(traffic: MotorTraffic, origin: Vector3, unit: Vector3, metres: number, fraction = 0) {
    const distance = this.trace(traffic, origin, unit, metres, fraction, 0, origin, false, true)
    this.clear()
    return distance
  }

  /** Release references to streamed actors and their navigation graphs. */
  clear() {
    this.fallen = undefined
    this.car = this.walker = this.crossing = undefined
  }

  private relative(
    origin: Vector3,
    unit: Vector3,
    metres: number,
    before: Vector3,
    after: Vector3,
    fraction: number,
  ) {
    this.ray.origin.subVectors(origin, fraction ? before : after)
    this.ray.direction
      .subVectors(before, after)
      .multiplyScalar(fraction)
      .addScaledVector(unit, metres)
  }

  private person(metres: number, variant: number, margin: number, centred = false) {
    const scale = pedestrianSize(variant, this.size)
    const height = cityCombat.height_m * scale.y
    if (!centred) this.ray.origin.y -= height / 2
    return this.test(
      metres,
      cityCombat.width_m * scale.x + 2 * margin,
      height + 2 * margin,
      cityCombat.depth_m * scale.z + 2 * margin,
    )
  }

  private test(metres: number, width: number, height: number, depth: number) {
    this.box.max.set(width, height, depth).multiplyScalar(0.5)
    this.box.min.copy(this.box.max).negate()
    const length = this.ray.direction.length()
    if (!length) return Infinity
    this.ray.direction.divideScalar(length)
    if (this.box.containsPoint(this.ray.origin)) this.local.copy(this.ray.origin)
    else if (!this.ray.intersectBox(this.box, this.local)) return Infinity
    const fraction = this.local.distanceTo(this.ray.origin) / length
    return fraction <= 1 ? metres * fraction : Infinity
  }

  private visible(distance: number, origin: Vector3, unit: Vector3, eye: Vector3, end: number) {
    if (
      distance >= this.nearest ||
      this.contact.copy(origin).addScaledVector(unit, distance).distanceToSquared(eye) > end * end
    )
      return false
    this.nearest = distance
    return true
  }

  /** Visible vehicle under the sight, if no closer walker intercepted the ray. */
  get vehicle() {
    return this.car
  }

  /** The kind of the nearest hit, after a successful trace. */
  get kind() {
    return this.car ? ('vehicle' as const) : ('pedestrian' as const)
  }

  /** Surface elevation in metres at the struck actor's feet or tyres. */
  floor(traffic: MotorTraffic) {
    if (this.car) return this.car.free && !this.car.free.grounded ? undefined : this.car.p.y
    return (
      this.walker?.threshold?.y ??
      this.walker?.p.y ??
      (this.crossing ? walkAt(this.crossing, traffic.time).y : undefined)
    )
  }

  /** Detach the nearest visible pedestrian from navigation for a physical impulse. */
  detach(traffic: MotorTraffic) {
    if (this.fallen) return this.fallen
    if (this.walker) return traffic.foot.knockDown(this.walker)
    if (this.crossing) return traffic.foot.knockDownCrossing(this.crossing, traffic.time)
  }

  /** Commit only the closest unobstructed contact. Return its HUD feedback. */
  strike(traffic: MotorTraffic) {
    if (this.car) {
      this.car.strike(this.zone)
      return this.car.burning ? 'Vehicle on fire' : 'Vehicle hit'
    }
    this.detach(traffic)
    return 'Pedestrian down'
  }
}
