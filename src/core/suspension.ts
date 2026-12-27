// Rigid-body chassis for manually driven cars: four spring-damper wheels over
// terrain and motorway decks, angular momentum, oriented-box collisions and
// body contacts when a car lands on its roof or side.

import { MathUtils, Quaternion, Vector3 as V } from 'three'

import { physics, roadTraffic, worldgen } from './config.ts'
import type { Motor } from './motor.ts'
import { wayHeight } from './skyway-network.ts'
import { motorwayCell, motorwayHeight, type Chord } from './motorways.ts'
import { chunkSize } from './roads.ts'
import { localFloor } from './terrain.ts'

const driving = roadTraffic.driving,
  gravity = physics.movement.gravity
const { clamp } = MathUtils

/** Spring angular frequency in rad/s. */
const omega = 2 * Math.PI * driving.spring_hz

/** Height of the road surface in metres above the terrain. */
const roadLevel = worldgen.roads.road_height

/** Number of solver passes over the body contact manifold. */
const contactPasses = 6

const up = new V(0, 1, 0),
  xAxis = new V(1, 0, 0)

// Scratch space shared by sequential fixed-step solves, never retained by a car.
const delta = new Quaternion(),
  halfStep = new Quaternion(),
  inverse = new Quaternion()
const arm = new V(),
  axis = new V(),
  torque = new V(),
  response = new V(),
  tangent = new V(),
  pointSpeed = new V()
const midpointSpin = new V()
const obstacleX = new V(),
  obstacleZ = new V(),
  separation = new V(),
  contact = new V()
const obstacleAxes = [obstacleX, up, obstacleZ]

/** Dent index for an impact normal (x, z) in the car frame: 0 front, 1 rear, 2 right (-x), 3 left (+x). */
function damageZone(x: number, z: number) {
  return Math.abs(x) > Math.abs(z) ? (x > 0 ? 2 : 3) : z > 0 ? 1 : 0
}

/** Rotate `q` by the world angular velocity `rate` (rad/s) over `dt` seconds. */
function rotate(q: Quaternion, rate: V, dt: number) {
  const speed = rate.length()
  if (speed)
    q.premultiply(
      delta.setFromAxisAngle(axis.copy(rate).divideScalar(speed), speed * dt),
    ).normalize()
}

/**
 * Chassis state of a free-driving car. Orientation and angular momentum live
 * in world space. The independent heading used by the driver and chase
 * camera remains stable through vertical.
 */
export class Suspension {
  /** Strongest damaging contact during the current step, in m/s and world metres. */
  readonly impact = { speed: 0, point: new V(), normal: new V() }

  private recordImpact(v: Motor, speed: number, offset: V, normal: V) {
    if (speed <= driving.damage_start_mps || speed <= this.impact.speed) return
    this.impact.speed = speed
    this.impact.point.copy(v.p).add(offset)
    this.impact.point.y += v.height / 2
    this.impact.normal.copy(normal)
  }

  /** Spring compression per wheel in metres, positive when compressed. */
  wheels = [0, 0, 0, 0]

  orientation = new Quaternion()
  previousOrientation = new Quaternion()

  /** Angular velocity in rad/s, world space. */
  spin = new V()

  /** Horizontal velocity in m/s. */
  velocity = new V()

  /** Vertical speed in m/s. */
  vertical = 0

  /** Number of wheels with spring contact this step. */
  grounded = 4

  /** Whether any wheel or body face touches a surface. */
  touching = true

  /** Mean support height under the wheels in metres. */
  surface = roadLevel

  /** How far in metres a tilted body extends below its upright footprint. */
  bodyLift = 0

  /** Horizontal footprint extents in metres across and along the heading. */
  width = 0
  length = 0

  /** Target superbike pitch in radians for a wheelie or stoppie. */
  protected pitchTarget = 0

  /** Index of a wheel lifted by lowrider hydraulics, or -1. */
  protected liftedWheel = -1

  /** Support height under each wheel in metres from the last `sample`. */
  private support = [0, 0, 0, 0]

  /** Support heights from the previous step, giving the road's vertical speed. */
  private previousSupport = [0, 0, 0, 0]

  /** Angular momentum, world space. */
  private momentum = new V()

  /** Principal moments of inertia per unit mass about the body axes. */
  private inertia = new V()

  /** Body axes in world space: left (+x), up and forward. */
  private across = new V()
  private normal = new V()
  private nose = new V()
  private basis = [this.across, this.normal, this.nose]

