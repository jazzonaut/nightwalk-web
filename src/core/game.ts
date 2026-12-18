// The player's game state: fixed-step simulation, input handling, tools (spotlight, prisms,
// ziplines, decoys), scoring and the per-tick update of every subsystem the player drives.

import { Euler, Line3, MathUtils, Ray, Vector3 } from 'three'

import type { Cue } from '../audio/synth.ts'
import { audio, beacons, difficulties, gameplay, physics, tools, worldgen } from './config.ts'
import { updateRoom, type Room } from './interior.ts'
import { move } from './movement.ts'
import { PlayerCamera, eyeHeight } from './player-camera.ts'
import { nearestRefuge, seatAt } from './refuges.ts'
import { Resonance } from './resonance.ts'
import {
  blocked,
  cable,
  pickPrism,
  prismPlacement,
  route,
  sightDistance,
  type Prism,
} from './routing.ts'
import { VerticalTravel } from './skywalks.ts'
import { StreetPlay } from './street-play.ts'
import { AirTraffic } from './traffic.ts'
import { World, pickup, type Site } from './world.ts'

const { flight: flightSettings } = physics
const { zipline } = tools
const { scoring } = gameplay
const { clamp } = MathUtils

/** Pitch limit in radians, kept just short of straight up or down. */
const pitchLimit = Math.PI / 2 - physics.movement.pitch_margin

/** Fixed simulation step in seconds. */
export const timestep = 1 / 60

/** Longest frame time in seconds fed to the fixed-step loop, so a stall cannot spiral. */
const MAX_FRAME_SECONDS = 0.1

/** Seconds a message from `say` stays on screen. */
const MESSAGE_SECONDS = 2

/** Collectibles are tested only inside this axis-aligned window around the player, in metres. */
const COLLECT_WINDOW_X_M = 6
const COLLECT_WINDOW_Z_M = 4

/** Height above the player origin and radius, in metres, of the collectible pickup sphere. */
const COLLECT_CENTRE_HEIGHT_M = 1.8
const COLLECT_RADIUS_M = 2

/** Largest distance in metres from the aim ray at which a decoy or cable can be selected. */
const DECOY_PICK_RADIUS_M = 1.2
const CABLE_PICK_RADIUS_M = 0.4

/** Minimum spacing in metres between placed prisms. */
const PRISM_MIN_SPACING_M = 2

/**
 * Seated look-down pitch in radians, and yaw on a refuge seat (not a skywalk bench) as a
 * fraction of pi.
 */
const SEATED_PITCH = -0.13
const REFUGE_SEATED_YAW_FRACTION = 0.7

/** Ground speed in m/s above which footsteps use the running cadence. */
const RUN_SPEED_MPS = 8

/** Smallest fall speed in m/s that counts as a landing, and the speed giving a full dip. */
const LANDING_MIN_FALL_MPS = 1
const LANDING_FULL_FALL_MPS = 10

/** Rate at which the prism view field of view eases towards the zoom target, per second. */
const PRISM_ZOOM_RATE = 10

const baseTools = ['', 'Spotlight', 'Prism', 'Zipline'] as const
const resonanceTools = [...baseTools, 'Decoy'] as const

type Tool = (typeof resonanceTools)[number]

/** Scratch centre of the collectible pickup sphere, reused every tick. */
const collectorCentre = new Vector3()

/**
 * The single player session. Positions are in metres, angles in radians and times in seconds.
 * `advance` runs the fixed-step simulation; the UI calls `key`, `click`, `look` and `wheel`.
 */
export class Game {
  vertical = new VerticalTravel()

  /** When set, flight and the jetpack are disabled. */
  walkingOnly = false

  street = new StreetPlay()

  /** Background air traffic around the player. */
  aircraft = new AirTraffic()

  /** Seconds of simulated time for rail timetables. */
  railTime = 0

  room?: Room

  world: World

  /** Audio cues raised this frame, drained by the audio layer. */
  readonly cues: Cue[] = []

  /** Seconds the jetpack has been continuously thrusting, or 0 when idle. */
  thrustTime = 0

