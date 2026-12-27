// Kinesis owns the physical tether, facade extensions and the player's local timeline.
import { Box3, MathUtils, Vector3 } from 'three'
import { physics, timestep, tools } from './config.ts'
import type { Game } from './game.ts'
import type { Craft } from './traffic.ts'
import { KineticFlight } from './kinetic-flight.ts'
import type { Motor } from './motor.ts'
import {
  fallenCentre,
  releaseBody,
  suspend,
  toss,
  type FallenPedestrian,
} from './pedestrian-motion.ts'
import { StreetShots } from './street-shots.ts'
import { localFloor } from './terrain.ts'
import { canStand } from './movement.ts'

const cfg = tools.kinesis
const { body } = physics
const zero = new Vector3()
const normal = new Vector3()
const target = new Vector3()
const velocity = new Vector3()
const direction = new Vector3()
const volume = new Box3()
const size = new Vector3()
const capacity = Math.ceil(cfg.rewind_s / timestep)
const skin = 0.001 // millimetre tolerance for touching faces

type Gesture = 'grab' | 'throw' | 'blink' | 'ledge' | 'rewind' | 'drop'

function freeToMove(game: Game) {
  return (
    !game.overheadView &&
    !game.street.aboard &&
    !game.vertical.riding &&
    !game.resting &&
    !game.riddenCable &&
    !game.street.waiting &&
    !game.street.lines.queued &&
    !game.range?.tracking &&
    !game.range?.health.dead
  )
}

/** One player timeline and one tether per session. Distances in metres, time in seconds. */
export class Kinesis {
  private sight = new StreetShots()
  private car?: Motor
  private flight?: KineticFlight
  private launched: KineticFlight[] = []
  private person?: FallenPedestrian
  private span = cfg.hold_m
  readonly centre = new Vector3()
  readonly source = new Vector3()
  radius = 0
  gesture: Gesture = 'drop'
  pulse = 0
  serial = 0
  clock = 0
  rewinding = false
  private count = 0
  private write = 0
  private readonly frames = Array.from({ length: capacity }, () => ({
    p: new Vector3(),
    v: new Vector3(),
    yaw: 0,
    pitch: 0,
    ground: false,
    flight: false,
  }))

  get seconds() {
    return this.count * timestep
  }
  /** A tether takes priority over an overlapping Gravity Well. */
  holds(person: FallenPedestrian) {
    return this.person === person
  }

  /** Protect this craft from pool eviction while tethered, as for a piloted craft. */
  get aircraft(): Craft | undefined {
    return this.flight?.craft
  }

  get holding() {
    return !!(this.car || this.person || this.flight)
  }

  private flash(kind: Gesture, p: Vector3) {
    this.gesture = kind
    this.source.copy(p)
    this.serial++
    this.pulse = 1
  }

  cancel() {
    if (this.flight) this.flight.craft.speed = 0
    this.flight = undefined
    this.car = this.person = undefined
    this.rewinding = false
  }

  reset() {
    this.cancel()
    this.count = this.pulse = 0
  }

  use(game: Game, right: boolean, modified: boolean) {
    if (!freeToMove(game)) return game.say('Leave the ride or queue first')
    if (this.rewinding) return
    if (modified && right) {
      if (!this.count) return game.say('No movement recorded yet')
      this.cancel()
      this.rewinding = true
      this.flash('rewind', game.position)
    } else if (this.holding) this.release(game, !right)
    else if (modified) this.ledge(game)
    else if (right) this.blink(game)
    else this.grab(game)
  }

  reel(step: number) {
    this.span = MathUtils.clamp(
      this.span + step * cfg.reel_m,
      this.radius + body.height,
      cfg.reach_m,
    )
  }

