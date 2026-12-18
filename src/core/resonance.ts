// Resonance mode: noise raises an alert level that summons a warden and its seekers. Seekers
// hunt the player and decoys; holding a beam on a vulnerable warden calms it for points.

import { Line3, Vector3 } from 'three'

import { resonance as settings } from './config.ts'
import type { MotorTraffic } from './motor.ts'
import { closest } from './routing.ts'
import type { World } from './world.ts'

const {
  alert: alertSettings,
  exposure: exposureSettings,
  warden: wardenSettings,
  seeker: seekerSettings,
  repel,
  counterplay,
} = settings

/** Phase offset in radians between neighbouring seekers' orbits. */
const SEEKER_PHASE_SPACING = 2.4

/** Seeker orbit radius and vertical bob around its focus, in metres. */
const ORBIT_RADIUS_M = 8
const ORBIT_BOB_M = 3

/** Searchlight sweep offsets around the focus, in metres. */
const SWEEP_X_M = 6
const SWEEP_Y_M = 1
const SWEEP_Z_M = 4

/** Height in metres a seeker is lifted above a block it has drifted into. */
const ROOF_CLEARANCE_M = 1

/** Distance in metres from the player within which a seeker's sight ray counts as clear. */
const SIGHT_TOLERANCE_M = 0.1

/** Warden drift speed multiplier while vulnerable. */
const VULNERABLE_DRIFT_SCALE = 0.5

/** A seeker drone. Times are seconds; `hunt` and `ping` count down. */
type Seeker = {
  p: Vector3
  /** Point the searchlight aims at. */
  aim: Vector3
  age: number
  /** Seconds the player has been continuously visible. */
  seen: number
  /** Where the player was last seen. */
  last: Vector3
  /** Seconds of hunting left after a sighting. */
  hunt: number
  /** Cooldown before this seeker can raise another detection ping. */
  ping: number
}

/** A noise ping or decoy lure at `p`, expiring after `life` seconds. */
type Ping = { p: Vector3; life: number; lure: boolean }

/** Resonance mode state. `alert` and `exposure` are in [0, 1]; times are seconds. */
export class Resonance {
  alert = 0

  /** Rises while seen; full exposure costs points and spikes the alert. */
  exposure = 0

  /** Seconds before the alert starts decaying. */
  quiet = 0

  /** Seconds the warden stays repelled after the beam calms it. */
  calm = 0

  /** Seconds of beam contact accumulated on the warden. */
  contact = 0

  time = 0

  /** Seconds until the next seeker can be dispatched. */
  cooldown = 0

  /** Seconds the warden remains vulnerable to the beam. */
  vulnerability = 0

  /** Set once the warden has entered its vulnerable phase at this alert level. */
  locked = false

  /** Set after the full-exposure penalty until exposure falls again. */
  penalized = false

  /** Warden core position, present while summoned. */
  warden?: Vector3

  seekers: Seeker[] = []

  pings: Ping[] = []

  get vulnerable() {
    return this.vulnerability > 0
  }

  /**
   * Records a noise at `p` (raising the alert) or, with `lure`, drops a decoy. Only the
   * configured number of decoys stay active; the oldest is replaced.
   */
  ping(p: Vector3, lure = false) {
    if (!lure) {
      this.alert = Math.min(1, this.alert + alertSettings.pickup_increase)
      this.quiet = alertSettings.decay_delay
    }
    if (lure && this.pings.filter((ping) => ping.lure).length >= counterplay.max_active_decoys)
      this.pings.splice(
        this.pings.findLastIndex((ping) => ping.lure),
        1,
      )
    this.pings.unshift({
      p: p.clone(),
      life: lure ? counterplay.decoy_duration : seekerSettings.ping_noise_expiry,
      lure,
    })
  }

