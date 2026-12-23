// Swept rifle contacts with the streamed street population. Apply damage only after checking cover.
import { Box3, Euler, Quaternion, Ray, Vector3 } from 'three'
import { cityCombat, scenery, roadTraffic } from './config.ts'
import { walkAt, type Walk } from './crosswalks.ts'
import type { Walker } from './foot-traffic.ts'
import type { Motor, MotorTraffic } from './motor.ts'
import { pedestrianSize } from './wardrobe.ts'

/** One rifle's reusable nearest-contact query. All distances are in metres. */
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
    // Omit offscreen simulation beyond the physical camera's model fade.
    const peopleEnd = Math.min(scenery.visibility.model_end, scenery.blocks.activity_range)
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
      if (this.visible(this.person(metres, walker.variant), origin, unit, eye, peopleEnd)) {
        this.car = undefined
        this.walker = walker
      }
    }
    for (const crossing of traffic.walkers) {
      if (traffic.foot.crossingDown(crossing)) continue
      this.before.copy(walkAt(crossing, traffic.time - dt))
      this.after.copy(walkAt(crossing, traffic.time))
      this.relative(origin, unit, metres, this.before, this.after, tickFraction)
      if (this.visible(this.person(metres, crossing.offset), origin, unit, eye, peopleEnd)) {
        this.car = this.walker = undefined
        this.crossing = crossing
      }
    }
    return this.nearest
  }

  /** Nearest vehicle obstruction in metres without retaining the streamed chassis. */
  cover(traffic: MotorTraffic, origin: Vector3, unit: Vector3, metres: number, fraction = 0) {
    const distance = this.trace(traffic, origin, unit, metres, fraction, 0, origin, false, true)
    this.clear()
    return distance
  }

  /** Release references to streamed actors and their navigation graphs. */
  clear() {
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

  private person(metres: number, variant: number) {
    const scale = pedestrianSize(variant, this.size)
    const height = cityCombat.height_m * scale.y
    this.ray.origin.y -= height / 2
    return this.test(metres, cityCombat.width_m * scale.x, height, cityCombat.depth_m * scale.z)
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

  /** Commit only the closest unobstructed contact. Return its HUD feedback. */
  strike(traffic: MotorTraffic) {
    if (this.car) {
      this.car.strike(this.zone)
      return this.car.burning ? 'Vehicle on fire' : 'Vehicle hit'
    }
    if (this.walker) traffic.foot.knockDown(this.walker)
    else if (this.crossing) traffic.foot.knockDownCrossing(this.crossing, traffic.time)
    return 'Pedestrian down'
  }
}
