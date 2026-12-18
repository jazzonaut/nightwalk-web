// One rival's private observations and decisions. All positions are lateral offsets on
// the two roofs. The mind has no reference to the game, camera, input or player.
import { MathUtils } from 'three'
import { duel as cfg } from './config.ts'
import { Rng } from './seed.ts'

type Action = 'moving' | 'scanning' | 'baiting' | 'tracking' | 'holding' | 'committed' | 'ducking'
type Evidence = 'none' | 'silhouette' | 'lens' | 'flash' | 'report' | 'near miss'

/** A confirmed view of a player, in metres from the roof centre. */
export type Sighting = { x: number; scoped: boolean; flash: boolean }

/** Perception and tactics for a single duel. All time is simulated seconds. */
export class CounterSniper {
  action: Action = 'moving'
  reason = 'Taking the first angle'
  evidence: Evidence = 'none'
  lastSeen?: number
  lastHeard?: number
  estimate = 0
  velocity = 0
  age = Infinity
  exposure = 0
  repeats = 0
  shots = 0
  x = 0
  goal = 0
  watch = 0
  aim = 0
  /** Fraction standing above the parapet, from zero to one. */
  stance = 0
  private random: Rng
  private timer = cfg.opening_s
  private direction = 1
  private contact = false
  private urgent = Infinity
  private heardAge = Infinity
  private bait = false
  private previousPeek?: number
  private lane = 0
  private settle = 1
  private gap?: number
  private cadence?: number
  private lostAt?: number
  private recall = 0
  private movedAt = 0
  /** Whether the latest locked shot was based on timing. Persists through its flight. */
  predictedShot = false

  private readonly reach: number

  private readonly aimScale: number

  constructor(seed: number, reach = cfg.lane_m, aimScale = 1) {
    this.aimScale = aimScale
    this.reach = reach
    this.random = new Rng(seed)
    this.lane = this.random.int(2) ? 1 : -1
    this.goal = this.aperture()
    this.x = this.goal
    this.watch = -this.goal
    this.direction = this.watch > 0 ? -1 : 1
  }

  private aperture() {
    const jitter = this.random.range(-cfg.peek_jitter_m, cfg.peek_jitter_m)
    return MathUtils.clamp(this.lane * cfg.lane_m + jitter, -cfg.lane_m, cfg.lane_m)
  }

  /** Momentary reflection when checking an angle, sustained during the final commitment. */
  get glint() {
    if (this.stance < 1) return 0
    if (this.action === 'committed') return 1
    if (this.action === 'tracking') return 0.25 + 0.6 * Math.min(1, this.exposure / cfg.aim_s)
    return 0.55 * Math.max(0, 1 - this.movedAt / cfg.glint_s)
  }

  /** A learned interval can trigger a shot even without reacquiring the player. */
  get timingPeek() {
    return (
      (this.action === 'holding' && this.cadence !== undefined && this.lostAt !== undefined) ||
      (this.action === 'committed' && this.predictedShot)
    )
  }

  private get settleSeconds() {
    const familiarity = Math.min(1, this.repeats * 0.3 + this.recall * 0.24)
    return (
      this.aimScale *
      (cfg.reaction_s +
        cfg.aim_s * this.settle * (1 - familiarity) * (this.evidence === 'lens' ? 0.75 : 1))
    )
  }

  /** Fraction of the actual aiming delay completed. Breaking contact clears the warning. */
  get aimProgress() {
    if (this.action === 'committed') return 1
    return this.action === 'tracking' ? Math.min(1, this.exposure / this.settleSeconds) : 0
  }

  /** Change the origin of the watched lane. Never transfer a learned peek to a different roof. */
  changeSector() {
    this.lastSeen = this.previousPeek = this.lastHeard = undefined
    this.gap = this.cadence = this.lostAt = undefined
    this.age = this.heardAge = Infinity
    this.contact = false
    this.exposure = this.repeats = this.velocity = this.estimate = this.watch = 0
    this.evidence = 'none'
  }

