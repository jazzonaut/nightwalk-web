// Free shooting, rooftop practice, optics and swept projectile collision in metres and seconds.
import { StreetShots } from './street-shots.ts'
import { Health } from './health.ts'
import { missionAction } from './actions.ts'
import { Box3, MathUtils, Ray, Vector3, Vector2 } from 'three'
import type { Contract } from './contracts.ts'
import { blacklist as cfg, blueHour, contracts, roadTraffic } from './config.ts'
import { solidDistance } from './mission-cover.ts'
import { WorldEvents, RifleEvents } from './world-events.ts'
import { BlueHour } from './blue-hour.ts'
import { Deployment } from './deployment.ts'
import { Duel } from './duel.ts'
import { sweptContact, zeroRifle } from './ballistics.ts'
import type { Game } from './game.ts'

/** Free roam, practice patrol, rival duel or Blue Hour session. One live player round at a time, in metres and seconds. */
export class Blacklist {
  /** Pending offers while the player traverses the city without an active assignment. */
  inbox: Contract[] = []
  /** Free shots use the nearest city surface and have no practice target. */
  get roaming() {
    return this.city || this.inbox.length > 0
  }
  private reportTime = 0
  readonly events = new WorldEvents()
  private readonly rifle = new RifleEvents(this.events, 'player')
  private readonly rival = new RifleEvents(this.events, 'rival')

  readonly health: Health

  private readonly city: boolean

  constructor(health = new Health(), city = false) {
    this.city = city
    this.health = health
    this.events.subscribe((event) => this.duel?.perceive(event, this.distance))
  }

  /** Equipment is locked during guidance, death and the result replay. */
  get canUseTool() {
    return !this.health.dead && !this.tracking && (!this.deployment || !this.resolved)
  }

  /** A launched round retains its equipment until impact or expiry. */
  get canSwitchTool() {
    return this.canUseTool && this.state !== 'flight'
  }

  /** A hit resolves a practice target. Deployment owns its own outcome. */
  get resolved() {
    return this.deployment ? this.deployment.phase !== 'active' : this.hit || !!this.duel?.defeated
  }

  /** Live terrace shared by both tools during deployment. */
  get watch() {
    return this.surveillance ?? this.deployment?.watch
  }

  surveillance?: BlueHour
  deployment?: Deployment
  duel?: Duel
  private round = 0
  private previousTarget = new Vector3()

  overclock = false
  armed = false
  guidance = true

  /** Normalised slow-motion envelope. Flight durations and transitions use real seconds. */
  focus = 0
  tracking = false
  rideTime = 0
  returnTime = 0
  private offset = new Vector2()

  /** Fraction of maximum steering offset currently applied. */
  get deflection() {
    return this.offset.length() / cfg.thread_turn_rad
  }
  readonly bank = new Vector2()
  readonly previous = new Vector3()
  private right = new Vector3()
  private up = new Vector3()
  private pending = new Vector2()

  /** Lower the scope behind the parapet without forgetting the selected power. */
  get aiming() {
    return this.scoped && !this.duel?.drop && !this.tracking
  }

  /** Strength of the heartbeat and background ducking, in [0, 1]. */
  get tension() {
    if (this.tracking) return 1
    return this.deployment?.escaping
      ? Math.max(this.focus, 1 - this.deployment.escapeProgress)
      : this.focus
  }

  /** A completed job can replay the shot without enabling live steering or changing the clock. */
  get replay() {
    const run = this.deployment
    return run?.next && run.replay.playing ? run.replay : undefined
  }

  /** Physical projectile centre, in city metres. */
  get projectile() {
    return this.ray.origin
  }

  /** Signed distance along the original shot to the surveyed rooftop, in metres. */
  get remaining() {
    return this.distance - this.flight * cfg.speed_mps
  }

  /** Scale the world clock, retaining fine control during the final approach. */
  get scale() {
    if (!this.tracking) return MathUtils.lerp(1, cfg.overclock_scale, this.focus)
    const cruise = Math.max(cfg.thread_terminal_mps, this.distance / cfg.thread_cruise_s)
    const brake = MathUtils.smoothstep(this.remaining, 0, this.distance * cfg.thread_brake_fraction)
    return MathUtils.lerp(cfg.thread_terminal_mps, cruise, brake) / cfg.speed_mps
  }

  station = 0
  readonly target = new Vector3()
  /** Latest surface contact in world metres. Hidden once impactTime reaches zero. */
  readonly impact = new Vector3()
  impactTime = 0
  /** Latest dynamic contact in world metres, captured before the round and actor move on. */
  contactEffect?: {
    kind: 'blood' | 'vehicle' | 'drone'
    time: number
    point: Vector3
    direction: Vector3
    floor?: number
  }
  /** Last manual reading in metres. Infinity means the laser found no return. */
  reading?: number

