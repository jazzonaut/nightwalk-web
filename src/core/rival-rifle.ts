// Shared opposing rifle, ballistic feedback and rooftop cover for live and training sessions.
import { Box3, Vector3 } from 'three'
import { blacklist as rifle, duel as cfg } from './config.ts'
import { StreetShots } from './street-shots.ts'
import { sweptContact, zeroRifle } from './ballistics.ts'
import type { Game } from './game.ts'
import type { RifleEvents } from './world-events.ts'
import { solidDistance } from './mission-cover.ts'

/** Three openings and two vent stacks across a roof in world metres. */
export function barricade(foot: Vector3, sign: number) {
  const z = foot.z + sign * cfg.wall_offset_m
  function panel(x: number, half: number, height: number, base = 0) {
    return new Box3(
      new Vector3(x - half, foot.y + base, z - cfg.wall_depth_m / 2),
      new Vector3(x + half, foot.y + height, z + cfg.wall_depth_m / 2),
    )
  }
  return [
    panel(foot.x, cfg.lane_m + cfg.vent_width_m / 2, cfg.wall_height_m),
    ...[-1, 1].map((side) =>
      panel(
        foot.x + (side * cfg.lane_m) / 2,
        cfg.vent_width_m / 2,
        cfg.vent_height_m,
        cfg.wall_height_m,
      ),
    ),
  ]
}

/** A rival's projectile and timed effects. Coordinates are metres and time is simulated seconds. */
export class RivalRifle {
  // Aim one head below the observed eye to allow for a moving silhouette.
  protected readonly aimDrop = rifle.height_m * 0.17
  readonly muzzle = new Vector3()
  readonly incoming = new Vector3()
  readonly strike = new Vector3()
  readonly traceStart = new Vector3()
  readonly traceEnd = new Vector3()
  defeated = false
  protected time = 0
  private readonly segment = new Vector3()
  private readonly speed = new Vector3()
  private readonly rifle: RifleEvents
  private trafficCover?: StreetShots

  /** A police round stops at the first vehicle body, even after the shot is committed. */
  protected vehicleDistance(
    game: Game,
    origin: Vector3,
    unit: Vector3,
    length: number,
    fraction = 0,
  ) {
    if (this.rifle.source !== 'police') return Infinity
    const trace = (this.trafficCover ??= new StreetShots())
    return trace.cover(game.street.traffic, origin, unit, length, fraction)
  }
  private planeSquared = 0
  flash = 0
  trace = 0
  strikeTime = 0
  shotTime = 0
  /** Last verified player contacts in simulation seconds. */
  hitAt = -Infinity
  missedAt = -Infinity
  private hearing = Infinity
  private passed = false

  /** True only until the rival's round hits something or passes the player's roof line. */
  get incomingThreat() {
    return this.shotTime > 0 && !this.passed
  }

  constructor(events: RifleEvents) {
    this.rifle = events
  }

  /** Sink behind the wall between peeks. The eye and hit volume share the same stance. */
  protected placeAt(target: Vector3, post: readonly number[], x: number, stance: number) {
    target.fromArray(post)
    target.x += x
    target.y -= (1 - stance) * (rifle.height_m - cfg.wall_height_m * 0.85)
    this.muzzle.copy(target)
    this.muzzle.y += rifle.height_m * 0.86
  }

  /** Advance muzzle, impact and delayed gunshot cues by dt seconds. */
  protected advanceEffects(game: Game, dt: number) {
    this.time += dt
    this.flash = Math.max(0, this.flash - dt)
    this.trace = Math.max(0, this.trace - dt)
    this.strikeTime = Math.max(0, this.strikeTime - dt)
    if (this.time >= this.hearing) {
      this.hearing = Infinity
      game.cues.push('DistantRifle')
    }
  }

  /** Fire at a frozen world point in metres, compensating for drop once. */
  protected fireAt(game: Game, point: Vector3) {
    this.rifle.launch(game.time, this.muzzle)
    this.flash = cfg.flash_s
    this.incoming.copy(this.muzzle)
    this.speed.subVectors(point, this.muzzle)
    this.planeSquared = this.speed.lengthSq()
    this.passed = false
    this.hearing = this.time + this.speed.length() / cfg.sound_mps
    zeroRifle(this.speed)
    this.shotTime = rifle.range_m / rifle.speed_mps
    this.traceStart.copy(this.muzzle)
    this.traceEnd.copy(this.muzzle)
  }

  /** A fired round is independent of the rifle. Moving or ducking after commitment can save you. */
  protected advanceIncoming(
    game: Game,
    dt: number,
    height: number,
    cover: readonly Box3[],
    before: Vector3,
  ) {
    const origin = this.incoming
    const step = Math.min(dt, this.shotTime)
    const delta = this.segment.copy(this.speed).multiplyScalar(step)
    delta.y -= (rifle.gravity_mps2 * step * step) / 2
    this.speed.y -= rifle.gravity_mps2 * step
    const fraction = sweptContact(origin, delta, before, game.position, step / dt, height)
    const length = delta.length()
    delta.normalize()
    const wall = Math.min(
      solidDistance(game, origin, delta, length, cover),
      this.vehicleDistance(game, origin, delta, length, step / dt),
    )
    const hit = fraction <= 1 && fraction * length < wall
    const distance = hit ? fraction * length : wall
    if (
      !hit &&
      this.rifle.pass(game.time, origin, delta, distance, 'player', game.position, height)
    ) {
      this.missedAt = game.time
      game.cues.push('Whiz')
    }
    origin.addScaledVector(delta, distance)
    this.traceEnd.copy(origin)
    this.trace = cfg.flash_s
    this.shotTime -= step
    if (hit || wall < length - 1e-6) {
      this.shotTime = 0
      this.strike.copy(origin)
      this.strikeTime = rifle.impact_s
      if (hit && game.range && !game.range.health.dead && this.rifle.source !== 'player') {
        this.hitAt = game.time
        game.range.health.hit(game, this.rifle.source)
        this.defeated = game.range.health.dead
      }
      this.rifle.impact(game.time, origin, hit ? 'player' : undefined)
      if (!hit) game.cues.push('Deflect')
    } else if (!this.passed && origin.distanceToSquared(this.traceStart) >= this.planeSquared) {
      this.passed = true
    }
  }
}
