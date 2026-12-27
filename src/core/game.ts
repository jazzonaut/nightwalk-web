// City simulation, player movement, equipment and scoring.
import { clickAction } from './interactions.ts'
import { streetElevation } from './street-elevation.ts'
import { weatherModes, type WeatherMode } from './weather-mode.ts'
import { actions } from './actions.ts'
import { courtSeat } from './sky-courts.ts'
import { lakeSeat } from './lakes.ts'
import { scopeAt, magnification } from './ridge-lookout.ts'
import { cabinAt, inclineSeat, type Incline } from './incline.ts'
import { Euler, Line3, MathUtils, Ray, Vector3 } from 'three'

import type { Cue } from '../audio/synth.ts'
import { WallRun } from './wall-run.ts'
import { Kinesis } from './kinesis.ts'
import { Powers } from './powers.ts'
import { CityRifle } from './city-rifle.ts'
import {
  timestep,
  audio,
  core,
  difficulties,
  gameplay,
  physics,
  tools,
  worldgen,
} from './config.ts'
import { updateRoom, type Room } from './interior.ts'
import { move } from './movement.ts'
import { PlayerCamera, eyeHeight } from './player-camera.ts'
import { lastStopSeat } from './last-stop.ts'
import { nearestRefuge, seatAt } from './refuges.ts'

import { blocked, cable, sightDistance } from './routing.ts'
import { VerticalTravel } from './skywalks.ts'
import { StreetPlay } from './street-play.ts'
import { cityTools, toolRegistry, type Tool } from './tool-registry.ts'
import { AirTraffic } from './traffic.ts'
import { World, pickup, type Site } from './world.ts'

const { zipline } = tools
const { scoring } = gameplay
const { clamp } = MathUtils

/** Pitch limit in radians, kept just short of straight up or down. */
const pitchLimit = Math.PI / 2 - physics.movement.pitch_margin

export { timestep }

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

/** Largest distance in metres from the aim ray at which a cable can be selected. */

const CABLE_PICK_RADIUS_M = 0.4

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

/** Scratch centre of the collectible pickup sphere, reused every tick. */
const collectorCentre = new Vector3()

/**
 * The single player session. Positions are in metres, angles in radians and times in seconds.
 * `advance` runs the fixed-step simulation; the UI calls `key`, `click`, `look` and `wheel`.
 */
export class Game {
  readonly wallRun = new WallRun()
  readonly kinesis = new Kinesis()
  readonly powers = new Powers()
  range?: CityRifle

  /** Apply a single exposed blast, even when the player has never equipped a rifle. */
  takeBlast(exposure: number) {
    if (this.range?.health.dead || exposure <= 0) return
    const range = (this.range ??= new CityRifle())
    range.health.blast(this, exposure)
    if (!range.health.dead) return
    range.armed = range.tracking = range.overclock = range.scoped = false
    this.wallRun.reset()
    this.wallRun.enabled = false
    this.powers.reset()
    this.kinesis.reset()
    this.street.leaveVehicle()
    this.immersive = false
    this.resting = undefined
    this.incline = undefined
    this.camera = new PlayerCamera()
    this.vertical = new VerticalTravel()
    this.flight = false
  }

  /** Return to the city start after a lethal hit, preserving score and placed equipment. */
  respawnCity() {
    if (!this.range?.health.dead) return
    const [x, z, yaw, pitch] = worldgen.waterways.spawn
    this.position.set(x, 0, z)
    this.yaw = yaw
    this.pitch = pitch
    this.resetInsertion()
    this.range = this.tool === 'Rifle' ? new CityRifle() : undefined
  }

  private resetInsertion() {
    this.clearInput()
    this.street.leaveVehicle()
    this.cues.length = 0
    this.cooldown = this.landing = this.bob = this.footEase = 0
    this.anchor = undefined
    this.messageUntil = 0
    this.riddenCable = undefined
    this.jumpPressed = this.detaching = false
    this.energy = gameplay.energy.max_energy
    this.velocity.setScalar(0)
    this.ground = true
    this.renderOffset.setScalar(0)
    this.world.update(this.position)
  }