  patrolSpeed = cfg.walk_mps
  heading = 1
  elapsed = 0
  zoom = 1
  private binoculars = false

  /** Match optic limits on handoff without losing the selected point of aim. */
  equipOptics(binoculars: boolean) {
    this.binoculars = binoculars
    if (binoculars) this.overclock = false
    this.power = this.limitPower(this.power)
  }

  private limitPower(power: number) {
    const min = this.surveillance
      ? blueHour.overview_zoom
      : this.binoculars
        ? blueHour.recon_zoom_min
        : cfg.zoom_min
    return MathUtils.clamp(power, min, this.binoculars ? blueHour.recon_zoom_max : cfg.zoom_max)
  }

  power = cfg.zoom_min
  scoped = false
  recoil = 0
  private readonly streetShots = new StreetShots()
  /** Street hits stop the round without resolving a mission or a practice target. */
  streetHit?: 'vehicle' | 'pedestrian'
  hit = false
  state: 'ready' | 'flight' | 'complete' = 'ready'
  distance = 0

  /** Elapsed flight time in seconds including the final partial step. */
  flight = 0

  /** Integrated path of the latest round in metres, including the final partial step. */
  travelled = 0

  /** Seconds left in the current rifle cycle on the real clock. */
  get cycleRemaining() {
    return this.cooldown
  }

  private cooldown = 0
  readonly velocity = new Vector3()
  private ray = new Ray()
  private next = new Vector3()
  private contact = new Vector3()
  private relative = new Ray()

  private bounds = new Box3(
    new Vector3(-cfg.width_m / 2, 0, -cfg.depth_m / 2),
    new Vector3(cfg.width_m / 2, cfg.height_m, cfg.depth_m / 2),
  )

  /** Reset the patrol and settle the crosshair at chest height midway along its route. */
  reset(game: Game, station = this.station, opposed = !!this.duel) {
    this.health.reset()
    this.patrolSpeed = cfg.walk_mps * game.difficulty.blacklist.patrol_speed_scale
    if (opposed) {
      const inspect = this.duel?.inspecting ?? false
      this.duel = new Duel(
        station,
        ++this.round,
        this.rival,
        game.difficulty.blacklist.aim_time_scale,
      )
      this.duel.inspecting = inspect
      this.overclock = false
      this.focus = 0
    }
    this.tracking = false
    this.rideTime = this.returnTime = 0
    this.offset.set(0, 0)
    this.clearSteering()
    this.station = station
    game.position.fromArray(cfg.stations_m[station])
    game.world.update(game.position)
    this.impactTime = 0
    this.contactEffect = undefined
    this.reading = undefined

    this.target.fromArray(cfg.target_m)
    const aim = this.next.copy(this.target).sub(game.eye)
    aim.y += cfg.height_m * 0.64
    this.distance = aim.length()
    game.yaw = Math.atan2(-aim.x, -aim.z)
    game.pitch = Math.asin(aim.y / this.distance)

    this.elapsed = this.cooldown = this.recoil = this.travelled = this.flight = 0
    this.heading = 1
    this.hit = false
    this.state = 'ready'
    game.cues.length = 0
  }

  /** Open the fixed observation post with the three subjects in view. */
  observe(game: Game) {
    this.surveillance = new BlueHour()
    this.binoculars = true
    game.position.fromArray(blueHour.observer_m)
    game.world.update(game.position)
    this.target.fromArray(blueHour.terrace_m)
    const sight = this.next.copy(this.target).sub(game.eye)
    sight.y += cfg.height_m * 0.64
    this.distance = sight.length()
    game.yaw = Math.atan2(-sight.x, -sight.z)
    game.pitch = Math.asin(sight.y / this.distance)
    this.scoped = true
    this.power = this.zoom = blueHour.initial_zoom
  }

  /** Survey the terrace from the initial roof without locking the player's view. */
  deploy(game: Game, faceSite = false) {
    this.deployment = new Deployment(game, this.events)
    this.target.copy(this.deployment.terrace)
    const sight = this.next.copy(this.target).sub(game.eye)
    this.distance = sight.length()
    if (faceSite) {
      game.yaw = Math.atan2(-sight.x, -sight.z)
      game.pitch = Math.asin(sight.y / this.distance)
    }
    this.power = blueHour.initial_zoom
  }

