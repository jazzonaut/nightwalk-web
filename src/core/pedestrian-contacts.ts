// Swept capsule contacts for the car under player control, including steering and rolling.
import { Euler, Quaternion, Vector3 as V } from 'three'
import { cityCombat, roadTraffic, scenery } from './config.ts'
import { kerbSetback, walkAt, type Walk } from './crosswalks.ts'
import type { Walker } from './foot-traffic.ts'
import type { Game } from './game.ts'
import type { Motor } from './motor.ts'
import {
  fallAngle,
  fallenCentre,
  releaseBody,
  toss,
  type FallenPedestrian,
} from './pedestrian-motion.ts'
import { pedestrianSize } from './wardrobe.ts'

const { driving } = roadTraffic
const [length, width] = roadTraffic.fleet.coupe
// One millimetre of contact tolerance. The iterative sweep has a fixed upper bound.
const tolerance = 0.001
const up = new V(0, 1, 0)
const angles = new Euler(),
  start = new Quaternion(),
  end = new Quaternion(),
  rotation = new Quaternion(),
  inverse = new Quaternion()
const lower = new V(),
  half = new V(),
  travel = new V(),
  omega = new V(),
  relative = new V(),
  from = new V(),
  to = new V()
const size = new V(),
  axis = new V(),
  line = new V(),
  mid = new V(),
  closest = new V(),
  normal = new V(),
  arm = new V()
const surface = new V(),
  transfer = new V(),
  tangent = new V(),
  personVelocity = new V()

// Find the closest point on a segment to a box in chassis coordinates. Squared
// distance is convex, with derivative proportional to the gap along the segment.
function capsuleGap() {
  let lo = -1,
    hi = 1
  for (let i = 0; i < 13; i++) {
    const s = (lo + hi) / 2
    closest.copy(mid).addScaledVector(line, s)
    arm.copy(closest).clamp(lower, half)
    normal.subVectors(closest, arm)
    const slope = normal.dot(line)
    if (Math.abs(slope) < 1e-9) break
    if (slope > 0) hi = s
    else lo = s
  }
  const distance = normal.length()
  if (distance > 1e-8) normal.divideScalar(distance)
  else {
    // An already overlapping capsule needs the shortest separating axis.
    let depth = Infinity,
      index = 0
    for (let i = 0; i < 3; i++) {
      const d =
        half.getComponent(i) + Math.abs(line.getComponent(i)) - Math.abs(mid.getComponent(i))
      if (d < depth) {
        depth = d
        index = i
      }
    }
    normal.setScalar(0).setComponent(index, mid.getComponent(index) < 0 ? -1 : 1)
    arm.setComponent(index, normal.getComponent(index) * half.getComponent(index))
    return -depth
  }
  return distance
}

/** Fixed-step driver contacts. Scratch vectors are shared by sequential sweeps only. */
export class PedestrianContacts {
  private sweepRadius = 0
  private turn = 0
  private massRatio = 0
  private impact = false
  private readonly touching = new WeakMap<FallenPedestrian, Motor>()

  /** Resolve a single completed chassis step and transfer momentum at the first contact per person. */
  resolve(game: Game, car: Motor, dt: number) {
    const traffic = game.street.traffic,
      foot = traffic.foot
    if (!scenery.street.pedestrian_chance) return
    travel.subVectors(car.p, car.prev)
    if (car.free) {
      start.copy(car.free.previousOrientation)
      end.copy(car.free.orientation)
    } else {
      start.setFromEuler(angles.set(car.pitch, car.lastYaw, 0, 'YXZ'))
      end.setFromEuler(angles.set(car.pitch, car.yaw, 0, 'YXZ'))
    }
    rotation.copy(end).multiply(inverse.copy(start).invert())
    this.turn = start.angleTo(end)
    omega
      .set(rotation.x, rotation.y, rotation.z)
      .normalize()
      .multiplyScalar(((rotation.w < 0 ? -1 : 1) * this.turn) / dt)
    half.set(car.width, car.height, car.length).multiplyScalar(0.5)
    lower.copy(half).negate()
    const radius = half.length()
    if (travel.length() + this.turn * radius <= roadTraffic.stopped_mps * dt) return
    this.sweepRadius = radius + travel.length()
    this.massRatio = (driving.pedestrian_mass_ratio * width * length) / (car.width * car.length)
    this.impact = false

    // Only a new pass over a fallen body can push it again.
    for (const body of foot.fallen) {
      // Active ragdolls already resolve each joint against the swept vehicle.
      if (body.ragdoll && body.motion) continue
      fallenCentre(body, from)
      to.copy(from)
      if (body.motion) to.addScaledVector(body.motion.velocity, dt)
      this.contact(game, car, dt, body)
    }
    for (let i = foot.walkers.length - 1; i >= 0; i--) {
      const walker = foot.walkers[i]
      if (walker.indoors || walker.car === car) continue
      from.copy(walker.beforeStep)
      to.copy(walker.threshold ?? walker.p)
      this.contact(game, car, dt, walker)
    }
    for (const crossing of traffic.walkers) {
      const reach = this.sweepRadius + crossing.half + kerbSetback + cityCombat.height_m
      if (
        Math.abs(crossing.x - car.prev.x) > reach ||
        Math.abs(crossing.z - car.prev.z) > reach ||
        foot.crossingDown(crossing)
      )
        continue
      from.copy(walkAt(crossing, traffic.time - dt))
      to.copy(walkAt(crossing, traffic.time))
      this.contact(game, car, dt, crossing)
    }
    if (this.impact) {
      game.cues.push('FallPenalty')
      foot.startle(car.p, traffic.cityTime, traffic.rain)
    }
  }