  vertical = new VerticalTravel()

  private walkingPreference = false

  /** Walking mode disables powered travel. */
  get canFly() {
    return !this.walkingPreference
  }

  /** Walking mode also disables jet thrust. */
  get walkingOnly() {
    return !this.canFly
  }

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

  private flying = false

  /** Player flight is independent of the guided bullet camera. */
  get flight() {
    return this.flying
  }

  set flight(enabled: boolean) {
    this.flying = enabled && this.canFly
  }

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

  private selectedTool: Tool = cityTools[0]

  /** The current session's allowed equipment, in selection order. */
  get availableTools(): readonly Tool[] {
    return cityTools
  }

  /** Shared switch guard for menu choices, wheel cycling and direct selection. */
  canEquip(next: Tool) {
    return (
      next !== this.selectedTool &&
      this.availableTools.includes(next) &&
      (this.range?.canSwitchTool ?? true)
    )
  }

  /** Selected city equipment. Switching cancels an incomplete cable. */
  get tool() {
    return this.selectedTool
  }

  set tool(next: Tool) {
    if (!this.canEquip(next)) return
    this.anchor = undefined
    if (next === 'Rifle') this.range ??= new CityRifle()
    if (this.range && toolRegistry[next].wheel !== 'optics') {
      this.range.scoped = false
      this.range.zoom = 1
    }
    this.kinesis.cancel()
    this.selectedTool = next
    toolRegistry[next].equip?.(this)
  }

  /** Whether the spotlight is shining. */
  get light() {
    return this.tool === 'Spotlight' && !this.overheadView
  }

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

  /** Session-local selection, reset by New Game. */
  weatherMode: WeatherMode = 'Auto'

  /** Change weather without advancing the simulation or resetting the clock. */
  setWeather(mode: WeatherMode) {
    this.weatherMode = mode
    this.say('Weather · ' + mode)
  }

  /** Notice text and the game time until which it shows. */
  message = ''
  messageUntil = 0

  /** Collectible pickup bursts still animating. */
  bursts: { site: Site; start: number }[] = []

  /** Seat position while sitting, otherwise undefined. */
  resting?: Vector3

  /** Occupied hillside cabin, following the simulation clock. */
  incline?: Incline

  /** Active valley telescope. Its eye stays beyond the rail until the player steps away. */
  get lookout() {
    return this.resting && !this.incline ? scopeAt(this.position)?.lookout : undefined
  }

  /** Hides the HUD. */
  immersive = false

  /** Game time of the last footstep. */
  lastStep = -Infinity

  /** Position of the last footstep. */
  footprint = new Vector3()

  /** Vertical eye lag in metres that smooths small grounded steps. */
  private footEase = 0

  /** Landing dip in metres, decaying after a fall. */
  private landing = 0

  // Freeze the last signed offset in metres on release so the step cannot oscillate while stopping.
  private bob = 0
  private stopping = 0

  /**
   * @param level index into `difficulties`
   */
  constructor(level = 1) {
    this.world = new World()
    this.street.traffic.world = this.world
    const [x, z, yaw, pitch] = worldgen.waterways.spawn
    this.position.set(x, this.position.y, z)
    this.yaw = yaw
    this.pitch = pitch
    this.difficulty = difficulties[level]
    this.world.update(this.position)
  }

  /** The bench or refuge seat within reach, or undefined when the player cannot sit. */
  get seat() {
    if (
      !this.ground ||
      this.flight ||
      this.overheadView ||
      this.riddenCable ||
      this.street.aboard ||
      this.street.waiting
    )
      return
    return (
      lakeSeat(this.world.lakes, this.position) ??
      scopeAt(this.position) ??
      inclineSeat(this.position, this.time) ??
      courtSeat(this.world.courts, this.position) ??
      lastStopSeat(this.world, this.position) ??
      this.vertical.bench(this) ??
      seatAt(nearestRefuge(this.world, this.position), this.position)
    )
  }

