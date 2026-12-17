import { MathUtils, Vector3 as V } from 'three'
import { roadTraffic as c, physics } from './config.ts'
import type { Motor, MotorTraffic } from './motor.ts'
import type { World } from './world.ts'
import { Suspension } from './suspension.ts'
import { roadHeight, type Lane } from './lanes.ts'

const d = c.driving
const { clamp } = MathUtils
const approach = (a: number, b: number, step: number) => a + clamp(b - a, -step, step)

// Project the entire obstacle onto the approaching driver's axes, including
// cars stopped sideways across two lanes.
export function clearanceAhead(v: Motor, other: Motor) {
  const x = other.p.x - v.p.x,
    z = other.p.z - v.p.z
  if (
    v.roof <= other.p.y ||
    other.roof <= v.p.y ||
    Math.abs(x) > c.pedestrian_lookahead_m ||
    Math.abs(z) > c.pedestrian_lookahead_m
  )
    return Infinity
  const s = Math.sin(v.yaw),
    f = Math.cos(v.yaw)
  const ahead = x * s + z * f
  if (ahead <= 0) return Infinity
  const cos = Math.abs(Math.cos(other.yaw - v.yaw)),
    sin = Math.abs(Math.sin(other.yaw - v.yaw))
  if (2 * Math.abs(x * f - z * s) >= v.width + cos * other.width + sin * other.length)
    return Infinity
  return ahead - (v.length + cos * other.length + sin * other.width) / 2
}

export function nearestLane(v: Motor, t: MotorTraffic, align = false) {
  let best: { lane: Lane; inner: boolean; s: number } | undefined
  let distance = align ? d.rejoin_distance_m ** 2 : Infinity
  const point = new V()
  for (const lane of t.network.lanes.values()) {
    if (v.heavy && !lane.major) continue
    const heading = Math.sin(v.yaw) * lane.X + Math.cos(v.yaw) * lane.Z
    if (align && heading < Math.cos(d.steer_angle_rad)) continue
    const along = (v.p.x - lane.a.x) * lane.X + (v.p.z - lane.a.z) * lane.Z - lane.start
    if (align && (along < v.length / 2 || along > lane.length - v.length / 2)) continue
    const s = clamp(along, 0, lane.length)
    for (let i = 0; i <= (lane.major ? 1 : 0); i++) {
      lane.point(s, point, 0, i)
      point.y = align ? roadHeight(point) : v.p.y
      const gap = point.distanceToSquared(v.p)
      if (gap >= distance) continue
      if (
        align &&
        t.cars.some(
          (u) =>
            u !== v &&
            point.distanceToSquared(u.p) < ((v.length + u.length) / 2 + c.gap) ** 2 &&
            (u.lane.key !== lane.key || u.occupies(!!i) || u.free),
        )
      )
        continue
      distance = gap
      best = { lane, s, inner: !!i }
    }
  }
  return best
}

export function rejoin(v: Motor, t: MotorTraffic) {
  if (!v.free?.ready) return false
  const match = nearestLane(v, t, true)
  if (!match) return false
  Object.assign(v, match)
  v.free = undefined
  v.next = v.route(t.network)
  v.speed = Math.min(v.speed, c.speed_mps)
  v.pose()
  return true
}