  private grab(game: Game) {
    const eye = game.eye,
      dir = game.dir,
      traffic = game.street.traffic
    const craft = this.sight.grab(game, eye, dir, cfg.reach_m, cfg.grab_margin_m)
    const car = this.sight.vehicle
    const person = !car ? this.sight.detach(traffic) : undefined
    this.sight.clear()
    if (craft) {
      if (
        game.ground &&
        Math.abs(game.position.y - craft.roof) < skin &&
        Math.hypot(game.position.x - craft.p.x, game.position.z - craft.p.z) <=
          Math.hypot(craft.width, craft.length) / 2
      )
        return game.say('Step off the roof first')
      const previous = this.launched.findIndex((f) => f.craft === craft)
      this.flight = previous < 0 ? new KineticFlight(craft) : this.launched.splice(previous, 1)[0]
      craft.hover()
      this.radius = Math.hypot(craft.width, craft.length, craft.height) / 2
    } else if (car) {
      if (car.burning || car.destroyed || car === game.street.surf)
        return game.say('Choose another vehicle')
      if (!car.free) traffic.takeWheel(car)
      if (!car.free) return game.say('Vehicle out of reach')
      this.car = car
      this.radius = Math.hypot(car.width, car.length, car.height) / 2
    } else if (person) {
      this.person = person
      toss(person, zero)
      person.ragdoll = undefined
      this.radius = body.height / 2
    } else return game.say('Aim at a vehicle or pedestrian')
    this.span = Math.max(cfg.hold_m, this.radius + body.height)
    this.locate()
    game.messageUntil = 0
    this.flash('grab', this.centre)
  }

  private locate() {
    if (this.flight) this.centre.copy(this.flight.craft.p)
    if (this.car) this.centre.copy(this.car.p).setY(this.car.p.y + this.car.height / 2)
    if (this.person) fallenCentre(this.person, this.centre)
  }

  private setVelocity(v: Vector3) {
    if (this.flight) this.flight.velocity.copy(v)
    const car = this.car
    if (car?.free) {
      car.free.vertical = v.y
      car.free.velocity.copy(v).setY(0)
      car.speed = car.free.velocity.length()
    }
    if (this.person) {
      if (!this.person.motion) toss(this.person, zero)
      this.person.motion!.velocity.copy(v)
    }
  }

  private release(game: Game, launch: boolean) {
    velocity.copy(game.dir).multiplyScalar(launch ? cfg.throw_mps : 0)
    this.setVelocity(velocity)
    if (this.flight && launch) {
      this.flight.coast = cfg.air_coast_s
      this.launched.push(this.flight)
      this.flight = undefined
    }
    if (this.person) releaseBody(this.person)
    this.flash(launch ? 'throw' : 'drop', this.centre)
    this.cancel()
  }

  /** Drive the existing collision solvers with a capped pursuit velocity before their step. */
  pull(game: Game, dt: number) {
    if (!this.holding || !dt) return
    const { traffic, surf } = game.street
    if (
      !freeToMove(game) ||
      (this.flight && !game.aircraft.pool.includes(this.flight.craft)) ||
      (this.car &&
        (surf === this.car ||
          this.car.burning ||
          this.car.destroyed ||
          !this.car.free ||
          !traffic.cars.includes(this.car))) ||
      (this.person && !traffic.foot.fallen.includes(this.person))
    )
      return this.cancel()
    this.locate()
    if (this.centre.distanceToSquared(game.position) > (cfg.reach_m + cfg.hold_m) ** 2)
      return this.cancel()
    const cos = Math.cos(game.pitch)
    direction.set(-Math.sin(game.yaw) * cos, Math.sin(game.pitch), -Math.cos(game.yaw) * cos)
    target.copy(game.position).addScaledVector(direction, this.span)
    target.y += game.eyeHeight
    target.y = Math.max(
      target.y,
      localFloor(target.x, target.z, false, false, this.centre.y) + this.radius,
    )
    velocity
      .subVectors(target, this.centre)
      .multiplyScalar(-Math.expm1(-dt / cfg.follow_s) / dt)
      .clampLength(0, cfg.pull_mps)
    if (!this.flight) velocity.y += physics.movement.gravity * dt * (this.person ? 0.5 : 1)
    if (this.person) suspend(this.person, dt)
    this.setVelocity(velocity)
  }

  /** Advance held and released hulls after autopilot and before the player's collision sweep. */
  advanceAircraft(game: Game, dt: number) {
    if (!dt) return
    this.flight?.step(game, dt, true)
    for (let i = this.launched.length - 1; i >= 0; i--) {
      const flight = this.launched[i]
      const craft = flight.craft
      if (
        craft.phase !== 'hover' ||
        game.street.sky?.craft === craft ||
        !game.aircraft.pool.includes(craft) ||
        flight.step(game, dt, false)
      )
        this.launched.splice(i, 1)
    }
  }

