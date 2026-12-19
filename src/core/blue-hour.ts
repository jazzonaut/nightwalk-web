// The Blue Hour terrace. Routes use local X/Z metres, positive Z towards the observer.
import { MathUtils, Vector3 } from 'three'
import { blueHour as cfg, duel, timestep } from './config.ts'
import type { Game } from './game.ts'
import { terraceCover, solidDistance } from './mission-cover.ts'
import { opening, type Contract } from './contracts.ts'
import { Impostor } from './impostor.ts'
import { Rng } from './seed.ts'
import type { TerraceSecurity } from './terrace-security.ts'

type Gesture =
  | 'brace'
  | 'shield'
  | 'search'
  | 'scan'
  | 'speak'
  | 'listen'
  | 'check'
  | 'phone'
  | 'radio'
  | 'walk'
  | 'view'
type Stop = 'meeting' | 'message' | 'crossing' | 'call' | 'watch' | 'returning'

/** One adult on the terrace. Yaw is radians from +Z, travel drives foot phase in metres. */
export class Subject {
  readonly index: number
  readonly name: string
  readonly position = new Vector3()
  readonly origin: number[]
  readonly rig: number
  private readonly pace: number
  get height() {
    return cfg.height_m[this.rig]
  }
  yaw = 0
  travel = 0
  speed = 0
  gesture: Gesture = 'scan'
  private fallenAt = Infinity

  /** A fallen actor stays on the deck but leaves all live sight and collision tests. */
  get down() {
    return this.fallenAt !== Infinity
  }

  /** Capture the start of the fall on the terrace clock, in simulated seconds. */
  fall(elapsed: number) {
    this.fallenAt = elapsed
    this.speed = 0
    this.visible = this.seesGlint = false
  }

  /** Time since impact in simulated seconds, zero while standing. */
  fallTime(elapsed: number) {
    return Math.max(0, elapsed - this.fallenAt)
  }

  sheltered = false

  /** Only people on the terrace can be seen or struck. */
  get present() {
    return !this.down && !this.sheltered
  }

  identified = false
  visible = false
  facingObserver = false
  seesGlint = false
  readonly forecast = new Vector3()
  private remainingMetres = 0

  /** Estimate travel at current speed in metres, stopping at the observed leg's endpoint. */
  projectMotion() {
    this.forecast.copy(this.position)
    const distance = Math.min(this.remainingMetres, this.speed * cfg.forecast_s)
    this.forecast.x += Math.sin(this.yaw) * distance
    this.forecast.z += Math.cos(this.yaw) * distance
  }

  constructor(
    index: number,
    name: string,
    x: number,
    z: number,
    origin = cfg.terrace_m,
    pace = 1,
    rig = Math.min(index, cfg.height_m.length - 1),
  ) {
    this.origin = origin
    this.rig = rig
    this.pace = pace * cfg.walk_mps[this.rig]
    this.position.fromArray(origin)
    this.index = index
    this.name = name
    this.position.x += x
    this.position.z += z
  }

  get x() {
    return this.position.x - this.origin[0]
  }
  get z() {
    return this.position.z - this.origin[2]
  }

  /** Take the shortest turn across the yaw seam. */
  face(angle: number, dt: number) {
    const step = cfg.turn_rad_s * dt
    const delta = angle - this.yaw
    this.yaw += MathUtils.clamp(Math.atan2(Math.sin(delta), Math.cos(delta)), -step, step)
  }

  /** Approach local X/Z in metres at pace in m/s, easing into stops without overshoot. */
  approach(x: number, z: number, dt: number, pace = this.pace) {
    const dx = x - this.x,
      dz = z - this.z
    const distance = Math.hypot(dx, dz)
    this.remainingMetres = distance
    if (distance < 1e-6) {
      this.speed = 0
      return true
    }
    const angle = Math.atan2(dx, dz)
    this.face(angle, dt)

    this.speed =
      Math.max(0, Math.cos(this.yaw - angle)) *
      Math.min(pace, Math.sqrt(2 * pace * cfg.turn_rad_s * distance))
    const step = Math.min(distance, this.speed * dt)
    this.remainingMetres -= step
    this.travel += step
    this.position.x += (dx * step) / distance
    this.position.z += (dz * step) / distance
    this.gesture = 'walk'
    return false
  }
}

/** Shared social routine. A conversation waits for both people and a call releases the escort. */
export class BlueHour {
  readonly impostor?: Impostor
  readonly principal: Subject
  readonly escort: Subject
  readonly patrol: Subject
  readonly subjects: Subject[]
  readonly contract: Contract
  readonly surname: string
  elapsed = 0
  stop: Stop = 'meeting'
  focused?: Subject
  callLogged = false
  private random: Rng
  private remaining: number
  private waypoint = 2 % cfg.patrol_m.length
  private pause = 0
  private reply = 0
  private destination = cfg.rail_m
  private offset = new Vector3()
  private direction = new Vector3()

