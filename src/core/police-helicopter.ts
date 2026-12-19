// Air support follows radio leads. The rendered search cone and acquisition share a single sight ray.
import { type Box3, Vector3 } from 'three'
import { blueHour, police as cfg, duel } from './config.ts'
import { beamSlope, ellipsoid } from './search-drone.ts'
import { solidDistance, terraceCover } from './mission-cover.ts'
import { landingZone, reportedRoof } from './police-route.ts'
import { chunkSize } from './roads.ts'
import type { Game } from './game.ts'

/** A search aircraft. World positions are metres. The pilot has no knowledge outside the beam. */
export class PoliceHelicopter {
  readonly position = new Vector3()
  readonly origin = new Vector3()
  readonly direction = new Vector3(0, -1, 0)
  private readonly previous = new Vector3()
  private readonly delta = new Vector3()
  private readonly lastLit = new Vector3()
  private readonly aim = new Vector3()
  private readonly destination = new Vector3()
  private elapsed = 0
  private sampleIn = 0
  private altitude = 0
  private exposure = 0
  private readonly identify: number
  length = 0
  yaw = 0
  readonly velocity = new Vector3()
  lit = false
  retiring = false
  approach?: { roof: Box3; landing: Vector3 }
  hovering = false
  private retryAt = 0

  /** Commit only after a continuous searchlight identification. Abort on lost contact. */
  prepareDrop(game: Game, eye: Vector3) {
    if (this.hovering || this.retiring) return false
    const roof = this.progress === 1 ? reportedRoof(game, eye) : undefined
    if (!roof || roof !== this.approach?.roof) this.approach = undefined
    if (!roof || game.time < this.retryAt) return false
    if (!this.approach) {
      this.retryAt = game.time + blueHour.reply_delay_s
      const landing = landingZone(game, roof, eye)
      if (landing) this.approach = { roof, landing }
      return false
    }
    const { landing } = this.approach
    if (Math.hypot(eye.x - landing.x, eye.z - landing.z) < blueHour.escort_gap_m) {
      this.approach = undefined
      return false
    }
    return (
      this.position.x === landing.x &&
      this.position.z === landing.z &&
      this.position.y === this.altitude &&
      this.origin.y > landing.y + cfg.hull_radius_m
    )
  }

  constructor(game: Game, point: Vector3) {
    this.identify = blueHour.drone.identify_s * game.contractLevel.blacklist.detection_time_scale
    this.position.copy(point)
    this.position.x += cfg.spawn_m
    this.position.y = this.roof(game, this.position) + cfg.clearance_m
    this.previous.copy(this.position)
    this.origin.copy(this.position)
    this.origin.y -= cfg.hull_radius_m
    this.aim.copy(point)
  }

  get progress() {
    return Math.min(1, this.exposure / this.identify)
  }

  // Include rotor span and one observation interval of travel before moving horizontally.
  private roof(game: Game, p: Vector3) {
    const margin = cfg.hull_radius_m * 4 + cfg.flight_mps * duel.sight_interval_s
    let y = 0
    for (
      let x = Math.floor((p.x - margin) / chunkSize);
      x <= Math.floor((p.x + margin) / chunkSize);
      x++
    )
      for (
        let z = Math.floor((p.z - margin) / chunkSize);
        z <= Math.floor((p.z + margin) / chunkSize);
        z++
      ) {
        const cell = game.world.cells.get(x + ',' + z)
        if (!cell) continue
        for (const group of [cell.blocks, game.world.contacts(cell)])
          for (const { box } of group) {
            if (
              box.max.x >= p.x - margin &&
              box.min.x <= p.x + margin &&
              box.max.z >= p.z - margin &&
              box.min.z <= p.z + margin
            )
              y = Math.max(y, box.max.y)
          }
      }
    for (const box of terraceCover(game)) {
      if (
        box.max.x >= p.x - margin &&
        box.min.x <= p.x + margin &&
        box.max.z >= p.z - margin &&
        box.min.z <= p.z + margin
      )
        y = Math.max(y, box.max.y)
    }
    return Math.max(p.y, y)
  }

  /** Fraction along a moving rifle segment, or infinity after the pilot breaks off. */
  contact(origin: Vector3, delta: Vector3, fraction: number) {
    if (this.retiring) return Infinity
    const step = this.delta
      .subVectors(this.previous, this.position)
      .multiplyScalar(fraction)
      .add(delta)
    const start = this.destination.subVectors(origin, fraction ? this.previous : this.position)
    const r = cfg.hull_radius_m
    return ellipsoid(start, step, 0, 0, 0, r, r, r)
  }