  /** An audible rifle report only identifies a sector. Newer visual evidence wins. */
  hear(sector: number, delay: number) {
    if (this.age < delay) return
    this.lastHeard = sector
    this.heardAge = 0
    if (this.contact || this.action === 'committed') return
    this.cadence = undefined
    this.evidence = 'report'
    this.watch = sector
    this.reason = 'Checking a report, no confirmed position'
    if (this.action === 'scanning') this.timer = cfg.hold_s
  }

  /** A close impact warns of danger without disclosing the shooter's coordinates. */
  threatened() {
    if (this.stance === 0 || this.action === 'ducking') return
    this.evidence = 'near miss'
    this.urgent = Math.min(this.urgent, cfg.reaction_s)
  }

  /** Called only on vision samples. Missing contact supplies no hidden coordinates. */
  observe(seen: Sighting | undefined) {
    if (!seen) {
      if (this.contact && this.action === 'tracking') {
        this.action = 'holding'
        this.lostAt = 0
        this.reason = this.cadence ? 'Timing a repeated peek' : 'Watching the last exit'
        this.timer = cfg.hold_s
        this.watch = this.estimate
      }
      this.contact = false
      return
    }

    if (!this.contact) {
      this.repeats =
        this.previousPeek !== undefined && Math.abs(seen.x - this.previousPeek) < cfg.vent_width_m
          ? this.repeats + 1
          : 0
      // Learn intervals only when the rival actually watched the disappearance.
      // A relocation or changed lane breaks the pattern.
      if (this.repeats && this.lostAt !== undefined) {
        this.cadence =
          this.gap !== undefined && Math.abs(this.gap - this.lostAt) < cfg.timing_tolerance_s
            ? (this.gap + this.lostAt) / 2
            : undefined
        this.gap = this.lostAt
      } else this.gap = this.cadence = undefined
      this.lostAt = undefined
      this.settle = this.random.range(1 - cfg.timing_variation, 1 + cfg.timing_variation)
      this.previousPeek = seen.x
      this.velocity = 0
      this.exposure = 0
      this.recall =
        this.age < cfg.memory_s && Math.abs(seen.x - this.watch) < cfg.vent_width_m ? 1 : 0
    } else if (this.age > 0 && this.lastSeen !== undefined) {
      const sample = (seen.x - this.lastSeen) / this.age
      this.velocity = MathUtils.lerp(
        this.velocity,
        MathUtils.clamp(sample, -cfg.strafe_mps, cfg.strafe_mps),
        0.65,
      )
    }
    this.contact = true
    this.lastSeen = seen.x
    this.age = 0
    this.evidence = seen.flash ? 'flash' : seen.scoped ? 'lens' : 'silhouette'
    if (seen.flash) this.urgent = Math.min(this.urgent, cfg.reaction_s)
    if (this.action === 'committed' || this.action === 'ducking' || this.action === 'baiting')
      return
    this.action = 'tracking'
    this.reason = this.repeats
      ? 'Recognised a repeat peek'
      : Math.abs(this.velocity) > 0.5
        ? 'Leading the crossing'
        : 'Settling on a silhouette'
    this.watch = seen.x
  }

  private retreat(reason: string) {
    this.action = 'ducking'
    this.reason = reason
    this.contact = false
    this.previousPeek = undefined
    this.urgent = Infinity
    this.gap = this.cadence = this.lostAt = undefined
    this.exposure = 0
  }

  private relocate() {
    // Rarely double back after a short probe. Otherwise move to a different aperture.
    const side = this.random.int(2) ? 1 : -1
    const other = this.lane === 0 ? side : this.random.int(2) ? 0 : -this.lane
    const stay = this.bait && this.random.double() < cfg.double_back_chance
    if (!stay) this.lane = other
    this.goal = this.aperture()
    this.bait =
      !this.bait &&
      this.random.double() <
        (this.lastSeen === undefined ? cfg.probe_chance : cfg.alert_probe_chance)
    this.action = 'moving'
    this.timer = cfg.hide_s * this.random.range(0.65, 1.55)
    this.reason = stay ? 'Waiting out a return shot' : 'Changing angle under cover'
  }