  /** Player body origin in world metres. */
  position = new Vector3(0, 2 - physics.body.origin_height, 0)

  readonly eyeHeight = eyeHeight

  camera = new PlayerCamera()

  /** Movement during the last fixed step, used to interpolate the rendered eye. */
  renderOffset = new Vector3()

  /** Unsimulated seconds carried into the next `advance`. */
  private remainder = 0

  private interpolating = false

  /** Set for one tick when the player presses jump. */
  jumpPressed = false

  /** Score lost to flight this session, accumulated by movement. */
  flightDrain = 0

  velocity = new Vector3()

  yaw: number

  pitch: number

  /** Keyboard codes currently held. */
  keys = new Set<string>()

  /** Simulated seconds since the session started. */
  time = 0

  ground = false

  energy = gameplay.energy.max_energy

  flight = false

  /** True while the overhead camera is active. */
  get overheadView() {
    return this.camera.locked
  }

  score = 0

  combo = 1

  /** Seconds before the combo starts decaying. */
  comboDelay = 0

  /** IDs of collectible sites already picked up. */
  collected = new Set<string>()

  climbed = new Set<string>()

  difficulty = difficulties[1]

  /** Resonance mode state, present only in resonance games. */
  mode?: Resonance

  tool: Tool = ''

  /** Prism being turned with the mouse. */
  rotating?: Prism

  /** Where the decoy charge started, reset when the aim drifts. */
  private chargePoint?: Vector3

  /** Whether the spotlight is shining. */
  get light() {
    return this.tool === 'Spotlight' && !this.viewPrism && !this.overheadView
  }

  /** Mouse held down to charge a decoy. */
  held = false

  /** Seconds the current decoy has been charging. */
  charge = 0

  /** First zipline anchor, awaiting its partner. */
  anchor?: { point: Vector3; normal: Vector3 }

  /** Placed zipline cables as polylines. */
  cables: Vector3[][] = []

  /** Cable currently being ridden. */
  riddenCable?: Vector3[]

  /** Fractional segment index along `riddenCable`. */
  rideIndex = 0

  /** Speed along `riddenCable` in m/s. */
  rideSpeed = 0

  /** Seconds before `lastCable` can be re-attached after detaching. */
  cooldown = 0

  lastCable?: Vector3[]

  /** Set for one tick when the player jumps off a cable. */
  detaching = false

  /** Where the player was when attaching, for the attach animation. */
  attachFrom = new Vector3()

  attachTime = 0

  /** Finished beacon links and the prisms they consumed. */
  completed: { path: Vector3[]; frequency: number; lenses: Prism[] }[] = []

  /** Beacon the active link starts from. */
  source?: Site

  prisms: Prism[] = []

  /** Prism the player is looking through. */
  viewPrism?: Prism

  /** Target and current field of view in degrees while looking through a prism. */
  zoom = flightSettings.base_fov
  prismFov = flightSettings.base_fov

  /** Current beam path from `source` through the prisms. */
  beam: Vector3[] = []

  /** Completed beam the camera is flying along, which pauses play. */
  flyby?: Vector3[]

  /** Fraction of `flyby` travelled. */
  progress = 0

  /** Notice text and the game time until which it shows. */
  message = ''
  messageUntil = 0

  /** Collectible pickup bursts still animating. */
  bursts: { site: Site; start: number }[] = []

  /** IDs of beacons already linked. */
  synced = new Set<string>()

  /** Seat position while sitting, otherwise undefined. */
  resting?: Vector3

  /** Hides the HUD. */
  immersive = false

  /** Whether the walking camera bobs and dips. */
  walkingMotion = true

  /** Game time of the last footstep. */
  lastStep = -Infinity

  /** Position of the last footstep. */
  footprint = new Vector3()

  /** Vertical eye lag in metres that smooths small grounded steps. */
  private footEase = 0

  /** Landing dip in metres, decaying after a fall. */
  private landing = 0

  /** Walking bob weight from 0 (still) to 1 (walking). */
  private stride = 0

