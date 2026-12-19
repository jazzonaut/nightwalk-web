// Blue Hour's airborne observer. The cone, contact timer and radio use simulation seconds.
import { Vector3 } from 'three'
import { contracts, awareness, blacklist, blueHour } from './config.ts'

import type { Game } from './game.ts'
import { solidDistance, terraceCover } from './mission-cover.ts'
import type { Lead } from './security-observer.ts'

const cfg = blueHour.drone
const site = blueHour.deployment
const roofs = [...site.search_m, site.start_m]
const tau = 2 * Math.PI

/** Tangent of the outer beam half angle. Shared by the sensor and projected light. */
export const beamSlope = Math.tan(cfg.half_angle_rad)

/** First contact fraction of a relative segment with an aircraft ellipsoid, in metres. */
export function ellipsoid(
  start: Vector3,
  step: Vector3,
  x: number,
  y: number,
  z: number,
  rx: number,
  ry: number,
  rz: number,
) {
  const ox = (start.x - x) / rx,
    oy = (start.y - y) / ry,
    oz = (start.z - z) / rz
  const dx = step.x / rx,
    dy = step.y / ry,
    dz = step.z / rz
  const c = ox * ox + oy * oy + oz * oz - 1
  if (c <= 0) return 0
  const a = dx * dx + dy * dy + dz * dz
  const b = ox * dx + oy * dy + oz * dz
  const disc = b * b - a * c
  if (b >= 0 || disc < 0) return Infinity
  return (-b - Math.sqrt(disc)) / a
}

const up = new Vector3(0, 1, 0)

/** A single roaming searchlight. Positions are world metres and direction is a unit vector. */
export class SearchDrone {
  readonly origin = new Vector3()
  readonly direction = new Vector3()
  private readonly previous = new Vector3()
  private readonly velocity = new Vector3()
  private readonly relative = new Vector3()
  private readonly step = new Vector3()
  down = false
  crashed = false
  fallSeconds = 0
  private readonly aim = new Vector3()
  private readonly turn = new Vector3()
  private readonly eye = new Vector3()
  private readonly ray = new Vector3()
  private readonly last = new Vector3()
  private readonly exit = new Vector3()
  private pursuing = false
  private time = 0
  private until = 0
  private pending?: Lead
  private delivery = 0
  private cooldown = 0
  private exposure = 0
  private reacquire = 0
  private readonly inspected = new WeakSet<Vector3[]>()
  lit = false

  private readonly noticeSeconds: number
  private readonly identifySeconds: number

  private readonly firstRoof: number

  private readonly roofs: number[][]
  private readonly centre: number[]
  constructor(
    detectionScale: number,
    contract: number,
    venue?: (typeof contracts.sites)[number],
    height = contracts.drone_altitude_m,
  ) {
    this.roofs = venue ? [venue.exit_m, venue.start_m] : roofs
    this.centre = venue
      ? [venue.start_m[0], venue.start_m[1] + height, venue.start_m[2]]
      : cfg.centre_m
    // Start one patrol stop ahead of the rotating insertion roof.
    this.firstRoof = venue ? 0 : (contract - 1) % roofs.length
    this.noticeSeconds = blueHour.security.notice_s * detectionScale
    this.identifySeconds = cfg.identify_s * detectionScale
    this.fly()
    this.previous.copy(this.origin)
    this.direction.fromArray(this.roofs[this.firstRoof]).sub(this.origin).normalize()
  }

  /** Fraction of uninterrupted exposure required to report a sighting. */
  get progress() {
    return Math.min(1, this.exposure / this.identifySeconds)
  }

  /** A radio call redirects the gimbal towards the last reported location only. */
  investigate(lead: Lead) {
    if (this.down || this.lit || lead.cause === 'near-pass' || lead.cause === 'impact') return
    this.last.copy(lead.point)
    if (this.pursuing) this.chooseExit()
    this.until = this.time + blueHour.security.search_s
  }

  /** Sweep towards the nearest alternative roof from reported evidence only. */
  private chooseExit() {
    let nearest = Infinity
    this.exit.copy(this.last)
    for (const roof of this.roofs) {
      const distance = this.ray.fromArray(roof).distanceTo(this.last)
      if (distance > site.escape_radius_m && distance < nearest) {
        this.exit.copy(this.ray)
        nearest = distance
      }
    }
  }