  constructor(contract = opening()) {
    this.contract = contract
    const { site, profile, guards } = contract
    this.surname = profile.name.split(' ').at(-1)!
    const origin = site.deck_m
    this.random = new Rng(contract.seed)
    this.remaining = this.duration(cfg.meet_s * profile.pause)
    this.principal = new Subject(
      0,
      profile.name,
      cfg.meeting_m[0],
      cfg.meeting_m[1],
      origin,
      profile.pace,
    )
    this.escort = new Subject(
      1,
      'Close protection',
      cfg.meeting_m[0] + cfg.escort_gap_m,
      cfg.meeting_m[1],
      origin,
    )
    this.patrol = new Subject(2, 'Perimeter guard', cfg.patrol_m[1][0], cfg.patrol_m[1][1], origin)
    this.subjects = [this.principal, this.escort]
    if (guards >= 2) this.subjects.push(this.patrol)
    else this.patrol.sheltered = true
    if (guards >= 3)
      this.subjects.push(
        new Subject(3, 'Door guard', cfg.patrol_m[0][0], cfg.security.exit_z_m, origin),
      )
    if (profile.window_chance > 0.5) this.destination = cfg.window_m
    if (profile.routine === 'express') this.enter('message', cfg.check_s)
    this.principal.yaw = Math.PI / 2
    this.escort.yaw = -Math.PI / 2
    this.principal.gesture = 'speak'
    this.escort.gesture = 'listen'

    if (contract.objective === 'impostor') {
      const double = () =>
        new Subject(this.subjects.length, 'Double', 0, 0, origin, profile.pace, 0)
      const partner = double()
      this.subjects.push(partner)
      const caller = double()
      this.subjects.push(caller)
      this.impostor = new Impostor(this, partner, caller)
    }

    // Join a routine already in progress without advancing the mission clock or perception.
    for (let left = contract.arrival_s; left > 0; left -= timestep) {
      const dt = Math.min(left, timestep)
      this.pair(dt)
      if (this.patrol.present) this.perimeter(dt)
    }
  }

  /** Guard IDs follow the principal and precede any doubles. */
  isGuard(person: Subject) {
    return person.index > 0 && person.index <= this.contract.guards
  }

  /** A tagged suspect still needs both observations to earn the identity award. */
  get confirmed() {
    return this.impostor?.confirmed ?? this.principal.identified
  }

  /** Never expose an unconfirmed identity in the optics or field notes. */
  label(person: Subject) {
    return this.impostor?.label(person) ?? person.name
  }

  get complete() {
    if (this.impostor) return this.confirmed
    return this.callLogged && this.subjects.every((person) => person.identified)
  }

  private duration(seconds: number) {
    return seconds * this.random.range(1 - cfg.pause_variation, 1 + cfg.pause_variation)
  }

  private enter(stop: Stop, seconds: number) {
    this.stop = stop
    this.remaining = this.duration(seconds * this.contract.profile.pause)
  }

  private pair(dt: number) {
    if (this.impostor) return this.impostor.tick(dt)
    const lead = this.principal,
      guard = this.escort
    this.remaining -= dt
    switch (this.stop) {
      case 'meeting': {
        if (guard.down) {
          this.enter('message', cfg.check_s)
          break
        }
        const reply = this.remaining < (cfg.meet_s * this.contract.profile.pause) / 2
        lead.face(Math.PI / 2, dt)
        guard.face(-Math.PI / 2, dt)
        lead.gesture = reply ? 'listen' : 'speak'
        guard.gesture = reply ? 'speak' : 'listen'
        if (this.remaining <= 0) this.enter('message', cfg.check_s)
        break
      }
      case 'message':
        lead.gesture = 'check'
        lead.face(0, dt)
        guard.gesture = 'scan'
        guard.face(-Math.PI / 4, dt)
        if (this.remaining <= 0) this.stop = 'crossing'
        break
      case 'crossing': {
        const [x, z] = this.destination
        const arrived = lead.approach(x, z, dt)
        if (arrived) {
          lead.face(0, dt)
          lead.gesture = 'check'
        }
        // Give the call some privacy. Keep the escort on the opposite flank.
        const posted = guard.down || guard.approach(x + cfg.escort_gap_m, cfg.meeting_m[1], dt)
        if (posted) {
          guard.gesture = 'scan'
          guard.face(Math.PI / 4, dt)
        }
        if (arrived && posted) this.enter('call', cfg.call_s)
        break
      }
      case 'call':
      case 'watch':
        lead.gesture = this.stop === 'call' ? 'phone' : 'view'
        if (this.stop === 'watch' && this.contract.profile.routine === 'vigilant') {
          lead.face((Math.sin(this.elapsed / cfg.check_s) * Math.PI) / 2, dt)
          lead.gesture = 'scan'
        } else lead.face(this.stop === 'call' ? Math.PI / 6 : -Math.PI / 5, dt)
        guard.gesture = this.stop === 'call' && this.remaining < cfg.check_s ? 'radio' : 'scan'
        guard.face(Math.sin(this.elapsed / cfg.patrol_pause_s), dt)
        if (this.remaining <= 0) {
          if (this.stop === 'call' && this.contract.profile.routine !== 'express')
            this.enter('watch', cfg.watch_s)
          else this.stop = 'returning'
        }
        break
      case 'returning': {
        const [x, z] = cfg.meeting_m
        const home = lead.approach(x, z, dt)
        const ready = guard.down || guard.approach(x + cfg.escort_gap_m, z, dt)
        if (home) lead.gesture = 'view'
        if (ready) {
          guard.gesture = 'listen'
          guard.face(Math.atan2(lead.x - guard.x, lead.z - guard.z), dt)
        }
        if (home && ready) {
          this.destination =
            this.random.double() < this.contract.profile.window_chance ? cfg.window_m : cfg.rail_m
          this.enter('meeting', cfg.meet_s)
        }
      }
    }
  }

