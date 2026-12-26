// Parkour captures upright exterior faces and drives the regular swept player collision.
import { MathUtils, Vector3 } from 'three'
import { core, physics } from './config.ts'
import type { Game } from './game.ts'
import { booth, boothFront, BOOTH_SETBACK_M } from './refuges.ts'

const cfg = physics.wall_run
const readyMessage = 'Parkour on · Sprint or jump alongside a wall'
const bank = MathUtils.degToRad(cfg.bank_deg)
const cone = Math.cos(MathUtils.degToRad(cfg.climb_cone_deg))
const lookUp = MathUtils.degToRad(cfg.look_up_deg)
const face = new Vector3()
const closest = new Vector3()
const forward = new Vector3()
const up = new Vector3(0, 1, 0)

/** Wall velocity in metres per second. The contact normal always points into open air. */
export class WallRun {
  enabled = false
  active = false
  climbing = false
  readonly normal = new Vector3()
  readonly along = new Vector3()
  readonly origin = new Vector3()
  readonly foot = new Vector3()
  side = 0
  strength = 0
  pulse = 0
  kick = false
  serial = 0
  roll = 0
  previousRoll = 0
  private elapsed = 0
  private storefront = false
  private extentMin = 0
  private extentMax = 0
  private span = 0
  private bankTarget = 0
  private bankFrom = 0
  private bankTime = 0
  private gap = 0
  private top = 0
  private coast = 0
  private grace = 0
  private buffered = 0
  private blocked = false
  private steer = false
  private startPitch = 0
  private targetYaw = 0

  /** Estimated seconds to the current facade edge, roof or attachment timeout. */
  get remaining() {
    if (!this.active) return 0
    const direction = this.along.x || this.along.z
    const position = this.along.x ? this.foot.x : this.foot.z
    const distance = direction > 0 ? this.extentMax - position : position - this.extentMin
    const edge = this.climbing ? (this.top - this.foot.y) / cfg.climb_mps : distance / cfg.speed_mps
    return Math.max(0, Math.min(edge, cfg.duration_s - this.elapsed))
  }

  /** Grip and warning intensity on this wall section, both in [0, 1]. */
  get grip() {
    return this.span > 0 ? Math.min(1, this.remaining / this.span) : 0
  }

  get warning() {
    return this.active ? 1 - MathUtils.smoothstep(this.remaining, 0, cfg.pulse_s) : 0
  }

  /** True while wall motion takes the place of jetpack thrust. */
  get driving() {
    return this.enabled && (this.active || this.coast > 0)
  }

  toggle(game: Game) {
    this.enabled = !this.enabled
    if (!this.enabled) {
      this.stop()
      this.blocked = false
      this.clearInput()
    } else if (game.walkingOnly) return game.say('Parkour on · Leave walking mode to run on walls')
    game.say(this.enabled ? readyMessage : 'Parkour off')
  }

  /** Cancel any attachment and all residual camera motion on a change of travel mode. */
  reset() {
    this.active = this.blocked = this.steer = this.climbing = this.kick = false
    this.bankFrom = this.bankTime = 0
    this.grace = this.buffered = 0
    this.coast = this.strength = this.pulse = this.roll = this.previousRoll = this.bankTarget = 0
  }

  /** Manual mouse look always has priority over the automatic turn. */
  look() {
    this.steer = false
  }

  /** Clear jump intent on pause without detaching the runner. */
  clearInput() {
    this.buffered = this.grace = 0
  }

  private stop() {
    if (!this.active) return
    this.active = false
    this.blocked = true
    this.targetYaw = Math.atan2(-this.along.x, -this.along.z)
    this.coast = cfg.coast_s
    this.steer = this.steer && this.climbing
  }

  // A candidate must cover the feet horizontally and overlap the standing body vertically.
  // Never retain generated block references across a chunk boundary.
  private findFace(game: Game) {
    const p = game.position
    let best = cfg.reach_m
    let found = false
    let nearPrevious = false
    for (const block of game.world.near) {
      const { min, max } = block.box
      if (
        p.y >= max.y ||
        p.y + physics.body.height <= min.y ||
        p.x < min.x - best ||
        p.x > max.x + best ||
        p.z < min.z - best ||
        p.z > max.z + best ||
        (game.room?.passable && game.room.block === block && p.y < game.room.height)
      )
        continue
      let gap: number
      if (p.z >= min.z && p.z <= max.z && (p.x <= min.x || p.x >= max.x)) {
        const sign = p.x <= min.x ? -1 : 1
        face.set(sign, 0, 0)
        gap = sign < 0 ? min.x - p.x : p.x - max.x
      } else if (p.x >= min.x && p.x <= max.x && (p.z <= min.z || p.z >= max.z)) {
        const sign = p.z <= min.z ? -1 : 1
        face.set(0, 0, sign)
        gap = sign < 0 ? min.z - p.z : p.z - max.z
      } else continue
      if (this.active && !this.normal.equals(face)) continue
      if (this.blocked && face.equals(this.normal)) {
        nearPrevious = true
        continue
      }
      if (!this.active && forward.dot(face) > 0.25) continue
      best = gap
      this.gap = gap
      this.top = max.y
      this.storefront = face.z > 0 && min.y === 0 && boothFront(max.x - min.x, block.seed)
      this.extentMin = face.x ? min.z : min.x
      this.extentMax = face.x ? max.z : max.x
      closest.copy(face)
      found = true
    }
    if (found) this.normal.copy(closest)
    this.blocked = !found && nearPrevious
    return found
  }

