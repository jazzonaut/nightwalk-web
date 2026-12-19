// Blacklist dispatch, shared sightings, street interception and escalating air support.
import { Vector3 } from 'three'
import { blueHour, duel, police as cfg, roadTraffic, physics, tools } from './config.ts'
import { StreetShots } from './street-shots.ts'
import { Subject } from './blue-hour.ts'
import { GuardRifle } from './guard-rifle.ts'
import { SecurityObserver, type Lead } from './security-observer.ts'
import { PoliceHelicopter } from './police-helicopter.ts'
import { solidDistance, terraceCover } from './mission-cover.ts'
import { PoliceRoute, nearDoor, pursuitSpeed, reportedRoof } from './police-route.ts'
import type { Game } from './game.ts'
import type { Motor } from './motor-vehicle.ts'
import type { WorldEvents } from './world-events.ts'

/** Validate positive metres, seconds and rates, with increasing escalation thresholds. */
export function validatePolice(data = cfg) {
  if (
    !Object.values(data).every((v) => Number.isFinite(v) && v > 0) ||
    data.cordon_after_s <= data.air_after_s ||
    data.deploy_m >= data.spawn_m ||
    data.spawn_m >= roadTraffic.fade_start ||
    data.siren_gain > 1 ||
    data.clearance_m <= data.hull_radius_m * 4 ||
    data.beam_range_m <= Math.hypot(data.clearance_m, data.orbit_m) ||
    data.beam_range_m > roadTraffic.radius ||
    data.hull_radius_m > data.orbit_m ||
    data.flight_mps * duel.sight_interval_s >= data.clearance_m
  )
    throw RangeError('Invalid police response')
}
validatePolice()

/** One car carries an officer until it stops. A lost or commandeered vehicle cannot report. */
class Patrol {
  readonly goal = new Vector3()
  readonly previous = new Vector3()
  readonly person: Subject
  readonly weapon: GuardRifle
  readonly observer: SecurityObserver
  private readonly axis = new Vector3()
  private readonly foot = new Vector3()
  route = new PoliceRoute()
  private readonly trafficSight = new StreetShots()
  private readonly noticeSeconds: number
  private visibleSeconds = 0
  private readonly carDoor = new Vector3()
  private readonly sidestep = new Vector3()
  private dropSpeed = cfg.winch_mps
  private flankUntil = 0
  private flankSide = 1
  covering = false
  airborne = false
  car?: Motor
  nextDispatch = 0
  watching = false

  constructor(game: Game, events: WorldEvents, index: number) {
    this.noticeSeconds =
      blueHour.security.notice_s * game.contractLevel.blacklist.detection_time_scale
    this.person = new Subject(index, 'Police', 0, 0, [0, 0, 0], 1, 2)
    this.person.sheltered = true
    this.observer = new SecurityObserver(
      this.person,
      game.contractLevel.blacklist.detection_time_scale,
    )
    this.weapon = new GuardRifle(game, events, this.observer, this)
  }

  release() {
    if (this.car) this.car.response = undefined
    this.car = undefined
    this.visibleSeconds = 0
    this.watching = false
  }

  private blocked(game: Game, point: Vector3, eye: Vector3) {
    const line = this.axis.subVectors(eye, point)
    const distance = line.length()
    if (!distance) return false
    return (
      this.trafficSight.cover(game.street.traffic, point, line.normalize(), distance) < distance
    )
  }

  private freeFall(dt: number) {
    const officer = this.person
    const { landing } = this.route.cable!
    this.dropSpeed += physics.movement.gravity * dt
    officer.position.y = Math.max(landing.y, officer.position.y - this.dropSpeed * dt)
    officer.gesture = 'brace'
    if (officer.position.y === landing.y) this.route.cable = undefined
  }