  /** Body corners relative to the centre, and their penetration depths. */
  private corners = Array.from({ length: 8 }, () => new V())
  private depths = new Float64Array(8)

  /** The yaw last written to the car, to detect external placement. */
  private heading = 0

  /** Chunk whose motorway chords are cached in `decks`. */
  private deckChunkI = Infinity
  private deckChunkJ = Infinity
  private decks: Chord[] = []

  constructor(v: Motor) {
    this.orientation.setFromAxisAngle(up, v.yaw).multiply(delta.setFromAxisAngle(xAxis, v.pitch))
    this.previousOrientation.copy(this.orientation)
    this.surface = v.p.y
    this.resize(v)
    this.vertical = -Math.sin(v.pitch) * v.speed
  }

  /** Start a tick: follow any external heading change and remember the orientation. */
  begin(v: Motor) {
    this.impact.speed = 0
    // External placement can change the lane heading between ticks.
    if (v.yaw !== this.heading) {
      this.orientation.premultiply(delta.setFromAxisAngle(up, v.yaw - this.heading))
      this.updateAxes(v)
    }
    this.previousOrientation.copy(this.orientation)
  }

  /** Refresh the chassis without resetting motion when a passenger changes builds. */
  resize(v: Motor) {
    // Solid box inertia per unit mass.
    this.inertia
      .set(
        v.length ** 2 + v.height ** 2,
        v.width ** 2 + v.length ** 2,
        v.width ** 2 + v.height ** 2,
      )
      .divideScalar(12)
    this.updateAxes(v)
    this.angularVelocity(this.spin, this.momentum)
    if (this.sample(v)) this.previousSupport = this.support.slice()
    else this.previousSupport.fill(v.p.y)
  }

  /** Body roll in radians. */
  get roll() {
    return Math.atan2(this.across.y, this.normal.y)
  }

  /** Whether the car rests on its roof, a flank or an end panel rather than its wheels. */
  get overturned() {
    return this.normal.y < Math.max(Math.abs(this.across.y), Math.abs(this.nose.y))
  }

  /** On all four wheels and upright. */
  get ready() {
    return this.grounded === 4 && !this.overturned
  }

  /** Lowrider hydraulic hop: jump, push sideways and spin by `side` and `pitch` (-1 to 1). */
  protected pump(side: number, pitch: number) {
    if (!this.ready) return
    this.launch()
    this.vertical = driving.hydraulic_hop_mps
    this.velocity.addScaledVector(this.across, side * driving.hydraulic_side_mps)
    this.momentum.addScaledVector(this.nose, -side * driving.hydraulic_spin_rad_s * this.inertia.z)
    this.momentum.addScaledVector(
      this.across,
      -pitch * driving.hydraulic_spin_rad_s * this.inertia.x,
    )
  }

  /** Apply a world-space blast at a panel in metres. A smaller footprint gains more speed. */
  blast(v: Motor, offset: V, direction: V, exposure: number) {
    const [length, width] = roadTraffic.fleet.coupe
    const scale = Math.sqrt((length * width) / (v.width * v.length))
    const speed = driving.blast_car_mps * exposure * scale
    // The pressure is distributed from the struck panel to the body centre.
    arm.copy(offset).multiplyScalar(0.5)
    this.impulse(arm, direction, speed)
    this.velocity.clampLength(0, driving.nitro_top_speed_mps)
    this.vertical = Math.min(this.vertical, driving.stunt_jump_mps)
    v.speed = this.velocity.length()
    if (this.vertical > 0) {
      this.grounded = 0
      this.touching = false
    }
  }

  /** Jump off all four wheels, higher for a stunt jump. */
  launch(stunt = false) {
    if (!this.ready) return
    this.vertical = stunt ? driving.stunt_jump_mps : physics.jump.force
    this.grounded = 0
    this.touching = false
  }

  /**
   * Put a stopped, overturned car back on its wheels at the current heading.
   * Returns false if the car is upright, airborne or still moving.
   */
  setUpright(v: Motor) {
    if (!this.overturned || !this.touching || v.speed > roadTraffic.stopped_mps) return false
    this.orientation.setFromAxisAngle(up, v.yaw)
    this.previousOrientation.copy(this.orientation)
    this.momentum.setScalar(0)
    this.spin.setScalar(0)
    this.vertical = 0
    this.updateAxes(v)
    v.p.y = this.surface
    v.prev.copy(v.p)
    this.wheels.fill(0)
    this.previousSupport.fill(this.surface)
    this.grounded = 4
    return true
  }