  /** First swept rifle contact with the lamp, hull or fans. Values above one miss the step. */
  contact(origin: Vector3, delta: Vector3, fraction: number) {
    if (this.down) return Infinity
    const start = this.relative.subVectors(origin, this.previous)
    const step = this.step
      .subVectors(this.previous, this.origin)
      .multiplyScalar(fraction)
      .add(delta)
    const lens = this.direction
    const radius = cfg.lamp_radius_m
    const offset = -cfg.lamp_length_m / 2
    const lamp = ellipsoid(
      start,
      step,
      lens.x * offset,
      lens.y * offset,
      lens.z * offset,
      radius,
      radius,
      radius,
    )
    const yaw = -Math.atan2(lens.x, lens.z)
    start.applyAxisAngle(up, yaw)
    step.applyAxisAngle(up, yaw)
    const fan = cfg.fan_radius_m + cfg.fan_rim_m
    return Math.min(
      lamp,
      ellipsoid(start, step, 0, cfg.hull_y_m, 0, cfg.hull_rx_m, cfg.hull_ry_m, cfg.hull_rz_m),
      ellipsoid(start, step, -cfg.fan_offset_m, cfg.fan_y_m, 0, fan, cfg.fan_rim_m, fan),
      ellipsoid(start, step, cfg.fan_offset_m, cfg.fan_y_m, 0, fan, cfg.fan_rim_m, fan),
    )
  }

  /** Cut power and unsent radio traffic while retaining the orbital velocity in m/s. */
  destroy() {
    this.down = true
    this.proximity = 0
    this.lit = false
    this.pending = undefined
    this.exposure = 0
    const rate = tau / cfg.orbit_s
    const angle = rate * this.time
    this.velocity
      .set(
        cfg.orbit_m[0] * Math.cos(angle),
        2 * cfg.bob_m * Math.cos(2 * angle),
        cfg.orbit_m[1] * Math.sin(angle),
      )
      .multiplyScalar(rate)
  }

  private fall(game: Game, dt: number) {
    this.fallSeconds += dt
    if (this.crashed || !dt) return
    const step = this.step.copy(this.velocity).multiplyScalar(dt)
    step.y -= (blacklist.gravity_mps2 * dt * dt) / 2
    this.velocity.y -= blacklist.gravity_mps2 * dt
    const length = step.length()
    const distance = solidDistance(game, this.origin, step.normalize(), length, terraceCover(game))
    this.origin.addScaledVector(step, distance)
    // A clear ray can round a few ulps short of its requested endpoint.
    if (distance < length - 1e-6 || this.origin.y <= 0) {
      this.crashed = true
      if (game.eye.distanceToSquared(this.origin) < cfg.rotor_range_m ** 2)
        game.cues.push('Clatter')
    }
  }

  private fly() {
    const angle = (tau * this.time) / cfg.orbit_s
    const [x, y, z] = this.centre
    this.origin.set(
      x + cfg.orbit_m[0] * Math.sin(angle),
      y + cfg.bob_m * Math.sin(2 * angle),
      z - cfg.orbit_m[1] * Math.cos(angle),
    )
  }

  private sweep(dt: number) {
    const leg = this.time / cfg.dwell_s
    const phase = tau * leg
    const aim = this.aim
    if (this.time < this.until) {
      aim.copy(this.last)
      if (this.pursuing && !this.lit) {
        const elapsed = blueHour.security.search_s - (this.until - this.time)
        aim.lerp(
          this.exit,
          Math.max(
            0,
            (elapsed - blueHour.reply_delay_s) /
              (blueHour.security.search_s - blueHour.reply_delay_s),
          ),
        )
      }
    } else aim.fromArray(this.roofs[(this.firstRoof + Math.floor(leg)) % this.roofs.length])
    if (this.exposure < this.noticeSeconds || this.time < this.cooldown) {
      const radius =
        this.time < this.until
          ? cfg.sweep_m * (1 - (this.until - this.time) / blueHour.security.search_s)
          : cfg.sweep_m
      // Slow the gimbal around the centre of each roof before the return sweep.
      const sweep = Math.sin(phase) ** 3
      aim.x += radius * sweep
      aim.z += radius * sweep * Math.cos(phase)
    }
    aim.sub(this.origin)
    if (!aim.lengthSq()) return
    aim.normalize()
    const angle = this.direction.angleTo(aim)
    if (angle <= cfg.slew_rad_s * dt) this.direction.copy(aim)
    else {
      const axis = this.turn.crossVectors(this.direction, aim)
      if (axis.lengthSq() < 1e-12) axis.set(-this.direction.z, 0, this.direction.x)
      if (!axis.lengthSq()) axis.set(1, 0, 0)
      this.direction.applyAxisAngle(axis.normalize(), cfg.slew_rad_s * dt).normalize()
    }
  }

