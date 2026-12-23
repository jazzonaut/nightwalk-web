// City rifle, optics and swept projectile contacts.
import { StreetShots } from './street-shots.ts'
import { Health } from './health.ts'
import { rifleAction } from './actions.ts'
import { MathUtils, Ray, Vector3, Vector2 } from 'three'
import { cityCombat as cfg, roadTraffic } from './config.ts'
import { solidDistance } from './solid-distance.ts'
import { zeroRifle } from './ballistics.ts'
import type { Game } from './game.ts'

/** One player round in flight at a time. */
export class CityRifle {
  readonly health = new Health()

  /** Equipment is locked during guidance, death. */
  get canUseTool() {
    return !this.health.dead && !this.tracking
  }

  /** A launched round retains its equipment until impact or expiry. */
  get canSwitchTool() {
    return this.canUseTool && this.state !== 'flight'
  }

  overclock = false
  armed = false
  guidance = true

  /** Normalised slow-motion envelope. Flight durations and transitions use real seconds. */
  focus = 0
  tracking = false
  rideTime = 0
  returnTime = 0
  private offset = new Vector2()

  /** Fraction of maximum steering offset currently applied. */
  get deflection() {
    return this.offset.length() / cfg.thread_turn_rad
  }
  readonly bank = new Vector2()
  readonly previous = new Vector3()
  private right = new Vector3()
  private up = new Vector3()
  private pending = new Vector2()

  /** Use scope magnification outside projectile view. */
  get aiming() {
    return this.scoped && !this.tracking
  }

  /** Strength of the heartbeat and background ducking, in [0, 1]. */
  get tension() {
    if (this.tracking) return 1
    return this.focus
  }
  /** Physical projectile centre, in city metres. */
  get projectile() {
    return this.ray.origin
  }

  /** Signed distance along the original shot to the first targeted surface, in metres. */
  get remaining() {
    return this.distance - this.flight * cfg.speed_mps
  }

  /** Scale the world clock, retaining fine control during the final approach. */
  get scale() {
    if (!this.tracking) return MathUtils.lerp(1, cfg.overclock_scale, this.focus)
    const cruise = Math.max(cfg.thread_terminal_mps, this.distance / cfg.thread_cruise_s)
    const brake = MathUtils.smoothstep(this.remaining, 0, this.distance * cfg.thread_brake_fraction)
    return MathUtils.lerp(cfg.thread_terminal_mps, cruise, brake) / cfg.speed_mps
  }

  /** Latest surface contact in world metres. Hidden once impactTime reaches zero. */
  readonly impact = new Vector3()
  impactTime = 0
  /** Latest dynamic contact in world metres, captured before the round and actor move on. */
  contactEffect?: {
    kind: 'blood' | 'vehicle'
    time: number
    point: Vector3
    direction: Vector3
    floor?: number
  }
  zoom = 1
  private limitPower(power: number) {
    return MathUtils.clamp(power, cfg.zoom_min, cfg.zoom_max)
  }

  power = cfg.zoom_min
  scoped = false
  recoil = 0
  private readonly streetShots = new StreetShots()
  /** First street contact for this shot. */
  streetHit?: 'vehicle' | 'pedestrian'
  state: 'ready' | 'flight' | 'complete' = 'ready'
  distance = 0

  /** Elapsed flight time in seconds including the final partial step. */
  flight = 0

  /** Integrated path of the latest round in metres, including the final partial step. */
  travelled = 0

  /** Seconds left in the current rifle cycle on the real clock. */
  get cycleRemaining() {
    return this.cooldown
  }

  private cooldown = 0
  readonly velocity = new Vector3()
  private ray = new Ray()
  private next = new Vector3()
  key(game: Game, key: string) {
    const command = rifleAction(key)
    if (this.health.dead) {
      if (command === 'restart') game.respawnCity()
      return
    }
    if (game.tool !== 'Rifle') return
    if (command === 'overclock') this.overclock = !this.overclock
    if (command === 'thread' && !this.tracking) this.armed = !this.armed
    if (command === 'steering') {
      this.guidance = !this.guidance
      this.clearSteering()
    }
    if (command === 'returnToRoof' && this.tracking) this.leaveFlight()
  }

  /** Release accumulated mouse deltas on pause or when handing the camera back. */
  clearSteering() {
    this.pending.set(0, 0)
    this.bank.set(0, 0)
  }

  /** Accumulate look deltas in radians until the next physics tick. */
  steer(dx: number, dy: number) {
    if (this.guidance) {
      this.pending.x += dx * cfg.thread_sensitivity
      this.pending.y -= dy * cfg.thread_sensitivity
    }
  }

  private turn(dt: number) {
    this.bank.multiplyScalar(Math.exp(-cfg.time_response * dt))
    // Clamp the offset in camera space. Discard excess travel at the rim
    // so even a tiny movement back towards centre takes effect immediately.
    this.pending.add(this.offset).clampLength(0, cfg.thread_turn_rad).sub(this.offset)
    const angle = this.pending.length()
    if (!angle) {
      this.pending.set(0, 0)
      return
    }

    // Rotate in the same unrolled basis used by the chase camera.
    const v = this.velocity
    const speed = v.length()
    this.right.set(-v.z, 0, v.x).normalize()
    this.up.crossVectors(this.right, v).normalize()
    this.offset.add(this.pending)
    this.bank.add(this.pending).clampLength(0, cfg.thread_turn_rad)
    const lateral = (speed * Math.sin(angle)) / angle
    v.multiplyScalar(Math.cos(angle))
      .addScaledVector(this.right, this.pending.x * lateral)
      .addScaledVector(this.up, this.pending.y * lateral)
    this.pending.set(0, 0)
  }