  /** Consume the same stable action IDs as the other city modes. */
  key(game: Game, key: string) {
    const command = missionAction(key)
    if (this.surveillance) {
      if (command === 'restart') this.observe(game)
      if (command === 'interact') this.surveillance.record(game)
      return
    }
    if (this.roaming && this.health.dead) {
      if (command === 'restart') {
        if (this.city) game.respawnCity()
        else game.startDeployment()
      }
      return
    }
    if (this.inbox.length && !this.tracking && (command === 'interact' || command === 'restart')) {
      if (command === 'interact') game.startDeployment()
      else if (this.inbox.length > 1) this.inbox.push(this.inbox.shift()!)
      return
    }
    if (this.deployment) {
      if (command === 'interact' && this.deployment.next && !this.health.dead)
        return game.startDeployment()
      if (command === 'restart' && (!this.resolved || this.health.dead))
        return game.startDeployment()
      if (this.deployment.phase !== 'active' || command === 'nextRoof') return
      if (command === 'interact') {
        if (game.tool === 'Binoculars') this.watch?.record(game)
        return
      }
    }
    if (game.tool !== 'Rifle') return
    if (command === 'inspectRival' && this.duel) this.duel.inspecting = !this.duel.inspecting
    if (command === 'overclock' && (!this.duel || this.duel.charge > 0))
      this.overclock = !this.overclock
    if (command === 'thread' && !this.tracking) this.armed = !this.armed
    if (command === 'steering') {
      this.guidance = !this.guidance
      this.clearSteering()
    }
    if (command === 'returnToRoof' && this.tracking) this.leaveFlight()
    if (this.roaming) return
    if (command === 'interact' && !this.tracking) this.measure(game)
    if (command === 'restart') this.reset(game)
    if (command === 'nextRoof') this.reset(game, (this.station + 1) % cfg.stations_m.length)
  }

  /** Release accumulated mouse deltas on pause or when handing the camera back. */
  clearSteering() {
    this.pending.set(0, 0)
    this.bank.set(0, 0)
  }

  /** Accumulate look deltas in radians until the next physics tick. */
  steer(dx: number, dy: number) {
    if (this.guidance) {
      this.pending.x += dx * cfg.thread_sensitivity
      this.pending.y -= dy * cfg.thread_sensitivity
    }
  }

  private turn(dt: number) {
    this.bank.multiplyScalar(Math.exp(-cfg.time_response * dt))
    // Clamp the offset in camera space. Discard excess travel at the rim
    // so even a tiny movement back towards centre takes effect immediately.
    this.pending.add(this.offset).clampLength(0, cfg.thread_turn_rad).sub(this.offset)
    const angle = this.pending.length()
    if (!angle) {
      this.pending.set(0, 0)
      return
    }

    // Rotate in the same unrolled basis used by the chase camera.
    const v = this.velocity
    const speed = v.length()
    this.right.set(-v.z, 0, v.x).normalize()
    this.up.crossVectors(this.right, v).normalize()
    this.offset.add(this.pending)
    this.bank.add(this.pending).clampLength(0, cfg.thread_turn_rad)
    const lateral = (speed * Math.sin(angle)) / angle
    v.multiplyScalar(Math.cos(angle))
      .addScaledVector(this.right, this.pending.x * lateral)
      .addScaledVector(this.up, this.pending.y * lateral)
    this.pending.set(0, 0)
  }

  private leaveFlight() {
    this.tracking = false
    this.returnTime = cfg.thread_return_s
    this.clearSteering()
  }

  /** Rifle or binocular sightline to a visible vehicle, capped by the same cover as a shot. */
  aimedVehicle(game: Game) {
    if (
      !game.fieldPlay ||
      !this.canUseTool ||
      game.street.aboard ||
      game.viewPrism ||
      game.overheadView ||
      game.flyby ||
      (game.tool !== 'Rifle' && game.tool !== 'Binoculars')
    )
      return
    const eye = game.eye,
      dir = game.dir
    const reach = Math.min(cfg.range_m, roadTraffic.fade_end)
    const distance = this.streetShots.trace(game.street.traffic, eye, dir, reach, 0, 0, eye, true)
    const car = this.streetShots.vehicle
    this.streetShots.clear()
    if (car && distance < solidDistance(game, eye, dir, reach, this.deployment?.solids)) return car
  }

  /** Sample the nearest solid surface or subject under the reticle, up to the rifle's reach. */
  private measure(game: Game) {
    const eye = game.eye
    const direction = game.dir
    const wall = solidDistance(game, eye, direction, cfg.range_m, this.duel?.cover)
    const sight = this.relative
    sight.origin.copy(eye).sub(this.target)
    sight.direction.copy(direction)
    const subject =
      !this.hit && sight.intersectBox(this.bounds, this.contact)
        ? sight.origin.distanceTo(this.contact)
        : Infinity
    this.reading = Math.min(wall, subject)
    if (this.reading >= cfg.range_m - 1e-6) this.reading = Infinity
  }