  private scan(dt: number) {
    this.watch += this.direction * cfg.scan_mps * dt
    if (Math.abs(this.watch) >= cfg.lane_m) {
      this.direction = -Math.sign(this.watch)
      this.watch = -this.direction * cfg.lane_m
    }
  }

  private ageEvidence(dt: number, flight: number) {
    if (this.lostAt !== undefined) this.lostAt += dt
    this.timer -= dt
    this.age += dt
    this.heardAge += dt
    this.movedAt += dt
    this.urgent -= dt
    if (this.heardAge > cfg.memory_s) this.lastHeard = undefined
    if (this.age > cfg.memory_s) {
      this.lastSeen = this.previousPeek = undefined
      this.repeats = this.velocity = 0
    }
    if (this.lastSeen === undefined && this.lastHeard === undefined && this.urgent === Infinity)
      this.evidence = 'none'
    if (this.lastSeen !== undefined) {
      this.estimate = MathUtils.clamp(
        this.lastSeen + this.velocity * Math.min(this.age + flight, cfg.hold_s),
        -this.reach,
        this.reach,
      )
    }
  }

  private emerge(dt: number) {
    const step = cfg.relocate_mps * dt
    this.x += MathUtils.clamp(this.goal - this.x, -step, step)
    if (this.timer > 0 || this.x !== this.goal) return
    this.stance = Math.min(1, this.stance + dt / cfg.duck_s)
    if (this.stance < 1) return
    this.movedAt = 0
    this.watch =
      this.lastHeard !== undefined && this.heardAge < this.age
        ? this.lastHeard
        : (this.lastSeen ?? this.watch)
    this.action = this.bait ? 'baiting' : this.lastSeen !== undefined ? 'holding' : 'scanning'
    this.timer = this.bait ? cfg.bait_s : this.action === 'holding' ? cfg.hold_s : cfg.peek_s
    this.reason = this.bait
      ? 'Probing for a response'
      : this.action === 'holding'
        ? 'Pre-aiming the last sighting'
        : 'Sweeping the roof'
  }

  private settleAim(dt: number) {
    this.exposure += dt
    if (this.exposure >= this.settleSeconds) {
      this.predictedShot = false
      this.action = 'committed'
      this.reason = 'Aim locked, no further correction'
      this.timer = cfg.commit_s
      const error = cfg.shot_error_m * (1 + Math.abs(this.velocity) / cfg.strafe_mps)
      this.aim = this.estimate + this.velocity * cfg.commit_s + this.random.range(-error, error)
    }
  }

  /** Advance decisions. A numeric return is the locked point to shoot at, in metres. */
  tick(dt: number, flight: number) {
    this.ageEvidence(dt, flight)
    if (this.urgent <= 0 && this.action !== 'committed') this.retreat('Evading incoming fire')
    if (
      this.action === 'holding' &&
      this.lostAt !== undefined &&
      this.cadence !== undefined &&
      this.lostAt >= Math.max(cfg.reaction_s, this.cadence - cfg.commit_s - flight) &&
      this.lastSeen !== undefined
    ) {
      this.action = 'committed'
      this.reason = 'Guessing the next peek from its rhythm'
      this.predictedShot = true
      this.aim = this.lastSeen + this.random.range(-cfg.shot_error_m, cfg.shot_error_m)
      this.timer = cfg.commit_s
      this.cadence = undefined
      return
    }

    if (this.action === 'committed') {
      // A committed shot can be dodged. The sight is no longer corrected.
      if (this.timer <= 0) {
        this.shots++
        this.retreat('Breaking contact after firing')
        return this.aim
      }
      return
    }
    if (this.action === 'ducking') {
      this.stance = Math.max(0, this.stance - dt / cfg.duck_s)
      if (!this.stance) this.relocate()
      return
    }
    if (this.action === 'moving') return this.emerge(dt)
    if (this.action === 'tracking') return this.settleAim(dt)
    if (this.action === 'scanning') this.scan(dt)
    if (this.timer <= 0) {
      if (this.action === 'holding') {
        this.action = 'scanning'
        this.reason = 'Checking adjacent angles'
        this.timer = cfg.peek_s
      } else this.retreat(this.bait ? 'Probe complete' : 'Exposed too long')
    }
  }
}