export class FreeDrive extends Suspension {
  driftCharge = 0
  slipping = false
  private secondJump = false
  private hopping = false
  private ramp = 0
  jump(v: Motor, stunt: boolean) {
    if (this.ready) {
      this.launch(stunt)
      if (v.kind === 'monster') this.vertical = d.monster_jump_mps
      this.secondJump = v.kind === 'monowheel'
    } else if (!this.touching && this.secondJump) {
      this.secondJump = false
      this.vertical = physics.jump.force
    }
  }
  special(v: Motor, keys: Set<string>) {
    if (v.kind === 'lowrider' && this.ready) {
      this.hopping = true
      this.pump(
        Number(keys.has('KeyA')) - Number(keys.has('KeyD')),
        Number(keys.has('KeyW')) - Number(keys.has('KeyS')),
      )
    }
    if (v.kind === 'monster' && !this.touching)
      this.vertical = Math.min(this.vertical, -d.monster_slam_mps)
  }
  nitro = 0
  steering = 0
  yawRate = 0
  constructor(v: Motor) {
    super(v)
    this.velocity
      .set(Math.sin(v.yaw), 0, Math.cos(v.yaw))
      .multiplyScalar(v.step < 0 ? -v.speed : v.speed)
  }
  advance(v: Motor, keys: Set<string> | undefined, t: MotorTraffic, world: World, dt: number) {
    this.begin(v)
    const traction = this.grounded / 4
    const slide = !traction && this.touching
    v.prev.copy(v.p)
    v.lastYaw = v.yaw
    const input = Number(!!keys?.has('KeyA')) - Number(!!keys?.has('KeyD'))
    const hydraulics = v.kind === 'lowrider' && keys?.has('KeyQ') && input !== 0 && this.touching
    const throttle = keys?.has('KeyW'),
      brake = !hydraulics && keys?.has('KeyS'),
      hand = !hydraulics && keys?.has('KeyQ'),
      boost = keys?.has('ShiftLeft') && !brake && !hand
    const flip = hand ? Number(!!throttle) - Number(!!brake) : 0
    // Q selects the hydraulic valve bank. A/D select a side, S the rear axle.
    this.liftedWheel = hydraulics ? (keys?.has('KeyS') ? 0 : 2) + Number(input > 0) : -1
    if (this.touching) this.secondJump = this.hopping = false
    this.pitchTarget = keys?.has('KeyE')
      ? d.superbike_pitch_rad * (Number(!!brake) - Number(!!throttle))
      : 0
    this.steering = approach(this.steering, traction ? input : 0, dt / d.steer_seconds)
    const wet = MathUtils.lerp(1, c.wet_speed_fraction, clamp(t.rain, 0, 1))
    const power =
      MathUtils.lerp(1, d.limp_power, v.damage) *
      (v.kind === 'superbike'
        ? d.superbike_power
        : v.heavy || v.kind === 'monster'
          ? c.heavy_speed_fraction
          : v.kind === 'sweeper'
            ? c.sweeper_speed_fraction
            : 1)
    const s = Math.sin(v.yaw),
      f = Math.cos(v.yaw)
    let forward = this.velocity.x * s + this.velocity.z * f
    const before = forward
    const side = this.velocity.x * f - this.velocity.z * s
    const drift = v.kind === 'drift'
    this.slipping = !!(drift && traction && Math.abs(side) > d.grip_mps2 * d.grip_seconds)
    const burst = drift && boost && traction && forward >= 0 && this.driftCharge > 0
    if (burst) this.driftCharge = Math.max(0, this.driftCharge - dt / d.drift_burst_seconds)
    else if (this.slipping && !boost)
      this.driftCharge = Math.min(1, this.driftCharge + dt / d.drift_charge_seconds)
    const accelerate = throttle || boost
    this.ramp =
      boost && traction && forward >= 0 ? Math.min(1, this.ramp + dt / d.nitro_ramp_seconds) : 0
    this.nitro = burst ? 1 : this.ramp
    if (!this.touching && boost && v.kind === 'rocket') {
      this.nitro = 1
      forward = approach(
        forward,
        d.nitro_top_speed_mps * power,
        d.nitro_acceleration_mps2 * power * dt,
      )
      this.vertical += d.rocket_lift_mps2 * dt
    }
    const reverse = brake && !throttle && forward <= 0
    v.brake = !!(hand || (brake && !reverse) || !keys || (accelerate && forward < 0))
    if (!traction) forward = slide ? approach(forward, 0, d.braking_mps2 * dt) : forward
    else if (v.brake) forward = approach(forward, 0, d.braking_mps2 * wet * dt)
    else if (accelerate || reverse) {
      const limit = MathUtils.lerp(d.top_speed_mps, d.nitro_top_speed_mps, this.nitro)
      const acceleration = MathUtils.lerp(
        boost ? d.acceleration_mps2 * d.nitro_launch_multiplier : d.acceleration_mps2,
        d.nitro_acceleration_mps2,
        this.nitro,
      )
      const top = (reverse ? -d.reverse_mps : limit) * power
      const effort = 1 - clamp(forward / top, 0, 1) ** 2
      // Coast down from boosted speeds even when the regular throttle stays held.
      forward = approach(
        forward,
        top,
        (effort ? effort * acceleration * power * wet : d.coast_mps2) * dt,
      )
    } else forward = approach(forward, 0, d.coast_mps2 * dt)

    // Bicycle steering with less lock at speed. Rotate the body separately
    // from momentum so the tyres must actually recover the slide.
    const lock = d.steer_angle_rad / (1 + (forward / d.steer_falloff_mps) ** 2)
    const yaw = (forward * Math.tan(this.steering * lock)) / (v.length * c.wheelbase_fraction)
    if (traction || slide)
      this.yawRate = MathUtils.damp(
        this.yawRate,
        slide
          ? 0
          : clamp(yaw, -c.steer_radians_per_second, c.steer_radians_per_second) *
              (hand ? d.handbrake_yaw : v.kind === 'monowheel' ? d.monowheel_turn_multiplier : 1),
        1 / d.grip_seconds,
        dt,
      )
    const grip = slide
      ? 1
      : traction * wet * (hand ? d.handbrake_grip : drift && input ? d.drift_grip : 1)
    const lateral = approach(
      side,
      0,
      Math.min(
        Math.abs(side) * (1 - Math.exp((-dt * grip) / d.grip_seconds)),
        d.grip_mps2 * grip * dt,
      ),
    )
    this.velocity.set(s * forward + f * lateral, 0, f * forward - s * lateral)
    // Keep the corner travel per solve below half a body width.
    const steps = clamp(
      Math.ceil(
        ((this.velocity.length() +
          ((Math.abs(this.yawRate) + this.spin.length()) * Math.hypot(v.length, v.width)) / 2) *
          dt) /
          (v.width / 2),
      ),
      1,
      16, // Bound work even with extreme fleet dimensions.
    )
    for (let i = 0; i < steps; i++) {
      const x = v.p.x,
        z = v.p.z
      v.p.addScaledVector(this.velocity, dt / steps)
      const sub = dt / steps
      if (!this.sample(v)) {
        v.p.x = x
        v.p.z = z
        v.hit(v.speed, forward < 0 ? 1 : 0)
        this.velocity.multiplyScalar(-d.restitution)
        this.yawRate = 0
        this.sample(v)
      }
      this.integrate(
        v,
        sub,
        (lateral - side) / dt,
        (forward - before) / dt,
        keys && !this.hopping ? input : 0,
        this.hopping ? 0 : flip,
        !!hand,
        this.yawRate,
      )
      this.contacts(v, t, world)
    }
    if (!keys && this.velocity.length() < c.stopped_mps) {
      this.velocity.setScalar(0)
      this.yawRate = this.steering = 0
    }
    if (this.velocity.lengthSq() < Number.EPSILON) this.velocity.setScalar(0)
    v.speed = this.velocity.length()
    v.step = Math.hypot(v.p.x - v.prev.x, v.p.z - v.prev.z) * (forward < 0 ? -1 : 1)
    v.distance += v.step
  }

  private contacts(v: Motor, t: MotorTraffic, world: World) {
    const radius = Math.hypot(this.width, this.length) / 2
    for (const fleet of [t.cars, t.parked, t.express.cars]) {
      for (const u of fleet) {
        if (
          u === v ||
          u.roof < v.p.y - this.bodyLift ||
          u.p.y >= v.roof ||
          Math.abs(u.p.x - v.p.x) > radius + u.length ||
          Math.abs(u.p.z - v.p.z) > radius + u.length
        )
          continue
        this.collide(v, u.p.x, u.p.z, u.width, u.length, u.yaw, u.p.y, u.roof, u)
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
