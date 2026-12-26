// Position-based pedestrian dynamics. The rig coordinates match the painted stroller in metres.
import { Euler, MathUtils, Matrix4, Quaternion, Vector3 as V } from 'three'
import { physics, roadTraffic, tools } from './config.ts'
import type { Game } from './game.ts'
import { Joint, RagdollContacts } from './ragdoll-contacts.ts'
import { pedestrianSize } from './wardrobe.ts'

const cfg = physics.ragdoll
// Paired indices run left then right. Rest x/y/z, contact radius and fraction of total mass.
// Hip, shoulder, sternum, skull, knee, ankle, elbow and wrist landmarks follow the GLB seams.
const landmarks = [
  [-0.1, 0.9, 0, 0.14, 0.11],
  [0.1, 0.9, 0, 0.14, 0.11],
  [-0.24, 1.43, 0, 0.115, 0.08],
  [0.24, 1.43, 0, 0.115, 0.08],
  [0, 1.17, 0, 0.19, 0.2],
  [0, 1.69, 0, 0.155, 0.08],
  [-0.095, 0.49, 0.015, 0.105, 0.085],
  [0.095, 0.49, 0.015, 0.105, 0.085],
  [-0.095, 0.08, 0.025, 0.095, 0.04],
  [0.095, 0.08, 0.025, 0.095, 0.04],
  [-0.29, 1.13, 0, 0.082, 0.03],
  [0.29, 1.13, 0, 0.082, 0.03],
  [-0.3, 0.84, 0.05, 0.077, 0.015],
  [0.3, 0.84, 0.05, 0.077, 0.015],
]
/** Bind-pose landmarks in model metres, ordered like the physics joints. Never mutate. */
export const bindPose: readonly V[] = landmarks.map(([x, y, z]) => new V(x, y, z))

const contacts = new RagdollContacts()
const xAxis = new V(),
  yAxis = new V(),
  zAxis = new V(),
  basis = new Matrix4()
const change = new V(),
  axis = new V(),
  target = new V(),
  middle = new V(),
  pole = new V()
const weighted = new V(),
  omega = new V(),
  arm = new V()
const angles = new Euler()
const torsoCount = 5
const torsoMass = landmarks.slice(0, torsoCount).reduce((sum, l) => sum + l[4], 0)

function constrain(a: Joint, b: Joint, min: number, max: number) {
  axis.subVectors(b.p, a.p)
  const d = axis.length()
  if (d < 1e-8 || (d >= min && d <= max)) return
  const factor = (d - MathUtils.clamp(d, min, max)) / (d * (a.mass + b.mass))
  a.p.addScaledVector(axis, b.mass * factor)
  b.p.addScaledVector(axis, -a.mass * factor)
}

class Limb {
  private upper: number
  private lower: number
  private root: Joint
  private bend: Joint
  private tip: Joint
  private leg: boolean
  constructor(root: Joint, bend: Joint, tip: Joint, leg: boolean) {
    this.root = root
    this.bend = bend
    this.tip = tip
    this.leg = leg
    this.upper = root.rest.distanceTo(bend.rest)
    this.lower = bend.rest.distanceTo(tip.rest)
  }
  solve(forward: V) {
    const { root, bend, tip, upper, lower } = this
    // Keep at least a hand's breadth between the root and tip when folding.
    constrain(root, tip, root.radius + tip.radius, upper + lower)
    constrain(root, bend, upper, upper)
    constrain(bend, tip, lower, lower)
    // Knees bend forward, elbows backward. Keep the bend on the anatomical side
    // of the root-to-end plane without locking the limb's swing about the socket.
    axis.subVectors(tip.p, root.p).normalize()
    pole.copy(forward).addScaledVector(axis, -forward.dot(axis))
    if (pole.lengthSq() < 1e-6) return
    pole.normalize().multiplyScalar(this.leg ? 1 : -1)
    middle.subVectors(bend.p, root.p)
    const reverse = middle.dot(pole)
    if (reverse < 0) {
      bend.p.addScaledVector(pole, (-reverse * tip.mass) / (bend.mass + tip.mass))
      tip.p.addScaledVector(pole, (reverse * bend.mass) / (bend.mass + tip.mass))
    }
  }
}