  private onFoot(game: Game, eye: Vector3, aim: Vector3, dt: number) {
    const officer = this.person
    officer.speed = 0
    officer.gesture = 'search'
    if (this.route.cable) {
      this.observer.standDown()
      if (game.range?.deployment?.police.helicopter?.retiring) {
        // The aircraft broke away after the officer left the skid.
        this.freeFall(dt)
      } else this.route.advance(game, officer, this.goal, dt)
      return
    }
    this.observer.tick(game, dt, eye, aim, !!game.riddenCable)
    if (this.observer.watching) {
      this.foot.copy(officer.position)
      this.foot.y += officer.height
      if (this.blocked(game, this.foot, eye)) this.observer.standDown()
    }
    // Turning a light or scope on and off changes the clue, not the visible body.
    this.visibleSeconds = this.observer.watching ? this.visibleSeconds + dt : 0
    this.watching = this.visibleSeconds >= this.noticeSeconds
    // A room entry takes priority over firing from the threshold.
    const seen = this.observer.watching
    let target = seen ? eye : this.goal
    // Step around a friendly or low cover that blocks the muzzle but leaves eyes exposed.
    if (seen && this.weapon.obstructed && game.time >= this.flankUntil) {
      const side = this.flankSide
      this.flankSide *= -1
      this.sidestep
        .set(eye.z - officer.z, 0, officer.x - eye.x)
        .normalize()
        .multiplyScalar(side * blueHour.escort_gap_m * 2)
        .add(officer.position)
      this.flankUntil = game.time + blueHour.reply_delay_s
    }
    const flanking = seen && game.time < this.flankUntil
    if (flanking) target = this.sidestep
    const room = game.room
    const entering =
      !this.covering &&
      room?.passable &&
      room.inside &&
      room.inward(officer.position) < blueHour.escort_gap_m
    if ((!seen || entering || flanking) && this.route.advance(game, officer, target, dt)) return
    const angle = Math.atan2(target.x - officer.x, target.z - officer.z)
    if (!seen && this.covering && room)
      officer.face(Math.atan2(room.door.x - officer.x, room.door.z - officer.z), dt)
    else officer.face(angle + (seen ? 0 : Math.sin(game.time / blueHour.check_s) * Math.PI), dt)
  }

  private driverDoor(car: Motor) {
    const side = car.width / 2 + physics.body.radius + 1e-4
    this.carDoor.copy(car.p)
    this.carDoor.x -= Math.cos(car.yaw) * side
    this.carDoor.z += Math.sin(car.yaw) * side
    return this.carDoor
  }

  tick(game: Game, eye: Vector3, aim: Vector3, dt: number, chase: boolean) {
    const traffic = game.street.traffic
    const person = this.person
    this.previous.copy(person.position)
    this.watching = false
    if (
      this.car &&
      (this.car.burning ||
        this.car.free ||
        !traffic.cars.includes(this.car) ||
        game.street.seat?.car === this.car)
    ) {
      this.release()
      this.nextDispatch = game.time + cfg.cooldown_s
    }
    if (person.down) {
      if (this.route.cable) this.freeFall(dt)
      return
    }
    if (person.present && person.position.distanceToSquared(eye) > roadTraffic.radius ** 2) {
      person.sheltered = true
      this.route = new PoliceRoute()
      this.observer.standDown()
      this.release()
    }
    if (
      person.present &&
      chase &&
      this.car?.response &&
      person.position.distanceToSquared(this.goal) > cfg.deploy_m ** 2
    ) {
      // Return to the driver door before resuming a vehicle chase.
      const door = this.driverDoor(this.car)
      this.observer.standDown()
      person.speed = 0
      if (Math.hypot(person.x - door.x, person.z - door.z) <= blueHour.escort_gap_m) {
        person.sheltered = true
        this.route = new PoliceRoute()
        this.car.response.holding = false
        this.visibleSeconds = 0
        return
      }
      if (this.route.advance(game, person, door, dt)) return
    }
    if (person.present) return this.onFoot(game, eye, aim, dt)
    if (this.airborne) return
    if (!this.car && game.time >= this.nextDispatch) {
      this.car = traffic.dispatch(this.goal, eye)
      this.nextDispatch = game.time + cfg.dispatch_s
    }
    const car = this.car
    if (!car?.response) return
    const dx = this.goal.x - car.p.x,
      dz = this.goal.z - car.p.z
    // Keep the lead cruiser mobile against a vehicle. Backup still dismounts ahead.
    if (chase && !car.alarm) car.response.holding = false
    if (
      !chase &&
      !car.turn &&
      !traffic.committed(car) &&
      (Math.hypot(dx, dz) < cfg.deploy_m ||
        (car.waiting >= cfg.cooldown_s && Math.hypot(dx, dz) < cfg.spawn_m))
    )
      car.response.holding = true
    if (car.response.holding && car.speed < roadTraffic.stopped_mps) {
      person.position.copy(this.driverDoor(car))
      person.yaw = Math.atan2(dx, dz)
      person.sheltered = false
      this.visibleSeconds = 0
      this.previous.copy(person.position)
      return
    }
    // A moving crew has a front windscreen, not a full-circle radar.
    this.foot.copy(car.p)
    this.foot.y += car.height + physics.body.radius
    const axis = this.axis.subVectors(eye, this.foot)
    const distance = axis.length()
    if (distance > blueHour.security.guard_range_m || distance === 0) {
      this.visibleSeconds = 0
      return
    }
    axis.normalize()
    const visible =
      axis.x * Math.sin(car.yaw) + axis.z * Math.cos(car.yaw) >
        Math.cos(blueHour.guard_half_angle_rad) &&
      solidDistance(game, this.foot, axis, distance, terraceCover(game)) >= distance - 1e-5 &&
      !this.blocked(game, this.foot, eye)
    this.visibleSeconds = visible ? this.visibleSeconds + dt : 0
    this.watching = this.visibleSeconds >= this.noticeSeconds
  }
}