  /** Scoped shots cross the optical axis at the surveyed roof distance in metres. */
  fire(game: Game) {
    if (game.tool !== 'Rifle') return
    if (this.state === 'flight' || this.resolved || this.cooldown > 0) return
    if (!this.canUseTool) return
    this.hit = false
    this.streetHit = undefined
    this.deployment?.fired(game.position)
    const zeroed = this.aiming
    this.tracking = this.armed
    this.offset.set(0, 0)
    this.rideTime = this.returnTime = 0
    this.clearSteering()
    this.ray.origin.copy(game.eye)
    this.previous.copy(this.ray.origin)
    this.velocity.copy(game.dir)
    // Free movement can put the terrace beyond the round's lifetime or right at the eye.
    // Use the reachable part of the sightline for both the zero and the Thread clock.
    if (this.roaming)
      this.distance = solidDistance(game, this.ray.origin, this.velocity, cfg.range_m)
    else if (this.deployment)
      this.distance = Math.min(cfg.range_m, this.target.distanceTo(this.ray.origin))
    if (game.fieldPlay) {
      const traffic = game.street.traffic
      traffic.foot.startle(this.ray.origin, traffic.cityTime, traffic.rain)
      if (this.roaming)
        this.distance = Math.min(
          this.distance,
          this.streetShots.trace(traffic, this.ray.origin, this.velocity, this.distance, 0),
        )
      this.streetShots.clear()
    }
    if (zeroed && this.distance > 0) zeroRifle(this.velocity.multiplyScalar(this.distance))
    else this.velocity.multiplyScalar(cfg.speed_mps)
    this.travelled = 0
    this.flight = 0
    this.state = 'flight'
    this.cooldown = cfg.cycle_s
    this.recoil = cfg.recoil_rad
    this.deployment?.replay.sample(this.ray.origin, 0, 0)
    this.rifle.launch(game.time, this.ray.origin)
    game.cues.push('Rifle')
  }

  /** Wheel steps scale the desired magnification geometrically. */
  wheel(step: number) {
    if (!this.canUseTool) return
    this.scoped = true
    this.power = this.limitPower(this.power * cfg.zoom_step ** -step)
  }

  /** Update the moving box and test a segment relative to it each fixed step. */
  tick(game: Game, dt: number, realSeconds = dt) {
    this.focus = MathUtils.damp(this.focus, Number(this.overclock), cfg.time_response, realSeconds)
    this.returnTime = Math.max(0, this.returnTime - realSeconds)
    if (this.tracking) {
      this.rideTime += realSeconds
      this.previous.copy(this.projectile)
      this.turn(realSeconds)
    }
    this.cooldown = Math.max(0, this.cooldown - realSeconds)
    this.recoil *= Math.exp(-realSeconds / cfg.recovery_s)
    this.zoom = MathUtils.damp(
      this.zoom,
      this.aiming || (this.tracking && this.scoped)
        ? this.power
        : this.surveillance
          ? blueHour.overview_zoom
          : 1,
      cfg.zoom_rate,
      realSeconds,
    )
    this.impactTime = Math.max(0, this.impactTime - realSeconds)
    if (this.surveillance) return this.surveillance.tick(game, dt)
    this.previousTarget.copy(this.target)
    if (this.deployment) {
      this.deployment.tick(game, dt)
      if (this.resolved) {
        this.replay?.advance(realSeconds)
        this.reportTime += realSeconds
        if (this.reportTime >= contracts.report_s && !this.health.dead) game.awaitContract()
        this.scoped = this.overclock = false
        if (this.tracking) this.leaveFlight()
        this.state = 'complete'
        return
      }
      if (this.state !== 'flight') this.distance = this.target.distanceTo(game.eye)
    } else if (this.duel) {
      this.elapsed += dt
      this.duel.tick(game, this, dt, realSeconds)
      if (this.duel.defeated && this.tracking) this.leaveFlight()
    } else if (!this.roaming && !this.hit) this.advancePatrol(dt)
    if (this.state === 'flight') this.advanceRound(game, dt)
    if (this.tracking && (this.state !== 'flight' || this.remaining < -cfg.thread_pass_m))
      this.leaveFlight()
  }