  /** Recompute body axes, the car's pitch and yaw, and the tilted footprint. */
  private updateAxes(v: Motor) {
    const x = this.across.set(1, 0, 0).applyQuaternion(this.orientation)
    const y = this.normal.set(0, 1, 0).applyQuaternion(this.orientation)
    const z = this.nose.set(0, 0, 1).applyQuaternion(this.orientation)
    v.pitch = -Math.asin(clamp(z.y, -1, 1))
    // A car on its roof after a somersault faces the opposite way. Keep
    // that distinction instead of replacing every landing by a half roll.
    if (!this.overturned) v.yaw = Math.atan2(z.x, z.z)
    this.heading = v.yaw

    // Project the box onto the heading frame.
    const sin = Math.sin(v.yaw),
      cos = Math.cos(v.yaw)
    this.width =
      v.width * Math.abs(x.x * cos - x.z * sin) +
      v.height * Math.abs(y.x * cos - y.z * sin) +
      v.length * Math.abs(z.x * cos - z.z * sin)
    this.length =
      v.width * Math.abs(x.x * sin + x.z * cos) +
      v.height * Math.abs(y.x * sin + y.z * cos) +
      v.length * Math.abs(z.x * sin + z.z * cos)
    this.bodyLift =
      (v.width * Math.abs(x.y) + v.height * Math.abs(y.y) + v.length * Math.abs(z.y) - v.height) / 2
  }

  /** Angular velocity from angular momentum `L`: the inverse inertia tensor applied in principal axes. */
  private angularVelocity(out: V, L: V, q = this.orientation) {
    return out
      .copy(L)
      .applyQuaternion(inverse.copy(q).conjugate())
      .divide(this.inertia)
      .applyQuaternion(q)
  }

  /** Apply an impulse per unit mass of `amount` along `n` at body offset `r`. */
  private impulse(r: V, n: V, amount: number) {
    this.momentum.addScaledVector(torque.crossVectors(r, n), amount)
    this.angularVelocity(this.spin, this.momentum)
    this.velocity.x += amount * n.x
    this.velocity.z += amount * n.z
    this.vertical += amount * n.y
  }

  /** Inverse effective mass at a world offset in metres, relative to the inverse chassis mass. */
  contactResponse(offset: V, normal: V) {
    return 1 / this.effectiveMass(offset, normal)
  }

  /** Equal and opposite change in chassis velocity (m/s), including the moment about its centre. */
  recoil(v: Motor, offset: V, transfer: V, massRatio: number) {
    this.impulse(offset, transfer, -massRatio)
    v.speed = this.velocity.length()
  }

  /** Effective unit-mass fraction for an impulse along `n` at offset `r`. */
  private effectiveMass(r: V, n: V) {
    torque.crossVectors(r, n)
    return 1 / (1 + torque.dot(this.angularVelocity(response, torque)))
  }

