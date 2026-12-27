// Manual driving: the player's free-steering car model on top of the rigid-body
// suspension, plus helpers to look ahead and rejoin the lane network.

import { gradeAlong } from './street-elevation.ts'
import { actions } from './actions.ts'
import { MathUtils, Vector3 as V } from 'three'

import { roadTraffic, physics } from './config.ts'
import { roadHeight, type Lane } from './lanes.ts'
import type { Motor, MotorTraffic } from './motor.ts'
import { Suspension } from './suspension.ts'
import type { World } from './world.ts'

const driving = roadTraffic.driving
const { clamp } = MathUtils

/** Move `from` towards `to` by at most `step`. */
const approach = (from: number, to: number, step: number) => from + clamp(to - from, -step, step)

/** Upper bound on collision substeps per tick, even with extreme fleet dimensions. */
const maxSubsteps = 16

/**
 * Free distance in metres along `v`'s heading before its front bumper meets
 * `other`, or Infinity if `other` is not ahead in its path. The whole
 * obstacle is projected onto the driver's axes, including cars stopped
 * sideways across two lanes.
 */
export function clearanceAhead(v: Motor, other: Motor) {
  const x = other.p.x - v.p.x,
    z = other.p.z - v.p.z
  if (
    v.roof <= other.p.y ||
    other.roof <= v.p.y ||
    Math.abs(x) > roadTraffic.pedestrian_lookahead_m ||
    Math.abs(z) > roadTraffic.pedestrian_lookahead_m
  )
    return Infinity
  const sin = Math.sin(v.yaw),
    cos = Math.cos(v.yaw)
  const ahead = x * sin + z * cos
  if (ahead <= 0) return Infinity
  const relativeCos = Math.abs(Math.cos(other.yaw - v.yaw)),
    relativeSin = Math.abs(Math.sin(other.yaw - v.yaw))
  if (
    2 * Math.abs(x * cos - z * sin) >=
    v.width + relativeCos * other.width + relativeSin * other.length
  )
    return Infinity
  return ahead - (v.length + relativeCos * other.length + relativeSin * other.width) / 2
}

/**
 * The lane position closest to `v`. With `align`, only lanes heading within
 * the steering lock, long enough for the car, within the rejoin distance and
 * free of other traffic qualify. `s` is the distance along the lane in metres
 * and `inner` selects the lane next to the centre line on avenues.
 */
export function nearestLane(v: Motor, traffic: MotorTraffic, align = false) {
  let best: { lane: Lane; inner: boolean; s: number } | undefined
  let distance = align ? driving.rejoin_distance_m ** 2 : Infinity
  const point = new V()
  for (const lane of traffic.network.lanes.values()) {
    if (v.heavy && !lane.major) continue
    const heading = Math.sin(v.yaw) * lane.X + Math.cos(v.yaw) * lane.Z
    if (align && heading < Math.cos(driving.steer_angle_rad)) continue
    const along = (v.p.x - lane.a.x) * lane.X + (v.p.z - lane.a.z) * lane.Z - lane.start
    if (align && (along < v.length / 2 || along > lane.length - v.length / 2)) continue
    const s = clamp(along, 0, lane.length)
    // Avenues have an outer (0) and an inner (1) lane.
    for (let i = 0; i <= (lane.major ? 1 : 0); i++) {
      lane.point(s, point, 0, i)
      point.y = align ? roadHeight(point) : v.p.y
      const gap = point.distanceToSquared(v.p)
      if (gap >= distance) continue
      if (
        align &&
        traffic.cars.some(
          (other) =>
            other !== v &&
            point.distanceToSquared(other.p) <
              ((v.length + other.length) / 2 + roadTraffic.gap) ** 2 &&
            (other.lane.key !== lane.key || other.occupies(!!i) || other.free),
        )
      )
        continue
      distance = gap
      best = { lane, s, inner: !!i }
    }
  }
  return best
}

/**
 * Snap a settled free-driving car back onto the nearest aligned lane and
 * hand it to the lane traffic. Returns whether it rejoined.
 */
export function rejoin(v: Motor, traffic: MotorTraffic) {
  if (!v.free?.ready) return false
  if (v.p.y > 20 && traffic.express.rejoinSky(v, traffic)) return true
  const match = nearestLane(v, traffic, true)
  if (!match) return false
  Object.assign(v, match)
  v.free = undefined
  v.next = v.route(traffic.network)
  v.speed = Math.min(v.speed, roadTraffic.speed_mps)
  v.pose()
  return true
}