  /**
   * @param level index into `difficulties`
   * @param resonance whether to start a resonance game
   */
  constructor(level = 1, resonance = false) {
    this.world = new World()
    this.street.traffic.world = this.world
    const [x, z, yaw, pitch] = worldgen.waterways.spawn
    this.position.set(x, this.position.y, z)
    this.yaw = yaw
    this.pitch = pitch
    this.difficulty = difficulties[level]
    if (resonance) this.mode = new Resonance()
    this.world.update(this.position)
  }

  /** The bench or refuge seat within reach, or undefined when the player cannot sit. */
  get seat() {
    if (
      !this.ground ||
      this.flight ||
      this.overheadView ||
      this.viewPrism ||
      this.riddenCable ||
      this.street.aboard ||
      this.street.waiting ||
      this.flyby
    )
      return
    return (
      this.vertical.bench(this) ?? seatAt(nearestRefuge(this.world, this.position), this.position)
    )
  }

  /** Vertical walking camera offset in metres: stride bob, landing dip and step smoothing. */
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
      gameplay.on_foot.bob_m *
        this.stride *
        Math.sin((Math.PI * 2 * (this.time - this.lastStepOrStart)) / this.stepInterval) -
      this.landing +
      this.footEase
    )
  }

  private get lastStepOrStart() {
    return Number.isFinite(this.lastStep) ? this.lastStep : 0
  }

  /** Seconds between footsteps at the current speed. */
  private get stepInterval() {
    const playerSounds = audio.sfx.player
    return (
      playerSounds.footstep_interval /
      (this.velocity.length() > RUN_SPEED_MPS ? playerSounds.run_pitch_multiplier : 1)
    )
  }

  /** Moves the player on foot and updates footstep, bob and landing state. */
  private walk(dt: number) {
    if (this.resting && !this.seat) this.resting = undefined
    const grounded = this.ground,
      fallSpeed = -this.velocity.y
    const oldY = this.position.y
    if (!this.resting) move(this, dt)

    // Smooth only small grounded transitions. Keep actual collision contacts on the treads
    // and clamp the visual lag to a single step.
    const delta = oldY - this.position.y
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
      this.ground &&
      !this.flight &&
      !this.riddenCable &&
      !this.resting &&
      this.velocity.length() > 1
    const decay = Math.exp(-dt / gameplay.on_foot.settle_seconds)
    this.stride = walking ? 1 : this.stride * decay
    this.landing *= decay

    const landed = !grounded && this.ground && fallSpeed > LANDING_MIN_FALL_MPS
    if (landed)
      this.landing = gameplay.on_foot.landing_m * Math.min(1, fallSpeed / LANDING_FULL_FALL_MPS)
    if (landed || (walking && this.time - this.lastStep >= this.stepInterval)) {
      this.lastStep = this.time
      this.footprint.copy(this.position)
    }
  }

  /** Camera eye position. Allocates; prefer caching in hot loops. */
  get eye() {
    if (this.resting)
      return this.resting.clone().add(new Vector3(0, gameplay.on_foot.seated_eye_m, 0))
    return this.viewPrism?.p.clone() ?? this.position.clone().add(new Vector3(0, this.eyeHeight, 0))
  }

  /** Unit view direction. Allocates; prefer caching in hot loops. */
  get dir() {
    return (
      this.viewPrism?.dir.clone() ??
      new Vector3(0, 0, -1).applyEuler(new Euler(this.pitch, this.yaw, 0, 'YXZ'))
    )
  }

  /** Closest unsynced beacon within activation distance. */
  get nearby() {
    let nearest: Site | undefined,
      range = beacons.interaction.activation_distance
    for (const site of this.world.sites) {
      if (site.frequency < 0 || this.synced.has(site.id)) continue
      const distance = site.p.distanceTo(this.position)
      if (distance < range) {
        range = distance
        nearest = site
      }
    }
    return nearest
  }

  /** Nearest visible decoy under the crosshair while holding the decoy tool. */
  get hoveredDecoy() {
    if (this.tool !== 'Decoy' || !this.mode || this.viewPrism || !this.mode.pings.length) return
    const ray = new Ray(this.eye, this.dir)
    let reach = this.world.hit(ray.origin, ray.direction, tools.decoy.range).distanceTo(ray.origin)
    let selected: Resonance['pings'][number] | undefined
    for (const ping of this.mode.pings) {
      if (!ping.lure || ray.distanceToPoint(ping.p) > DECOY_PICK_RADIUS_M) continue
      const distance = ray.origin.distanceTo(ping.p)
      if (distance <= reach) {
        reach = distance
        selected = ping
      }
    }
    return selected
  }

  /** Visible prism under the crosshair. */
  get hovered() {
    if (this.viewPrism || !this.prisms.length) return
    const eye = this.eye,
      direction = this.dir
    return pickPrism(
      this.prisms,
      eye,
      direction,
      this.world.hit(eye, direction, beacons.prism.max_placement_distance).distanceTo(eye),
    )
  }

  /** Visible cable nearest the eye under the crosshair while holding the zipline tool. */
  get hoveredCable() {
    if (this.tool !== 'Zipline' || this.viewPrism || !this.cables.length) return
    const ray = new Ray(this.eye, this.dir),
      point = new Vector3(),
      segment = new Line3()
    const range = this.world
      .hit(ray.origin, ray.direction, zipline.highlight_distance)
      .distanceTo(ray.origin)
    let nearestSq = Infinity,
      selected: Vector3[] | undefined
    for (const line of this.cables)
      for (let i = 1; i < line.length; i++) {
        segment.set(line[i - 1], line[i])
        if (sightDistance(ray, range, segment, point) > CABLE_PICK_RADIUS_M) continue
        const distanceSq = point.distanceToSquared(ray.origin)
        if (distanceSq < nearestSq) {
          nearestSq = distanceSq
          selected = line
        }
      }
    return selected
  }

  /** Prisms are unlimited on free difficulties, otherwise capped. */
  private get prismAvailable() {
    return !this.difficulty.cost || this.prisms.length < beacons.prism.max_prisms
  }

  /** Shows a short notice. */
  say(text: string) {
    this.message = text
    this.messageUntil = this.time + MESSAGE_SECONDS
  }

  /** Adds or removes points. Gains are multiplied by the combo and grow it. */
  award(points: number) {
    if (!this.difficulty.reward) return
    if (points > 0) {
      points = Math.round(points * this.combo * this.difficulty.reward)
      this.combo = Math.min(
        scoring.combo_max_multiplier * this.difficulty.ceiling,
        this.combo + scoring.combo_increment,
      )
      this.comboDelay = scoring.combo_decay_delay
    }
    this.score = Math.max(0, this.score + points)
    if (Math.abs(points) >= 1) {
      this.say((points > 0 ? '+' : '') + points)
    }
  }

  /** A base price scaled by difficulty. */
  private cost(base: number) {
    return Math.trunc(base * this.difficulty.cost)
  }

  /** Spends the scaled price of `cost`, or says why not. Returns whether it was paid. */
  pay(cost: number) {
    const amount = this.cost(cost)
    if (this.score < amount) {
      this.say('Need ' + amount + ' points')
      return false
    }
    this.score -= amount
    return true
  }

  /** Applies a mouse look delta in radians to the active prism, overhead camera or player. */
  look(dx: number, dy: number) {
    if (this.street.aboard) return
    const lens = this.viewPrism ?? this.rotating
    if (lens) {
      const direction = lens.dir
      const yaw = Math.atan2(-direction.x, -direction.z) - dx,
        pitch = clamp(Math.asin(direction.y) - dy, -pitchLimit, pitchLimit)
      direction.set(0, 0, -1).applyEuler(new Euler(pitch, yaw, 0, 'YXZ'))
      return
    }
    if (this.overheadView) return this.camera.look(dx, dy)
    this.yaw -= dx
    this.pitch = clamp(this.pitch - dy, -pitchLimit, pitchLimit)
  }

  /** Mouse wheel: lift floor, prism zoom, overhead zoom or tool cycling, in that priority. */
  wheel(step: number) {
    if (this.vertical.riding || (step && this.vertical.select(this, Math.sign(step)))) return
    if (this.street.aboard) return
    if (this.viewPrism)
      this.zoom = clamp(
        this.zoom + step * beacons.prism.pov_zoom_step,
        beacons.prism.pov_min_fov,
        beacons.prism.pov_max_fov,
      )
    else if (this.overheadView) this.camera.zoom(step)
    else {
      const options: readonly Tool[] = this.mode ? resonanceTools : baseTools
      this.tool = options[(options.indexOf(this.tool) + step + options.length) % options.length]
      this.anchor = undefined
      this.release()
    }
  }

  /** Handles a key press by `KeyboardEvent.code`. An empty code only stands up a seated player. */
  key(key: string) {
    // Toggles that work in every state.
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
    if (
      key === 'KeyV' &&
      !this.street.aboard &&
      !this.overheadView &&
      !this.viewPrism &&
      !this.flyby
    ) {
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

    // Sitting: any key stands up; KeyX only stands.
    if (this.resting) {
      if (!key) return
      this.resting = undefined
      if (key === 'KeyX') return
    }
    if (key === 'KeyX') {
      this.sitDown()
      return
    }

    // Modal views swallow the key.
    if (this.flyby) {
      this.flyby = undefined
      return
    }
    if (this.viewPrism) {
      if (key === 'KeyE' || key === 'Escape') this.viewPrism = undefined
      return
    }
    if (!this.overheadView && this.street.key(this, key)) return

    // Camera and movement modes.
    if (key === 'KeyQ' || (this.overheadView && key === 'Tab')) {
      if (this.overheadView && !this.camera.overhead) return
      this.flight = false
      this.riddenCable = undefined
      this.velocity.setScalar(0)
      this.release()
      this.camera.toggle(this.yaw, this.pitch)
      return
    }
    if (this.overheadView) return
    if (key === 'Tab') {
      if (this.walkingOnly) {
        this.say('Walking only')
        return
      }
      this.flight = !this.flight
      this.riddenCable = undefined
    }
    if (key === 'Space' && !this.flight) this.jumpOrSwitchCable()
    if (key === 'KeyE') this.interact()
  }

  /** Sits on the nearest bench or refuge seat, facing out. */
  private sitDown() {
    const place = this.seat
    if (!place) return
    this.release()
    this.velocity.setScalar(0)
    this.resting = place.seat
    this.renderOffset.setScalar(0)
    this.yaw = this.vertical.bench(this)
      ? (place.side * Math.PI) / 2
      : -place.side * Math.PI * REFUGE_SEATED_YAW_FRACTION
    this.pitch = SEATED_PITCH
  }

  /** Space on foot: transfer to an aimed cable, jump off the ridden cable, or jump. */
  private jumpOrSwitchCable() {
    const line = this.riddenCable
    const next =
      this.tool === 'Zipline' ? this.findCable(zipline.transfer_distance, true) : undefined
    if (!line && !next) {
      this.jumpPressed = true
      return
    }
    this.riddenCable = next
    if (next || !line) return

    // Detach with the cable's velocity plus an upward kick.
    this.lastCable = line
    const segmentIndex = Math.min(line.length - 2, Math.floor(this.rideIndex))
    this.velocity
      .subVectors(line[segmentIndex + 1], line[segmentIndex])
      .normalize()
      .multiplyScalar(this.rideSpeed)
    this.velocity.y += zipline.detach_jump_force
    this.cooldown = zipline.detach_cooldown
    this.ground = false
    this.detaching = true
  }

  /** KeyE: look through a prism, switch cable, or start or end a beacon link. */
  private interact() {
    const site = this.nearby
    const lens = this.hovered
    if (lens) {
      this.release()
      this.viewPrism = lens
      this.prismFov = this.zoom = this.camera.fov
      return
    }
    if (this.tool === 'Zipline' && this.transferCable()) return
    if (!site) return
    if (this.source?.id === site.id) return this.endSync()
    if (!this.prismAvailable) return this.say('Prism limit')
    if (!this.pay(beacons.prism.placement_cost)) return

    // Start a link: spawn a prism above the beacon facing away from the player and look
    // through it.
    this.release()
    this.cues.push('BeaconActivated')
    this.source = site
    this.tool = 'Prism'
    this.anchor = undefined
    const direction = site.p.clone().sub(this.position).setY(0)
    if (direction.lengthSq() <= 0.01) direction.set(0, 0, -1)
    else direction.normalize()
    this.viewPrism = {
      p: site.p.clone().add(new Vector3(0, beacons.prism.spawn_height, 0)),
      dir: direction,
    }
    this.prisms.push(this.viewPrism)
    this.prismFov = this.zoom = this.camera.fov
    this.beam = route(this.world, site, this.prisms, this.synced).points
  }

  /** Abandons or finishes the active beacon link. */
  endSync() {
    this.source = undefined
    this.beam = []
    this.viewPrism = undefined
    this.release()
  }

  /** Raycasts the current tool's reach. `range` is in metres; `d` is the view direction. */
  toolTarget() {
    const range =
      this.tool === 'Zipline'
        ? zipline.max_distance * this.difficulty.range
        : this.tool === 'Prism'
          ? beacons.prism.max_placement_distance
          : tools.decoy.range
    const eye = this.eye,
      direction = this.dir,
      normal = new Vector3()
    const point = this.world.hit(eye, direction, range, normal)
    return { point, normal, range, eye, d: direction }
  }

  /**
   * Where the current tool would act and whether it can. `reason` is the user-facing refusal,
   * empty when valid. Zipline previews include the cable `path` from the pending anchor.
   */
  preview() {
    const { point, normal, range, eye, d } = this.toolTarget()

    if (this.tool === 'Prism') {
      const placement = prismPlacement(eye, d, point, normal, this.beam)
      const cost = this.cost(beacons.prism.placement_cost)
      const reason = !this.prismAvailable
        ? 'Prism limit'
        : this.score < cost
          ? 'Need ' + cost + ' points'
          : !placement.valid
            ? 'Aim at a surface or beam within ' + range + ' m'
            : this.prisms.some((prism) => prism.p.distanceTo(placement.point) < PRISM_MIN_SPACING_M)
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
    const cost = this.cost(zipline.placement_cost)
    let reason =
      this.cables.length >= this.difficulty.lines
        ? 'Cable limit'
        : this.score < cost
          ? 'Need ' + cost + ' points'
          : !surface
            ? aim
            : anchor && span < zipline.min_cable_length
              ? 'Anchors too close · Minimum ' + zipline.min_cable_length + ' m'
              : span > range
                ? 'Cable too long · Maximum ' + range + ' m'
                : ''
    const path = !reason && anchor ? cable(anchor.point, point) : []
    const obstructed = !!anchor && !reason && blocked(this.world, path, anchor.normal, normal)
    if (obstructed) reason = 'Cable obstructed'
    return { point, normal, path, valid: !reason, reason, range, obstructed, direction: d }
  }

  /** Drops held keys, pending cues and any in-progress tool action, e.g. on pause. */
  clearInput() {
    this.keys.clear()
    this.cues.length = 0
    this.thrustTime = 0
    this.jumpPressed = false
    this.detaching = false
    this.release()
  }

  /** Ends any held mouse action: decoy charge or prism rotation. */
  release() {
    this.held = false
    this.rotating = undefined
    this.chargePoint = undefined
    this.charge = 0
  }

  /** Uses the current tool. `right` removes or cancels instead of placing. */
  click(right = false) {
    if (
      this.vertical.riding ||
      this.resting ||
      this.street.aboard ||
      this.overheadView ||
      this.flyby
    )
      return
    if (this.viewPrism) {
      if (right) this.viewPrism = undefined
      return
    }
    if (this.tool === 'Zipline') this.clickZipline(right)
    else if (this.tool === 'Prism') this.clickPrism(right)
    else if (this.mode && this.tool === 'Decoy') this.clickDecoy(this.mode, right)
  }

  private clickZipline(right: boolean) {
    const line = this.hoveredCable
    if (right) {
      if (line) {
        this.cables.splice(this.cables.indexOf(line), 1)
        if (this.riddenCable === line) this.riddenCable = undefined
      } else this.anchor = undefined
      return
    }
    if (line) return
    const { point, normal, path, reason } = this.preview()
    if (reason) return this.say(reason)
    if (!this.anchor) {
      this.anchor = { point, normal }
      this.cues.push('AnchorPlace')
    } else if (this.pay(zipline.placement_cost)) {
      this.cables.push(path)
      this.cues.push('AnchorPlace', 'CableCreated')
      this.anchor = undefined
    }
  }

  private clickPrism(right: boolean) {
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
    if (this.pay(beacons.prism.placement_cost)) {
      this.cues.push('PrismPlace')
      this.prisms.push({ p: point, dir: direction })
    }
  }

  private clickDecoy(mode: Resonance, right: boolean) {
    const ping = this.hoveredDecoy
    if (right) {
      this.release()
      if (ping) mode.pings.splice(mode.pings.indexOf(ping), 1)
    } else if (!ping) {
      this.held = true
      const { reason } = this.preview()
      if (reason) this.say(reason)
    }
  }

  private transferCable() {
    const next = this.findCable(zipline.transfer_distance, true)
    if (!next) return false
    this.riddenCable = next
    return true
  }

  /**
   * Nearest cable within `range` metres of the eye, excluding the one being ridden and, unless
   * `aimed`, the one just left. With `aimed`, only the hovered cable qualifies. On success it
   * sets `rideIndex` to the closest point, zeroes `rideSpeed` and resets the attach animation.
   */
  findCable(range: number, aimed = false) {
    if (!this.cables.length) return
    const eye = this.eye
    const aim = aimed ? this.hoveredCable : undefined
    const segment = new Line3(),
      point = new Vector3()
    let best: Vector3[] | undefined
    for (const line of this.cables) {
      if (line === this.riddenCable || (!aimed && this.cooldown > 0 && line === this.lastCable))
        continue
      if (aimed && aim !== line) continue
      for (let i = 0; i < line.length - 1; i++) {
        segment.set(line[i], line[i + 1])
        const t = segment.closestPointToPointParameter(eye, true)
        const distance = segment.at(t, point).distanceTo(eye)
        if (distance >= range) continue
        range = distance
        this.rideIndex = i + t
        best = line
        this.rideSpeed = 0
      }
    }
    if (best) {
      this.lastCable = undefined
      this.attachFrom.copy(this.position)
      this.attachTime = 0
    }
    return best
  }

  /** Fixed simulation with interpolated camera translation on faster displays. */
  advance(dt: number) {
    this.interpolating = true
    this.remainder += Math.min(dt, MAX_FRAME_SECONDS)
    while (this.remainder + 1e-10 >= timestep) {
      this.renderOffset.copy(this.position)
      this.tick(timestep)
      this.renderOffset.sub(this.position)
      this.remainder -= timestep
    }
  }

  /** Fraction of `renderOffset` still to remove from the rendered eye, in [0, 1]. */
  get interpolationLag() {
    return this.interpolating ? clamp(1 - this.remainder / timestep, 0, 1) : 0
  }

  /** Advances the whole session by one fixed step of `dt` seconds. */
  tick(dt: number) {
    this.time += dt
    this.railTime += dt
    this.comboDelay -= dt
    while (
      this.bursts.length &&
      this.time - this.bursts[0].start >= gameplay.collectibles.particle_duration
    )
      this.bursts.shift()
    if (this.comboDelay < 0) this.combo = Math.max(1, this.combo - scoring.combo_decay_rate * dt)
    if (this.flyby) return

    // Vehicles, lifts and cameras.
    this.street.advance(this, dt)
    this.vertical.tick(this, dt)
    this.aircraft.update(this.position, dt, this.world, this.street.sky?.craft)
    this.street.sky?.advance(this, dt)
    this.camera.update(dt)
    if (this.viewPrism)
      this.prismFov = MathUtils.lerp(this.prismFov, this.zoom, Math.min(1, PRISM_ZOOM_RATE * dt))

    // The player body.
    if (!this.overheadView && !this.viewPrism) {
      this.world.update(this.position)
      updateRoom(this, dt)
      if (!this.street.aboard && !this.vertical.riding) this.walk(dt)
      this.street.update(this)
      this.camera.updateFov(dt, this.flight ? this.velocity.length() : 0)
    }
    this.thrustTime =
      !this.walkingOnly &&
      !this.overheadView &&
      !this.viewPrism &&
      !this.flight &&
      !this.ground &&
      !this.riddenCable &&
      this.keys.has('Space') &&
      this.energy > 0
        ? this.thrustTime + dt
        : 0
    this.jumpPressed = false
    this.detaching = false

    // Gameplay.
    this.world.update(this.viewPrism?.p ?? this.position)
    this.collectNearby()
    if (this.source) this.advanceLink(this.source)
    if (this.mode) {
      if (this.held && this.tool === 'Decoy' && !this.viewPrism && !this.overheadView)
        this.chargeDecoy(this.mode, dt)
      this.mode.tick(
        dt,
        this.position,
        this.world,
        this.beam,
        (n) => this.award(n),
        this.street.traffic,
      )
    }
  }

  /** Picks up collectibles touching the player. Higher plots score more. */
  private collectNearby() {
    for (const site of this.world.sites) {
      if (
        Math.abs(site.p.x - this.position.x) > COLLECT_WINDOW_X_M ||
        Math.abs(site.p.z - this.position.z) > COLLECT_WINDOW_Z_M ||
        site.frequency >= 0 ||
        this.collected.has(site.id)
      )
        continue
      const position = pickup(site)
      collectorCentre.set(
        this.position.x,
        this.position.y + COLLECT_CENTRE_HEIGHT_M,
        this.position.z,
      )
      if (position.distanceTo(collectorCentre) < COLLECT_RADIUS_M) {
        this.cues.push('Collectible')
        this.collected.add(site.id)
        this.bursts.push({ site, start: this.time })
        this.mode?.ping(position)
        this.award(
          site.p.y
            ? gameplay.collectibles.base_points +
                site.p.y * gameplay.collectibles.height_bonus_multiplier
            : gameplay.collectibles.empty_plot_points,
        )
      }
    }
  }

  /** Re-traces the active beam and, when it reaches another beacon, scores and completes it. */
  private advanceLink(source: Site) {
    const result = route(this.world, source, this.prisms, this.synced)
    this.beam = result.points
    if (!result.target) return

    const length = this.beam.reduce(
      (sum, point, i) => sum + (i ? point.distanceTo(this.beam[i - 1]) : 0),
      0,
    )
    this.award(
      beacons.rewards.base_points +
        Math.floor(length * beacons.rewards.distance_bonus) +
        (beacons.prism.max_prisms - result.used.size) * beacons.rewards.prism_bonus,
    )
    this.cues.push('BeaconSync')
    this.synced.add(source.id)
    this.synced.add(result.target.id)
    this.completed.push({
      path: this.beam,
      frequency: source.frequency,
      lenses: [...result.used],
    })
    this.prisms = this.prisms.filter((prism) => !result.used.has(prism))
    this.flyby = this.beam
    this.progress = 0
    this.endSync()
  }

  /** Charges a decoy while the aim holds steady, dropping it once fully charged. */
  private chargeDecoy(mode: Resonance, dt: number) {
    const { point, valid } = this.preview()
    if (
      !valid ||
      (this.chargePoint && this.chargePoint.distanceTo(point) > tools.decoy.aim_tolerance)
    )
      this.charge = 0
    this.chargePoint = valid ? point : undefined
    if (valid) this.charge += dt
    if (this.charge >= tools.decoy.charge_time) {
      mode.ping(point, true)
      this.say('Decoy active')
      this.release()
    }
  }
}