/** Per-contract pursuit. Only received reports, audible distractions and confirmed eyes move the search. */
export class PoliceResponse {
  readonly units: Patrol[] = []
  readonly focus = new Vector3()
  readonly velocity = new Vector3()
  helicopter?: PoliceHelicopter
  private readonly pending = new Vector3()
  private readonly eye = new Vector3()
  private readonly aim = new Vector3()
  private readonly flank = new Vector3()
  private reporter?: Patrol | PoliceHelicopter
  private due = Infinity
  private start = Infinity
  private last = -Infinity
  private lastReport = -Infinity
  private lastVisual = -Infinity
  private heat = 0
  private nextAim = 0
  private airDisabled = false
  private fastRope?: Patrol
  private readonly search = new Vector3()
  private message = ''
  private until = 0
  private time = 0
  private readonly events: WorldEvents
  private readonly firstOfficer: number
  contact = ''
  level = 0
  constructor(events: WorldEvents, firstOfficer: number) {
    this.firstOfficer = firstOfficer
    this.events = events
  }

  /** Space the start of police aim warnings by one radio reply in simulation seconds.
   * Equal aim durations keep shots staggered without holding a fully aimed rifle. */
  beginAim() {
    if (this.time < this.nextAim) return false
    this.nextAim = this.time + blueHour.reply_delay_s
    return true
  }

  get radio() {
    return this.time < this.until ? this.message : ''
  }
  get searching() {
    return !this.contact && this.time - this.last >= blueHour.reply_delay_s
  }
  private say(text: string) {
    this.message = text
    this.until = this.time + blueHour.check_s
  }

  /** Guard and drone reports have already paid their own radio delay. */
  report(lead: Lead) {
    if (lead.confidence === 'curious' || lead.time < this.lastReport || lead.time < this.lastVisual)
      return
    this.focus.copy(lead.point)
    this.velocity.setScalar(0)
    this.lastVisual = -Infinity
    this.lastReport = lead.time
  }

  /** An unobserved contract starts a search at the victim, never at the player's position. */
  begin(game: Game, incident: Vector3) {
    this.time = this.start = game.time
    if (this.start - this.lastReport > blueHour.security.search_s) this.focus.copy(incident)
    this.level = 1
    this.say('Dispatch / Patrol responding')
  }

  /** A nearby audible cue can pull a search off the old trail. Direct sight wins. */
  sound(point: Vector3, shot: boolean) {
    if (!this.level || (!shot && (this.contact || this.due !== Infinity))) return
    const range = shot ? blueHour.security.hearing_m : tools.decoy.range
    if (
      !this.units.some((u) => {
        if (u.person.down) return false
        const p = u.person.present ? u.person.position : u.car?.p
        return p && p.distanceToSquared(point) <= range ** 2
      })
    )
      return
    if (shot) {
      this.last = this.time
      this.heat += cfg.air_after_s
      if (this.contact || this.due !== Infinity) return
    }
    this.focus.copy(point)
    if (shot) {
      const grid = blueHour.security.range_step_m
      this.focus.x = Math.round(point.x / grid) * grid
      this.focus.z = Math.round(point.z / grid) * grid
      this.focus.y = Math.round(point.y / grid) * grid
    }
    this.velocity.setScalar(0)
    this.lastVisual = -Infinity
    this.lastReport = this.time
    this.say(shot ? 'Shots reported / Check the block' : 'Noise reported / Check that sound')
  }