/** World-space skeleton. The last solved pose remains available for rendering and a later grab. */
export class Ragdoll {
  readonly centre = new V()
  readonly orientation = new Quaternion()
  readonly scale = new V()
  readonly joints: Joint[]
  readonly velocity = new V()
  readonly forward = new V()
  /** Increments only when a simulation step has written a new joint pose. */
  poseVersion = 0
  floor = 0
  private readonly limbs: Limb[] = []
  private readonly restCentre = new V()
  private readonly torsoOffsets: V[]
  private readonly collarSpan: number
  private readonly reach: number
  private readonly smallRadius: number
  private quiet = 0
  private lastHit = -Infinity

  constructor(position: V, velocity: V, yaw: number, tilt: number, variant: number) {
    const scale = pedestrianSize(variant, this.scale)
    this.joints = landmarks.map(
      (l, i) => new Joint(bindPose[i].clone().multiply(scale), l[3] * scale.x, l[4]),
    )
    const j = this.joints
    const torsoRest = new V()
    for (let i = 0; i < j.length; i++) {
      this.restCentre.addScaledVector(j[i].rest, j[i].mass)
      if (i < torsoCount) torsoRest.addScaledVector(j[i].rest, j[i].mass / torsoMass)
    }
    this.torsoOffsets = j.slice(0, torsoCount).map((node) => node.rest.clone().sub(torsoRest))
    this.collarSpan = j[5].rest.distanceTo(j[2].rest)
    for (let i = 0; i < 2; i++) {
      this.limbs.push(
        new Limb(j[i], j[i + 6], j[i + 8], true),
        new Limb(j[i + 2], j[i + 10], j[i + 12], false),
      )
    }
    this.reach = 2 * j[5].rest.y
    this.smallRadius = j[12].radius
    this.centre.copy(position)
    this.velocity.copy(velocity)
    this.orientation.setFromEuler(angles.set(tilt, yaw, 0, 'YXZ'))
    // An off-centre launch adds pitch and a little yaw while preserving linear momentum.
    omega
      .set(velocity.z, velocity.length() * 0.25, -velocity.x)
      .multiplyScalar(cfg.launch_spin_rad_s / tools.kinesis.throw_mps)
    for (const node of j) {
      arm.subVectors(node.rest, this.restCentre).applyQuaternion(this.orientation)
      node.p.copy(position).add(arm)
      node.v.crossVectors(omega, arm).add(velocity)
    }
    this.frame()
  }

  private frame() {
    const j = this.joints
    xAxis.subVectors(j[3].p, j[2].p).add(change.subVectors(j[1].p, j[0].p)).normalize()
    yAxis.addVectors(j[2].p, j[3].p).sub(j[0].p).sub(j[1].p).normalize()
    zAxis.crossVectors(xAxis, yAxis)
    if (zAxis.lengthSq() > 1e-8) {
      zAxis.normalize()
      yAxis.crossVectors(zAxis, xAxis)
      this.orientation.setFromRotationMatrix(basis.makeBasis(xAxis, yAxis, zAxis))
    }
    this.forward.set(0, 0, 1).applyQuaternion(this.orientation)
  }

  private solve() {
    this.frame()
    const j = this.joints
    for (const limb of this.limbs) limb.solve(this.forward)
    // The head pivots on the collar. Limit flexion by the skull-to-shoulder spans.
    for (let i = 2; i <= 3; i++) {
      const span = this.collarSpan
      constrain(j[i], j[5], span * 0.83, span * 1.17)
    }
    const neck = j[5].rest.y - j[4].rest.y
    constrain(j[4], j[5], neck, neck)
    for (let i = 6; i < j.length; i++) {
      const node = j[i]
      constrain(j[4], node, node.radius + j[4].radius, Infinity)
      if (i % 2) constrain(j[i - 1], node, node.radius + j[i - 1].radius, Infinity)
    }
    // Fit a rigid chest and pelvis to the five projected contact points.
    weighted.setScalar(0)
    for (let i = 0; i < torsoCount; i++) weighted.addScaledVector(j[i].p, j[i].mass / torsoMass)
    for (let i = 0; i < torsoCount; i++)
      j[i].p.copy(this.torsoOffsets[i]).applyQuaternion(this.orientation).add(weighted)
    for (const node of j) contacts.project(node)
  }