  /**
   * Collide with an upright box centred at (x, z) of width `w`, length `l`
   * and heading `yaw`, spanning heights `base` to `top`. Uses an exact
   * separating-axis test of all six face normals and the nine cross products
   * of edge directions. `other` is the car hit, if any: its motion adds to the
   * closing speed, it takes damage, and a lane car loses speed along its route.
   */
  collide(
    v: Motor,
    x: number,
    z: number,
    w: number,
    l: number,
    yaw: number,
    base: number,
    top: number,
    other?: Motor,
  ) {
    const sin = Math.sin(yaw),
      cos = Math.cos(yaw),
      height = top - base
    obstacleX.set(cos, 0, -sin)
    obstacleZ.set(sin, 0, cos)
    separation.set(v.p.x - x, v.p.y + (v.height - base - top) / 2, v.p.z - z)

    // Find the axis of least penetration.
    let depth = Infinity
    const test = (n: V) => {
      const offset = separation.dot(n)
      const overlap =
        (v.width * Math.abs(n.dot(this.across)) +
          v.height * Math.abs(n.dot(this.normal)) +
          v.length * Math.abs(n.dot(this.nose)) +
          w * Math.abs(n.dot(obstacleX)) +
          height * Math.abs(n.y) +
          l * Math.abs(n.dot(obstacleZ))) /
          2 -
        Math.abs(offset)
      if (overlap <= 0) return false
      if (overlap < depth) {
        depth = overlap
        contact.copy(n).multiplyScalar(offset < 0 ? -1 : 1)
      }
      return true
    }
    for (const n of obstacleAxes) if (!test(n)) return
    for (const direction of this.basis) {
      if (!test(direction)) return
      for (const edge of obstacleAxes) {
        axis.crossVectors(direction, edge)
        if (axis.lengthSq() > 1e-12 && !test(axis.normalize())) return
      }
    }
    v.p.addScaledVector(contact, depth)

    // Support point of the chassis along the contact normal. For a broad
    // face strike use the overlapping part of the face, biased to bumper height.
    const side = contact.dot(this.across),
      front = contact.dot(this.nose)
    arm.setScalar(0)
    const support = (n: V, size: number) => {
      const cosine = n.dot(contact)
      let offset = (-Math.sign(cosine) * size) / 2
      if (Math.abs(cosine) * size <= depth + 1e-6) {
        const span =
          (w * Math.abs(n.dot(obstacleX)) +
            height * Math.abs(n.y) +
            l * Math.abs(n.dot(obstacleZ))) /
          2
        const centre = -separation.dot(n)
        const target = n === this.normal ? (-size * driving.impact_roll_gain) / 2 : 0
        offset = clamp(clamp(target, centre - span, centre + span), -size / 2, size / 2)
      }
      arm.addScaledVector(n, offset)
    }
    support(this.across, v.width)
    support(this.normal, v.height)
    support(this.nose, v.length)

    // Landing on top of the box.
    if (contact.y > 0.5) {
      this.touching = true
      this.surface = top
      if (this.normal.y > 0.95) {
        this.grounded = 4
        this.wheels.fill(0)
      }
    }

    // Closing speed along the contact normal, including the other car's motion.
    const along = contact.dot(obstacleZ)
    const incoming = other?.free
      ? other.free.velocity.dot(contact) + other.free.vertical * contact.y
      : other && !other.parked
        ? other.speed * along * Math.sign(other.step)
        : 0
    const closing =
      incoming -
      pointSpeed.crossVectors(this.spin, arm).add(this.velocity).dot(contact) -
      this.vertical * contact.y
    if (closing <= 0) return

    const mass = this.effectiveMass(arm, contact)
    let amount = closing * (1 + driving.restitution) * mass
    if (other && !other.parked && !other.free && !other.dwell && !other.journey) {
      // A lane car absorbs only the component along its route, weighted by footprint area.
      const ratio = (v.width * v.length) / (w * l)
      const change = (-amount * ratio * along) / (1 + mass * ratio * along * along)
      const speed = clamp(other.speed + change, 0, Math.max(other.speed, roadTraffic.speed_mps))
      amount += (speed - other.speed) * along * mass
      if (speed < other.speed) other.brake = true
      other.speed = speed
    }
    // A monster truck crushes cars it lands on without taking damage itself.
    const crush = other && v.kind === 'monster' && contact.y > 0.5 && !this.overturned
    this.recordImpact(v, closing, arm, contact)
    if (!crush) v.hit(closing, damageZone(side, front))
    if (other && (!other.parked || crush))
      other.hit(closing, damageZone(-contact.dot(obstacleX), -along))
    this.impulse(arm, contact, amount)
    this.velocity.clampLength(0, driving.top_speed_mps)
  }

  /**
   * Write into the shared `arm` the offset from the body centre to tyre
   * `i` (0/1 rear, 2/3 front; odd on the left, +x). Pairs the spring samples
   * on each bike tyre so banking doesn't cost grip.
   */
  private wheelArm(v: Motor, i: number) {
    const track = v.singleTrack ? 0 : v.width * driving.track_fraction
    return arm
      .copy(this.across)
      .multiplyScalar(((i % 2 ? 1 : -1) * track) / 2)
      .addScaledVector(
        this.nose,
        ((i < 2 ? -1 : 1) * v.length * roadTraffic.wheelbase_fraction) / 2,
      )
      .addScaledVector(this.normal, -v.height / 2)
  }

  /** Highest supporting surface in metres below the body at horizontal offset `offset`. */
  private groundAt(v: Motor, offset: V) {
    const x = v.p.x + offset.x,
      z = v.p.z + offset.z
    return Math.max(
      roadLevel + localFloor(x, z, false, false, v.p.y),
      wayHeight(x, z, v.p.y + v.height / 2),
      motorwayHeight(this.decks, x, z, v.p.y + v.height / 2),
    )
  }

