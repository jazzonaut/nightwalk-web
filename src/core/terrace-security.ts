// Blue Hour security choreography. Decisions use remembered observations, never live player coordinates.
import { MathUtils, Vector3 } from 'three'
import { blueHour, tools } from './config.ts'
import type { BlueHour, Subject } from './blue-hour.ts'
import type { Decoy } from './deployment.ts'
import type { Game } from './game.ts'
import { SecurityObserver, type Lead } from './security-observer.ts'
import type { WorldEvents } from './world-events.ts'

const cfg = blueHour.security
const calls = {
  glint: 'Reflection on a roof',
  light: 'Light across the deck',
  movement: 'Movement on a roof',
  cable: 'Someone on a line',
  decoy: 'Noise nearby',
  gunshot: 'Distant shot',
  flash: 'Shooter sighted',
  impact: 'Incoming fire',
  'near-pass': 'Round went past me',
}

function urgent(lead: Lead) {
  return lead.confidence === 'engaged' || lead.confidence === 'alert'
}

function face(person: Subject, point: Vector3, dt: number) {
  person.speed = 0
  person.face(Math.atan2(point.x - person.position.x, point.z - person.position.z), dt)
}

/** Independent guard memories and coordinated protection of the principal. */
export class TerraceSecurity {
  readonly observers: SecurityObserver[]
  readonly patrol: SecurityObserver
  readonly escort: SecurityObserver
  readonly watch: BlueHour
  private readonly eye = new Vector3()
  private readonly aim = new Vector3()
  private time = 0
  private until = 0
  private message = ''
  private withdrawal?: Lead
  private started = 0
  private exit = 0
  private disrupted = false
  private reported = false
  /** Only completed transmissions may redirect the rooftop observer. */
  onReport?: (lead: Lead) => void
  private lure?: Vector3
  private heardAt = 0
  private insideAt = 0
  private routeLength = 0
  private returnedAt = -Infinity

  /** The first retreat is temporary. A fresh confirmed threat after return triggers escape. */
  get lastChance() {
    return Number.isFinite(this.returnedAt)
  }

  get escaped() {
    return this.lastChance && this.watch.principal.sheltered
  }

  /** Destination in world metres for a visible, identified retreat. */
  readonly doorway = new Vector3()

  get door() {
    return this.exit < 0 ? 'West' : 'East'
  }

  /** Fraction of the straight route to the door completed after the warning. */
  get retreatProgress() {
    const person = this.watch.principal
    return this.routeLength
      ? 1 - Math.hypot(this.exit - person.x, cfg.exit_z_m - person.z) / this.routeLength
      : 0
  }

  get trigger() {
    switch (this.alarm) {
      case 'glint':
        return 'Scope glint'
      case 'flash':
        return 'Muzzle flash'
      case 'near-pass':
        return 'Near miss'
      case 'impact':
        return this.withdrawal?.source !== 'drone' && this.withdrawal?.source.down
          ? 'Guard down'
          : 'Impact'
      default:
        return 'Gunfire'
    }
  }

  /** Fraction of the search interval spent behind the doors. */
  get regroup() {
    return this.watch.principal.sheltered
      ? Math.min(1, (this.time - this.insideAt) / cfg.search_s)
      : 0
  }

  /** Evidence that drove Mercer to cover, retained through regrouping. */
  get alarm() {
    return this.withdrawal?.cause
  }

  /** Stop evacuation immediately. The first call identifies the victim, never the shooter. */
  principalDown() {
    const person = this.watch.principal
    person.fall(this.watch.elapsed)
    this.withdrawal = undefined
    this.started = this.time
    this.reported = false
    if (this.observers.some((o) => o.person.present))
      this.transmit('MERCER DOWN / Check the rooftops')
  }

  /** A guard dropping in view triggers a retreat even without a radio call. */
  guardDown(person: Subject) {
    person.fall(this.watch.elapsed)
    const observer = this.observers[person.index - 1]
    observer.standDown()
    if (this.watch.principal.down) return
    this.withdraw({
      cause: 'impact',
      point: person.position,
      source: person,
      time: this.time,
      confidence: 'alert',
    })
    this.transmit(
      (observer === this.escort ? 'ESCORT' : observer === this.patrol ? 'PATROL' : 'SENTRY') +
        (this.lastChance ? ' DOWN  /  Mercer escaping' : ' DOWN  /  Mercer taking cover'),
    )
  }