  escalate(air = false) {
    if (air) this.airDisabled = true
    this.last = this.time
    this.heat = cfg.cordon_after_s
    this.say(air ? 'Air unit hit / Breaking off' : 'Officer down / Seal the exits')
  }

  release() {
    for (const unit of this.units) unit.release()
    this.level = 0
    this.contact = ''
  }

  private transmit(
    game: Game,
    spotter: string,
    point: Vector3,
    source?: Patrol | PoliceHelicopter,
  ) {
    if (
      this.reporter instanceof Patrol
        ? this.reporter.person.down || (!this.reporter.car && !this.reporter.person.present)
        : this.reporter?.retiring
    ) {
      this.due = Infinity
      this.reporter = undefined
    }
    if (this.time >= this.due) {
      const elapsed = this.time - this.lastVisual
      if (elapsed <= cfg.cooldown_s)
        this.velocity
          .subVectors(this.pending, this.focus)
          .divideScalar(elapsed)
          .clampLength(0, roadTraffic.driving.nitro_top_speed_mps)
      else this.velocity.setScalar(0)
      this.focus.copy(this.pending)
      this.lastVisual = this.lastReport = this.time
      this.due = Infinity
    }
    if (spotter) {
      if (!this.contact) this.say(spotter + ' / Visual contact')
      this.last = this.time
      if (this.due === Infinity) {
        this.reporter = source
        this.pending.copy(point)
        this.due = game.time + blueHour.reply_delay_s
      }
    } else if (this.contact) this.say('Lost visual / Search last known position')
    this.contact = spotter
  }

  /** Run after mission perception, before resolving extraction. */
  tick(game: Game, dt: number, visual: boolean, sniper?: Vector3) {
    this.time = game.time
    this.eye.copy(game.position)
    this.eye.y += game.eyeHeight
    const horizontal = Math.cos(game.pitch)
    this.aim.set(
      -Math.sin(game.yaw) * horizontal,
      Math.sin(game.pitch),
      -Math.cos(game.yaw) * horizontal,
    )
    let spotter = ''
    let source: Patrol | PoliceHelicopter | undefined
    if (this.time - this.start >= cfg.dispatch_s) source = this.updatePatrols(game, dt)
    if (source instanceof Patrol) spotter = source.person.present ? 'Officer' : 'Patrol car'

    const air = this.helicopter
    if (air?.retiring && air.position.y > this.focus.y + cfg.beam_range_m)
      this.helicopter = undefined
    else if (air) {
      air.tick(
        game,
        this.focus,
        this.eye,
        dt,
        this.time - this.lastVisual <= blueHour.reply_delay_s + dt,
      )
      this.insertOfficer(game, air)
      if (air.progress >= 1) {
        source = air
        spotter = 'Helicopter'
      }
    }

    this.transmit(
      game,
      spotter || (visual ? 'Security' : sniper ? 'Overwatch' : ''),
      spotter || visual ? this.eye : (sniper ?? this.eye),
      source,
    )
    this.updateLevel(game, dt)
  }

  private insertOfficer(game: Game, air: PoliceHelicopter) {
    if (this.fastRope) {
      if (!this.fastRope.person.present || !this.fastRope.route.cable) {
        air.hovering = false
        air.approach = undefined
      }
      return
    }
    if (this.level < 3 || this.units.length < 3 || air.retiring) {
      air.approach = undefined
      return
    }
    const approaching = air.approach
    if (!air.prepareDrop(game, this.eye)) {
      if (!approaching && air.approach) this.say('Air unit / Preparing roof insertion')
      return
    }
    const { roof, landing } = air.approach!
    air.hovering = true
    const unit = new Patrol(game, this.events, this.firstOfficer + this.units.length)
    this.fastRope = unit
    unit.airborne = true
    unit.person.sheltered = false
    unit.person.position.copy(air.origin)
    unit.person.position.y -= unit.person.height
    unit.previous.copy(unit.person.position)
    unit.person.yaw = air.yaw
    unit.route.rappel(roof, air.origin, landing)
    this.units.push(unit)
    this.say('Air unit / Officer descending')
  }

