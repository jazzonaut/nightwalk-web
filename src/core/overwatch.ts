// Translate Blue Hour reports and visible rooftop activity into the duel mind's local lane.
import { Vector3 } from 'three'
import { blacklist as rifle, blueHour, duel, physics } from './config.ts'
import { CounterSniper, type Sighting } from './counter-sniper.ts'
import type { Game } from './game.ts'
import { solidDistance } from './mission-cover.ts'
import { RivalRifle, barricade } from './rival-rifle.ts'
import type { Lead } from './security-observer.ts'
import { hash } from './seed.ts'
import { RifleEvents, type WorldEvent, type WorldEvents } from './world-events.ts'

const cfg = blueHour.overwatch
const site = blueHour.deployment

/** Live rooftop opponent. Reports select a search area, only vision supplies a firing solution. */
export class Overwatch extends RivalRifle {
  readonly mind: CounterSniper
  readonly target = new Vector3()
  readonly previous = new Vector3()
  readonly cover: ReturnType<typeof barricade>
  readonly solids: ReturnType<typeof barricade>
  readonly home: Vector3
  private readonly post: number[]
  private readonly perches: Vector3[]
  readonly actor: 'rival' | 'second'
  readonly lock = new Vector3()
  private readonly last = new Vector3()
  private readonly before = new Vector3()
  private readonly eye = new Vector3()
  private readonly axis = new Vector3()
  private readonly clue = new Vector3()
  private readonly sample: Sighting = { x: 0, scoped: false, flash: false }
  private nextSight = 0
  private redirect = Infinity
  private expires = 0
  private index = 0
  private flashUntil = 0
  private readonly flashPoint = new Vector3()
  private sound?: { at: number; point: Vector3 }
  private crossing?: Lead
  private previousSight = -Infinity
  private readonly drift = new Vector3()
  private readonly step = new Vector3()
  private acquired = false

  /** Direct visual contact at the last sight sample, independent of remembered leads. */
  get watching() {
    return this.acquired && !this.down
  }

  /** The sampled point stays fixed until the next successful sight check. */
  get observation() {
    return this.watching ? this.last : undefined
  }

  down = false
  shotCause = 'Rifle exposed'
  reason = 'Sweeping roofs'

  constructor(
    game: Game,
    events: WorldEvents,
    post: number[],
    solids: ReturnType<typeof barricade>,
    index: number,
  ) {
    super(new RifleEvents(events, 'rival', index))
    this.actor = index ? 'second' : 'rival'
    this.post = post
    this.cover = barricade(new Vector3().fromArray(post), 1)
    solids.push(...this.cover)
    this.solids = solids
    this.perches = (
      game.assignment.site.start_m === site.start_m
        ? [site.start_m, ...site.search_m]
        : [game.assignment.site.start_m, game.assignment.site.exit_m]
    ).map((p) => new Vector3().fromArray(p))
    this.home = this.perches[0].clone()
    this.mind = new CounterSniper(
      hash(...post),
      cfg.sector_m + duel.lane_m,
      game.contractLevel.blacklist.aim_time_scale,
    )
    this.before.copy(game.position)
    this.placeAt(this.target, this.post, this.mind.x, this.mind.stance)
    this.previous.copy(this.target)
    events.subscribe((event) => this.perceive(event))
  }

  private perceive(event: WorldEvent) {
    if (this.down || event.source !== 'player') return
    const point = this.axis.copy(event.position)
    const distance = point.distanceTo(this.muzzle)
    if (event.kind === 'flash') {
      this.flashUntil = this.time + duel.flash_s
      this.flashPoint.copy(point)
    } else if (event.kind === 'gunshot' && distance <= blueHour.security.hearing_m) {
      // The closest surveyed perch is a guess. Never store the actual sound origin.
      let nearest = this.perches[0]
      for (const perch of this.perches)
        if (point.distanceToSquared(perch) < point.distanceToSquared(nearest)) nearest = perch
      this.sound = { at: this.time + distance / duel.sound_mps, point: nearest }
    } else if (
      (event.kind === 'near-pass' && event.actor === this.actor) ||
      (event.kind === 'impact' && distance < rifle.patrol_half_width_m)
    )
      this.mind.threatened()
  }

  /** Delivered radio snapshot. Estimate travel only from reported observations. */
  report(lead: Lead) {
    if (this.down) return
    if (lead.cause === 'impact' || lead.cause === 'near-pass') return
    if (lead.source !== 'drone' && lead.cause === 'cable') return this.crossingReport(lead)
    this.check(
      lead.point,
      lead.source === 'drone'
        ? 'Following a drone report'
        : lead.cause === 'decoy'
          ? 'Checking a noise'
          : 'Following a guard report',
    )
  }

  private crossingReport(lead: Lead) {
    const prior = this.crossing
    this.crossing = lead
    if (!prior || lead.time <= prior.time || lead.time - prior.time >= duel.memory_s)
      return this.check(lead.point, 'Checking a crossing')
    // Estimate the next sector from two sightings. Never read hidden anchors.
    this.step
      .subVectors(lead.point, prior.point)
      .multiplyScalar(cfg.report_turn_s / (lead.time - prior.time))
      .clampLength(0, cfg.sector_m)
    this.check(this.step.add(lead.point), 'Following a crossing')
  }