  constructor(watch: BlueHour, game: Game, events: WorldEvents) {
    this.watch = watch
    const scale = game.contractLevel.blacklist.detection_time_scale
    this.patrol = new SecurityObserver(watch.patrol, scale)
    this.escort = new SecurityObserver(watch.escort, scale)
    this.observers = [this.escort]
    if (watch.patrol.present) this.observers.push(this.patrol)
    if (watch.subjects[3]) this.observers.push(new SecurityObserver(watch.subjects[3], scale))
    events.subscribe((event) => {
      if (event.source !== 'player' && event.source !== 'lure') return
      for (const observer of this.observers) observer.witness(game, event)
      if (
        watch.principal.present &&
        event.kind === 'near-pass' &&
        event.actor === watch.principal.index
      ) {
        if (watch.escort.down) {
          this.withdraw({
            cause: 'near-pass',
            point: watch.principal.position,
            source: watch.principal,
            time: event.time,
            confidence: 'alert',
          })
          return
        }
        const { x, y, z } = event.position
        // Mercer flinches within arm's reach of the escort. The patrol still needs her call.
        this.escort.notice('near-pass', new Vector3(x, y, z), event.time, 'alert')
      }
    })
  }

  /** Most recent intercepted transmission, in simulation time. */
  get radio() {
    return this.time < this.until ? this.message : ''
  }

  private transmit(message: string) {
    this.message = message
      .replaceAll('MERCER', this.watch.surname.toUpperCase())
      .replaceAll('Mercer', this.watch.surname)
    this.until = this.time + blueHour.check_s
  }

  private deliver(sender: SecurityObserver) {
    const report = sender.outgoing
    if (!report || this.time - report.time < blueHour.reply_delay_s) return
    sender.outgoing = undefined
    for (const recipient of this.observers) if (recipient !== sender) recipient.receive(report)
    this.onReport?.(report)
    if (
      this.withdrawal ||
      (this.watch.principal.down && this.time - this.started < blueHour.reply_delay_s)
    )
      return
    const from = sender === this.patrol ? 'PATROL' : sender === this.escort ? 'ESCORT' : 'SENTRY'
    this.reported = true
    const side = report.point.x < this.watch.contract.site.deck_m[0] ? 'west' : 'east'
    this.transmit(from + ' / ' + calls[report.cause] + ' · ' + side)
  }

  /** Drone reports are already delayed. Never echo them back into the search. */
  relay(lead: Lead) {
    for (const observer of this.observers) observer.receive(lead)
    if (!this.withdrawal)
      this.transmit(lead.cause === 'cable' ? 'DRONE / Cable spotted' : 'DRONE / Rooftop contact')
  }

  private withdraw(lead: Lead) {
    if (this.watch.principal.down || this.withdrawal || lead.time <= this.returnedAt) return
    this.withdrawal = { ...lead, point: lead.point.clone() }
    this.started = this.time
    this.exit = lead.point.x < this.watch.principal.position.x ? cfg.exit_x_m : -cfg.exit_x_m
    const person = this.watch.principal
    this.doorway.fromArray(this.watch.contract.site.deck_m)
    this.doorway.x += this.exit
    this.doorway.z += cfg.exit_z_m
    this.routeLength = Math.hypot(this.exit - person.x, cfg.exit_z_m - person.z)
    this.transmit(
      this.lastChance
        ? 'LAST CHANCE / Mercer fleeing to the ' + this.door + ' doors'
        : 'MERCER / Taking cover at the ' + this.door + ' doors',
    )
  }

  /** Sense before moving. Only completed calls can alert another observer. */
  observe(game: Game, dt: number, decoys: readonly Decoy[]) {
    this.time = game.time
    this.eye.copy(game.position)
    this.eye.y += game.eyeHeight
    this.aim.set(
      Math.sin(game.yaw) * -Math.cos(game.pitch),
      Math.sin(game.pitch),
      -Math.cos(game.yaw) * Math.cos(game.pitch),
    )
    const riding = !!game.riddenCable
    for (const observer of this.observers) observer.tick(game, dt, this.eye, this.aim, riding)
    if (this.watch.patrol.present) this.listen(decoys)
    for (let i = this.observers.length - 1; i >= 0; i--) this.deliver(this.observers[i])
    const sentry = this.observers[2]
    if (sentry?.person.present) {
      const guard = sentry.person
      guard.seesGlint = sentry.seesGlint
      if (sentry.lead) face(guard, sentry.lead.point, dt)
      else guard.face(Math.sin(this.time / blueHour.check_s), dt)
      guard.gesture = sentry.outgoing ? 'radio' : sentry.lead ? 'search' : 'scan'
    }
    const threat = this.escort.lead
    if (threat && urgent(threat)) this.withdraw(threat)
    if (this.watch.escort.down)
      for (const observer of this.observers)
        if (observer.lead && urgent(observer.lead) && !observer.outgoing)
          this.withdraw(observer.lead)
    if (
      this.watch.patrol.present &&
      this.reported &&
      !this.withdrawal &&
      !threat &&
      !this.patrol.lead
    ) {
      this.reported = false
      this.transmit(
        this.watch.principal.down
          ? 'PATROL / Lost contact. Check the exits.'
          : 'PATROL / Lost contact. Resuming rounds.',
      )
    }
  }