  /**
   * Sample the support height under each wheel. Returns false if a wheel
   * would fall off the world or climb more than the spring travel.
   */
  sample(v: Motor) {
    // The motorway index includes the deck width and a clearance margin.
    const chunkI = Math.floor(v.p.x / chunkSize),
      chunkJ = Math.floor(v.p.z / chunkSize)
    if (chunkI !== this.deckChunkI || chunkJ !== this.deckChunkJ) {
      this.decks = motorwayCell(chunkI, chunkJ)
      this.deckChunkI = chunkI
      this.deckChunkJ = chunkJ
    }
    let sum = 0
    for (let i = 0; i < 4; i++) {
      this.wheelArm(v, i)
      const y = this.groundAt(v, arm)
      if (y < roadLevel || y - v.p.y > driving.travel_m + v.height / 2) return false
      this.support[i] = y
      sum += this.support[i]
    }
    this.surface = sum / 4
    return true
  }

  /**
   * Step the chassis by `dt` seconds: wheel springs, rider balance and load
   * transfer from the accelerations (m/s²), air control from `steer` and
   * `flip` (-1 to 1), then orientation and body contacts. `yaw` is the
   * driver's yaw rate in rad/s.
   */
  integrate(
    v: Motor,
    dt: number,
    sideAcceleration: number,
    forwardAcceleration: number,
    steer: number,
    flip: number,
    stunt: boolean,
    yaw: number,
  ) {
    const halfHeight = v.height / 2
    const airborne = !this.touching
    const landingSpeed = -this.vertical + gravity * dt
    const balance = v.singleTrack && !this.overturned
    const stuntBike = balance && v.kind === 'superbike'

    // Wheel springs.
    this.grounded = 0
    let lift = -gravity
    for (let i = 0; i < 4; i++) {
      this.wheelArm(v, i)
      const compression = this.support[i] - (v.p.y + halfHeight + arm.y)
      const roadSpeed = (this.support[i] - this.previousSupport[i]) / dt
      this.previousSupport[i] = this.support[i]
      if (i === this.liftedWheel && !this.overturned) {
        this.wheels[i] = driving.travel_m
        continue
      }
      this.wheels[i] =
        this.normal.y <= 0
          ? -driving.travel_m
          : clamp(compression, -driving.travel_m, driving.travel_m)
      if (this.normal.y <= 0 || compression < -driving.travel_m) continue
      const speed = this.vertical + this.spin.z * arm.x - this.spin.x * arm.z - roadSpeed
      const force =
        Math.max(
          0,
          gravity + omega * omega * this.wheels[i] - 2 * driving.damping_ratio * omega * speed,
        ) / 4
      if (!force) continue
      lift += force
      torque.crossVectors(arm, up)
      // On a rideable bike the rider controls roll. Keep spring lift and pitch.
      if (balance) torque.addScaledVector(this.nose, -torque.dot(this.nose))
      if (stuntBike) torque.addScaledVector(this.across, -torque.dot(this.across))
      this.momentum.addScaledVector(torque, force * dt)
      this.grounded++
    }
    this.touching = this.grounded > 0

    // Roll and pitch: rider balance, load transfer or air control.
    if (this.touching) {
      if (balance) {
        // Follow a finite bank angle and damp roll as the rider straightens up.
        const speed = MathUtils.smoothstep(
          v.speed,
          driving.steer_falloff_mps,
          driving.top_speed_mps,
        )
        // At full grip and top speed the lower body corner just clears the tyre plane.
        const clearanceSlope = driving.travel_m / (v.width / 2)
        const fullGripSlope = (driving.grip_mps2 * driving.load_transfer) / gravity
        const slope = MathUtils.lerp(Math.min(fullGripSlope, clearanceSlope), clearanceSlope, speed)
        const bank = Math.atan((-sideAcceleration / driving.grip_mps2) * slope)
        const acceleration =
          omega * omega * (bank - this.roll) -
          2 * driving.damping_ratio * omega * this.spin.dot(this.nose)
        this.momentum.addScaledVector(this.nose, acceleration * this.inertia.z * dt)
      } else {
        this.momentum.addScaledVector(
          this.nose,
          sideAcceleration * halfHeight * driving.load_transfer * dt,
        )
      }
      if (stuntBike) {
        const pitch =
          omega * omega * (this.pitchTarget - v.pitch) -
          2 * driving.damping_ratio * omega * this.spin.dot(this.across)
        this.momentum.addScaledVector(this.across, pitch * this.inertia.x * dt)
      } else
        this.momentum.addScaledVector(
          this.across,
          -forwardAcceleration * halfHeight * driving.load_transfer * dt,
        )
      this.momentum.y *= Math.exp(-dt / driving.grip_seconds)
    } else if (airborne) {
      const control = stunt ? driving.stunt_torque_rad_s2 : driving.air_roll_rad_s2
      // Positive steer means left, but positive rotation about the nose lifts the left side.
      this.momentum.addScaledVector(this.nose, -steer * this.inertia.z * control * dt)
      this.momentum.addScaledVector(this.across, flip * this.inertia.x * control * dt)
    }

    this.vertical += lift * dt
    v.p.y += this.vertical * dt

    // Midpoint integration keeps free angular momentum constant even when
    // the principal axes change during a combined pitch and roll.
    this.angularVelocity(this.spin, this.momentum)
    halfStep.copy(this.orientation)
    rotate(halfStep, this.spin, dt / 2)
    this.angularVelocity(midpointSpin, this.momentum, halfStep)
    rotate(this.orientation, midpointSpin, dt)
    this.orientation.premultiply(delta.setFromAxisAngle(up, yaw * dt)).normalize()
    this.angularVelocity(this.spin, this.momentum)
    this.updateAxes(v)

    // Evaluate damage with the approach speed, before friction removes spin.
    const rimSpeed = (this.spin.length() * v.width) / 2
    const hit = this.resolveBody(v)
    if (airborne && this.touching) {
      // A four-wheel landing can dissipate energy through the dampers
      // over their stroke. Hard bottoming and body strikes still count.
      const absorbed = this.ready
        ? v.kind === 'monster'
          ? driving.monster_jump_mps
          : 2 * driving.damping_ratio * omega * driving.travel_m
        : 0
      const speed = Math.max(hit, landingSpeed - absorbed)
      const strike = this.overturned ? Math.hypot(speed, rimSpeed) : speed
      this.recordImpact(v, strike, arm.set(0, -v.height / 2, 0), contact.set(0, 1, 0))
      v.hit(strike, this.overturned ? 2 + Number(this.across.y < 0) : v.pitch > 0 ? 0 : 1)
    }
  }