/** Engine power multiplier for the build and its damage. */
function powerFactor(v: Motor) {
  return (
    MathUtils.lerp(1, driving.limp_power, v.damage) *
    (v.kind === 'superbike'
      ? driving.superbike_power
      : v.heavy
        ? roadTraffic.heavy_speed_fraction
        : v.kind === 'sweeper'
          ? roadTraffic.sweeper_speed_fraction
          : 1)
  )
}

/** Free-steering control of a car: throttle, steering, grip, nitro and the per-build stunts. */
export class FreeDrive extends Suspension {
  /** Drift nitro charge from 0 to 1, built while sliding and spent by boosting. */
  driftCharge = 0

  /** Whether a drift build is currently sliding sideways beyond its grip. */
  slipping = false

  /** Nitro intensity from 0 to 1 this tick. */
  nitro = 0

  // A key reversal unwinds the old lock first. Spend any remaining fraction
  // of this tick turning the other way so crossing centre has no dead frame.
  private steer(input: number, fast: number, dt: number) {
    if (this.steering * input < 0) {
      const unwind = Math.abs(this.steering) * driving.steer_return_seconds
      if (dt < unwind) {
        this.steering = approach(this.steering, 0, dt / driving.steer_return_seconds)
        return
      }
      this.steering = 0
      dt -= unwind
    }
    // Keep brief motorway corrections small without slowing corner entry in town.
    const seconds = input
      ? MathUtils.lerp(driving.steer_seconds, driving.steer_fast_seconds, fast)
      : driving.steer_return_seconds
    this.steering = approach(this.steering, input, dt / seconds)
  }

  /** Smoothed steering input from -1 (right) to 1 (left). */
  steering = 0

  /** Body yaw rate in rad/s, separate from the direction of momentum. */
  yawRate = 0

  /** A monowheel may jump once more in the air. */
  private secondJump = false

  /** A lowrider hydraulic hop is in progress. */
  private hopping = false

  /** Nitro ramp-up from 0 to 1 while boosting from grip. */
  private nitroRamp = 0

  constructor(v: Motor) {
    super(v)
    this.velocity
      .set(Math.sin(v.yaw), 0, Math.cos(v.yaw))
      .multiplyScalar(v.step < 0 ? -v.speed : v.speed)
  }

  /** Jump from all four wheels, or double jump a monowheel in mid air. */
  jump(v: Motor, stunt: boolean) {
    if (this.ready) {
      this.launch(stunt)
      if (v.kind === 'monster') this.vertical = driving.monster_jump_mps
      this.secondJump = v.kind === 'monowheel'
    } else if (!this.touching && this.secondJump) {
      this.secondJump = false
      this.vertical = physics.jump.force
    }
  }

  /** Build-specific action: lowrider hydraulic hop, or monster truck ground slam. */
  special(v: Motor, keys: Set<string>) {
    if (v.kind === 'lowrider' && this.ready) {
      this.hopping = true
      this.pump(
        Number(keys.has(actions.left)) - Number(keys.has(actions.right)),
        Number(keys.has(actions.forward)) - Number(keys.has(actions.back)),
      )
    }
    if (v.kind === 'monster' && !this.touching)
      this.vertical = Math.min(this.vertical, -driving.monster_slam_mps)
  }