  private contact(game: Game, car: Motor, dt: number, person: Walker | Walk | FallenPedestrian) {
    const fallen = 'elapsed' in person ? person : undefined
    const walker = 'beforeStep' in person ? person : undefined
    pedestrianSize('variant' in person ? person.variant : person.offset, size)
    const height = cityCombat.height_m * size.y
    const radius = fallen ? (cityCombat.depth_m * size.z) / 2 : (cityCombat.width_m * size.x) / 2
    personVelocity.subVectors(to, from)
    if (
      from.distanceToSquared(car.prev) >
      (this.sweepRadius + height + personVelocity.length() + half.y) ** 2
    ) {
      if (fallen) this.touching.delete(fallen)
      return
    }
    if (fallen) {
      const angle = fallAngle(fallen)
      axis.set(
        Math.sin(fallen.yaw) * Math.sin(angle),
        Math.cos(angle),
        Math.cos(fallen.yaw) * Math.sin(angle),
      )
    } else {
      axis.copy(up)
      from.y += height / 2
    }
    axis.multiplyScalar(Math.max(0, height / 2 - radius))
    from.sub(car.prev)
    from.y -= half.y
    relative.subVectors(personVelocity, travel)
    personVelocity.divideScalar(dt)
    const fraction = this.sweep(radius)
    if (!Number.isFinite(fraction)) {
      if (fallen) this.touching.delete(fallen)
      return
    }
    if (fallen && this.touching.get(fallen) === car) return
    normal.applyQuaternion(rotation)
    arm.applyQuaternion(rotation)
    surface.crossVectors(omega, arm).addScaledVector(travel, 1 / dt)
    const approach = surface.dot(normal)
    const closing = approach - personVelocity.dot(normal)
    if (approach <= 0 || closing <= 0) return
    const traffic = game.street.traffic,
      foot = traffic.foot
    if (!fallen && approach < driving.pedestrian_trip_mps) {
      if (!walker) return
      // A slow nudge moves a walker clear of the bumper without ending their route.
      walker.p.addScaledVector(normal, Math.max(0, -this.gap) + closing * dt * (1 - fraction))
      walker.flee(car.p, traffic.cityTime, traffic.rain)
      return
    }
    const body =
      'beforeStep' in person
        ? foot.knockDown(person)
        : 'elapsed' in person
          ? person
          : foot.knockDownCrossing(person, traffic.time)
    if (!body) return
    if (!fallen) body.p.addScaledVector(personVelocity, -dt * (1 - fraction))
    if (closing >= driving.damage_start_mps) {
      const point = body.p.clone()
      point.y += fallen ? radius : Math.min(half.y, height / 2)
      traffic.sprays.push({
        kind: 'blood',
        point,
        direction: normal.clone(),
        time: traffic.time,
        floor: body.motion?.floor ?? body.p.y,
      })
    }
    this.touching.set(body, car)
    this.respond(car, height, closing, !!fallen)
    if (body.motion) {
      body.motion.centre.addScaledVector(personVelocity, dt * fraction)
      body.motion.skipSeconds = dt * fraction
    } else transfer.add(personVelocity)
    toss(body, transfer, dt * fraction)
    // A flat pedestrian already under the axle slides past, without a second bumper strike.
    if (!fallen) releaseBody(body)
    this.impact = true
  }

  private gap = 0

  // Relative translation plus the farthest rotating corner bounds the
  // distance closed over a tick. Return the first contact fraction.
  private sweep(radius: number) {
    const bound = relative.length() + this.turn * half.length()
    let fraction = 0
    for (let i = 0; i < 24; i++) {
      rotation.slerpQuaternions(start, end, fraction)
      inverse.copy(rotation).invert()
      mid.copy(from).addScaledVector(relative, fraction).applyQuaternion(inverse)
      line.copy(axis).applyQuaternion(inverse)
      this.gap = capsuleGap() - radius
      if (this.gap <= tolerance) return fraction
      if (!bound) break
      fraction += this.gap / bound
      if (fraction > 1) break
    }
    return Infinity
  }

  private respond(car: Motor, height: number, closing: number, prone: boolean) {
    // Relative contact speed includes yaw, pitch and roll. A corner hit
    // projects less velocity onto the normal than a square bumper strike.
    const response = car.free?.contactResponse(arm, normal) ?? 1
    const impulse = ((1 + driving.restitution) * closing) / (1 + response * this.massRatio)
    tangent.subVectors(surface, personVelocity).addScaledVector(normal, -closing)
    tangent.clampLength(0, impulse * driving.body_friction)
    transfer.copy(normal).multiplyScalar(impulse).add(tangent)
    // A low bonnet redirects some of the horizontal impulse upwards.
    // High flat fronts and a wheel passing over a prone body give less lift.
    const lift =
      driving.pedestrian_lift_ratio *
      Math.min(1, height / car.height) *
      (prone ? driving.restitution : 1)
    if (Math.abs(normal.y) < 0.5) {
      const horizontal = Math.hypot(transfer.x, transfer.z)
      const scale = 1 / Math.hypot(1, lift)
      transfer.x *= scale
      transfer.z *= scale
      transfer.y += horizontal * scale * lift
    }
    if (prone) transfer.multiplyScalar(driving.body_friction)
    // Apply recoil only for the momentum that survives the pedestrian solver's speed limit.
    transfer.add(personVelocity).clampLength(0, driving.top_speed_mps).sub(personVelocity)
    if (car.free) car.free.recoil(car, arm, transfer, this.massRatio)
    else
      car.speed = Math.max(
        0,
        car.speed - (this.massRatio * transfer.dot(travel)) / Math.max(tolerance, travel.length()),
      )
  }
}