  private listen(decoys: readonly Decoy[]) {
    let nearest: Vector3 | undefined
    let reach = tools.decoy.range ** 2
    for (const decoy of decoys) {
      const distance = decoy.p.distanceToSquared(this.watch.patrol.position)
      if (distance <= reach) {
        nearest = decoy.p
        reach = distance
      }
    }
    if (nearest !== this.lure) {
      this.lure = nearest
      this.heardAt = this.time
      if (this.patrol.lead?.cause === 'decoy') this.patrol.lead = undefined
      if (this.patrol.outgoing?.cause === 'decoy') this.patrol.outgoing = undefined
    }
    if (nearest && this.time - this.heardAt >= cfg.notice_s)
      this.patrol.notice('decoy', nearest, this.time, 'suspicious')
  }

  /** Interrupt a patrol leg to listen, report and search from the relevant side of the deck. */
  investigate(dt: number) {
    const guard = this.watch.patrol
    const lead = this.patrol.lead
    const principal = this.watch.principal
    if (principal.down && this.time - this.started < blueHour.check_s && !this.patrol.watching) {
      if (guard.approach(principal.x - cfg.shield_m, principal.z, dt, cfg.withdraw_mps)) {
        face(guard, principal.position, dt)
        guard.gesture = 'radio'
      }
      return true
    }
    if (this.lure && this.time - this.heardAt < cfg.notice_s && (!lead || !urgent(lead))) {
      face(guard, this.lure, dt)
      guard.gesture = 'listen'
      return true
    }
    if (!lead) return false
    if (this.patrol.outgoing || lead.confidence === 'curious') {
      face(guard, lead.point, dt)
      guard.gesture = this.patrol.outgoing ? 'radio' : 'listen'
      return true
    }
    if (this.patrol.watching && lead.source === guard) {
      face(guard, lead.point, dt)
      guard.gesture = 'search'
      return true
    }
    const [x, z] = blueHour.patrol_m[lead.point.x < this.watch.contract.site.deck_m[0] ? 0 : 1]
    if (guard.approach(x, z, dt)) {
      face(guard, lead.point, dt)
      guard.gesture = 'search'
    }
    return true
  }

  /** Keep a protective flank facing the lead. A confirmed threat commits the pair to an exit. */
  protect(dt: number) {
    const { principal, escort } = this.watch
    if (principal.down) {
      if (
        escort.present &&
        escort.approach(principal.x + cfg.shield_m, principal.z, dt, cfg.withdraw_mps)
      ) {
        const lead = this.escort.lead
        face(escort, lead?.point ?? principal.position, dt)
        escort.gesture = this.escort.outgoing ? 'radio' : lead ? 'search' : 'brace'
      }
      return true
    }
    if (principal.sheltered) {
      if (this.regroup < 1) return true
      this.returnedAt = this.time
      principal.sheltered = escort.sheltered = false
      this.withdrawal = undefined
      this.reported = false
      this.transmit('Back on the terrace  /  Next alarm triggers escape')
    }
    const threat = this.withdrawal ?? this.escort.lead
    if (!threat || threat.confidence === 'curious') {
      if (this.disrupted) {
        this.watch.stop = 'returning'
        this.disrupted = false
      }
      return false
    }
    this.disrupted = true
    if (this.withdrawal && this.time - this.started >= blueHour.reply_delay_s) {
      if (principal.approach(this.exit, cfg.exit_z_m, dt, cfg.withdraw_mps)) {
        this.insideAt = this.time
        principal.sheltered = escort.sheltered = true
        this.escort.standDown()
        return true
      }
    } else if (this.withdrawal) {
      principal.speed = 0
      principal.gesture = 'brace'
    } else if (
      principal.z <= blueHour.meeting_m[1] ||
      principal.approach(principal.x, blueHour.meeting_m[1], dt)
    ) {
      face(principal, escort.position, dt)
      principal.gesture = 'listen'
    }

    if (escort.present) this.shield(threat, dt)
    return true
  }

  private shield(threat: Lead, dt: number) {
    const { principal, escort } = this.watch
    const angle = Math.atan2(
      threat.point.x - principal.position.x,
      threat.point.z - principal.position.z,
    )
    const x = principal.x + Math.sin(angle) * cfg.shield_m
    const z = MathUtils.clamp(
      principal.z + Math.cos(angle) * cfg.shield_m,
      cfg.exit_z_m,
      blueHour.rail_m[1],
    )
    if (escort.approach(x, z, dt, cfg.withdraw_mps)) {
      face(escort, threat.point, dt)
      escort.gesture = this.escort.outgoing ? 'radio' : 'shield'
    }
  }
}