  /** Vertical walking camera offset in metres: stride bob, landing dip and step smoothing. */
  get walkOffset() {
    if (
      !core.ui.camera_bob ||
      this.vertical.riding ||
      this.resting ||
      this.street.aboard ||
      !this.ground
    )
      return 0
    const weight = 1 - MathUtils.smoothstep(this.stopping, 0, gameplay.on_foot.bob_stop_s)
    return this.bob * weight - this.landing + this.footEase
  }

  /** Seconds between footsteps at the current speed. */
  private get stepInterval() {
    const playerSounds = audio.sfx.player
    return (
      playerSounds.footstep_interval /
      (this.velocity.length() > RUN_SPEED_MPS ? playerSounds.run_pitch_multiplier : 1)
    )
  }

  private updateThrust(dt: number) {
    this.thrustTime =
      !this.wallRun.driving &&
      !this.walkingOnly &&
      !this.overheadView &&
      !this.flight &&
      !this.ground &&
      !this.riddenCable &&
      this.keys.has(actions.jump) &&
      this.energy > 0
        ? this.thrustTime + dt
        : 0
  }

  /** Moves the player on foot and updates footstep, bob and landing state. */
  private walk(dt: number) {
    if (this.incline && this.resting) {
      cabinAt(this.incline, this.time, this.resting)
      this.position.copy(this.resting)
    } else if (this.resting && !this.seat) this.resting = undefined
    const grounded = this.ground,
      fallSpeed = -this.velocity.y
    const oldY = this.position.y
    const moving = !this.resting && move(this, dt)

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
    this.landing *= Math.exp(-dt / gameplay.on_foot.settle_seconds)

    const landed = !grounded && this.ground && fallSpeed > LANDING_MIN_FALL_MPS
    if (landed)
      this.landing = gameplay.on_foot.landing_m * Math.min(1, fallSpeed / LANDING_FULL_FALL_MPS)
    if (landed || (walking && this.time - this.lastStep >= this.stepInterval)) {
      this.lastStep = this.time
      this.footprint.copy(this.position)
    }

    if (walking && moving) {
      this.stopping = 0
      this.bob =
        gameplay.on_foot.bob_m *
        Math.sin((Math.PI * 2 * (this.time - this.lastStep)) / this.stepInterval)
    } else this.stopping = Math.min(gameplay.on_foot.bob_stop_s, this.stopping + dt)
  }

  /** Physical foot altitude above the quay datum in metres, including the street grade. */
  get altitude() {
    return this.position.y + streetElevation(this.position.x, this.position.z)
  }

  /** Camera eye position. Allocates; prefer caching in hot loops. */
  get eye() {
    if (this.resting)
      return this.resting.clone().add(new Vector3(0, gameplay.on_foot.seated_eye_m, 0))
    return this.position.clone().add(new Vector3(0, this.eyeHeight, 0))
  }

  /** Unit view direction. Allocates; prefer caching in hot loops. */
  get dir() {
    return new Vector3(0, 0, -1).applyEuler(new Euler(this.pitch, this.yaw, 0, 'YXZ'))
  }

