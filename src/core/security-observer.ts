// One observer's last credible lead. Only observations and completed reports change it.
import { Vector3, MathUtils } from 'three'
import { blueHour, duel, tools } from './config.ts'
import type { Subject } from './blue-hour.ts'
import type { Game } from './game.ts'
import { terraceCover, solidDistance } from './mission-cover.ts'
import type { WorldEvent } from './world-events.ts'

const cfg = blueHour.security
const beam = Math.cos(MathUtils.degToRad(tools.spotlight.spot_angle))
type Cause =
  'glint' | 'light' | 'movement' | 'cable' | 'decoy' | 'gunshot' | 'impact' | 'near-pass' | 'flash'
type Confidence = 'curious' | 'suspicious' | 'alert' | 'engaged'
const priority = { curious: 1, suspicious: 2, alert: 3, engaged: 4 }

/** Snapshot in world metres at observation time in seconds. Sound carries a sector estimate only. */
export type Lead = {
  cause: Cause
  point: Vector3
  time: number
  source: Subject | 'drone'
  confidence: Confidence
}

/** Per-witness sight, acoustic delay and memory on the simulation clock. */
export class SecurityObserver {
  readonly person: Subject
  lead?: Lead
  outgoing?: Lead
  private readonly sounds: Lead[] = []
  private readonly axis = new Vector3()
  private readonly eye = new Vector3()
  private exposure = 0
  private signal?: Cause

  /** A search follows a report or a lost sighting. It never grants fresh coordinates. */
  get state() {
    if (!this.lead) return 'relaxed'
    if (this.lead.confidence === 'suspicious' && !this.outgoing && !this.watching)
      return 'searching'
    return this.lead.confidence
  }

  /** Uninterrupted exposure toward a report, then confirmed scope glare. */
  get progress() {
    return Math.min(1, this.exposure / (this.seesGlint ? this.confirmSeconds : this.noticeSeconds))
  }

  get sighting() {
    return this.signal
  }

  /** Direct sight this tick, independent of an older, stronger lead. */
  get watching() {
    return this.signal !== undefined
  }

  /** The rifle can be exposed even while an identified body is hidden from the reticle. */
  get seesGlint() {
    return this.signal === 'glint'
  }

  private readonly noticeSeconds: number
  private readonly confirmSeconds: number

  constructor(person: Subject, detectionScale: number) {
    this.noticeSeconds = cfg.notice_s * detectionScale
    this.confirmSeconds = cfg.confirm_s * detectionScale
    this.person = person
  }

  /** Clear pending calls and evidence when the observer leaves the terrace. */
  standDown() {
    this.signal = this.lead = this.outgoing = undefined
    this.sounds.length = this.exposure = 0
  }

  /** Check the witness's field of view and cover from eye height. */
  private sees(game: Game, point: Vector3, reach: number) {
    const guard = this.person
    this.eye.copy(guard.position)
    this.eye.y += guard.height
    const axis = this.axis.subVectors(point, this.eye)
    const distance = axis.length()
    if (distance > reach || !distance) return false
    axis.normalize()
    if (
      axis.x * Math.sin(guard.yaw) + axis.z * Math.cos(guard.yaw) <
      Math.cos(blueHour.guard_half_angle_rad)
    )
      return false
    return solidDistance(game, this.eye, axis, distance, terraceCover(game)) >= distance - 1e-5
  }

  /** Record a direct clue. Repeated samples refresh a lead without repeating radio calls. */
  notice(cause: Cause, point: Vector3, time: number, confidence: Confidence) {
    if (!this.person.present) return
    const old = this.lead
    // A continuing lure must not keep replacing a fresh sighting or resetting its radio delay.
    if (cause === 'decoy' && old && this.watching && old.cause !== 'decoy') return
    if (old && priority[old.confidence] > priority[confidence]) return
    if (old && old.source === this.person && old.cause === cause && old.confidence === confidence) {
      old.time = time
      old.point.copy(point)
      return
    }
    this.lead = { cause, point: point.clone(), time, confidence, source: this.person }
    if (confidence !== 'curious') {
      this.outgoing = { ...this.lead, point: point.clone() }
    }
  }