  private begin(game: Game) {
    if (game.message === readyMessage) game.messageUntil = 0
    this.active = true
    this.coast = this.grace = 0
    this.elapsed = 0
    this.climbing = forward.dot(this.normal) <= -cone
    this.along.crossVectors(this.normal, up)
    if (this.along.dot(forward) < 0) this.along.negate()
    this.side = this.climbing
      ? 0
      : Math.sign(this.along.z * this.normal.x - this.along.x * this.normal.z)
    if (this.climbing) this.along.copy(this.normal).negate()
    this.targetYaw = Math.atan2(-this.along.x, -this.along.z)
    this.startPitch = game.pitch
    this.steer = true
    this.origin.copy(game.position).addScaledVector(this.normal, -this.gap)
    this.foot.copy(this.origin)
    this.span = this.remaining
    this.burst(false)
  }

  private burst(jump: boolean) {
    this.kick = jump
    this.serial++
    this.pulse = 1
  }

  private launch(game: Game) {
    const v = game.velocity
    this.stop()
    this.clearInput()
    this.coast = cfg.coast_s
    v.copy(this.normal).multiplyScalar(cfg.kick_mps)
    if (!this.climbing) v.addScaledVector(this.along, cfg.speed_mps)
    v.y = cfg.jump_mps
    this.targetYaw = Math.atan2(-v.x, -v.z)
    this.steer = true
    this.burst(true)
  }

  // Tuck in between the facade and street fixtures. Look ahead by one steering time
  // so the regular swept collision can still stop us if the gap is too narrow.
  private clearance(game: Game) {
    const across = this.normal.x ? 'x' : 'z'
    const axis = across === 'x' ? 'z' : 'x'
    const sign = this.normal[across]
    const p = game.position
    const radius = physics.body.radius
    const lead = this.along[axis] * cfg.speed_mps * cfg.ease_s
    const low = p[axis] + Math.min(0, lead) - radius
    const high = p[axis] + Math.max(0, lead) + radius
    let offset = cfg.offset_m
    // Clear the booth and its sign on low street runs. Keep the usual distance above it.
    if (this.storefront && p.y < booth.height + radius) {
      const centre = (this.extentMax + this.extentMin) / 2
      if (low <= centre + booth.halfWidth && high >= centre - booth.halfWidth)
        offset = Math.max(
          offset,
          Math.min(cfg.reach_m, BOOTH_SETBACK_M + booth.halfDepth + 2 * radius),
        )
    }
    for (const {
      box: { min, max },
    } of game.world.obstacles) {
      if (max[axis] < low || min[axis] > high || p.y >= max.y || p.y + physics.body.height <= min.y)
        continue
      const edge = sign > 0 ? min[across] : max[across]
      const space = this.gap + (edge - p[across]) * sign
      if (space > radius * 2) offset = Math.min(offset, space - radius)
    }
    return offset
  }