  /**
   * Advances the mode by `dt` seconds around `player`. `path` is the active beam, `score`
   * receives point changes and `traffic` can block seeker sight lines.
   */
  tick(
    dt: number,
    player: Vector3,
    world: World,
    path: Vector3[],
    score: (points: number) => void,
    traffic?: MotorTraffic,
  ) {
    this.time += dt
    this.calm -= dt
    this.quiet -= dt
    this.cooldown -= dt
    this.pings = this.pings.filter((ping) => (ping.life -= dt) > 0)
    if (this.quiet < 0) this.alert = Math.max(0, this.alert - dt * alertSettings.decay_rate)
    if (this.alert >= alertSettings.warden_spawn_threshold && this.calm <= 0 && !this.warden)
      this.warden = new Vector3(
        player.x,
        wardenSettings.spawn_height + wardenSettings.spawn_descent_offset,
        player.z,
      )
    if (this.alert < alertSettings.vulnerability_threshold) this.locked = false
    this.vulnerability -= dt

    const detected = this.warden
      ? this.updateWarden(this.warden, dt, player, world, path, score, traffic)
      : false

    // Detection raises the alert and exposure and drains points.
    if (detected) {
      this.alert = Math.min(1, this.alert + alertSettings.seeker_detection_increase * dt)
      this.quiet = alertSettings.decay_delay
      score(-dt * exposureSettings.score_drain_rate * this.exposure)
    }
    this.exposure = Math.max(
      0,
      this.exposure + dt * (detected ? exposureSettings.rise_rate : -exposureSettings.fall_rate),
    )
    if (this.exposure < exposureSettings.max_exposure_reset_threshold) this.penalized = false
    if (this.exposure >= 1 && !this.penalized) {
      score(-exposureSettings.max_exposure_penalty)
      this.exposure = 1
      this.penalized = true
      this.alert = Math.min(1, this.alert + exposureSettings.max_exposure_alert_spike)
    }
  }

  /** Moves the warden and its seekers. Returns whether any seeker detected the player. */
  private updateWarden(
    core: Vector3,
    dt: number,
    player: Vector3,
    world: World,
    path: Vector3[],
    score: (points: number) => void,
    traffic?: MotorTraffic,
  ) {
    // Leave when the alert drops or the warden is calmed.
    if (this.alert < alertSettings.warden_despawn_threshold || this.calm > 0) {
      core.y += dt * wardenSettings.departure_speed
      this.seekers = []
      if (core.y > wardenSettings.spawn_height + wardenSettings.departure_distance)
        this.warden = undefined
      return false
    }

    if (!this.locked && this.alert >= alertSettings.vulnerability_threshold) {
      this.locked = true
      this.vulnerability = wardenSettings.vulnerability_duration
    }

    // Descend to hover height and drift towards the player.
    core.y = Math.max(
      wardenSettings.spawn_height,
      core.y - dt * wardenSettings.drift_speed * wardenSettings.descent_speed_multiplier,
    )
    core.add(
      new Vector3(player.x - core.x, 0, player.z - core.z).clampLength(
        0,
        wardenSettings.drift_speed * dt * (this.vulnerable ? VULNERABLE_DRIFT_SCALE : 1),
      ),
    )

    // Dispatch seekers up to the cap for the current alert tier.
    const maxSeekers =
      this.alert > seekerSettings.alert_tier_high
        ? seekerSettings.max_count_high_alert
        : this.alert > seekerSettings.alert_tier_medium
          ? seekerSettings.max_count_med_alert
          : seekerSettings.max_count_low_alert
    if (this.seekers.length < maxSeekers && this.cooldown <= 0) {
      this.seekers.push({
        p: core.clone(),
        aim: player.clone(),
        age: 0,
        seen: 0,
        last: player.clone(),
        hunt: 0,
        ping: 0,
      })
      this.cooldown = seekerSettings.dispatch_delay
    }

    let detected = false
    for (let i = 0; i < this.seekers.length; i++)
      if (this.updateSeeker(this.seekers[i], i, dt, player, world, traffic)) detected = true

    // Holding the beam on a vulnerable core calms the warden.
    const hit =
      this.vulnerable &&
      path.some(
        (p, i) =>
          i > 0 &&
          closest(new Line3(path[i - 1], p), core).distanceTo(core) <
            wardenSettings.scale * wardenSettings.core_hit_radius_fraction,
      )
    this.contact = hit
      ? this.contact + dt
      : Math.max(0, this.contact - dt * repel.beam_contact_decay_rate)
    if (this.contact >= repel.beam_contact_duration) {
      this.contact = 0
      this.calm = repel.calm_window
      this.alert = Math.max(0, this.alert - repel.alert_drop)
      score(repel.score_reward)
      this.vulnerability = 0
    }
    return detected
  }

