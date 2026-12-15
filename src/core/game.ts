import type { Cue } from '../audio/synth.ts'
import { PlayerCamera, eyeHeight } from './player-camera.ts'
import { move } from './movement.ts'
import { Vector3 as V, Line3, Euler, MathUtils } from 'three'
import { resonance, physics, gameplay as cfg, tools, beacons as b, difficulties } from './config.ts'
import { World, pickup, type Site } from './world.ts'
import { cable, blocked, closest, route, type Prism } from './routing.ts'
import { Resonance } from './resonance.ts'
const { flight: f } = physics,
  { zipline: z } = tools
const { scoring: s } = cfg
const { clamp } = MathUtils
const pitchLimit = Math.PI / 2 - physics.movement.pitch_margin
const timestep = 1 / 60
export class Game {
  world = new World()
  readonly cues: Cue[] = []
  thrustTime = 0
  p = new V(0, 2 - physics.body.origin_height, 0)
  readonly eyeHeight = eyeHeight
  camera = new PlayerCamera()
  renderOffset = new V()
  private remainder = 0
  private interpolating = false
  jumpPressed = false
  flightDrain = 0
  velocity = new V()
  yaw = -Math.PI / 4
  pitch = 0
  keys = new Set<string>()
  time = 0
  ground = false
  energy = cfg.energy.max_energy
  flight = false
  get bird() {
    return this.camera.locked
  }
  score = 0
  combo = 1
  delay = 0
  collected = new Set<string>()
  climbed = new Set<string>()
  difficulty = difficulties[1]
  mode?: Resonance
  tool = 0
  light = false
  held = false
  charge = 0
  anchor?: V
  lines: V[][] = []
  ride?: V[]
  index = 0
  speed = 0
  cooldown = 0
  lastCable?: V[]
  detaching = false
  attachFrom = new V()
  attachTime = 0
  completed: { path: V[]; frequency: number; lenses: Prism[] }[] = []
  source?: Site
  prisms: Prism[] = []
  pov?: Prism
  zoom = f.base_fov
  prismFov = f.base_fov
  beam: V[] = []
  flyby?: V[]
  progress = 0
  message = ''
  until = 0
  bursts: { site: Site; start: number }[] = []
  synced = new Set<string>()
  constructor(level = 1, resonance = false) {
    this.difficulty = difficulties[level]
    if (resonance) this.mode = new Resonance()
    this.world.update(this.p)
  }
  get eye() {
    return this.pov?.p.clone() ?? this.p.clone().add(new V(0, this.eyeHeight, 0))
  }
  get dir() {
    return (
      this.pov?.dir.clone() ?? new V(0, 0, -1).applyEuler(new Euler(this.pitch, this.yaw, 0, 'YXZ'))
    )
  }
  get toolName() {
    return ['Spotlight', 'Zipline', 'Prism', 'Decoy'][this.tool]
  }
  get nearby() {
    return this.world.sites.find(
      (q) =>
        q.frequency >= 0 &&
        !this.synced.has(q.id) &&
        q.p.distanceTo(this.p) < b.interaction.activation_distance,
    )
  }
  get hovered() {
    return this.aimedLens(false)
  }
  aimedLens(removing: boolean) {
    if (!this.prisms.length) return undefined
    const eye = this.eye,
      ray = new Line3(eye, this.world.hit(eye, this.dir, b.prism.max_placement_distance))
    return this.prisms
      .filter(
        (q, i) => (!removing || i !== 0) && closest(ray, q.p).distanceTo(q.p) < b.prism.radius,
      )
      .sort((a, b) => a.p.distanceTo(eye) - b.p.distanceTo(eye))[0]
  }
  say(text: string) {
    this.message = text
    this.until = this.time + 2
  }
  award(n: number) {
    if (!this.difficulty.reward) return
    if (n > 0) {
      n = Math.round(n * this.combo * this.difficulty.reward)
      this.combo = Math.min(
        s.combo_max_multiplier * this.difficulty.cap,
        this.combo + s.combo_increment,
      )
      this.delay = s.combo_decay_delay
    }
    this.score = Math.max(0, this.score + n)
    if (Math.abs(n) >= 1) {
      this.say((n > 0 ? '+' : '') + n)
    }
  }
  pay(cost: number) {
    const amount = Math.round(cost * this.difficulty.cost)
    if (this.score < amount) {
      this.say('Need ' + amount + ' points')
      return false
    }
    this.score -= amount
    return true
  }
  look(dx: number, dy: number) {
    if (this.pov) {
      const d = this.pov.dir
      const yaw = Math.atan2(-d.x, -d.z) - dx,
        pitch = clamp(Math.asin(d.y) - dy, -pitchLimit, pitchLimit)
      d.set(0, 0, -1).applyEuler(new Euler(pitch, yaw, 0, 'YXZ'))
      return
    }
    if (this.bird) return this.camera.look(dx, dy)
    this.yaw -= dx
    this.pitch = clamp(this.pitch - dy, -pitchLimit, pitchLimit)
  }
  wheel(step: number) {
    if (this.pov)
      this.zoom = clamp(
        this.zoom + step * b.prism.pov_zoom_step,
        b.prism.pov_min_fov,
        b.prism.pov_max_fov,
      )
    else if (this.bird) this.camera.zoom(step)
    else {
      const options = [0, 1, ...(this.source ? [2] : []), ...(this.mode ? [3] : [])]
      this.tool = options[(options.indexOf(this.tool) + step + options.length) % options.length]
      this.anchor = undefined
      this.light = false
      this.release()
    }
  }
  key(key: string) {
    if (this.flyby) {
      this.flyby = undefined
      return
    }
    if (this.pov) {
      if (key === 'KeyE') this.pov = undefined
      return
    }
    if (key === 'KeyQ' || (this.bird && key === 'Tab')) {
      if (this.bird && !this.camera.overhead) return
      this.flight = false
      this.ride = undefined
      this.velocity.setScalar(0)
      this.camera.toggle(this.yaw, this.pitch)
      return
    }
    if (this.bird) return
    if (key === 'Tab') {
      this.flight = !this.flight
      this.ride = undefined
    }
    if (key === 'Space' && !this.flight) {
      const line = this.ride
      const next = this.tool === 1 ? this.findCable(z.transfer_distance, true) : undefined
      if (line || next) {
        this.ride = next
        if (!next && line) {
          this.lastCable = line
          const i = Math.min(line.length - 2, Math.floor(this.index))
          this.velocity
            .subVectors(line[i + 1], line[i])
            .normalize()
            .multiplyScalar(this.speed)
          this.velocity.y += z.detach_jump_force
          this.cooldown = z.detach_cooldown
          this.ground = false
          this.detaching = true
        }
      } else this.jumpPressed = true
    }
    if (key === 'KeyE') {
      const site = this.nearby
      if (this.hovered) {
        this.pov = this.hovered
        this.prismFov = this.zoom = this.camera.fov
      } else if (this.tool === 1 && this.transferCable()) {
        return
      } else if (site) {
        if (this.source) {
          this.endSync()
          return
        }
        this.cues.push('BeaconActivated')
        this.source = site
        this.tool = 2
        this.light = false
        this.anchor = undefined
        this.pov = { p: site.p.clone().add(new V(0, b.prism.spawn_height, 0)), dir: this.dir }
        this.prisms = [this.pov]
        this.prismFov = this.zoom = this.camera.fov
      }
    }
  }
  endSync() {
    this.source = undefined
    this.prisms = []
    this.beam = []
    this.pov = undefined
    this.tool = 0
  }
  preview() {
    const range =
      this.tool === 1 ? z.max_distance * this.difficulty.range : b.prism.max_placement_distance
    const eye = this.eye,
      d = this.dir
    let point = this.world.hit(eye, d, range)
    const surface = point.distanceTo(eye) < range - 0.001
    if (surface) {
      point.addScaledVector(d, this.tool === 1 ? -0.65 : -b.prism.wall_offset)
      if (this.tool === 1) point.y = Math.max(point.y, 1.65)
    }
    let direction = d
    if (this.tool === 2) {
      if (this.pov && !surface) point = eye.clone().addScaledVector(d, range - 0.1)
      for (let i = 1; i < this.beam.length; i++) {
        const snap = closest(new Line3(this.beam[i - 1], this.beam[i]), point)
        if (snap.distanceTo(point) < b.prism.placement_snap_threshold) {
          point = snap
          if (!this.pov)
            direction = this.beam[i]
              .clone()
              .sub(this.beam[i - 1])
              .normalize()
        }
      }
    }
    const path = this.anchor ? cable(this.anchor, point) : []
    const valid =
      this.tool === 1
        ? surface &&
          (!this.anchor ||
            (point.distanceTo(this.anchor) >= z.min_cable_length &&
              point.distanceTo(this.anchor) <= range &&
              !blocked(this.world, path)))
        : point.distanceTo(eye) > 2 && !this.prisms.some((q) => q.p.distanceTo(point) < 2)
    return { point, path, valid, direction }
  }
  clearInput() {
    this.keys.clear()
    this.cues.length = 0
    this.thrustTime = 0
    this.jumpPressed = false
    this.detaching = false
    this.release()
  }
  release() {
    this.held = false
    this.charge = 0
  }
  click(right = false) {
    if (this.bird || this.flyby) return
    if (right) {
      if (this.pov) {
        this.pov = undefined
        return
      }
      if (this.tool === 1) {
        if (this.anchor) this.anchor = undefined
        else {
          const ray = new Line3(this.eye, this.eye.addScaledVector(this.dir, z.highlight_distance))
          this.lines = this.lines.filter(
            (line) => !line.some((p) => closest(ray, p).distanceTo(p) < 1),
          )
          if (this.ride && !this.lines.includes(this.ride)) this.ride = undefined
        }
      }
      if (this.tool === 2) {
        const q = this.aimedLens(true)
        if (q && q !== this.prisms[0]) {
          this.prisms.splice(this.prisms.indexOf(q), 1)
          this.score += Math.round(b.prism.placement_cost * this.difficulty.cost)
        }
      }
      return
    }
    this.held = true
    if (this.tool === 0) {
      this.light = !this.light
      return
    }
    const { point, path, valid, direction } = this.preview()
    if (!valid) return
    if (this.tool === 1) {
      if (this.lines.length >= this.difficulty.lines) {
        this.say('Cable limit')
        return
      }
      if (!this.anchor) {
        this.anchor = point
        this.cues.push('AnchorPlace')
      } else if (this.pay(z.placement_cost)) {
        this.cues.push('AnchorPlace', 'CableCreated')
        this.lines.push(path)
        this.anchor = undefined
      }
    }
    if (
      this.tool === 2 &&
      (!this.difficulty.cost || this.prisms.length < b.prism.max_prisms) &&
      this.pay(b.prism.placement_cost)
    ) {
      const lens = { p: point, dir: direction }
      this.cues.push('PrismPlace')
      this.prisms.push(lens)
      if (this.pov) this.pov = lens
    }
  }
  private transferCable() {
    const next = this.findCable(z.transfer_distance, true)
    if (!next) return false
    this.ride = next
    return true
  }
  findCable(range: number, aimed = false) {
    if (!this.lines.length) return
    const eye = this.eye
    const aim = aimed
      ? new Line3(eye, eye.clone().addScaledVector(this.dir, z.highlight_distance))
      : undefined
    const segment = new Line3(),
      point = new V()
    let best: V[] | undefined
    for (const line of this.lines) {
      if (line === this.ride || (!aimed && this.cooldown > 0 && line === this.lastCable)) continue
      if (aim && !line.some((p) => closest(aim, p).distanceTo(p) < 1)) continue
      for (let i = 0; i < line.length - 1; i++) {
        segment.set(line[i], line[i + 1])
        const t = segment.closestPointToPointParameter(eye, true)
        const dist = segment.at(t, point).distanceTo(eye)
        if (dist >= range) continue
        range = dist
        this.index = i + t
        best = line
        this.speed = 0
      }
    }
    if (best) {
      this.lastCable = undefined
      this.attachFrom.copy(this.p)
      this.attachTime = 0
    }
    return best
  }
  /** Fixed simulation with interpolated camera translation on faster displays. */
  advance(dt: number) {
    this.interpolating = true
    this.remainder += Math.min(dt, 0.1)
    while (this.remainder + 1e-10 >= timestep) {
      this.renderOffset.copy(this.p)
      this.tick(timestep)
      this.renderOffset.sub(this.p)
      this.remainder -= timestep
    }
  }
  get interpolationLag() {
    return this.interpolating ? clamp(1 - this.remainder / timestep, 0, 1) : 0
  }
  tick(dt: number) {
    this.time += dt
    this.delay -= dt
    while (
      this.bursts.length &&
      this.time - this.bursts[0].start >= cfg.collectibles.particle_duration
    )
      this.bursts.shift()
    if (this.delay < 0) this.combo = Math.max(1, this.combo - s.combo_decay_rate * dt)
    if (this.flyby) return
    this.camera.update(dt)
    if (this.pov) this.prismFov = MathUtils.lerp(this.prismFov, this.zoom, Math.min(1, 10 * dt))
    if (!this.bird && !this.pov) {
      this.world.update(this.p)
      move(this, dt)
      this.camera.updateFov(dt, this.flight ? this.velocity.length() : 0)
    }
    this.thrustTime =
      !this.bird &&
      !this.pov &&
      !this.flight &&
      !this.ground &&
      !this.ride &&
      this.keys.has('Space') &&
      this.energy > 0
        ? this.thrustTime + dt
        : 0
    this.jumpPressed = false
    this.detaching = false
    this.world.update(this.pov?.p ?? this.p)
    for (const q of this.world.sites) {
      if (
        Math.abs(q.p.x - this.p.x) > 6 ||
        Math.abs(q.p.z - this.p.z) > 4 ||
        q.frequency >= 0 ||
        this.collected.has(q.id)
      )
        continue
      const pos = pickup(q)
      if (pos.distanceTo(this.p.clone().add(new V(0, 1.8, 0))) < 2) {
        this.cues.push('Collectible')
        this.collected.add(q.id)
        this.bursts.push({ site: q, start: this.time })
        this.mode?.ping(pos)
        this.award(
          q.p.y
            ? cfg.collectibles.base_points + q.p.y * cfg.collectibles.height_bonus_multiplier
            : cfg.collectibles.empty_plot_points,
        )
      }
    }
    if (this.source) {
      const result = route(this.world, this.source, this.prisms, this.synced)
      this.beam = result.points
      if (result.target) {
        const dist = this.beam.reduce(
          (sum, p, i) => sum + (i ? p.distanceTo(this.beam[i - 1]) : 0),
          0,
        )
        this.award(
          b.rewards.base_points +
            Math.floor(dist * b.rewards.distance_bonus) +
            (b.prism.max_prisms - result.used.size) * b.rewards.prism_bonus,
        )
        this.cues.push('BeaconSync')
        this.synced.add(this.source.id)
        this.synced.add(result.target.id)
        this.completed.push({
          path: this.beam,
          frequency: this.source.frequency,
          lenses: [...result.used],
        })
        this.flyby = this.beam
        this.progress = 0
        this.endSync()
      }
    }
    if (this.mode) {
      if (this.held && (this.tool === 3 || (this.tool === 0 && this.light))) {
        this.charge += dt
        if (
          this.charge >=
          (this.tool === 3
            ? tools.decoy.charge_time
            : resonance.counterplay.spotlight_lure_charge_time)
        ) {
          this.mode.ping(this.world.hit(this.eye, this.dir, tools.decoy.range), true)
          this.say('Decoy active')
          this.release()
        }
      }
      this.mode.tick(dt, this.p, this.world, this.beam, (n) => this.award(n))
    }
  }
}
