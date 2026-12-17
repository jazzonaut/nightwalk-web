import { nearestRefuge, seatAt } from './refuges.ts'
import { audio } from './config.ts'
import { VerticalTravel } from './skywalks.ts'
import { Traffic } from './traffic.ts'
import { StreetPlay } from './streetPlay.ts'
import type { Cue } from '../audio/synth.ts'
import { PlayerCamera, eyeHeight } from './player-camera.ts'
import { move } from './movement.ts'
import { Vector3 as V, Line3, Ray, Euler, MathUtils } from 'three'
import { physics, worldgen, gameplay as cfg, tools, beacons as b, difficulties } from './config.ts'
import { updateRoom, type Room } from './interior.ts'
import { World, pickup, type Site } from './world.ts'
import {
  cable,
  blocked,
  prismPlacement,
  pickPrism,
  sightDistance,
  route,
  type Prism,
} from './routing.ts'
import { Resonance } from './resonance.ts'
const { flight: f } = physics,
  { zipline: z } = tools
const { scoring: s } = cfg
const { clamp } = MathUtils
const pitchLimit = Math.PI / 2 - physics.movement.pitch_margin
export const timestep = 1 / 60
const baseTools = ['', 'Spotlight', 'Prism', 'Zipline'] as const
const resonanceTools = [...baseTools, 'Decoy'] as const
type Tool = (typeof resonanceTools)[number]
export class Game {
  vertical = new VerticalTravel()
  walkingOnly = false
  street = new StreetPlay()
  aircraft = new Traffic()
  railTime = 0
  room?: Room
  world: World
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
  yaw: number
  pitch: number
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
  tool: Tool = ''
  rotating?: Prism
  private chargePoint?: V
  get light() {
    return this.tool === 'Spotlight' && !this.pov && !this.bird
  }
  held = false
  charge = 0
  anchor?: { point: V; normal: V }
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
    this.world = new World()
    this.street.traffic.world = this.world
    const [x, z, yaw, pitch] = worldgen.waterways.spawn
    this.p.set(x, this.p.y, z)
    this.yaw = yaw
    this.pitch = pitch
    this.difficulty = difficulties[level]
    if (resonance) this.mode = new Resonance()
    this.world.update(this.p)
  }
  resting?: V
  immersive = false
  walkingMotion = true
  lastStep = -Infinity
  footprint = new V()
  private footEase = 0
  private landing = 0
  private stride = 0
  get seat() {
    if (
      !this.ground ||
      this.flight ||
      this.bird ||
      this.pov ||
      this.ride ||
      this.street.aboard ||
      this.street.waiting ||
      this.flyby
    )
      return
    return this.vertical.bench(this) ?? seatAt(nearestRefuge(this.world, this.p), this.p)
  }
  get walkOffset() {
    if (
      !this.walkingMotion ||
      this.vertical.riding ||
      this.resting ||
      this.street.aboard ||
      !this.ground
    )
      return 0
    return (
      cfg.on_foot.bob_m *
        this.stride *
        Math.sin((Math.PI * 2 * (this.time - this.lastStepOrStart)) / this.interval) -
      this.landing +
      this.footEase
    )
  }
  private get lastStepOrStart() {
    return Number.isFinite(this.lastStep) ? this.lastStep : 0
  }
  private get interval() {
    const s = audio.sfx.player
    return s.footstep_interval / (this.velocity.length() > 8 ? s.run_pitch_multiplier : 1)
  }
  private walk(dt: number) {
    if (this.resting && !this.seat) this.resting = undefined
    const grounded = this.ground,
      fall = -this.velocity.y
    const oldY = this.p.y
    if (!this.resting) move(this, dt)
    // Smooth only small grounded transitions. Keep actual collision contacts
    // on the treads and clamp the visual lag to a single step.
    const delta = oldY - this.p.y
    const step = worldgen.skywalks.level_height_m / (2 * worldgen.skywalks.treads_per_flight)
    this.footEase =
      grounded && this.ground && Math.abs(delta) <= step + 0.001
        ? clamp(
            (this.footEase + delta) *
              Math.exp((-dt * physics.movement.walk_speed) / physics.body.radius),
            -step,
            step,
          )
        : 0
    const walking =
      this.ground && !this.flight && !this.ride && !this.resting && this.velocity.length() > 1
    const decay = Math.exp(-dt / cfg.on_foot.settle_seconds)
    this.stride = walking ? 1 : this.stride * decay
    this.landing *= decay
    const landed = !grounded && this.ground && fall > 1
    if (landed) this.landing = cfg.on_foot.landing_m * Math.min(1, fall / 10)
    if (landed || (walking && this.time - this.lastStep >= this.interval)) {
      this.lastStep = this.time
      this.footprint.copy(this.p)
    }
  }
  get eye() {
    if (this.resting) return this.resting.clone().add(new V(0, cfg.on_foot.seated_eye_m, 0))
    return this.pov?.p.clone() ?? this.p.clone().add(new V(0, this.eyeHeight, 0))
  }
  get dir() {
    return (
      this.pov?.dir.clone() ?? new V(0, 0, -1).applyEuler(new Euler(this.pitch, this.yaw, 0, 'YXZ'))
    )
  }
  get nearby() {
    let nearest: Site | undefined,
      range = b.interaction.activation_distance
    for (const site of this.world.sites) {
      if (site.frequency < 0 || this.synced.has(site.id)) continue
      const distance = site.p.distanceTo(this.p)
      if (distance < range) {
        range = distance
        nearest = site
      }
    }
    return nearest
  }
  get hoveredDecoy() {
    if (this.tool !== 'Decoy' || !this.mode || this.pov || !this.mode.pings.length) return
    const ray = new Ray(this.eye, this.dir)
    let reach = this.world.hit(ray.origin, ray.direction, tools.decoy.range).distanceTo(ray.origin)
    let selected: Resonance['pings'][number] | undefined
    for (const ping of this.mode.pings) {
      if (!ping.lure || ray.distanceToPoint(ping.p) > 1.2) continue
      const distance = ray.origin.distanceTo(ping.p)
      if (distance <= reach) {
        reach = distance
        selected = ping
      }
    }
    return selected
  }
  get hovered() {
    if (this.pov || !this.prisms.length) return
    const eye = this.eye,
      d = this.dir
    return pickPrism(
      this.prisms,
      eye,
      d,
      this.world.hit(eye, d, b.prism.max_placement_distance).distanceTo(eye),
    )
  }
  get hoveredCable() {
    if (this.tool !== 'Zipline' || this.pov || !this.lines.length) return
    const ray = new Ray(this.eye, this.dir),
      point = new V(),
      segment = new Line3()
    const range = this.world
      .hit(ray.origin, ray.direction, z.highlight_distance)
      .distanceTo(ray.origin)
    let nearest = Infinity,
      selected: V[] | undefined
    for (const line of this.lines)
      for (let i = 1; i < line.length; i++) {
        segment.set(line[i - 1], line[i])
        if (sightDistance(ray, range, segment, point) > 0.4) continue
        const dist = point.distanceToSquared(ray.origin)
        if (dist < nearest) {
          nearest = dist
          selected = line
        }
      }
    return selected
  }
  private get prismAvailable() {
    return !this.difficulty.cost || this.prisms.length < b.prism.max_prisms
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
  private cost(base: number) {
    return Math.trunc(base * this.difficulty.cost)
  }
  pay(cost: number) {
    const amount = this.cost(cost)
    if (this.score < amount) {
      this.say('Need ' + amount + ' points')
      return false
    }
    this.score -= amount
    return true
  }
  look(dx: number, dy: number) {
    if (this.street.aboard) return
    const lens = this.pov ?? this.rotating
    if (lens) {
      const d = lens.dir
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
    if (this.vertical.riding || (step && this.vertical.select(this, Math.sign(step)))) return
    if (this.street.aboard) return
    if (this.pov)
      this.zoom = clamp(
        this.zoom + step * b.prism.pov_zoom_step,
        b.prism.pov_min_fov,
        b.prism.pov_max_fov,
      )
    else if (this.bird) this.camera.zoom(step)
    else {
      const options: readonly Tool[] = this.mode ? resonanceTools : baseTools
      this.tool = options[(options.indexOf(this.tool) + step + options.length) % options.length]
      this.anchor = undefined
      this.release()
    }
  }
  key(key: string) {
    if (key === 'KeyH') {
      this.immersive = !this.immersive
      return
    }
    if (this.vertical.riding) return
    if (key === 'KeyK') {
      this.vertical.select(this, 1)
      return
    }
    if (key === 'KeyL') {
      this.vertical.use(this)
      return
    }
    if (key === 'KeyV' && !this.street.aboard && !this.bird && !this.pov && !this.flyby) {
      if (this.flight || !this.ground) {
        this.say('Land to change walking mode')
        return
      }
      this.walkingOnly = !this.walkingOnly
      this.say(
        this.walkingOnly ? 'Walking only · Flight and jetpack off' : 'Flight and jetpack available',
      )
      return
    }
    if (key === 'KeyJ') {
      this.walkingMotion = !this.walkingMotion
      this.say(this.walkingMotion ? 'Walking motion on' : 'Walking motion off')
      return
    }
    if (this.resting) {
      if (!key) return
      this.resting = undefined
      if (key === 'KeyX') return
    }
    if (key === 'KeyX') {
      const place = this.seat
      if (place) {
        this.release()
        this.velocity.setScalar(0)
        this.resting = place.seat
        this.renderOffset.setScalar(0)
        this.yaw = this.vertical.bench(this)
          ? (place.side * Math.PI) / 2
          : -place.side * Math.PI * 0.7
        this.pitch = -0.13
      }
      return
    }
    if (this.flyby) {
      this.flyby = undefined
      return
    }
    if (this.pov) {
      if (key === 'KeyE' || key === 'Escape') this.pov = undefined
      return
    }
    if (!this.bird && this.street.key(this, key)) return
    if (key === 'KeyQ' || (this.bird && key === 'Tab')) {
      if (this.bird && !this.camera.overhead) return
      this.flight = false
      this.ride = undefined
      this.velocity.setScalar(0)
      this.release()
      this.camera.toggle(this.yaw, this.pitch)
      return
    }
    if (this.bird) return
    if (key === 'Tab') {
      if (this.walkingOnly) {
        this.say('Walking only')
        return
      }
      this.flight = !this.flight
      this.ride = undefined
    }
    if (key === 'Space' && !this.flight) {
      const line = this.ride
      const next = this.tool === 'Zipline' ? this.findCable(z.transfer_distance, true) : undefined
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
      const lens = this.hovered
      if (lens) {
        this.release()
        this.pov = lens
        this.prismFov = this.zoom = this.camera.fov
      } else if (this.tool === 'Zipline' && this.transferCable()) {
        return
      } else if (site) {
        if (this.source?.id === site.id) return this.endSync()
        if (!this.prismAvailable) return this.say('Prism limit')
        if (!this.pay(b.prism.placement_cost)) return
        this.release()
        this.cues.push('BeaconActivated')
        this.source = site
        this.tool = 'Prism'
        this.anchor = undefined
        const dir = site.p.clone().sub(this.p).setY(0)
        if (dir.lengthSq() <= 0.01) dir.set(0, 0, -1)
        else dir.normalize()
        this.pov = { p: site.p.clone().add(new V(0, b.prism.spawn_height, 0)), dir }
        this.prisms.push(this.pov)
        this.prismFov = this.zoom = this.camera.fov
        this.beam = route(this.world, site, this.prisms, this.synced).points
      }
    }
  }
  endSync() {
    this.source = undefined
    this.beam = []
    this.pov = undefined
    this.release()
  }
  toolTarget() {
    const range =
      this.tool === 'Zipline'
        ? z.max_distance * this.difficulty.range
        : this.tool === 'Prism'
          ? b.prism.max_placement_distance
          : tools.decoy.range
    const eye = this.eye,
      d = this.dir,
      normal = new V()
    const point = this.world.hit(eye, d, range, normal)
    return { point, normal, range, eye, d }
  }
  preview() {
    const { point, normal, range, eye, d } = this.toolTarget()
    if (this.tool === 'Prism') {
      const placement = prismPlacement(eye, d, point, normal, this.beam)
      const cost = this.cost(b.prism.placement_cost)
      const reason = !this.prismAvailable
        ? 'Prism limit'
        : this.score < cost
          ? 'Need ' + cost + ' points'
          : !placement.valid
            ? 'Aim at a surface or beam within ' + range + ' m'
            : this.prisms.some((q) => q.p.distanceTo(placement.point) < 2)
              ? 'Too close to another prism'
              : ''
      return { ...placement, path: [], normal, obstructed: false, valid: !reason, reason, range }
    }
    const surface = normal.lengthSq() > 0
    const aim = 'Aim at a solid surface within ' + range + ' m'
    if (this.tool !== 'Zipline') {
      point.addScaledVector(normal, 0.1)
      return {
        point,
        normal,
        path: [],
        valid: surface,
        reason: surface ? '' : aim,
        range,
        obstructed: false,
        direction: d,
      }
    }
    const anchor = this.anchor
    const span = anchor?.point.distanceTo(point) ?? 0
    const cost = this.cost(z.placement_cost)
    let reason =
      this.lines.length >= this.difficulty.lines
        ? 'Cable limit'
        : this.score < cost
          ? 'Need ' + cost + ' points'
          : !surface
            ? aim
            : anchor && span < z.min_cable_length
              ? 'Anchors too close · Minimum ' + z.min_cable_length + ' m'
              : span > range
                ? 'Cable too long · Maximum ' + range + ' m'
                : ''
    const path = !reason && anchor ? cable(anchor.point, point) : []
    const obstructed = !!anchor && !reason && blocked(this.world, path, anchor.normal, normal)
    if (obstructed) reason = 'Cable obstructed'
    return { point, normal, path, valid: !reason, reason, range, obstructed, direction: d }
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
    this.rotating = undefined
    this.chargePoint = undefined
    this.charge = 0
  }
  click(right = false) {
    if (this.vertical.riding || this.resting || this.street.aboard || this.bird || this.flyby)
      return
    if (this.pov) {
      if (right) this.pov = undefined
      return
    }
    if (this.tool === 'Zipline') {
      const line = this.hoveredCable
      if (right) {
        if (line) {
          this.lines.splice(this.lines.indexOf(line), 1)
          if (this.ride === line) this.ride = undefined
        } else this.anchor = undefined
        return
      }
      if (line) return
      const { point, normal, path, reason } = this.preview()
      if (reason) return this.say(reason)
      if (!this.anchor) {
        this.anchor = { point, normal }
        this.cues.push('AnchorPlace')
      } else if (this.pay(z.placement_cost)) {
        this.lines.push(path)
        this.cues.push('AnchorPlace', 'CableCreated')
        this.anchor = undefined
      }
    } else if (this.tool === 'Prism') {
      const lens = this.hovered
      if (lens) {
        if (right) {
          this.release()
          this.prisms.splice(this.prisms.indexOf(lens), 1)
        } else this.rotating = lens
        return
      }
      if (right) return
      const { point, direction, reason } = this.preview()
      if (reason) return this.say(reason)
      if (this.pay(b.prism.placement_cost)) {
        this.cues.push('PrismPlace')
        this.prisms.push({ p: point, dir: direction })
      }
    } else if (this.mode && this.tool === 'Decoy') {
      const ping = this.hoveredDecoy
      if (right) {
        this.release()
        if (ping) this.mode.pings.splice(this.mode.pings.indexOf(ping), 1)
      } else if (!ping) {
        this.held = true
        const { reason } = this.preview()
        if (reason) this.say(reason)
      }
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
    const aim = aimed ? this.hoveredCable : undefined
    const segment = new Line3(),
      point = new V()
    let best: V[] | undefined
    for (const line of this.lines) {
      if (line === this.ride || (!aimed && this.cooldown > 0 && line === this.lastCable)) continue
      if (aimed && aim !== line) continue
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
    this.railTime += dt
    this.delay -= dt
    while (
      this.bursts.length &&
      this.time - this.bursts[0].start >= cfg.collectibles.particle_duration
    )
      this.bursts.shift()
    if (this.delay < 0) this.combo = Math.max(1, this.combo - s.combo_decay_rate * dt)
    if (this.flyby) return
    this.street.advance(this, dt)
    this.vertical.tick(this, dt)
    this.aircraft.update(this.p, dt, this.world, this.street.sky?.craft)
    this.street.sky?.advance(this, dt)
    this.camera.update(dt)
    if (this.pov) this.prismFov = MathUtils.lerp(this.prismFov, this.zoom, Math.min(1, 10 * dt))
    if (!this.bird && !this.pov) {
      this.world.update(this.p)
      updateRoom(this, dt)
      if (!this.street.aboard && !this.vertical.riding) this.walk(dt)
      this.street.update(this)
      this.camera.updateFov(dt, this.flight ? this.velocity.length() : 0)
    }
    this.thrustTime =
      !this.walkingOnly &&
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
        this.prisms = this.prisms.filter((q) => !result.used.has(q))
        this.flyby = this.beam
        this.progress = 0
        this.endSync()
      }
    }
    if (this.mode) {
      if (this.held && this.tool === 'Decoy' && !this.pov && !this.bird) {
        const { point, valid } = this.preview()
        if (
          !valid ||
          (this.chargePoint && this.chargePoint.distanceTo(point) > tools.decoy.aim_tolerance)
        )
          this.charge = 0
        this.chargePoint = valid ? point : undefined
        if (valid) this.charge += dt
        if (this.charge >= tools.decoy.charge_time) {
          this.mode.ping(point, true)
          this.say('Decoy active')
          this.release()
        }
      }
      this.mode.tick(dt, this.p, this.world, this.beam, (n) => this.award(n), this.street.traffic)
    }
  }
}