  /** Sweep the reported area. Lamp tracking uses only the last illuminated position. */
  tick(game: Game, focus: Vector3, eye: Vector3, dt: number, fresh = false) {
    this.previous.copy(this.position)
    this.elapsed += dt
    if (this.retiring) {
      this.lit = false
      this.velocity.setScalar(0)
      this.length = this.exposure = 0
      this.position.y += cfg.flight_mps * dt
      return
    }
    const phase = (this.elapsed * 2 * Math.PI) / blueHour.drone.orbit_s
    const destination = this.destination.copy(focus)
    if (this.approach) destination.copy(this.approach.landing)
    else {
      destination.x += Math.cos(phase) * cfg.orbit_m
      destination.z += Math.sin(phase) * cfg.orbit_m
    }
    const step = cfg.flight_mps * dt
    const move = this.delta.subVectors(destination, this.position)
    move.y = 0
    // Ease into a hover instead of stopping at cruising speed above the drop.
    move.clampLength(
      0,
      this.approach ? Math.min(step, move.length() * blueHour.drone.slew_rad_s * dt * 2) : step,
    )
    if (
      this.approach &&
      Math.hypot(destination.x - this.position.x, destination.z - this.position.z) <= step
    )
      move.set(destination.x - this.position.x, 0, destination.z - this.position.z)
    this.sampleIn -= dt
    if (this.sampleIn <= 0) {
      this.sampleIn = duel.sight_interval_s
      const look = this.aim
        .copy(move)
        .normalize()
        .multiplyScalar(cfg.clearance_m)
        .add(this.position)
      look.y = focus.y
      this.altitude =
        Math.max(
          this.roof(game, look),
          this.roof(game, this.aim.set(this.position.x, focus.y, this.position.z)),
        ) + cfg.clearance_m
    }
    if (!this.hovering)
      this.position.y += Math.max(-step, Math.min(step, this.altitude - this.position.y))
    if (this.position.y >= this.altitude - cfg.clearance_m / 2) this.position.add(move)
    if (dt > 0) this.velocity.subVectors(this.position, this.previous).divideScalar(dt)
    this.origin.copy(this.position)
    this.origin.y -= cfg.hull_radius_m
    const aim = this.aim.copy(focus)
    if (this.lit) aim.copy(this.lastLit)
    else if (!fresh) {
      aim.x += cfg.sweep_m * Math.sin(phase * 3)
      aim.z += cfg.sweep_m * Math.sin(phase * 2)
    }
    // Stabilise the lamp against aircraft translation before slewing toward new evidence.
    if (this.lit || fresh)
      this.direction
        .multiplyScalar(this.previous.distanceTo(aim))
        .add(this.previous)
        .sub(this.position)
        .normalize()
    const axis = this.delta.subVectors(aim, this.origin).normalize()
    this.direction.lerp(axis, 1 - Math.exp(-blueHour.drone.slew_rad_s * dt)).normalize()
    const bearing = Math.atan2(this.direction.x, this.direction.z) - this.yaw
    this.yaw +=
      Math.atan2(Math.sin(bearing), Math.cos(bearing)) *
      (1 - Math.exp(-blueHour.drone.slew_rad_s * dt))
    if (this.position.distanceToSquared(eye) > (cfg.beam_range_m + cfg.spawn_m) ** 2) {
      this.lit = false
      this.length = this.exposure = 0
      return
    }
    this.length = solidDistance(
      game,
      this.origin,
      this.direction,
      cfg.beam_range_m,
      terraceCover(game),
    )
    const offset = this.delta.subVectors(eye, this.origin)
    const along = offset.dot(this.direction)
    this.lit =
      along > 0 &&
      along < cfg.beam_range_m &&
      offset.lengthSq() - along * along < (along * beamSlope * blueHour.drone.core_fraction) ** 2
    if (this.lit) {
      const reach = offset.length()
      this.lit =
        solidDistance(game, this.origin, offset.normalize(), reach, terraceCover(game)) >=
        reach - 1e-5
    }
    if (this.lit) this.lastLit.copy(eye)
    this.exposure = this.lit ? this.exposure + dt : 0
  }
}