  /**
   * Steers seeker `index` towards a decoy, a nearby noise or its last sighting (spiralling out
   * while hunting), sweeps its searchlight and tests whether it sees the player.
   */
  private updateSeeker(
    unit: Seeker,
    index: number,
    dt: number,
    player: Vector3,
    world: World,
    traffic?: MotorTraffic,
  ) {
    unit.age += dt
    const phase = index * SEEKER_PHASE_SPACING + unit.age * seekerSettings.orbit_speed
    unit.hunt -= dt
    unit.ping -= dt

    // Choose what to circle.
    const lure = this.pings.find((ping) => ping.lure)
    const noise = this.pings.filter(
      (ping) => !ping.lure && ping.p.distanceTo(unit.p) < seekerSettings.noise_pull_max_distance,
    )
    const goal = lure ?? noise[index % noise.length]
    const focus = goal?.p ?? unit.last.clone()
    if (!goal) {
      const elapsed = Math.max(0, seekerSettings.hunt_duration - unit.hunt)
      const radius =
        unit.hunt > 0
          ? elapsed * seekerSettings.hunt_spiral_expansion
          : seekerSettings.idle_patrol_min_radius
      const angle = elapsed * seekerSettings.hunt_spiral_angular_speed + index
      focus.add(new Vector3(Math.cos(angle) * radius, 0, Math.sin(angle) * radius))
    }

    // Orbit the focus at hover height, faster at higher alert, staying out of buildings.
    const destination = focus
      .clone()
      .add(
        new Vector3(
          Math.cos(phase) * ORBIT_RADIUS_M,
          seekerSettings.hover_height + Math.sin(phase) * ORBIT_BOB_M,
          Math.sin(phase) * ORBIT_RADIUS_M,
        ),
      )
    unit.p.add(
      destination
        .sub(unit.p)
        .clampLength(
          0,
          dt *
            (seekerSettings.travel_speed_low +
              this.alert * (seekerSettings.travel_speed_high - seekerSettings.travel_speed_low)),
        ),
    )
    for (const { box } of world.near)
      if (box.containsPoint(unit.p)) unit.p.y = box.max.y + ROOF_CLEARANCE_M

    // Sweep the searchlight and test the scan cone and line of sight.
    unit.aim
      .copy(focus)
      .add(
        new Vector3(
          Math.sin(unit.age * seekerSettings.sweep_frequency) * SWEEP_X_M,
          SWEEP_Y_M,
          Math.cos(phase) * SWEEP_Z_M,
        ),
      )
    const axis = unit.aim.clone().sub(unit.p),
      toPlayer = player.clone().sub(unit.p)
    const sees =
      toPlayer.length() < seekerSettings.scan_cone_range &&
      axis.angleTo(toPlayer) < (seekerSettings.scan_cone_angle * Math.PI) / 180 &&
      !traffic?.occludes(unit.p, player) &&
      world.hit(unit.p, toPlayer.clone().normalize(), toPlayer.length()).distanceTo(player) <
        SIGHT_TOLERANCE_M
    unit.seen = sees ? unit.seen + dt : 0
    if (unit.seen <= seekerSettings.detection_grace_period) return false

    unit.last.copy(player)
    unit.hunt = seekerSettings.hunt_duration
    if (unit.ping <= 0) {
      unit.ping = seekerSettings.detection_ping_cooldown
      this.pings.unshift({
        p: player.clone(),
        life: seekerSettings.ping_detection_expiry,
        lure: false,
      })
    }
    return true
  }
}