  private check(point: Vector3, reason: string) {
    if (
      this.mind.action === 'tracking' ||
      this.mind.action === 'committed' ||
      this.mind.age < duel.hold_s
    )
      return
    this.clue.copy(point)
    this.redirect = this.time + cfg.report_turn_s
    this.reason = reason
  }

  private search() {
    if (this.sound && this.sound.at <= this.time) {
      this.check(this.sound.point, 'Checking a gunshot')
      this.sound = undefined
    }
    if (
      this.time < this.redirect ||
      this.mind.action === 'tracking' ||
      this.mind.action === 'committed'
    )
      return
    this.redirect = Infinity
    if (this.home.distanceToSquared(this.clue) > cfg.sector_m ** 2) {
      this.mind.changeSector()
      this.home.copy(this.clue)
    }
    this.mind.hear(0, 0)
    this.expires = this.time + duel.memory_s
  }

  /** Whether the latest direct sighting caught the player's scope reflection. */
  get seesGlint() {
    return (
      !this.down &&
      this.mind.evidence === 'lens' &&
      (this.mind.action === 'tracking' || this.mind.action === 'committed')
    )
  }

  private clear(game: Game, point: Vector3) {
    const axis = this.axis.subVectors(point, this.muzzle)
    const length = axis.length()
    return (
      length <= blueHour.security.sight_m &&
      solidDistance(game, this.muzzle, axis.normalize(), length, this.solids) >= length - 1e-5
    )
  }

  private observe(game: Game) {
    const mind = this.mind
    if (this.time < this.nextSight) return
    this.nextSight = this.time + duel.sight_interval_s
    this.acquired = false
    if (mind.stance < 1 || mind.action === 'ducking' || mind.action === 'committed') return
    const flash = this.time < this.flashUntil
    const eye = this.eye.copy(game.position)
    eye.y += game.eyeHeight
    if (flash) eye.copy(this.flashPoint)
    const x = eye.x - this.home.x
    const armed = game.range?.aiming && game.tool === 'Rifle'
    const close =
      Math.abs(x) <= cfg.sector_m + duel.lane_m &&
      Math.hypot(x - mind.watch, eye.z - this.home.z, eye.y - this.home.y) <= cfg.sector_m
    if (!(flash || armed || game.range?.deployment?.escaping) || !close || !this.clear(game, eye)) {
      mind.observe(undefined)
      return
    }
    this.acquired = !flash
    if (mind.action !== 'tracking') this.drift.setScalar(0)
    else
      this.drift
        .subVectors(eye, this.last)
        .divideScalar(this.time - this.previousSight)
        .clampLength(0, duel.strafe_mps)
    this.previousSight = this.time
    this.last.copy(eye)
    this.sample.x = x
    this.sample.flash = flash
    const horizontal = Math.cos(game.pitch)
    const alignment =
      horizontal * (Math.sin(game.yaw) * this.axis.x + Math.cos(game.yaw) * this.axis.z) -
      Math.sin(game.pitch) * this.axis.y
    this.sample.scoped = !!armed && alignment > Math.cos(duel.lens_angle_rad)
    mind.observe(this.sample)
    this.redirect = Infinity
    this.expires = this.time + duel.memory_s
  }

  /** Update the physical player sweep and freeze the three-dimensional aim before firing. */
  tick(game: Game, dt: number) {
    this.advanceEffects(game, dt)
    this.previous.copy(this.target)
    if (this.shotTime > 0)
      this.advanceIncoming(game, dt, physics.body.height, this.solids, this.before)
    this.before.copy(game.position)
    if (this.defeated || this.down) return
    this.search()
    this.observe(game)
    this.decide(game, dt)
  }

  private decide(game: Game, dt: number) {
    const mind = this.mind
    const action = mind.action
    const flight = this.last.distanceTo(this.muzzle) / rifle.speed_mps
    const shot = mind.tick(dt, flight)
    this.placeAt(this.target, this.post, mind.x, mind.stance)
    if (action !== 'committed' && mind.action === 'committed') {
      this.shotCause =
        mind.predictedShot || mind.repeats
          ? 'Repeated peek'
          : mind.evidence === 'flash'
            ? 'Muzzle flash'
            : mind.evidence === 'lens'
              ? 'Scope glint'
              : game.range?.deployment?.escaping
                ? 'Exposed in pursuit'
                : 'Rifle exposed'
      this.lock.copy(this.last)
      if (!mind.predictedShot) this.lock.addScaledVector(this.drift, flight + duel.commit_s)
      this.lock.x = this.home.x + mind.aim
      this.lock.y -= this.aimDrop
    }
    if (shot !== undefined) this.fireAt(game, this.lock)
    if (action === 'ducking' && mind.action === 'moving' && this.time >= this.expires) {
      this.index = (this.index + 1) % this.perches.length
      this.home.copy(this.perches[this.index])
      mind.changeSector()
      this.reason = 'Sweeping roofs'
    }
  }
}