  private leaveFlight() {
    this.tracking = false
    this.returnTime = cfg.thread_return_s
    this.clearSteering()
  }

  /** Rifle sightline to a visible vehicle, capped by the same cover as a shot. */
  aimedVehicle(game: Game) {
    if (!this.canUseTool || game.street.aboard || game.overheadView || game.tool !== 'Rifle') return
    const eye = game.eye,
      dir = game.dir
    const reach = Math.min(cfg.range_m, roadTraffic.fade_end)
    const distance = this.streetShots.trace(game.street.traffic, eye, dir, reach, 0, 0, eye, true)
    const car = this.streetShots.vehicle
    this.streetShots.clear()
    if (car && distance < solidDistance(game, eye, dir, reach)) return car
  }

  /** Scoped shots cross the optical axis at the target distance in metres. */
  fire(game: Game) {
    if (game.tool !== 'Rifle') return
    if (!this.canUseTool) return
    if (this.state === 'flight' || this.cooldown > 0) return
    this.streetHit = undefined
    const zeroed = this.aiming
    this.tracking = this.armed
    this.offset.set(0, 0)
    this.rideTime = this.returnTime = 0
    this.clearSteering()
    this.ray.origin.copy(game.eye)
    this.previous.copy(this.ray.origin)
    this.velocity.copy(game.dir)
    this.distance = solidDistance(game, this.ray.origin, this.velocity, cfg.range_m)
    {
      const traffic = game.street.traffic
      traffic.foot.startle(this.ray.origin, traffic.cityTime, traffic.rain)

      this.distance = Math.min(
        this.distance,
        this.streetShots.trace(traffic, this.ray.origin, this.velocity, this.distance, 0),
      )
      this.streetShots.clear()
    }
    if (zeroed && this.distance > 0) zeroRifle(this.velocity.multiplyScalar(this.distance))
    else this.velocity.multiplyScalar(cfg.speed_mps)
    this.travelled = 0
    this.flight = 0
    this.state = 'flight'
    this.cooldown = cfg.cycle_s
    this.recoil = cfg.recoil_rad
    game.cues.push('Rifle')
  }

  /** Wheel steps scale the desired magnification geometrically. */
  wheel(step: number) {
    if (!this.canUseTool) return
    this.scoped = true
    this.power = this.limitPower(this.power * cfg.zoom_step ** -step)
  }

  /** Advance the shot and decay recoil on the real clock. */
  tick(game: Game, dt: number, realSeconds = dt) {
    this.focus = MathUtils.damp(this.focus, Number(this.overclock), cfg.time_response, realSeconds)
    this.returnTime = Math.max(0, this.returnTime - realSeconds)
    if (this.tracking) {
      this.rideTime += realSeconds
      this.previous.copy(this.projectile)
      this.turn(realSeconds)
    }
    this.cooldown = Math.max(0, this.cooldown - realSeconds)
    this.recoil *= Math.exp(-realSeconds / cfg.recovery_s)
    this.zoom = MathUtils.damp(
      this.zoom,
      this.aiming || (this.tracking && this.scoped) ? this.power : 1,
      cfg.zoom_rate,
      realSeconds,
    )
    this.impactTime = Math.max(0, this.impactTime - realSeconds)
    if (this.state === 'flight') this.advanceRound(game, dt)
    if (this.tracking && (this.state !== 'flight' || this.remaining < -cfg.thread_pass_m))
      this.leaveFlight()
  }

  private recordContact(game: Game, direction: Vector3) {
    const floor = this.streetShots.floor(game.street.traffic)

    this.contactEffect = {
      kind: this.streetHit === 'vehicle' ? 'vehicle' : 'blood',
      time: game.time,
      point: this.impact.clone(),
      direction: direction.clone(),
      floor,
    }
  }

  private advanceRound(game: Game, dt: number) {
    const step = Math.min(dt, cfg.range_m / cfg.speed_mps - this.flight)
    const origin = this.ray.origin
    this.next.copy(origin).addScaledVector(this.velocity, step)
    this.next.y -= (cfg.gravity_mps2 * step * step) / 2
    this.velocity.y -= cfg.gravity_mps2 * step

    const delta = this.ray.direction.subVectors(this.next, origin)
    const length = delta.length()
    const wall = solidDistance(game, origin, delta.normalize(), length)
    const traffic = game.street.traffic
    const street = this.streetShots.trace(
      traffic,
      origin,
      delta,
      length,
      step / dt,
      dt,
      this.tracking ? origin : game.eye,
    )
    if (street < wall) {
      this.streetHit = this.streetShots.kind
      game.say(this.streetShots.strike(traffic))
    }
    const blocked = !!this.streetHit || wall < length - 1e-6
    const travelled = Math.min(street, wall, length)
    this.travelled += travelled
    this.flight += (step * travelled) / length
    if (blocked) {
      this.impact.copy(origin).addScaledVector(delta, travelled)
      this.impactTime = cfg.impact_s
      if (this.streetHit) this.recordContact(game, delta)
      traffic.foot.startle(this.impact, traffic.cityTime, traffic.rain)
    }
    if (blocked || this.flight >= cfg.range_m / cfg.speed_mps - 1e-9) {
      this.state = 'complete'
      game.cues.push(this.streetHit === 'pedestrian' ? 'Confirm' : 'Deflect')
    }
    this.streetShots.clear()
    origin.copy(blocked ? this.impact : this.next)
  }
}