  /** Unobstructed approach to the inner beam, from zero at the warning margin to one inside. */
  proximity = 0

  private beamDistance(game: Game, point: Vector3, margin: number) {
    if (this.down) return Infinity
    const ray = this.ray.subVectors(point, this.origin)
    const along = ray.dot(this.direction)
    if (along <= 0 || along >= cfg.range_m) return Infinity
    const gap =
      Math.sqrt(Math.max(0, ray.lengthSq() - along ** 2)) - along * beamSlope * cfg.core_fraction
    if (gap > margin) return Infinity
    const length = ray.length()
    return solidDistance(game, this.origin, ray.normalize(), length, terraceCover(game)) >=
      length - 1e-5
      ? gap
      : Infinity
  }

  /** Only the bright inner cone identifies subjects. Test the actual surface before accepting. */
  illuminates(game: Game, point: Vector3) {
    return this.beamDistance(game, point, 0) <= 0
  }

  private queue(point: Vector3, cause: 'movement' | 'cable', time: number) {
    this.pending = { cause, time, source: 'drone', confidence: 'suspicious', point: point.clone() }
    this.delivery = this.time + blueHour.reply_delay_s
    this.cooldown = this.time + blueHour.security.search_s
  }

  private inspectLines(game: Game, lines: readonly Vector3[][]) {
    for (const line of lines) {
      if (this.inspected.has(line)) continue
      const end = line[line.length - 1]
      const visible = this.illuminates(game, end)
        ? end
        : this.illuminates(game, line[0])
          ? line[0]
          : undefined
      if (!visible) continue
      this.inspected.add(line)
      // Only report the illuminated anchor, even when the player has already left.
      this.last.copy(visible)
      if (this.pursuing) this.chooseExit()
      this.until = this.time + blueHour.security.search_s
      this.queue(visible, 'cable', game.time)
      return
    }
  }

  /** Advance the search, returning a single delayed snapshot when its transmission finishes. */
  tick(game: Game, lines: readonly Vector3[][], dt: number) {
    if (this.down) {
      this.fall(game, dt)
      return
    }
    this.previous.copy(this.origin)
    if (!this.pursuing && game.range?.deployment?.escaping) {
      this.pursuing = true
      this.chooseExit()
    }
    this.time += dt
    this.fly()
    this.sweep(dt)
    this.eye.copy(game.position)
    this.eye.y += game.eyeHeight
    const gap = this.beamDistance(game, this.eye, awareness.beam_margin_m)
    this.proximity = 1 - Math.min(1, Math.max(0, gap / awareness.beam_margin_m))
    this.lit = gap <= 0
    if (this.lit) {
      this.exposure += dt
      // Ignore passing glimpses. Correct on discrete sightings so lateral movement can break contact.
      if (
        this.exposure >= this.noticeSeconds &&
        this.time >= this.reacquire &&
        this.time >= this.cooldown
      ) {
        this.last.copy(this.eye)
        if (this.pursuing) this.chooseExit()
        this.reacquire = this.time + this.noticeSeconds
        this.until = this.time + blueHour.security.search_s
      }
      if (this.progress === 1 && this.time >= this.cooldown && !this.pending)
        this.queue(this.eye, 'movement', game.time)
    } else {
      this.exposure = 0
      if (this.time >= this.cooldown && !this.pending) this.inspectLines(game, lines)
    }
    if (!this.pending || this.time < this.delivery) return
    const report = this.pending
    this.pending = undefined
    // Once the team has the location, resume the route instead of pinning an unarmed player forever.
    if (!this.pursuing && report.cause === 'movement') this.until = this.time
    return report
  }
}
