import { MathUtils, Quaternion, Vector3 as V } from 'three'
import { physics, roadTraffic as c, worldgen } from './config.ts'
import type { Motor } from './motor.ts'
import { motorwayCell, motorwayHeight, type Chord } from './motorways.ts'
import { chunkSize } from './roads.ts'
import { groundHeight } from './terrain.ts'

const d = c.driving,
  gravity = physics.movement.gravity,
  omega = 2 * Math.PI * d.spring_hz
const road = worldgen.roads.road_height
const { clamp } = MathUtils
const up = new V(0, 1, 0),
  right = new V(1, 0, 0)
// Scratch space shared by sequential fixed-step solves, never retained by a car.
const delta = new Quaternion(),
  half = new Quaternion(),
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
function damageZone(x: number, z: number) {
  return Math.abs(x) > Math.abs(z) ? (x > 0 ? 2 : 3) : z > 0 ? 1 : 0
}
function rotate(q: Quaternion, rate: V, dt: number) {
  const speed = rate.length()
  if (speed)
    q.premultiply(
      delta.setFromAxisAngle(axis.copy(rate).divideScalar(speed), speed * dt),
    ).normalize()
}

// Orientation and angular momentum live in world space. The independent
// heading used by the driver and chase camera remains stable through vertical.
export class Suspension {
  wheels = [0, 0, 0, 0]
  private floors = [0, 0, 0, 0]
  private support = [0, 0, 0, 0]
  orientation = new Quaternion()
  previousOrientation = new Quaternion()
  spin = new V()
  private momentum = new V()
  private inertia = new V()
  private across = new V()
  private normal = new V()
  private nose = new V()
  private basis = [this.across, this.normal, this.nose]
  private corners = Array.from({ length: 8 }, () => new V())
  private depths = new Float64Array(8)
  velocity = new V()
  vertical = 0
  grounded = 4
  touching = true
  surface = road
  bodyLift = 0
  width = 0
  length = 0
  private heading = 0
  begin(v: Motor) {
    // External placement can change the lane heading between ticks.
    if (v.yaw !== this.heading) {
      this.orientation.premultiply(delta.setFromAxisAngle(up, v.yaw - this.heading))
      this.axes(v)
    }
    this.previousOrientation.copy(this.orientation)
  }
  constructor(v: Motor) {
    this.orientation.setFromAxisAngle(up, v.yaw).multiply(delta.setFromAxisAngle(right, v.pitch))
    this.previousOrientation.copy(this.orientation)
    this.surface = v.p.y
    this.resize(v)
    this.vertical = -Math.sin(v.pitch) * v.speed
  }
  // Refresh the chassis without resetting motion when a passenger changes builds.
  resize(v: Motor) {
    this.inertia
      .set(
        v.length ** 2 + v.height ** 2,
        v.width ** 2 + v.length ** 2,
        v.width ** 2 + v.height ** 2,
      )
      .divideScalar(12)
    this.axes(v)
    this.angular(this.spin, this.momentum)
    if (this.sample(v)) this.floors = this.support.slice()
    else this.floors.fill(v.p.y)
  }
  get roll() {
    return Math.atan2(this.across.y, this.normal.y)
  }
  get overturned() {
    // The roof, a flank or an end panel can be the supporting face.
    return this.normal.y < Math.max(Math.abs(this.across.y), Math.abs(this.nose.y))
  }
  get ready() {
    return this.grounded === 4 && !this.overturned
  }
  protected pitchTarget = 0
  protected liftedWheel = -1
  protected pump(side: number, pitch: number) {
    if (!this.ready) return
    this.launch()
    this.vertical = d.hydraulic_hop_mps
    this.velocity.addScaledVector(this.across, side * d.hydraulic_side_mps)
    this.momentum.addScaledVector(this.nose, -side * d.hydraulic_spin_rad_s * this.inertia.z)
    this.momentum.addScaledVector(this.across, -pitch * d.hydraulic_spin_rad_s * this.inertia.x)
  }
  launch(stunt = false) {
    if (!this.ready) return
    this.vertical = stunt ? d.stunt_jump_mps : physics.jump.force
    this.grounded = 0
    this.touching = false
  }
  right(v: Motor) {
    if (!this.overturned || !this.touching || v.speed > c.stopped_mps) return false
    this.orientation.setFromAxisAngle(up, v.yaw)
    this.previousOrientation.copy(this.orientation)
    this.momentum.setScalar(0)
    this.spin.setScalar(0)
    this.vertical = 0
    this.axes(v)
    v.p.y = this.surface
    v.prev.copy(v.p)
    this.wheels.fill(0)
    this.floors.fill(this.surface)
    this.grounded = 4
    return true
  }
  private axes(v: Motor) {
    const x = this.across.set(1, 0, 0).applyQuaternion(this.orientation)
    const y = this.normal.set(0, 1, 0).applyQuaternion(this.orientation)
    const z = this.nose.set(0, 0, 1).applyQuaternion(this.orientation)
    v.pitch = -Math.asin(clamp(z.y, -1, 1))
    // A car on its roof after a somersault faces the opposite way. Keep
    // that distinction instead of replacing every landing by a half roll.
    if (!this.overturned) v.yaw = Math.atan2(z.x, z.z)
    this.heading = v.yaw
    const s = Math.sin(v.yaw),
      f = Math.cos(v.yaw)
    this.width =
      v.width * Math.abs(x.x * f - x.z * s) +
      v.height * Math.abs(y.x * f - y.z * s) +
      v.length * Math.abs(z.x * f - z.z * s)
    this.length =
      v.width * Math.abs(x.x * s + x.z * f) +
      v.height * Math.abs(y.x * s + y.z * f) +
      v.length * Math.abs(z.x * s + z.z * f)
    this.bodyLift =
      (v.width * Math.abs(x.y) + v.height * Math.abs(y.y) + v.length * Math.abs(z.y) - v.height) / 2
  }
  // Apply the inverse inertia tensor in principal axes, then return to world space.
  private angular(out: V, L: V, q = this.orientation) {
    return out
      .copy(L)
      .applyQuaternion(inverse.copy(q).conjugate())
      .divide(this.inertia)
      .applyQuaternion(q)
  }
  private impulse(r: V, n: V, amount: number) {
    this.momentum.addScaledVector(torque.crossVectors(r, n), amount)
    this.angular(this.spin, this.momentum)
    this.velocity.x += amount * n.x
    this.velocity.z += amount * n.z
    this.vertical += amount * n.y
  }
  private effectiveMass(r: V, n: V) {
    torque.crossVectors(r, n)
    return 1 / (1 + torque.dot(this.angular(response, torque)))
  }
  // Exact oriented box test against the city's upright boxes. Test all six
  // face normals and the nine cross products of pairs of edge directions.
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
    const a = Math.sin(yaw),
      b = Math.cos(yaw),
      height = top - base
    obstacleX.set(b, 0, -a)
    obstacleZ.set(a, 0, b)
    separation.set(v.p.x - x, v.p.y + (v.height - base - top) / 2, v.p.z - z)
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
        const target = n === this.normal ? (-size * d.impact_roll_gain) / 2 : 0
        offset = clamp(clamp(target, centre - span, centre + span), -size / 2, size / 2)
      }
      arm.addScaledVector(n, offset)
    }
    support(this.across, v.width)
    support(this.normal, v.height)
    support(this.nose, v.length)
    if (contact.y > 0.5) {
      this.touching = true
      this.surface = top
      if (this.normal.y > 0.95) {
        this.grounded = 4
        this.wheels.fill(0)
      }
    }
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
    let amount = closing * (1 + d.restitution) * mass
    if (other && !other.parked && !other.free && !other.dwell && !other.journey) {
      // A lane car absorbs only the component along its route.
      const ratio = (v.width * v.length) / (w * l)
      const change = (-amount * ratio * along) / (1 + mass * ratio * along * along)
      const speed = clamp(other.speed + change, 0, Math.max(other.speed, c.speed_mps))
      amount += (speed - other.speed) * along * mass
      if (speed < other.speed) other.brake = true
      other.speed = speed
    }
    const crush = other && v.kind === 'monster' && contact.y > 0.5 && !this.overturned
    if (!crush) v.hit(closing, damageZone(side, front))
    if (other && (!other.parked || crush))
      other.hit(closing, damageZone(-contact.dot(obstacleX), -along))
    this.impulse(arm, contact, amount)
    this.velocity.clampLength(0, d.top_speed_mps)
  }
  private patch(v: Motor, i: number) {
    // Pair the spring samples on each bike tyre so banking doesn't cost grip.
    const track = v.singleTrack ? 0 : v.width * d.track_fraction
    return arm
      .copy(this.across)
      .multiplyScalar(((i % 2 ? 1 : -1) * track) / 2)
      .addScaledVector(this.nose, ((i < 2 ? -1 : 1) * v.length * c.wheelbase_fraction) / 2)
      .addScaledVector(this.normal, -v.height / 2)
  }
  private deckI = Infinity
  private deckJ = Infinity
  private decks: Chord[] = []
  private floor(v: Motor, offset: V) {
    const x = v.p.x + offset.x,
      z = v.p.z + offset.z
    return Math.max(
      road + groundHeight(x, z),
      motorwayHeight(this.decks, x, z, v.p.y + v.height / 2),
    )
  }
  sample(v: Motor) {
    // The motorway index includes the deck width and a clearance margin.
    const i = Math.floor(v.p.x / chunkSize),
      j = Math.floor(v.p.z / chunkSize)
    if (i !== this.deckI || j !== this.deckJ) {
      this.decks = motorwayCell(i, j)
      this.deckI = i
      this.deckJ = j
    }
    let sum = 0
    for (let i = 0; i < 4; i++) {
      this.patch(v, i)
      const y = this.floor(v, arm)
      if (y < road || y - v.p.y > d.travel_m + v.height / 2) return false
      this.support[i] = y
      sum += this.support[i]
    }
    this.surface = sum / 4
    return true
  }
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
    const h = v.height / 2
    const airborne = !this.touching
    const landingSpeed = -this.vertical + gravity * dt
    const balance = v.singleTrack && !this.overturned
    const stuntBike = balance && v.kind === 'superbike'
    this.grounded = 0
    let lift = -gravity
    for (let i = 0; i < 4; i++) {
      this.patch(v, i)
      const compression = this.support[i] - (v.p.y + h + arm.y)
      const roadSpeed = (this.support[i] - this.floors[i]) / dt
      this.floors[i] = this.support[i]
      if (i === this.liftedWheel && !this.overturned) {
        this.wheels[i] = d.travel_m
        continue
      }
      this.wheels[i] =
        this.normal.y <= 0 ? -d.travel_m : clamp(compression, -d.travel_m, d.travel_m)
      if (this.normal.y <= 0 || compression < -d.travel_m) continue
      const speed = this.vertical + this.spin.z * arm.x - this.spin.x * arm.z - roadSpeed
      const force =
        Math.max(
          0,
          gravity + omega * omega * this.wheels[i] - 2 * d.damping_ratio * omega * speed,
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
    if (this.touching) {
      if (balance) {
        // Follow a finite bank angle and damp roll as the rider straightens up.
        const speed = MathUtils.smoothstep(v.speed, d.steer_falloff_mps, d.top_speed_mps)
        // At full grip and top speed the lower body corner just clears the tyre plane.
        const clearanceSlope = d.travel_m / (v.width / 2)
        const fullGripSlope = (d.grip_mps2 * d.load_transfer) / gravity
        const slope = MathUtils.lerp(Math.min(fullGripSlope, clearanceSlope), clearanceSlope, speed)
        const bank = Math.atan((-sideAcceleration / d.grip_mps2) * slope)
        const acceleration =
          omega * omega * (bank - this.roll) -
          2 * d.damping_ratio * omega * this.spin.dot(this.nose)
        this.momentum.addScaledVector(this.nose, acceleration * this.inertia.z * dt)
      } else {
        this.momentum.addScaledVector(this.nose, sideAcceleration * h * d.load_transfer * dt)
      }
      if (stuntBike) {
        const pitch =
          omega * omega * (this.pitchTarget - v.pitch) -
          2 * d.damping_ratio * omega * this.spin.dot(this.across)
        this.momentum.addScaledVector(this.across, pitch * this.inertia.x * dt)
      } else
        this.momentum.addScaledVector(this.across, -forwardAcceleration * h * d.load_transfer * dt)
      this.momentum.y *= Math.exp(-dt / d.grip_seconds)
    } else if (airborne) {
      const control = stunt ? d.stunt_torque_rad_s2 : d.air_roll_rad_s2
      // Positive steer means left, but positive rotation about the nose lifts the left side.
      this.momentum.addScaledVector(this.nose, -steer * this.inertia.z * control * dt)
      this.momentum.addScaledVector(this.across, flip * this.inertia.x * control * dt)
    }
    this.vertical += lift * dt
    v.p.y += this.vertical * dt
    // Midpoint integration keeps free angular momentum constant even when
    // the principal axes change during a combined pitch and roll.
    this.angular(this.spin, this.momentum)
    half.copy(this.orientation)
    rotate(half, this.spin, dt / 2)
    this.angular(midpointSpin, this.momentum, half)
    rotate(this.orientation, midpointSpin, dt)
    this.orientation.premultiply(delta.setFromAxisAngle(up, yaw * dt)).normalize()
    this.angular(this.spin, this.momentum)
    this.axes(v)
    // Evaluate damage with the approach speed, before friction removes spin.
    const rimSpeed = (this.spin.length() * v.width) / 2
    const hit = this.resolveBody(v)
    if (airborne && this.touching) {
      // A four-wheel landing can dissipate energy through the dampers
      // over their stroke. Hard bottoming and body strikes still count.
      const absorbed = this.ready
        ? v.kind === 'monster'
          ? d.monster_jump_mps
          : 2 * d.damping_ratio * omega * d.travel_m
        : 0
      const speed = Math.max(hit, landingSpeed - absorbed)
      v.hit(
        this.overturned ? Math.hypot(speed, rimSpeed) : speed,
        this.overturned ? 2 + Number(this.across.y < 0) : v.pitch > 0 ? 0 : 1,
      )
    }
  }
  private resolveBody(v: Motor) {
    let correction = 0,
      impact = 0,
      supports = 0
    for (let i = 0; i < 8; i++) {
      const r = this.corners[i]
        .copy(this.across)
        .multiplyScalar(((i % 2 ? 1 : -1) * v.width) / 2)
        .addScaledVector(this.nose, ((i % 4 < 2 ? -1 : 1) * v.length) / 2)
        .addScaledVector(this.normal, i < 4 ? -v.height / 2 + d.travel_m : v.height / 2)
      const depth = this.floor(v, r) - (v.p.y + v.height / 2 + r.y)
      this.depths[i] = depth
      if (depth >= 0) supports++
      correction = Math.max(correction, depth)
    }
    if (!correction) return 0
    this.touching = true
    v.p.y += correction
    // Revisit the contact manifold so impulses on one end of a flat roof
    // don't leave the opposite end falling. Coulomb friction opposes slip.
    for (let pass = 0; pass < 6; pass++) {
      for (let i = 0; i < 8; i++) {
        if (this.depths[i] < 0) continue
        const r = this.corners[i]
        pointSpeed.crossVectors(this.spin, r).add(this.velocity)
        const speed = pointSpeed.y + this.vertical
        if (speed >= 0) continue
        impact = Math.max(impact, -speed)
        const bounce = pass === 0 && -speed > d.damage_start_mps ? d.restitution : 0
        const j = -speed * (1 + bounce) * this.effectiveMass(r, up)
        this.impulse(r, up, j)
        tangent.crossVectors(this.spin, r).add(this.velocity).setY(0)
        const slip = tangent.length()
        if (!slip) continue
        tangent.divideScalar(slip)
        this.impulse(
          r,
          tangent,
          -Math.min(d.body_friction * j, slip * this.effectiveMass(r, tangent)),
        )
      }
    }
    // Resting faces have multiple supports. Remove solver noise only once
    // every contact is slow enough, preserving the actual resting pose.
    if (
      this.overturned &&
      this.velocity.length() < c.stopped_mps &&
      Math.abs(this.vertical) + (this.spin.length() * v.length) / 2 < c.stopped_mps &&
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