  /** Accept a stronger report without rebroadcasting it. */
  receive(report: Lead) {
    if (!this.person.present) return
    if (!this.lead || priority[report.confidence] > priority[this.lead.confidence])
      this.lead = { ...report, point: report.point.clone() }
  }

  /** Sample instantaneous flashes and queue sounds at their estimated arrival times. */
  witness(game: Game, event: WorldEvent) {
    if (!this.person.present) return
    const { time, kind } = event
    const point = this.axis.set(event.position.x, event.position.y, event.position.z)
    const distance = point.distanceTo(this.person.position)
    if (kind === 'near-pass' && event.actor === this.person.index) {
      this.notice(kind, point, time, 'alert')
    } else if (kind === 'flash') {
      const origin = point.clone()
      if (this.sees(game, origin, cfg.sight_m)) this.notice(kind, origin, time, 'engaged')
    } else if (kind === 'gunshot' || (kind === 'impact' && event.surface === 'solid')) {
      if (distance > (kind === 'gunshot' ? cfg.hearing_m : cfg.impact_m)) return
      const relative = point.sub(this.person.position)
      const angle = Math.round(Math.atan2(relative.x, relative.z) / cfg.sector_rad) * cfg.sector_rad
      const range =
        kind === 'impact'
          ? distance
          : Math.max(1, Math.round(distance / cfg.range_step_m)) * cfg.range_step_m
      const estimate = new Vector3(Math.sin(angle), 0, Math.cos(angle))
        .multiplyScalar(range)
        .add(this.person.position)
      this.sounds.push({
        cause: kind,
        point: estimate,
        time: time + distance / duel.sound_mps,
        source: this.person,
        confidence: kind === 'impact' ? 'alert' : 'suspicious',
      })
    }
  }

  /** Update the strongest remembered clue, then integrate uninterrupted visual exposure in seconds. */
  tick(game: Game, dt: number, position: Vector3, aim: Vector3, riding: boolean) {
    if (!this.person.present) return
    const time = game.time
    if (this.lead && time - this.lead.time > cfg.search_s) this.lead = undefined
    for (let i = this.sounds.length - 1; i >= 0; i--) {
      const sound = this.sounds[i]
      if (sound.time > time) continue
      this.sounds.splice(i, 1)
      this.notice(sound.cause, sound.point, sound.time, sound.confidence)
    }
    this.look(game, position, aim, riding, dt)
  }

  private look(game: Game, position: Vector3, aim: Vector3, riding: boolean, dt: number) {
    const lens = game.range?.aiming && game.tool === 'Rifle'
    const searching = game.range?.deployment?.escaping || this.lead?.cause === 'flash'
    const moving = game.velocity.x !== 0 || game.velocity.z !== 0
    let signal: Cause | undefined
    if (
      (searching || lens || game.light || riding || moving) &&
      this.sees(game, position, cfg.sight_m)
    ) {
      const alignment = -aim.dot(this.axis)
      if (lens && alignment > Math.cos(duel.lens_angle_rad)) signal = 'glint'
      else if (
        game.light &&
        alignment > beam &&
        this.eye.distanceTo(position) <= tools.spotlight.range
      )
        signal = 'light'
      else if (riding) signal = 'cable'
      else if (searching || (moving && this.eye.distanceTo(position) <= cfg.movement_m))
        signal = 'movement'
    }
    if (signal !== this.signal) this.exposure = 0
    this.signal = signal
    if (!signal) return
    this.exposure += dt
    const confidence =
      this.exposure < this.noticeSeconds
        ? 'curious'
        : signal === 'glint' && this.exposure >= this.confirmSeconds
          ? 'engaged'
          : 'suspicious'
    this.notice(signal, position, game.time, confidence)
  }
}