  private ledge(game: Game) {
    const { world } = game
    const point = world.sight(game.eye, game.dir, cfg.reach_m, normal, game.room)
    const old = world.ledges.findIndex((l) => l.box.distanceToPoint(point) < skin)
    if (old >= 0) {
      world.ledges.splice(old, 1)
      this.flash('ledge', point)
      return
    }
    if (
      normal.y ||
      !normal.lengthSq() ||
      !world.near.some((b) => b.box.distanceToPoint(point) < skin)
    )
      return game.say('Aim at a building wall')
    const { ledge_depth_m: depth, ledge_width_m: width, ledge_height_m: height } = cfg
    target.copy(point).addScaledVector(normal, depth / 2)
    target.y -= height / 2
    size.set(normal.x ? depth : width, height, normal.z ? depth : width)
    const box = new Box3().setFromCenterAndSize(target, size)
    // Touch the host wall, but reserve standing room above the entire span.
    volume.copy(box).expandByScalar(-skin)
    volume.max.y += body.height
    const p = game.position
    if (
      box.min.y < body.height ||
      [world.near, world.obstacles, world.ledges].some((list) =>
        list.some((b) => volume.intersectsBox(b.box)),
      ) ||
      world.skywalks.some((s) => s.parts.some((b) => volume.intersectsBox(b.box))) ||
      (p.y < box.max.y &&
        p.y + body.height > box.min.y &&
        box.distanceToPoint(target.copy(p).setY(box.min.y)) < body.radius)
    )
      return game.say('Need clear wall space higher up')
    if (world.ledges.length >= cfg.ledge_limit) world.ledges.shift()
    world.ledges.push({ box, normal: normal.clone(), start: game.time })
    game.messageUntil = 0
    this.flash('ledge', point)
  }

  private blink(game: Game) {
    if (game.walkingOnly) return game.say('Leave walking mode to blink')
    const eye = game.eye,
      dir = game.dir
    const hit = game.world.sight(eye, dir, cfg.reach_m, normal, game.room)
    const ledge = game.world.ledges.find((l) => l.box.distanceToPoint(hit) < skin)
    if (ledge) {
      ledge.box.getCenter(target)
      target.y = ledge.box.max.y
    } else {
      target.copy(hit)
      if (normal.y <= 0) target.y -= game.eyeHeight
      if (normal.y < 0) target.y -= body.height - game.eyeHeight + skin
      else if (!normal.y) target.addScaledVector(normal, body.radius + skin)
      target.y = Math.max(target.y, localFloor(target.x, target.z, game.flight, false, target.y))
    }
    // Back away from tight corners toward the starting pose until the full capsule fits.
    const distance = target.distanceTo(game.position)
    direction.subVectors(game.position, target).normalize()
    for (let remaining = distance; remaining > body.radius; remaining -= body.radius) {
      if (canStand(game, target)) {
        this.record(game)
        game.wallRun.reset()
        game.position.copy(target)
        game.renderOffset.setScalar(0)
        game.ground = false
        game.street.surf = undefined
        game.world.update(game.position)
        this.flash('blink', game.position)
        return
      }
      target.addScaledVector(direction, body.radius)
    }
    game.say('No clear landing')
  }

  /** Save motion only. World time, health, energy and pickups never run backwards. */
  record(game: Game) {
    if (!freeToMove(game)) {
      this.count = 0
      return
    }
    const frame = this.frames[this.write]
    frame.p.copy(game.position)
    frame.v.copy(game.velocity)
    frame.yaw = game.yaw
    frame.pitch = game.pitch
    frame.ground = game.ground
    frame.flight = game.flight
    this.write = (this.write + 1) % capacity
    this.count = Math.min(this.count + 1, capacity)
  }

  /** Consume samples at a fixed multiple of real time. Returns true if this tick replaces movement. */
  tick(game: Game, seconds: number) {
    this.clock += seconds
    if (this.holding) this.locate()
    this.pulse = Math.max(0, this.pulse - seconds / cfg.pulse_s)
    if (!freeToMove(game)) {
      this.cancel()
      this.count = 0
    }
    if (!this.rewinding) return false
    game.street.surf = undefined
    const consumed = Math.min(cfg.rewind_rate, this.count)
    this.write = (this.write + capacity - consumed) % capacity
    this.count -= consumed
    const frame = this.frames[this.write]
    // A burst of blinks can cross several cells in one rewind tick.
    const moved = game.world.update(frame.p)
    if (!canStand(game, frame.p)) {
      if (moved) game.world.update(game.position)
      this.rewinding = false
      game.say('Past position obstructed')
      return true
    }
    game.position.copy(frame.p)
    game.velocity.copy(frame.v)
    game.flight = frame.flight
    game.ground = frame.ground
    game.yaw = frame.yaw
    game.pitch = frame.pitch
    if (!this.count) this.rewinding = false
    return true
  }
}