  private integrate(game: Game, dt: number) {
    const damping = -Math.expm1(-cfg.joint_damping_per_s * dt)
    let incoming = 0
    for (const j of this.joints) {
      j.v.lerp(this.velocity, damping)
      j.v.y -= physics.movement.gravity * dt
      incoming += j.mass * j.v.lengthSq()
      j.old.copy(j.p)
      j.p.addScaledVector(j.v, dt)
      contacts.prepareFloor(j)
      j.normal.setScalar(0)
      j.hit = undefined
      j.load = j.closing = 0
    }
    for (let pass = 0; pass < cfg.solver_passes; pass++) this.solve()
    this.velocity.setScalar(0)
    this.centre.setScalar(0)
    this.floor = -Infinity
    let energy = 0
    let movingContact = false
    for (const j of this.joints) {
      if (j.hit && (j.hit.velocity.lengthSq() || j.hit.spin.lengthSq())) movingContact = true
      j.v.subVectors(j.p, j.old).divideScalar(dt)
      contacts.respond(game, j, dt)
      this.velocity.addScaledVector(j.v, j.mass)
      this.centre.addScaledVector(j.p, j.mass)
      energy += j.mass * j.v.lengthSq()
      this.floor = Math.max(this.floor, j.floor)
    }
    // Bones straddling a narrow post can be projected apart faster than they
    // arrived. Only moving surfaces can do work. Preserve free-flight momentum
    // by correcting relative velocities first when the bulk speed fits.
    if (!movingContact && energy > incoming) {
      const bulk = this.velocity.lengthSq()
      if (bulk < incoming) {
        const keep = Math.sqrt((incoming - bulk) / (energy - bulk))
        for (const j of this.joints) j.v.lerp(this.velocity, 1 - keep)
      } else {
        const keep = Math.sqrt(incoming / energy)
        for (const j of this.joints) j.v.multiplyScalar(keep)
        this.velocity.multiplyScalar(keep)
      }
      return incoming
    }
    return energy
  }

  /** Advance dt simulation seconds. External pulls change the bulk velocity, not the joint spin. */
  step(game: Game, position: V, velocity: V, dt: number, frameSeconds = dt) {
    if (dt <= 0) return false
    change.subVectors(velocity, this.velocity)
    target.subVectors(position, this.centre)
    this.velocity.copy(velocity)
    let speed = 0
    for (const j of this.joints) {
      j.p.add(target)
      j.v.add(change)
      speed = Math.max(speed, j.v.length())
    }
    contacts.gather(game, position, this.reach + speed * dt, frameSeconds)
    const steps = MathUtils.clamp(
      Math.ceil(((speed + contacts.speed) * dt) / (2 * this.smallRadius)),
      2,
      cfg.max_substeps,
    )
    let energy = 0
    for (let i = 1; i <= steps; i++) {
      // A bumper may have launched the body partway through this traffic tick.
      contacts.sample(1 - ((steps - i) * dt) / (steps * frameSeconds), dt / steps)
      energy = this.integrate(game, dt / steps)
    }
    this.frame()
    this.poseVersion++
    this.lastHit = contacts.emit(game, this.lastHit)
    position.copy(this.centre)
    velocity.copy(this.velocity)
    if (contacts.supported && !contacts.movingSupport && energy < roadTraffic.stopped_mps ** 2)
      this.quiet += dt
    else this.quiet = 0
    if (this.quiet < cfg.sleep_s) return false
    for (const j of this.joints) j.v.setScalar(0)
    this.velocity.setScalar(0)
    this.quiet = 0
    return true
  }
}