  /**
   * Advance the car by `dt` seconds. Without `keys` the car is unattended:
   * it brakes and settles.
   */
  advance(
    v: Motor,
    keys: Set<string> | undefined,
    traffic: MotorTraffic,
    world: World,
    dt: number,
  ) {
    this.begin(v)
    const traction = this.grounded / 4
    const slide = !traction && this.touching
    v.prev.copy(v.p)
    v.lastYaw = v.yaw

    // Read the controls. The handbrake selects the hydraulic valve bank on a lowrider:
    // A/D select a side, S the rear axle.
    const input = Number(!!keys?.has(actions.left)) - Number(!!keys?.has(actions.right))
    const hydraulics =
      v.kind === 'lowrider' && keys?.has(actions.overhead) && input !== 0 && this.touching
    const throttle = keys?.has(actions.forward),
      brake = !hydraulics && keys?.has(actions.back),
      hand = !hydraulics && keys?.has(actions.overhead),
      boost = keys?.has(actions.run) && !brake && !hand
    const flip = hand ? Number(!!throttle) - Number(!!brake) : 0
    this.liftedWheel = hydraulics ? (keys?.has(actions.back) ? 0 : 2) + Number(input > 0) : -1
    if (this.touching) this.secondJump = this.hopping = false
    this.pitchTarget = keys?.has(actions.interact)
      ? driving.superbike_pitch_rad * (Number(!!brake) - Number(!!throttle))
      : 0
    const fast = MathUtils.smoothstep(
      this.velocity.length(),
      driving.steer_falloff_mps,
      driving.top_speed_mps,
    )
    const steerInput = traction ? input : 0
    if (v.singleTrack)
      this.steering = approach(this.steering, steerInput, dt / driving.bike_steer_seconds)
    else this.steer(steerInput, fast, dt)
    const wet = MathUtils.lerp(1, roadTraffic.wet_speed_fraction, clamp(traffic.rain, 0, 1))
    const power = powerFactor(v)

    // Split momentum into forward and sideways components along the body.
    const sin = Math.sin(v.yaw),
      cos = Math.cos(v.yaw)
    let forward = this.velocity.x * sin + this.velocity.z * cos
    const before = forward
    const side = this.velocity.x * cos - this.velocity.z * sin

    // Drift charge and nitro.
    const drift = v.kind === 'drift'
    this.slipping = !!(
      drift &&
      traction &&
      Math.abs(side) > driving.grip_mps2 * driving.grip_seconds
    )
    const burst = drift && boost && traction && forward >= 0 && this.driftCharge > 0
    if (burst) this.driftCharge = Math.max(0, this.driftCharge - dt / driving.drift_burst_seconds)
    else if (this.slipping && !boost)
      this.driftCharge = Math.min(1, this.driftCharge + dt / driving.drift_charge_seconds)
    const accelerate = throttle || boost
    this.nitroRamp =
      boost && traction && forward >= 0
        ? Math.min(1, this.nitroRamp + dt / driving.nitro_ramp_seconds)
        : 0
    this.nitro = burst ? 1 : this.nitroRamp
    if (!this.touching && boost && v.kind === 'rocket') {
      this.nitro = 1
      forward = approach(
        forward,
        driving.nitro_top_speed_mps * power,
        driving.nitro_acceleration_mps2 * power * dt,
      )
      this.vertical += driving.rocket_lift_mps2 * dt
    }

    // Longitudinal speed: brake, accelerate, reverse or coast.
    const reverse = brake && !throttle && forward <= 0
    v.brake = !!(hand || (brake && !reverse) || !keys || (accelerate && forward < 0))
    if (!traction) forward = slide ? approach(forward, 0, driving.braking_mps2 * dt) : forward
    else if (v.brake) forward = approach(forward, 0, driving.braking_mps2 * wet * dt)
    else if (accelerate || reverse) {
      const limit = MathUtils.lerp(driving.top_speed_mps, driving.nitro_top_speed_mps, this.nitro)
      const acceleration = MathUtils.lerp(
        boost
          ? driving.acceleration_mps2 * driving.nitro_launch_multiplier
          : driving.acceleration_mps2,
        driving.nitro_acceleration_mps2,
        this.nitro,
      )
      const top = (reverse ? -driving.reverse_mps : limit) * power
      const effort = 1 - clamp(forward / top, 0, 1) ** 2
      // Coast down from boosted speeds even when the regular throttle stays held.
      forward = approach(
        forward,
        top,
        (effort ? effort * acceleration * power * wet : driving.coast_mps2) * dt,
      )
    } else forward = approach(forward, 0, driving.coast_mps2 * dt)

    // Gravity along the carriageway opposes a climb and assists a descent.
    // Static tyre grip holds a stopped car until the driver sets off.
    const grade = gradeAlong(v.p.x, v.p.z, sin, cos, v.length)
    const roadLength = Math.hypot(1, grade)
    if (traction && forward && !hand) {
      const adjusted = forward - (physics.movement.gravity * grade * dt) / roadLength
      forward = forward * adjusted < 0 ? 0 : adjusted
    }

    // Bicycle steering with less lock at speed. Rotate the body separately
    // from momentum so the tyres must actually recover the slide.
    // Lateral acceleration scales with speed squared. Let the extra tyre
    // grip support tighter turns without changing parking lock or bike lean.
    const cornerGrip =
      v.singleTrack || drift || hand ? 1 : MathUtils.lerp(driving.corner_grip_multiplier, 1, fast)
    const lock =
      driving.steer_angle_rad / (1 + (forward / driving.steer_falloff_mps) ** 2 / cornerGrip)
    const yaw =
      (forward * Math.tan(this.steering * lock)) / (v.length * roadTraffic.wheelbase_fraction)
    if (traction || slide)
      this.yawRate = MathUtils.damp(
        this.yawRate,
        slide
          ? 0
          : clamp(
              yaw,
              -roadTraffic.steer_radians_per_second,
              roadTraffic.steer_radians_per_second,
            ) *
              (hand
                ? driving.handbrake_yaw
                : v.kind === 'monowheel'
                  ? driving.monowheel_turn_multiplier
                  : 1),
        1 / (v.singleTrack ? driving.grip_seconds : driving.steer_return_seconds),
        dt,
      )

    // Tyre grip removes sideways slip, exponentially but capped by the grip limit.
    // Add grip progressively with steering lock. Keep ordinary slide physics
    // for impacts, two-wheel balance, deliberate drifts and handbrake turns.
    const corner = MathUtils.lerp(1, cornerGrip, Math.abs(this.steering))
    const grip = slide
      ? 1
      : traction *
        wet *
        (hand ? driving.handbrake_grip : drift && input ? driving.drift_grip : corner)
    const lateral = approach(
      side,
      0,
      Math.min(
        Math.abs(side) * (1 - Math.exp((-dt * grip) / driving.grip_seconds)),
        driving.grip_mps2 * grip * dt,
      ),
    )
    this.velocity.set(sin * forward + cos * lateral, 0, cos * forward - sin * lateral)

    // Keep the corner travel per solve below half a body width.
    const steps = clamp(
      Math.ceil(
        ((this.velocity.length() +
          ((Math.abs(this.yawRate) + this.spin.length()) * Math.hypot(v.length, v.width)) / 2) *
          dt) /
          (v.width / 2),
      ),
      1,
      maxSubsteps,
    )
    for (let i = 0; i < steps; i++) {
      const x = v.p.x,
        z = v.p.z
      v.p.addScaledVector(this.velocity, dt / (steps * roadLength))
      const substep = dt / steps
      // Bounce back off ground the wheels cannot climb.
      if (!this.sample(v)) {
        v.p.x = x
        v.p.z = z
        v.hit(v.speed, forward < 0 ? 1 : 0)
        this.velocity.multiplyScalar(-driving.restitution)
        this.yawRate = 0
        this.sample(v)
      }
      this.integrate(
        v,
        substep,
        (lateral - side) / dt,
        (forward - before) / dt,
        keys && !this.hopping ? input : 0,
        this.hopping ? 0 : flip,
        !!hand,
        this.yawRate,
      )
      this.contacts(v, traffic, world)
    }

    // An unattended car comes to rest.
    if (!keys && this.velocity.length() < roadTraffic.stopped_mps) {
      this.velocity.setScalar(0)
      this.yawRate = this.steering = 0
    }
    if (this.velocity.lengthSq() < Number.EPSILON) this.velocity.setScalar(0)
    v.speed = this.velocity.length()
    v.step = Math.hypot(v.p.x - v.prev.x, v.p.z - v.prev.z) * (forward < 0 ? -1 : 1)
    v.distance += v.step
  }