  /** Override normal locomotion while running or kicking off. Always sweep the resulting velocity. */
  move(game: Game, dt: number, advance: boolean, sprint: boolean) {
    if (!this.enabled || game.flight || game.walkingOnly || game.detaching || game.room?.inside)
      return false
    if (game.ground && !this.active) {
      this.blocked = false
      this.clearInput()
    }
    // A ground jump starts a run. Only a separate airborne press can launch it.
    if (!game.ground && game.jumpPressed) {
      if (this.active || this.grace > 0) {
        this.launch(game)
        return true
      }
      if (advance) this.buffered = cfg.jump_window_s
    }
    if (!advance) this.buffered = 0
    forward.set(-Math.sin(game.yaw), 0, -Math.cos(game.yaw))

    if (this.active) {
      if (!advance || this.elapsed >= cfg.duration_s - 1e-10 || !this.findFace(game)) {
        // Carry the runner over the lip on reaching the roof.
        if (this.climbing && advance && game.position.y >= this.top) {
          game.velocity.copy(this.along).multiplyScalar(physics.movement.run_speed)
          game.velocity.y = cfg.rise_mps
        } else this.grace = cfg.jump_window_s
        this.stop()
      }
    } else if (
      advance &&
      (!game.ground || sprint || game.jumpPressed) &&
      // Give a kick room to leave the wall, even in a very narrow alley.
      (!this.kick || this.coast <= cfg.coast_s - cfg.jump_window_s) &&
      this.findFace(game)
    ) {
      this.begin(game)
      if (this.buffered > 0) {
        this.launch(game)
        return true
      }
    }
    if (!this.active) {
      // Preserve the outward impulse long enough to cross an alley. Gravity still acts.
      if (this.coast <= 0 || game.ground) return false
      game.velocity.y -= physics.movement.gravity * dt
      return true
    }
    this.foot.copy(game.position).addScaledVector(this.normal, -this.gap)
    const v = game.velocity
    v.copy(this.along).multiplyScalar(this.climbing ? 0 : cfg.speed_mps)
    // Close 95% of the remaining gap per easing interval, bounded by wall speed.
    // The correction goes through collision but must never become launch momentum.
    if (dt > 0) {
      const response = -Math.expm1((-3 * dt) / cfg.ease_s)
      const limit = cfg.speed_mps
      const correction = ((this.clearance(game) - this.gap) * response) / dt
      v.addScaledVector(this.normal, MathUtils.clamp(correction, -limit, limit))
    }
    v.y = this.climbing
      ? cfg.climb_mps
      : // Midpoint velocity integrates the same parabolic arc at every Overclock scale.
        cfg.rise_mps - physics.movement.gravity * cfg.gravity_fraction * (this.elapsed + dt / 2)
    this.elapsed += dt
    return true
  }

  /** Resolve the swept foot contact before sampling momentum for blink or rewind. */
  afterSweep(game: Game) {
    if (!this.active || game.flight || game.room?.inside) return
    const v = game.velocity
    v.addScaledVector(this.normal, -v.dot(this.normal))
    this.foot.y = game.position.y
    if (this.normal.x) this.foot.z = game.position.z
    else this.foot.x = game.position.x
    if (this.climbing ? v.y === 0 : v.dot(this.along) === 0) this.stop()
  }

  /** Step the camera response in simulation seconds, after resolving player collisions. */
  update(game: Game, dt: number) {
    if (
      !this.active &&
      !this.strength &&
      !this.roll &&
      !this.previousRoll &&
      !this.pulse &&
      !this.coast &&
      !this.blocked &&
      !this.buffered
    )
      return
    if (
      game.flight ||
      game.riddenCable ||
      game.overheadView ||
      game.resting ||
      game.street.aboard ||
      game.vertical.riding ||
      game.walkingOnly ||
      game.kinesis.rewinding ||
      game.range?.tracking ||
      game.range?.health.dead ||
      game.room?.inside
    ) {
      this.reset()
      return
    }
    if (game.ground) {
      this.stop()
      this.clearInput()
      this.blocked = false
      this.coast = 0
    }
    this.buffered = Math.max(0, this.buffered - dt)
    this.grace = Math.max(0, this.grace - dt)
    this.coast = Math.max(0, this.coast - dt)
    this.pulse = Math.max(0, this.pulse - dt / cfg.pulse_s)
    const blend = -Math.expm1(-dt / cfg.ease_s)
    this.strength = MathUtils.lerp(this.strength, Number(this.active), blend)
    if (!this.active && this.strength < 0.001) this.strength = 0
    this.previousRoll = this.roll
    this.turnCamera(game, dt)
  }

  private turnCamera(game: Game, dt: number) {
    const motion = core.graphics.speed_effects && !game.range?.aiming
    if (!motion) {
      this.steer = false
      this.roll = this.previousRoll = this.bankTarget = this.bankFrom = this.bankTime = 0
      return
    }
    const duration = Math.min(cfg.coast_s, 3 * cfg.ease_s)
    const target = this.active ? this.side * bank : 0
    if (target !== this.bankTarget) {
      this.bankFrom = this.roll
      this.bankTarget = target
      this.bankTime = 0
    }
    // Interpolate signed angles, so an opposite-wall catch always goes through
    // upright. Zero endpoint velocity and acceleration keep the horizon steady.
    this.bankTime = Math.min(duration, this.bankTime + dt)
    const t = this.bankTime / duration
    this.roll = MathUtils.lerp(this.bankFrom, target, MathUtils.smootherstep(t, 0, 1))
    if (this.kick && !this.active && this.roll) this.roll *= Math.cos(Math.PI * t)
    if (!this.steer || (!this.active && !this.coast)) return

    // Smoothstep the remaining arc. A vertical kick can turn a full half-circle.
    const age = this.active ? this.elapsed : cfg.coast_s - this.coast
    const before = MathUtils.smoothstep(age - dt, 0, duration)
    const after = MathUtils.smoothstep(age, 0, duration)
    const fraction = before < 1 ? (after - before) / (1 - before) : 1
    const turn = this.targetYaw - game.yaw
    game.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * fraction
    if (this.climbing)
      game.pitch = MathUtils.lerp(game.pitch, this.active ? lookUp : this.startPitch, fraction)
  }
}
