// Terrace return fire. A radio lead can turn a guard but never supplies an aim point.
import { Vector3 } from 'three'
import { blueHour, duel, physics } from './config.ts'
import { sweptContact } from './ballistics.ts'
import type { Deployment } from './deployment.ts'
import type { Game } from './game.ts'
import { solidDistance, terraceCover } from './mission-cover.ts'
import { RivalRifle } from './rival-rifle.ts'
import type { SecurityObserver } from './security-observer.ts'
import { RifleEvents, type WorldEvents } from './world-events.ts'

const cfg = blueHour.security

/** One guard weapon. Aim requires continuous personal sight, then freezes before release. */
export class GuardRifle extends RivalRifle {
  readonly observer: SecurityObserver
  readonly name: string
  private readonly patrol?: { readonly watching: boolean }
  private readonly aimSeconds: number
  private readonly before = new Vector3()
  private readonly target = new Vector3()
  private readonly delta = new Vector3()

  /** Elevation in radians of the current firing solution. */
  pitch = 0
  /** True for one tick after a clear sighting fails the muzzle or friendly-fire check. */
  obstructed = false
  private aimed = 0
  private ready = 0

  constructor(
    game: Game,
    events: WorldEvents,
    observer: SecurityObserver,
    police?: { readonly watching: boolean },
  ) {
    const role = police
      ? 'police'
      : observer.person.index === 1
        ? 'escort'
        : observer.person.index === 2
          ? 'patrol'
          : 'sentry'
    super(new RifleEvents(events, role, police ? observer.person.index : 0))
    this.name = role[0].toUpperCase() + role.slice(1)
    this.observer = observer
    this.patrol = police
    this.before.copy(game.position)

    // The escort covers Mercer first. Offset the two firing windows by a radio reply.
    this.aimSeconds =
      cfg.guard_aim_s * game.contractLevel.blacklist.aim_time_scale +
      (role === 'escort' ? blueHour.reply_delay_s : 0)
  }

  /** Fraction of the warning interval, including the final committed aim. */
  get progress() {
    return this.incomingThreat ? 1 : Math.min(1, this.aimed / this.aimSeconds)
  }

  private clear(game: Game, run: Deployment) {
    const delta = this.delta.subVectors(this.target, this.muzzle)
    const distance = delta.length()
    if (!distance || distance > cfg.guard_range_m) return false
    for (const person of run.watch.subjects) {
      if (person === this.observer.person || !person.present) continue
      const p = person.position
      if (sweptContact(this.muzzle, delta, p, p, 1, person.height) <= 1) return false
    }
    for (const unit of run.police.units) {
      if (unit.person === this.observer.person || !unit.person.present) continue
      const p = unit.person.position
      if (sweptContact(this.muzzle, delta, p, p, 1, unit.person.height) <= 1) return false
    }
    return (
      this.vehicleDistance(game, this.muzzle, delta.normalize(), distance) >= distance &&
      solidDistance(game, this.muzzle, delta, distance, terraceCover(game)) >= distance - 1e-5
    )
  }

  /** Advance airborne rounds even after the guard falls. Times are simulation seconds. */
  tick(game: Game, dt: number) {
    this.obstructed = false
    this.advanceEffects(game, dt)
    if (this.shotTime > 0)
      this.advanceIncoming(game, dt, physics.body.height, terraceCover(game), this.before)
    this.before.copy(game.position)

    const guard = this.observer.person
    const run = game.range?.deployment
    if (!run) return
    const hostile = run.escaping || run.security.alarm || this.observer.lead?.cause === 'flash'
    if (
      !hostile ||
      !guard.present ||
      guard.speed > 0 ||
      !this.observer.watching ||
      (this.patrol && !this.patrol.watching) ||
      this.time < this.ready ||
      game.range?.health.dead
    ) {
      this.aimed = 0
      return
    }

    this.muzzle.copy(guard.position)
    this.muzzle.y += guard.height - this.aimDrop
    if (this.aimed < this.aimSeconds - duel.commit_s) {
      this.target.copy(game.position)
      this.target.y += game.eyeHeight - this.aimDrop
    }
    if (!this.clear(game, run)) {
      this.obstructed = true
      this.aimed = 0
      return
    }
    // Only a clear firing lane may claim the next police warning.
    if (this.patrol && !this.aimed && !run.police.beginAim()) return
    guard.face(Math.atan2(this.delta.x, this.delta.z), dt)
    this.pitch = Math.asin(this.delta.y)
    this.aimed += dt
    if (this.aimed < this.aimSeconds) return
    this.fireAt(game, this.target)
    this.aimed = 0
    this.ready = this.time + cfg.guard_recovery_s
  }
}