  /** Resolve collisions against nearby traffic and static boxes. */
  private contacts(v: Motor, traffic: MotorTraffic, world: World) {
    const radius = Math.hypot(this.width, this.length) / 2
    for (const fleet of [traffic.cars, traffic.parked, traffic.express.cars]) {
      for (const other of fleet) {
        if (
          other === v ||
          other.roof < v.p.y - this.bodyLift ||
          other.p.y >= v.roof ||
          Math.abs(other.p.x - v.p.x) > radius + other.length ||
          Math.abs(other.p.z - v.p.z) > radius + other.length
        )
          continue
        this.collide(
          v,
          other.p.x,
          other.p.z,
          other.width,
          other.length,
          other.yaw,
          other.p.y,
          other.roof,
          other,
        )
      }
    }
    for (const group of [world.near, world.obstacles]) {
      for (const obstacle of group) {
        const { min, max } = obstacle.box
        if (
          min.y >= v.roof ||
          max.y < v.p.y - this.bodyLift ||
          min.x > v.p.x + radius ||
          max.x < v.p.x - radius ||
          min.z > v.p.z + radius ||
          max.z < v.p.z - radius
        )
          continue
        // The suspension handles the continuous deck. Keep its underside solid.
        if ('grade' in obstacle && obstacle.grade && max.y <= v.p.y + v.height / 2 + this.bodyLift)
          continue
        this.collide(
          v,
          (min.x + max.x) / 2,
          (min.z + max.z) / 2,
          max.x - min.x,
          max.z - min.z,
          0,
          min.y,
          max.y,
        )
      }
    }
  }
}