  /**
   * Push the body out of the ground at its eight corners and apply contact
   * and friction impulses. Returns the fastest impact speed in m/s.
   */
  private resolveBody(v: Motor) {
    let correction = 0,
      impact = 0,
      supports = 0
    for (let i = 0; i < 8; i++) {
      // Lower corners sit at the top of the spring travel.
      const r = this.corners[i]
        .copy(this.across)
        .multiplyScalar(((i % 2 ? 1 : -1) * v.width) / 2)
        .addScaledVector(this.nose, ((i % 4 < 2 ? -1 : 1) * v.length) / 2)
        .addScaledVector(this.normal, i < 4 ? -v.height / 2 + driving.travel_m : v.height / 2)
      const depth = this.groundAt(v, r) - (v.p.y + v.height / 2 + r.y)
      this.depths[i] = depth
      if (depth >= 0) supports++
      correction = Math.max(correction, depth)
    }
    if (!correction) return 0
    this.touching = true
    v.p.y += correction

    // Revisit the contact manifold so impulses on one end of a flat roof
    // don't leave the opposite end falling. Coulomb friction opposes slip.
    for (let pass = 0; pass < contactPasses; pass++) {
      for (let i = 0; i < 8; i++) {
        if (this.depths[i] < 0) continue
        const r = this.corners[i]
        pointSpeed.crossVectors(this.spin, r).add(this.velocity)
        const speed = pointSpeed.y + this.vertical
        if (speed >= 0) continue
        impact = Math.max(impact, -speed)
        const bounce = pass === 0 && -speed > driving.damage_start_mps ? driving.restitution : 0
        const j = -speed * (1 + bounce) * this.effectiveMass(r, up)
        this.impulse(r, up, j)
        tangent.crossVectors(this.spin, r).add(this.velocity).setY(0)
        const slip = tangent.length()
        if (!slip) continue
        tangent.divideScalar(slip)
        this.impulse(
          r,
          tangent,
          -Math.min(driving.body_friction * j, slip * this.effectiveMass(r, tangent)),
        )
      }
    }

    // Resting faces have multiple supports. Remove solver noise only once
    // every contact is slow enough, preserving the actual resting pose.
    if (
      this.overturned &&
      this.velocity.length() < roadTraffic.stopped_mps &&
      Math.abs(this.vertical) + (this.spin.length() * v.length) / 2 < roadTraffic.stopped_mps &&
      supports >= 3
    ) {
      this.vertical = 0
      this.velocity.setScalar(0)
      this.momentum.setScalar(0)
      this.spin.setScalar(0)
    }
    return impact
  }
}
