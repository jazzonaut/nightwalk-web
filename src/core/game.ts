// The player's game state: fixed-step simulation, input handling, tools (spotlight, prisms,
// ziplines, decoys), scoring and the per-tick update of every subsystem the player drives.

import { offers, opening, type Contract } from './contracts.ts'
import { clickAction } from './interactions.ts'
import { actions } from './actions.ts'
import { courtSeat, teaEntrance } from './sky-courts.ts'
import { Euler, Line3, MathUtils, Ray, Vector3 } from 'three'

import type { Cue } from '../audio/synth.ts'
import { Blacklist } from './blacklist.ts'
import {
  timestep,
  audio,
  beacons,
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
import { nearestRefuge, seatAt } from './refuges.ts'
import { gameModes, modeForSession, sessions, type SessionId } from './game-modes.ts'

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
import { loadouts, toolRegistry, toolSlots, type Tool } from './tool-registry.ts'
import { AirTraffic } from './traffic.ts'
import { World, pickup, type Site } from './world.ts'

const { flight: flightSettings } = physics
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

/** Scratch centre of the collectible pickup sphere, reused every tick. */
const collectorCentre = new Vector3()

/**
 * The single player session. Positions are in metres, angles in radians and times in seconds.
 * `advance` runs the fixed-step simulation; the UI calls `key`, `click`, `look` and `wheel`.
 */
export class Game {
  range?: Blacklist
  private activeSession: SessionId = 'city'

  /** Current session, including training exercises within a mode. */
  get session() {
    return this.activeSession
  }

  /** Parent mode for the live session, independent of menu preferences. */
  get mode() {
    return modeForSession(this.session)
  }

  private startSession(id: SessionId) {
    if (id !== 'city') {
      this.endSync()
      this.prisms.length = 0
      this.completed.length = 0
    }
    this.activeSession = id
    if (!gameModes[this.mode].playerFlight) {
      this.flight = false
      this.thrustTime = 0
      this.velocity.setScalar(0)
    }
    this.range?.deployment?.police.release()
    this.range = undefined
    this.range = sessions[id].start(this)
    this.tool = this.availableTools[0]
  }

  /** One-based job number within this Blacklist run. */
  contract = 1
  /** Run seed changes only on a fresh run. */
  runSeed = crypto.getRandomValues(new Uint32Array(1))[0]
  assignment: Contract = opening()
  /** Last accepted job number by district for this run only. */
  readonly visits = new Map<string, number>()

  /** Escalate security and awards through the existing profiles, preserving the chosen cable rules. */
  get contractLevel() {
    const start = difficulties.indexOf(this.difficulty)
    return difficulties[Math.min(difficulties.length - 1, start + this.contract - 1)]
  }

  /** Successful assignments and consecutive clears are independent of the job number. */
  cleared = 0
  streak = 0
  private scenario?: Contract

  /** Start on the street with an unaccepted offer. Only death resets the night. */
  private beginNight(lastSite: string) {
    this.contract = 1
    this.cleared = this.streak = this.score = 0
    this.visits.clear()
    this.scenario = undefined
    const [x, z, yaw, pitch] = worldgen.waterways.spawn
    this.position.set(x, 0, z)
    this.yaw = yaw
    this.pitch = pitch
    this.resetInsertion()
    this.startSession('deployment')
    this.assignment = offers(this, undefined, 1, this.runSeed, lastSite)[0]
    this.range!.inbox = [this.assignment]
  }

  /** Apply a single exposed blast, even when Silence has never equipped a rifle. */
  takeBlast(exposure: number) {
    if (!this.fieldPlay || this.range?.resolved || this.range?.health.dead || exposure <= 0) return
    const range = (this.range ??= new Blacklist(undefined, true))
    range.health.blast(this, exposure)
    if (!range.health.dead) return
    range.armed = range.tracking = range.overclock = range.scoped = false
    this.street.leaveVehicle()
    this.immersive = false
    this.resting = undefined
    this.endSync()
    this.camera = new PlayerCamera()
    this.vertical = new VerticalTravel()
    this.flight = false
  }

  /** Return to the city start after a lethal hit, preserving score and placed equipment. */
  respawnCity() {
    if (this.session !== 'city' || !this.range?.health.dead) return
    const [x, z, yaw, pitch] = worldgen.waterways.spawn
    this.position.set(x, 0, z)
    this.yaw = yaw
    this.pitch = pitch
    this.resetInsertion(true)
    this.range = this.tool === 'Rifle' ? new Blacklist(undefined, true) : undefined
  }

  private resetInsertion(keepCables = false) {
    this.clearInput()
    this.street.leaveVehicle()
    this.cues.length = 0
    this.cooldown = this.landing = this.bob = this.footEase = 0
    this.anchor = undefined
    this.messageUntil = 0
    if (!keepCables) {
      this.cables.length = 0
      this.lastCable = undefined
    }
    this.riddenCable = undefined
    this.jumpPressed = this.detaching = false
    this.energy = gameplay.energy.max_energy
    this.velocity.setScalar(0)
    this.ground = true
    this.renderOffset.setScalar(0)
    this.world.update(this.position)
  }

  /** Accept the selected job in place, or explicitly launch a surveyed scenario. */
  startDeployment(fixed?: Contract, lastSite = '') {
    const range = this.range
    const previous = range?.deployment
    previous?.police.release()
    if (fixed) {
      this.contract = 1
      this.cleared = this.streak = this.score = 0
      this.visits.clear()
      this.scenario = fixed
    } else if (!range || (!previous && !range.inbox.length) || range.health.dead) {
      if (range?.health.dead) this.runSeed = crypto.getRandomValues(new Uint32Array(1))[0]
      return this.beginNight(this.visits.keys().next().value ?? lastSite)
    }
    const next = previous?.next ?? range?.inbox[0]
    if (!fixed && next) {
      this.scenario = undefined
      this.assignment = next
      if (this.visits.size) this.contract++
    }
    if (this.scenario) {
      this.assignment = this.scenario
      this.position.fromArray(this.assignment.site.start_m)
      this.resetInsertion()
      this.startSession('deployment')
    } else {
      if (!range) return
      this.range = new Blacklist(range.health)
    }
    this.visits.set(this.assignment.site.name, this.contract)
    this.range!.deploy(this, !!this.scenario)
    this.range!.equipOptics(this.tool === 'Binoculars')
  }

  /** Return control to street play without changing position, motion or equipment. */
  awaitContract() {
    const current = this.range
    const run = current?.deployment
    if (!current || !run?.next || current.health.dead) return
    this.range = new Blacklist(current.health)
    this.range.inbox = [run.next, ...run.choices.filter((job) => job !== run.next)]
    this.range.equipOptics(this.tool === 'Binoculars')
  }

  /** Begin Blue Hour with optics only, no live ammunition or movement. */
  startSurveillance() {
    this.startSession('surveillance')
  }

  /** Enter a training session from a fresh game. */
  startRange(opposed = false) {
    this.startSession(opposed ? 'duel' : 'practice')
  }

  vertical = new VerticalTravel()

  private walkingPreference = false

  /** Free flight requires both mode permission and the player opting into powered travel. */
  get canFly() {
    return gameModes[this.mode].playerFlight && !this.walkingPreference
  }

  /** Live deployments allow fuel-limited thrust even with free flight locked. */
  get walkingOnly() {
    return this.session !== 'deployment' && !this.canFly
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

  private selectedTool: Tool = loadouts.city[0]

  /** The current session's allowed equipment, in selection order. */
  get availableTools(): readonly Tool[] {
    return sessions[this.session].tools
  }

  /** Shared switch guard for menu choices, wheel cycling and direct selection. */
  canEquip(next: Tool) {
    return (
      next !== this.selectedTool &&
      this.availableTools.includes(next) &&
      (this.range?.canSwitchTool ?? true)
    )
  }

  /** Shared slot for city tools and Blacklist equipment. Ignore unavailable switches. */
  get tool() {
    return this.selectedTool
  }

  set tool(next: Tool) {
    if (!this.canEquip(next)) return
    this.release()
    this.anchor = undefined
    if (this.session === 'city' && next === 'Rifle') this.range ??= new Blacklist(undefined, true)
    if (this.range && toolRegistry[next].wheel !== 'optics') {
      this.range.overclock = false
      this.range.scoped = false
      this.range.zoom = 1
    }
    this.selectedTool = next
    toolRegistry[next].equip?.(this)
  }

  /** Prism being turned with the mouse. */
  rotating?: Prism

  /** Whether the spotlight is shining. */
  get light() {
    return this.tool === 'Spotlight' && !this.viewPrism && !this.overheadView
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
   * @param session registered game or training session
   * @param launch fixed scenario or previous opening district to avoid for a new run
   */
  constructor(
    level = 1,
    session: SessionId = 'city',
    launch: { tea?: boolean; fixed?: Contract; lastSite?: string } = {},
  ) {
    this.world = new World()
    this.street.traffic.world = this.world
    const [x, z, yaw, pitch] = worldgen.waterways.spawn
    this.position.set(x, this.position.y, z)
    this.yaw = yaw
    this.pitch = pitch
    const entrance = session === 'city' && launch.tea && teaEntrance()
    if (entrance) {
      this.position.set(entrance.x, entrance.y, entrance.z)
      this.yaw = 0.24
      this.pitch = 0.1
    }
    this.difficulty = difficulties[level]
    this.world.update(this.position)
    if (session === 'deployment') this.startDeployment(launch.fixed, launch.lastSite)
    else this.startSession(session)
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
      courtSeat(this.world.courts, this.position) ??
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
      !this.walkingOnly &&
      !this.overheadView &&
      !this.viewPrism &&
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
    if (this.resting && !this.seat) this.resting = undefined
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

  /** Camera eye position. Allocates; prefer caching in hot loops. */
  get eye() {
    if (this.resting)
      return this.resting.clone().add(new Vector3(0, gameplay.on_foot.seated_eye_m, 0))
    return (
      this.viewPrism?.p.clone() ??
      this.position.clone().add(new Vector3(0, this.eyeHeight - (this.range?.duel?.drop ?? 0), 0))
    )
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

  /** Active decoys in the current contract. */
  get decoys() {
    return this.range?.deployment?.decoys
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
      .hit(
        ray.origin,
        ray.direction,
        zipline.highlight_distance,
        undefined,
        this.range?.deployment?.solids,
      )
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
    if (this.session === 'deployment' || !this.difficulty.reward) return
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
    return this.mode === 'blacklist' ? 0 : Math.trunc(base * this.difficulty.cost)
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
    if (this.range) {
      if (this.range.tracking) return this.range.steer(dx, dy)
      dx /= this.range.zoom
      dy /= this.range.zoom
    }
    if (this.street.seat) return this.street.driverCamera.look(this, this.street.seat, dx, dy)
    if (this.street.aboard && !this.street.lines.ride) return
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

  /** Select a numbered tool without changing camera zoom or vehicle controls. */
  selectToolSlot(slot: number) {
    if (
      this.street.aboard ||
      this.vertical.riding ||
      this.range?.tracking ||
      this.viewPrism ||
      this.overheadView
    )
      return
    const tool = toolSlots(this.availableTools)[slot]
    if (tool !== undefined) this.tool = tool
  }

  /** Raised optics and single-tool sessions zoom. Lowered equipment cycles in registry order. */
  wheel(step: number) {
    if (this.range?.deployment?.next) return this.range.deployment.select(step)
    if (this.street.aboard || this.vertical.riding || this.range?.tracking) return
    if (!this.range?.scoped && step && this.vertical.select(this, Math.sign(step))) return
    const options = this.availableTools
    if (
      this.range &&
      toolRegistry[this.tool].wheel === 'optics' &&
      (this.range.scoped || options.length === 1)
    )
      return this.range.wheel(step)
    if (this.viewPrism)
      this.zoom = clamp(
        this.zoom + step * beacons.prism.pov_zoom_step,
        beacons.prism.pov_min_fov,
        beacons.prism.pov_max_fov,
      )
    else if (this.overheadView) this.camera.zoom(step)
    else {
      this.tool = options[(options.indexOf(this.tool) + step + options.length) % options.length]
    }
  }

  /** City sessions share travel and tools. Training stations own their inputs. */
  get fieldPlay() {
    return this.session === 'city' || this.session === 'deployment'
  }

  /** A lowered rifle yields the shared Thread key to nearby transport. */
  get boardingPriority() {
    return !this.range?.scoped && this.street.canBoard(this, this.street.focus(this))
  }

  /** Handles a key press by `KeyboardEvent.code`. An empty code only stands up a seated player. */
  key(key: string) {
    if (this.fieldPlay && key === actions.immersive) {
      this.immersive = !this.immersive
      return
    }
    if (this.range && (!this.fieldPlay || !this.range.canUseTool)) return this.range.key(this, key)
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
    if (!this.viewPrism && !this.overheadView && !this.flyby && !this.resting) {
      if (key === actions.board && (this.tool !== 'Rifle' || this.boardingPriority)) {
        if (this.range?.state !== 'flight') this.street.key(this, key)
        return
      }
      if (
        this.tool === 'Rifle' &&
        (key === actions.overhead || key === actions.board || key === actions.transit)
      )
        return this.range?.key(this, key)
    }
    if (this.session === 'deployment' && this.range) {
      if (key === actions.transit && this.street.key(this, key)) return
      if (key === actions.jump) return this.jumpOrSwitchCable()
      if (key === actions.interact && this.hoveredCable) {
        this.transferCable()
        return
      }
      return this.range.key(this, key)
    }
    if (
      key === actions.grounded &&
      !this.street.aboard &&
      !this.overheadView &&
      !this.viewPrism &&
      !this.flyby
    ) {
      if (this.flight || !this.ground) {
        this.say('Land to change walking mode')
        return
      }
      this.walkingPreference = !this.walkingPreference
      this.say(
        this.walkingOnly ? 'Walking only · Flight and jetpack off' : 'Flight and jetpack available',
      )
      return
    }
    // Sitting: any key stands up; KeyX only stands.
    if (this.resting) {
      if (!key) return
      this.resting = undefined
      if (key === actions.rest) return
    }
    if (key === actions.rest) {
      this.sitDown()
      return
    }

    // Modal views swallow the key.
    if (this.flyby) {
      this.flyby = undefined
      return
    }
    if (this.viewPrism) {
      if (key === actions.interact || key === 'Escape') this.viewPrism = undefined
      return
    }
    if (!this.overheadView && this.street.key(this, key)) return

    // Camera and movement modes.
    if (key === actions.overhead || (this.overheadView && key === actions.flight)) {
      if (this.overheadView && !this.camera.overhead) return
      this.flight = false
      this.riddenCable = undefined
      this.velocity.setScalar(0)
      this.release()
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
    if (key === actions.interact) this.interact()
  }

  /** Sits on the nearest bench or refuge seat, facing out. */
  private sitDown() {
    const place = this.seat
    if (!place) return
    this.release()
    this.velocity.setScalar(0)
    this.resting = place.seat
    this.renderOffset.setScalar(0)
    this.yaw =
      'yaw' in place && typeof place.yaw === 'number'
        ? place.yaw
        : this.vertical.bench(this)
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

  /** Transfer to a prism or cable, or start or end a beacon link. */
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
  toolTarget(tool: Tool = this.tool) {
    const range = toolRegistry[tool].reach?.(this) ?? 0
    const eye = this.eye,
      direction = this.dir,
      normal = new Vector3()
    const point = this.world.hit(eye, direction, range, normal, this.range?.deployment?.solids)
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

    if (this.tool === 'Decoy' && this.range?.deployment) {
      const arc = this.range.deployment.arc.trace(this)
      return {
        point: arc.landing,
        normal,
        path: [],
        valid: !!arc.last,
        reason: arc.last ? '' : 'Aim lower',
        range,
        obstructed: false,
        direction: d,
      }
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
    const obstructed =
      !!anchor &&
      !reason &&
      blocked(this.world, path, anchor.normal, normal, this.range?.deployment?.solids)
    if (obstructed) reason = 'Cable obstructed'
    return { point, normal, path, valid: !reason, reason, range, obstructed, direction: d }
  }

  /** Drops held keys, pending cues and any in-progress tool action, e.g. on pause. */
  clearInput() {
    this.range?.clearSteering()
    this.keys.clear()
    this.cues.length = 0
    this.thrustTime = 0
    this.jumpPressed = false
    this.detaching = false
    this.release()
  }

  /** End a held prism rotation. */
  release() {
    this.rotating = undefined
  }

  /** Uses the current tool. `right` removes or cancels instead of placing. */
  click(right = false) {
    const command = clickAction(this, right)
    if (command === 'tool') toolRegistry[this.tool].use(this, right)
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

  /** Place, rotate or remove the prism under the pointer. */
  clickPrism(right: boolean) {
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
    const realSeconds = dt
    if (this.range) dt *= this.range.scale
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
    if (
      this.range &&
      (!this.fieldPlay || this.range.health.dead || this.range.tracking || this.range.replay)
    ) {
      this.thrustTime = 0
      return this.range.tick(this, dt, realSeconds)
    }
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
    this.updateThrust(dt)
    this.jumpPressed = false
    this.detaching = false

    this.range?.deployment?.onFoot(this)
    this.range?.tick(this, dt, realSeconds)
    if (this.session !== 'city') return

    // Gameplay.
    this.world.update(this.viewPrism?.p ?? this.position)
    this.collectNearby()
    if (this.source) this.advanceLink(this.source)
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
}