  /** Visible cable nearest the eye under the crosshair while holding the zipline tool. */
  get hoveredCable() {
    if (this.tool !== 'Zipline' || !this.cables.length) return
    const ray = new Ray(this.eye, this.dir),
      point = new Vector3(),
      segment = new Line3()
    const range = this.world
      .hit(ray.origin, ray.direction, zipline.highlight_distance, undefined)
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

  /** Applies a mouse look delta in radians to the overhead camera or player. */
  look(dx: number, dy: number) {
    if (this.kinesis.rewinding) return
    if (dx || dy) this.wallRun.look()
    if (this.lookout) {
      dx /= magnification
      dy /= magnification
    }
    if (this.range) {
      if (this.range.tracking) return this.range.steer(dx, dy)
      dx /= this.range.zoom
      dy /= this.range.zoom
    }
    if (this.street.seat) return this.street.driverCamera.look(this, this.street.seat, dx, dy)
    if (this.street.aboard && !this.street.lines.ride) return
    if (this.overheadView) return this.camera.look(dx, dy)
    // Resolve screen-space mouse motion in the same banked frame as the camera.
    // Aim remains world yaw/pitch so the reticle, tools and shots agree.
    const bank = this.wallRun.roll
    if (bank) {
      const c = Math.cos(bank),
        s = Math.sin(bank)
      const horizontal = dx * c + dy * s
      dy = dy * c - dx * s
      dx = horizontal
    }
    this.yaw -= dx
    this.pitch = clamp(this.pitch - dy, -pitchLimit, pitchLimit)
  }

  /** Select a numbered tool without changing camera zoom or vehicle controls. */
  selectToolSlot(slot: number) {
    if (this.street.aboard || this.vertical.riding || this.range?.tracking || this.overheadView)
      return
    const tool = this.availableTools[slot]
    if (tool !== undefined) this.tool = tool
  }

  /** Raised optics zoom. Lowered equipment cycles in registry order. */
  wheel(step: number) {
    if (this.street.aboard || this.vertical.riding || this.range?.tracking) return
    if (this.kinesis.holding) return this.kinesis.reel(step)
    if (!this.range?.scoped && step && this.vertical.select(this, Math.sign(step))) return
    const options = this.availableTools
    if (this.range && toolRegistry[this.tool].wheel === 'optics' && this.range.scoped)
      return this.range.wheel(step)
    if (this.overheadView) this.camera.zoom(step)
    else {
      this.tool = options[(options.indexOf(this.tool) + step + options.length) % options.length]
    }
  }

  /** A lowered rifle yields the shared Thread key to nearby transport. */
  get boardingPriority() {
    return !this.range?.scoped && this.street.canBoard(this, this.street.focus(this))
  }

  /** Handles a key press by `KeyboardEvent.code`. An empty code only stands up a seated player. */
  key(key: string) {
    if (key === actions.weather)
      return this.setWeather(
        weatherModes[(weatherModes.indexOf(this.weatherMode) + 1) % weatherModes.length],
      )
    if (key === actions.immersive) {
      this.immersive = !this.immersive
      return
    }
    if (this.kinesis.rewinding) return
    if (!this.range?.health.dead && key === actions.wall_run) return this.wallRun.toggle(this)
    if (!this.range?.health.dead && key === actions.fold) {
      this.powers.folding = !this.powers.folding
      this.say(this.powers.folding ? 'Reality Bending · Fold' : 'Unfolding')
      return
    }
    if (!this.range?.health.dead && key === actions.spectral) {
      this.powers.toggleScan(this)
      return
    }
    if (!this.range?.health.dead && key === actions.gravity_well) {
      this.powers.cast(this)
      return
    }
    if (!this.range?.health.dead && key === actions.overclock) {
      const range = (this.range ??= new CityRifle())
      range.overclock = !range.overclock
      this.say(range.overclock ? 'Overclock on' : 'Overclock off')
      return
    }
    if (this.range && !this.range.canUseTool) return this.range.key(this, key)
    if (this.street.aboard) {
      this.street.key(this, key)
      return
    }
    if (this.vertical.riding) return
    if (key === actions.floor) {
      this.vertical.select(this, 1)
      return
    }
    if (key === actions.lift) return this.vertical.use(this)
    if (!this.overheadView && !this.resting) {
      if (key === actions.board && (this.tool !== 'Rifle' || this.boardingPriority)) {
        if (this.range?.state !== 'flight') this.street.key(this, key)
        return
      }
      if (this.tool === 'Rifle' && (key === actions.board || key === actions.transit))
        return this.range?.key(this, key)
    }
    if (key === actions.grounded && !this.street.aboard && !this.overheadView) {
      if (this.flight || !this.ground) {
        this.say('Land to change walking mode')
        return
      }
      this.kinesis.reset()
      this.walkingPreference = !this.walkingPreference
      this.say(
        this.walkingOnly ? 'Walking only · Flight and jetpack off' : 'Flight and jetpack available',
      )
      return
    }
    // Sitting: any key stands up; KeyX only stands.
    if (this.resting) {
      if (!key) return
      if (this.incline) {
        if (!cabinAt(this.incline, this.time, this.resting)) {
          this.say('Ridge lift · Exit at the next stop')
          return
        }
        this.incline = undefined
        this.ground = false
      }
      this.resting = undefined
      if (key === actions.rest) return
    }
    if (key === actions.rest) {
      this.sitDown()
      return
    }

    if (!this.overheadView && this.street.key(this, key)) return

    // Camera and movement modes.
    if (key === actions.overhead || (this.overheadView && key === actions.flight)) {
      if (this.overheadView && !this.camera.overhead) return
      this.flight = false
      this.riddenCable = undefined
      this.velocity.setScalar(0)
      if (this.range) {
        this.range.scoped = false
        this.range.zoom = 1
      }
      this.camera.toggle(this.yaw, this.pitch)
      return
    }
    if (this.overheadView) return
    if (key === actions.flight) {
      if (!this.canFly) {
        this.say('Walking only')
        return
      }
      this.flight = !this.flight
      this.riddenCable = undefined
    }
    if (key === actions.jump && !this.flight) this.jumpOrSwitchCable()
    if (key === actions.interact && this.tool === 'Zipline') this.transferCable()
  }

  /** Sits on the nearest bench or refuge seat, facing out. */
  private sitDown() {
    const place = this.seat
    if (!place) return
    this.velocity.setScalar(0)
    this.resting = place.seat
    this.incline = inclineSeat(this.position, this.time)?.line
    this.renderOffset.setScalar(0)
    this.yaw =
      'yaw' in place && typeof place.yaw === 'number'
        ? place.yaw
        : this.vertical.bench(this)
          ? (place.side * Math.PI) / 2
          : -place.side * Math.PI * REFUGE_SEATED_YAW_FRACTION
    const deck = this.lookout
    this.pitch = deck ? -Math.atan2(deck.drop + deck.y, worldgen.roads.major_spacing) : SEATED_PITCH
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

  /** Raycasts the current tool's reach. `range` is in metres; `d` is the view direction. */
  toolTarget(tool: Tool = this.tool) {
    const range = toolRegistry[tool].reach?.(this) ?? 0
    const eye = this.eye,
      direction = this.dir,
      normal = new Vector3()
    const point = this.world.sight(eye, direction, range, normal)
    return { point, normal, range, eye, d: direction }
  }

  /**
   * Where the current tool would act and whether it can. `reason` is the user-facing refusal,
   * empty when valid. Zipline previews include the cable `path` from the pending anchor.
   */
  preview() {
    const { point, normal, range, d } = this.toolTarget()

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
    this.wallRun.clearInput()
    this.kinesis.cancel()
    this.range?.clearSteering()
    this.keys.clear()
    this.cues.length = 0
    this.thrustTime = 0
    this.jumpPressed = false
    this.detaching = false
  }

  /** Dispatch a primary or secondary press. Ctrl or its touch equivalent selects modified actions. */
  click(right = false, modified = false) {
    const command = clickAction(this, right)
    if (command === 'tool') toolRegistry[this.tool].use(this, right, modified)
    else if (command) this.key(actions[command])
  }

  /** Place or remove a cable through the registered zipline tool. */
  clickZipline(right: boolean) {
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

  private transferCable() {
    const next = this.findCable(zipline.transfer_distance, true)
    if (!next) return false
    this.riddenCable = next
    return true
  }

  /**
   * Nearest cable within `range` metres of the eye, excluding the one being ridden and, unless
   * `aimed`, the one just left. With `aimed`, only the hovered cable qualifies. Unless previewing it
   * sets `rideIndex` to the closest point, zeroes `rideSpeed` and resets the attach animation.
   */
  findCable(range: number, aimed = false, preview = false) {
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
        if (preview) return line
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
      const rewinding = this.kinesis.rewinding
      this.renderOffset.copy(this.position)
      this.tick(timestep)
      this.renderOffset.sub(this.position)
      // Rewinding across a blink must never interpolate the eye through solid cover.
      if (rewinding && this.renderOffset.lengthSq() > physics.body.height ** 2)
        this.renderOffset.setScalar(0)
      this.remainder -= timestep
    }
  }

  /** Fraction of `renderOffset` still to remove from the rendered eye, in [0, 1]. */
  get interpolationLag() {
    return this.interpolating ? clamp(1 - this.remainder / timestep, 0, 1) : 0
  }

  /** Advances the whole session by one fixed step of `dt` seconds. */
  tick(dt: number) {
    const realSeconds = dt
    if (this.range) dt *= this.range.scale
    this.powers.tick(dt, realSeconds)
    this.time += dt
    this.railTime += dt
    this.comboDelay -= dt
    while (
      this.bursts.length &&
      this.time - this.bursts[0].start >= gameplay.collectibles.particle_duration
    )
      this.bursts.shift()
    if (this.comboDelay < 0) this.combo = Math.max(1, this.combo - scoring.combo_decay_rate * dt)

    // Vehicles, lifts and cameras.
    this.street.advance(this, dt)
    this.vertical.tick(this, dt)
    this.aircraft.update(
      this.position,
      dt,
      this.world,
      this.street.sky?.craft ?? this.kinesis.aircraft,
    )
    this.kinesis.advanceAircraft(this, dt)
    this.street.sky?.advance(this, dt)
    this.camera.update(dt)
    if (this.range && (this.range.health.dead || this.range.tracking)) {
      this.wallRun.reset()
      this.thrustTime = 0
      return this.range.tick(this, dt, realSeconds)
    }

    // The city keeps advancing during personal rewind.
    const replay = this.kinesis.tick(this, realSeconds)
    if (replay) {
      this.wallRun.reset()
      this.thrustTime = this.footEase = this.landing = this.bob = 0
    }

    // The player body.
    if (!this.overheadView) {
      this.world.update(this.position)
      updateRoom(this, dt)
      if (!replay) {
        if (!this.street.aboard && !this.vertical.riding) this.walk(dt)
        this.street.update(this)
      }
      this.camera.updateFov(dt, this.flight ? this.velocity.length() : 0)
    }
    this.wallRun.update(this, dt)
    if (!replay) {
      if (!this.overheadView) this.kinesis.record(this)
      this.updateThrust(dt)
    }
    this.jumpPressed = false
    this.detaching = false

    this.range?.tick(this, dt, realSeconds)

    // Gameplay.
    this.world.update(this.position)
    if (!replay) this.collectNearby()
  }

  /** Picks up collectibles touching the player. Higher plots score more. */
  private collectNearby() {
    for (const site of this.world.sites) {
      if (
        Math.abs(site.p.x - this.position.x) > COLLECT_WINDOW_X_M ||
        Math.abs(site.p.z - this.position.z) > COLLECT_WINDOW_Z_M ||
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
        this.award(
          site.p.y
            ? gameplay.collectibles.base_points +
                site.p.y * gameplay.collectibles.height_bonus_multiplier
            : gameplay.collectibles.empty_plot_points,
        )
      }
    }
  }
}