  private advancePatrol(dt: number) {
    this.elapsed += dt
    const half = cfg.patrol_half_width_m
    const phase = (this.elapsed * this.patrolSpeed + half) % (4 * half)
    this.heading = phase < 2 * half ? 1 : -1
    this.target.x = cfg.target_m[0] + half - Math.abs(phase - 2 * half)
  }

  private checkPasses(time: number, origin: Vector3, unit: Vector3, metres: number) {
    if (this.deployment) {
      for (const sniper of this.deployment.snipers)
        if (!sniper.down)
          this.rifle.pass(time, origin, unit, metres, sniper.actor, sniper.target, cfg.height_m)
      for (const person of this.deployment.watch.subjects) {
        if (person.present && person !== this.deployment.struck)
          this.rifle.pass(time, origin, unit, metres, person.index, person.position, person.height)
      }
    } else if (!this.hit) {
      this.rifle.pass(
        time,
        origin,
        unit,
        metres,
        this.duel ? 'rival' : 'practice',
        this.target,
        cfg.height_m,
      )
    }
  }

  private recordContact(game: Game, direction: Vector3) {
    const drone =
      this.hit && (this.deployment?.victim === 'drone' || this.deployment?.victim === 'helicopter')
    let floor: number | undefined
    if (this.streetHit) floor = this.streetShots.floor(game.street.traffic)
    else if (this.deployment) floor = this.deployment.struck?.position.y
    else floor = cfg.target_m[1]

    this.contactEffect = {
      kind: this.streetHit === 'vehicle' ? 'vehicle' : drone ? 'drone' : 'blood',
      time: game.time,
      point: this.impact.clone(),
      direction: direction.clone(),
      floor,
    }
  }

  private advanceRound(game: Game, dt: number) {
    const step = Math.min(dt, cfg.range_m / cfg.speed_mps - this.flight)
    const origin = this.ray.origin
    this.next.copy(origin).addScaledVector(this.velocity, step)
    this.next.y -= (cfg.gravity_mps2 * step * step) / 2
    this.velocity.y -= cfg.gravity_mps2 * step

    const delta = this.ray.direction.subVectors(this.next, origin)
    const length = delta.length()
    const fraction = this.roaming
      ? Infinity
      : (this.deployment?.contact(origin, delta, step / dt) ??
        sweptContact(origin, delta, this.previousTarget, this.target, step / dt, cfg.height_m))
    const wall = solidDistance(
      game,
      origin,
      delta.normalize(),
      length,
      this.deployment?.solids ?? this.duel?.cover,
    )
    const traffic = game.street.traffic
    const street = game.fieldPlay
      ? this.streetShots.trace(
          traffic,
          origin,
          delta,
          length,
          step / dt,
          dt,
          this.tracking ? origin : game.eye,
        )
      : Infinity
    const target = length * fraction
    this.hit = fraction <= 1 && target < wall && target <= street
    if (street < wall && street < target) {
      this.streetHit = this.streetShots.kind
      game.say(this.streetShots.strike(traffic))
    }
    if (this.hit && this.deployment) {
      this.deployment.confirm()
      if (this.deployment.struck === this.deployment.watch.principal) this.scoped = false
      this.overclock = false
    }
    const blocked = !!this.streetHit || wall < length - 1e-6
    const travelled = Math.min(target, street, wall, length)
    this.travelled += travelled
    this.flight += (step * travelled) / length

    if (this.deployment) {
      const point = this.contact.copy(origin).addScaledVector(delta, travelled)
      this.deployment.replay.sample(
        point,
        this.travelled,
        this.flight,
        this.hit &&
          (this.deployment.wrongSuspect ||
            this.deployment.struck === this.deployment.watch.principal),
      )
    }
    if (!this.roaming) this.checkPasses(game.time, origin, delta, travelled)
    if (this.hit || blocked) {
      this.impact.copy(origin).addScaledVector(delta, travelled)
      this.impactTime = cfg.impact_s
      if (this.streetHit || this.hit) this.recordContact(game, delta)
      const victim = this.deployment?.victim ?? (this.duel ? 'rival' : 'practice')
      if (game.fieldPlay) traffic.foot.startle(this.impact, traffic.cityTime, traffic.rain)
      this.rifle.impact(
        game.time,
        this.impact,
        this.hit ? victim : this.streetHit === 'pedestrian' ? 'pedestrian' : undefined,
      )
    }
    if (this.hit || blocked || this.flight >= cfg.range_m / cfg.speed_mps - 1e-9) {
      this.state = 'complete'
      game.cues.push(this.hit || this.streetHit === 'pedestrian' ? 'Confirm' : 'Deflect')
    }
    this.streetShots.clear()
    origin.copy(this.hit || blocked ? this.impact : this.next)
  }
}
