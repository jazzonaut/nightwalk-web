import { Vector3 as V, Line3 } from 'three'
import { resonance as cfg } from './config.ts'
import { closest } from './routing.ts'
import type { World } from './world.ts'
const { alert: a, exposure: e, warden: w, seeker: s, repel: r, counterplay: c } = cfg
export class Resonance {
  alert = 0
  exposure = 0
  quiet = 0
  calm = 0
  contact = 0
  time = 0
  cooldown = 0
  vulnerability = 0
  locked = false
  penalized = false
  warden?: V
  seekers: { p: V; aim: V; age: number; seen: number; last: V; hunt: number; ping: number }[] = []
  pings: { p: V; life: number; lure: boolean }[] = []
  get vulnerable() {
    return this.vulnerability > 0
  }
  ping(p: V, lure = false) {
    if (!lure) {
      this.alert = Math.min(1, this.alert + a.pickup_increase)
      this.quiet = a.decay_delay
    }
    if (lure && this.pings.filter((q) => q.lure).length >= c.max_active_decoys)
      this.pings.splice(
        this.pings.findLastIndex((q) => q.lure),
        1,
      )
    this.pings.unshift({ p: p.clone(), life: lure ? c.decoy_duration : s.ping_noise_expiry, lure })
  }
  tick(
    dt: number,
    player: V,
    world: World,
    path: V[],
    score: (n: number) => void,
    traffic?: import('./motor.ts').MotorTraffic,
  ) {
    this.time += dt
    this.calm -= dt
    this.quiet -= dt
    this.cooldown -= dt
    this.pings = this.pings.filter((q) => (q.life -= dt) > 0)
    if (this.quiet < 0) this.alert = Math.max(0, this.alert - dt * a.decay_rate)
    if (this.alert >= a.warden_spawn_threshold && this.calm <= 0 && !this.warden)
      this.warden = new V(player.x, w.spawn_height + w.spawn_descent_offset, player.z)
    if (this.alert < a.vulnerability_threshold) this.locked = false
    this.vulnerability -= dt
    let detected = false
    if (this.warden) {
      const core = this.warden
      if (this.alert < a.warden_despawn_threshold || this.calm > 0) {
        core.y += dt * w.departure_speed
        this.seekers = []
        if (core.y > w.spawn_height + w.departure_distance) this.warden = undefined
      } else {
        if (!this.locked && this.alert >= a.vulnerability_threshold) {
          this.locked = true
          this.vulnerability = w.vulnerability_duration
        }
        core.y = Math.max(w.spawn_height, core.y - dt * w.drift_speed * w.descent_speed_multiplier)
        core.add(
          new V(player.x - core.x, 0, player.z - core.z).clampLength(
            0,
            w.drift_speed * dt * (this.vulnerable ? 0.5 : 1),
          ),
        )
        const max =
          this.alert > s.alert_tier_high
            ? s.max_count_high_alert
            : this.alert > s.alert_tier_medium
              ? s.max_count_med_alert
              : s.max_count_low_alert
        if (this.seekers.length < max && this.cooldown <= 0) {
          this.seekers.push({
            p: core.clone(),
            aim: player.clone(),
            age: 0,
            seen: 0,
            last: player.clone(),
            hunt: 0,
            ping: 0,
          })
          this.cooldown = s.dispatch_delay
        }
        this.seekers.forEach((unit, i) => {
          unit.age += dt
          const phase = i * 2.4 + unit.age * s.orbit_speed
          unit.hunt -= dt
          unit.ping -= dt
          const lure = this.pings.find((q) => q.lure)
          const noise = this.pings.filter(
            (q) => !q.lure && q.p.distanceTo(unit.p) < s.noise_pull_max_distance,
          )
          const goal = lure ?? noise[i % noise.length]
          const focus = goal?.p ?? unit.last.clone()
          if (!goal) {
            const elapsed = Math.max(0, s.hunt_duration - unit.hunt)
            const radius =
              unit.hunt > 0 ? elapsed * s.hunt_spiral_expansion : s.idle_patrol_min_radius
            const a = elapsed * s.hunt_spiral_angular_speed + i
            focus.add(new V(Math.cos(a) * radius, 0, Math.sin(a) * radius))
          }
          const dest = focus
            .clone()
            .add(
              new V(Math.cos(phase) * 8, s.hover_height + Math.sin(phase) * 3, Math.sin(phase) * 8),
            )
          unit.p.add(
            dest
              .sub(unit.p)
              .clampLength(
                0,
                dt * (s.travel_speed_low + this.alert * (s.travel_speed_high - s.travel_speed_low)),
              ),
          )
          for (const { box } of world.near) if (box.containsPoint(unit.p)) unit.p.y = box.max.y + 1
          unit.aim
            .copy(focus)
            .add(new V(Math.sin(unit.age * s.sweep_frequency) * 6, 1, Math.cos(phase) * 4))
          const axis = unit.aim.clone().sub(unit.p),
            to = player.clone().sub(unit.p)
          const sees =
            to.length() < s.scan_cone_range &&
            axis.angleTo(to) < (s.scan_cone_angle * Math.PI) / 180 &&
            !traffic?.occludes(unit.p, player) &&
            world.hit(unit.p, to.clone().normalize(), to.length()).distanceTo(player) < 0.1
          unit.seen = sees ? unit.seen + dt : 0
          if (unit.seen > s.detection_grace_period) {
            detected = true
            unit.last.copy(player)
            unit.hunt = s.hunt_duration
            if (unit.ping <= 0) {
              unit.ping = s.detection_ping_cooldown
              this.pings.unshift({ p: player.clone(), life: s.ping_detection_expiry, lure: false })
            }
          }
        })
        const hit =
          this.vulnerable &&
          path.some(
            (p, i) =>
              i > 0 &&
              closest(new Line3(path[i - 1], p), core).distanceTo(core) <
                w.scale * w.core_hit_radius_fraction,
          )
        this.contact = hit
          ? this.contact + dt
          : Math.max(0, this.contact - dt * r.beam_contact_decay_rate)
        if (this.contact >= r.beam_contact_duration) {
          this.contact = 0
          this.calm = r.calm_window
          this.alert = Math.max(0, this.alert - r.alert_drop)
          score(r.score_reward)
          this.vulnerability = 0
        }
      }
    }
    if (detected) {
      this.alert = Math.min(1, this.alert + a.seeker_detection_increase * dt)
      this.quiet = a.decay_delay
      score(-dt * e.score_drain_rate * this.exposure)
    }
    this.exposure = Math.max(0, this.exposure + dt * (detected ? e.rise_rate : -e.fall_rate))
    if (this.exposure < e.max_exposure_reset_threshold) this.penalized = false
    if (this.exposure >= 1 && !this.penalized) {
      score(-e.max_exposure_penalty)
      this.exposure = 1
      this.penalized = true
      this.alert = Math.min(1, this.alert + e.max_exposure_alert_spike)
    }
  }
}