  private updatePatrols(game: Game, dt: number) {
    let source: Patrol | undefined
    if (this.time - this.lastVisual > cfg.cooldown_s) this.velocity.setScalar(0)
    const count = this.level
    while (this.units.length < count) {
      const unit = new Patrol(game, this.events, this.firstOfficer + this.units.length)
      this.units.push(unit)
    }
    const room = game.room?.passable && nearDoor(game.room, this.focus) ? game.room : undefined
    const lead = this.units.find((u) => !u.airborne && !u.person.down)
    const entry = room
      ? (this.units.find((u) => !u.airborne && u.person.present && !u.covering) ??
        this.units.find((u) => !u.airborne && u.person.present) ??
        lead)
      : lead
    const roof = this.focus.y > physics.body.height ? reportedRoof(game, this.focus) : undefined
    let coverSide = 1
    for (let i = 0; i < this.units.length; i++) {
      const unit = this.units[i]
      if (i >= count && !unit.person.present && !unit.person.down) {
        unit.release()
        continue
      }
      unit.goal.copy(this.focus)
      if (i === 1) unit.goal.addScaledVector(this.velocity, cfg.predict_s)
      if (i === 2) {
        const direction = this.aimForBlock()
        unit.goal.x += direction.z * cfg.deploy_m
        unit.goal.z -= direction.x * cfg.deploy_m
      }
      unit.covering = false
      if (!unit.airborne && room && unit !== entry) {
        // Keep the aisle clear for the first officer. Watch the exit from the pavement.
        unit.covering = true
        const offset = blueHour.escort_gap_m * 2
        room.world(coverSide * offset, 0, -offset, unit.goal)
        coverSide = -coverSide
      } else if (!unit.airborne && roof && unit.person.present) {
        // Street teams cover different sides of the base instead of walking into the tower.
        unit.goal.y = 0
        const margin = blueHour.escort_gap_m
        if (i === 0)
          unit.goal.x = unit.person.x < this.focus.x ? roof.min.x - margin : roof.max.x + margin
        else unit.goal.z = i === 1 ? roof.max.z + margin : roof.min.z - margin
      } else if (unit.person.present && this.searching && !room && !unit.airborne) {
        // Sweep adjacent sectors after reaching the lead, without updating shared evidence.
        const elapsed = this.time - Math.max(this.last, this.lastReport, this.start)
        if (
          elapsed > blueHour.check_s &&
          unit.person.position.distanceToSquared(this.focus) < cfg.deploy_m ** 2
        ) {
          const angle = ((i + Math.floor(elapsed / blueHour.check_s)) * Math.PI * 2) / 3
          this.search.set(Math.cos(angle), 0, Math.sin(angle))
          unit.goal.addScaledVector(this.search, (pursuitSpeed(game) * blueHour.check_s) / 2)
        }
      }
      const chase =
        unit === lead && Math.hypot(this.velocity.x, this.velocity.z) > roadTraffic.local_mps
      unit.tick(game, this.eye, this.aim, dt, chase)
      if (unit.watching) source = unit
    }
    return source
  }

  private updateLevel(game: Game, dt: number) {
    if (this.contact) this.heat += dt * game.contractLevel.blacklist.patrol_speed_scale
    else if (this.time - this.last >= cfg.cooldown_s) this.heat = Math.max(0, this.heat - dt)
    this.heat = Math.min(cfg.cordon_after_s, this.heat)
    const next = this.heat >= cfg.cordon_after_s ? 3 : this.heat >= cfg.air_after_s ? 2 : 1
    if (next > this.level) {
      if (!this.airDisabled)
        this.say(
          next === 3
            ? 'Lockdown / Block the cross streets'
            : 'Air unit inbound / Cut off their route',
        )
      if (!this.helicopter && !this.airDisabled)
        this.helicopter = new PoliceHelicopter(game, this.focus)
      if (this.helicopter && !this.airDisabled) this.helicopter.retiring = false
    }
    if (next < this.level && next === 1 && this.helicopter) this.helicopter.retiring = true
    this.level = next
  }

  private aimForBlock() {
    const direction = this.flank.copy(this.velocity)
    direction.y = 0
    return direction.lengthSq() ? direction.normalize() : direction.set(0, 0, 1)
  }
}