  private perimeter(dt: number) {
    const guard = this.patrol
    // Finish listening before replying. The interrupted route resumes at the
    // same waypoint, even if the call came while walking between posts.
    if (this.escort.present && this.escort.gesture === 'radio') this.reply = cfg.check_s
    else this.reply = Math.max(0, this.reply - dt)
    if (this.reply > 0) {
      guard.speed = 0
      guard.face(Math.atan2(this.escort.x - guard.x, this.escort.z - guard.z), dt)
      guard.gesture = this.reply > cfg.check_s - cfg.reply_delay_s ? 'listen' : 'radio'
      return
    }
    const [x, z] = cfg.patrol_m[this.waypoint]
    if (this.pause > 0) {
      this.pause -= dt
      guard.face(Math.sin(this.elapsed / cfg.check_s), dt)
      guard.gesture = 'scan'
    } else if (guard.approach(x, z, dt)) {
      this.pause = this.duration(cfg.patrol_pause_s)
      this.waypoint = (this.waypoint + 1) % cfg.patrol_m.length
    }
  }

  /** Clip observed tracks against architecture and nearer bodies. Guard facing is a risk estimate. */
  private survey(game: Game, eye: Vector3, dir: Vector3, person: Subject) {
    person.visible = person.facingObserver = person.seesGlint = false
    if (!game.range?.aiming) return
    if (!person.identified && game.tool !== 'Rifle') return
    const axis = this.direction.subVectors(person.position, eye)
    axis.y += person.height / 2
    const distance = axis.length()
    axis.normalize()
    if (solidDistance(game, eye, axis, distance, terraceCover(game)) < distance - 1e-5) return
    for (const other of this.subjects) {
      if (!other.present || other === person) continue
      const offset = this.offset.subVectors(other.position, eye)
      const along = offset.dot(axis)
      const height = axis.y * along - offset.y
      if (
        along > 0 &&
        along < distance &&
        height >= 0 &&
        height <= other.height &&
        Math.hypot(offset.x - axis.x * along, offset.z - axis.z * along) < cfg.identify_radius_m
      )
        return
    }
    person.visible = true
    person.projectMotion()
    person.facingObserver =
      this.isGuard(person) &&
      -(axis.x * Math.sin(person.yaw) + axis.z * Math.cos(person.yaw)) >
        Math.cos(cfg.guard_half_angle_rad)
    person.seesGlint =
      game.tool === 'Rifle' &&
      person.facingObserver &&
      dir.dot(axis) > Math.cos(duel.lens_angle_rad)
  }

  /** Resolve the closest body under the optics. A nearer subject or solid roof blocks a tag. */
  aim(game: Game) {
    const eye = game.eye,
      dir = game.dir
    this.focused = undefined
    let nearest = Infinity
    for (const person of this.subjects) {
      if (!person.present) {
        person.visible = person.facingObserver = person.seesGlint = false
        continue
      }
      this.survey(game, eye, dir, person)
      const offset = this.offset.subVectors(person.position, eye)
      const t = (offset.x * dir.x + offset.z * dir.z) / (dir.x ** 2 + dir.z ** 2)
      if (!(t > 0 && t < nearest)) continue
      const relative = this.direction.copy(dir).multiplyScalar(t).sub(offset)
      if (
        relative.y < 0 ||
        relative.y > person.height ||
        Math.hypot(relative.x, relative.z) > cfg.identify_radius_m
      )
        continue
      if (solidDistance(game, eye, dir, t, terraceCover(game)) < t - 1e-5) continue
      nearest = t
      this.focused = person
    }
  }

  /** Record a deliberate observation at the instant of the click. */
  record(game: Game) {
    if (this.impostor && (!game.range?.aiming || game.tool !== 'Binoculars')) return
    this.aim(game)
    if (!this.focused) return
    this.focused.identified = true
    if (this.impostor) return this.impostor.record(this.focused)
    if (this.focused === this.principal && this.principal.gesture === 'phone')
      this.callLogged = true
  }

  /** Advance independent routes on the city clock, in seconds. */
  tick(game: Game, dt: number, security?: TerraceSecurity) {
    this.elapsed += dt
    if (!security?.protect(dt)) this.pair(dt)
    else this.impostor?.interrupt()
    if (this.patrol.present && !security?.investigate(dt)) this.perimeter(dt)
    this.aim(game)
    if (security)
      for (const observer of security.observers) observer.person.seesGlint = observer.seesGlint
  }
}
