// Session powers share the traffic clock. The scan front follows real input time.
import { MathUtils, Vector3 } from 'three'
import { cityCombat, gameplay, physics, scenery } from './config.ts'
import type { Game } from './game.ts'
import type { StreetPlay } from './street-play.ts'
import type { Motor } from './motor.ts'
import { walkAt } from './crosswalks.ts'
import {
  fallenCentre,
  releaseBody,
  suspend,
  toss,
  type FallenPedestrian,
} from './pedestrian-motion.ts'
import { pedestrianSize } from './wardrobe.ts'
import { solidDistance } from './solid-distance.ts'

const cfg = gameplay.powers
const delta = new Vector3(),
  impulse = new Vector3(),
  offset = new Vector3(),
  torso = new Vector3(),
  size = new Vector3(),
  sight = new Vector3()

/** One world-space well at a time. Positions are metres, ages are seconds. */
export class Powers {
  readonly centre = new Vector3()
  readonly origin = new Vector3()
  folding = false
  fold = 0
  spectral = false
  scan = 0
  age = 0
  remaining = 0
  private release = false

  get active() {
    return this.remaining > 0
  }

  get strength() {
    return MathUtils.smoothstep(Math.min(this.age, this.remaining), 0, cfg.collapse_s)
  }

  reset() {
    this.folding = false
    this.fold = 0
    this.spectral = this.release = false
    this.scan = this.remaining = this.age = 0
  }

  toggleScan(game: Game) {
    this.spectral = !this.spectral
    if (this.spectral) this.origin.copy(game.eye)
    game.say(this.spectral ? 'Spectral Vision on' : 'Spectral Vision off')
  }

  cast(game: Game) {
    if (this.active) {
      if (this.remaining > cfg.collapse_s) this.collapse()
      return
    }
    if (game.overheadView || game.range?.tracking) {
      game.say('Return to street view to aim')
      return
    }
    const eye = game.eye
    const normal = new Vector3()
    this.centre.copy(game.world.sight(eye, game.dir, cfg.well_range_m, normal, game.room))
    // Float above the road and keep the event horizon clear of a targeted wall.
    if (normal.y <= 0) this.centre.addScaledVector(normal, cfg.core_radius_m)
    this.centre.y = Math.max(
      cfg.well_height_m,
      this.centre.y + Math.max(0, normal.y) * cfg.well_height_m,
    )
    this.age = 0
    this.remaining = cfg.well_duration_s
    this.release = false
    game.say('Gravity Well')
  }

  private collapse() {
    this.remaining = cfg.collapse_s
    this.release = true
  }

  tick(dt: number, realSeconds: number) {
    this.fold = MathUtils.clamp(
      this.fold + ((this.folding ? 1 : -1) * realSeconds) / cfg.fold_duration_s,
      0,
      1,
    )
    this.scan = MathUtils.clamp(
      this.scan + ((this.spectral ? 1 : -1) * realSeconds) / cfg.scan_duration_s,
      0,
      1,
    )
    if (!this.active) return
    this.age += dt
    const pulling = this.remaining > cfg.collapse_s
    this.remaining = Math.max(0, this.remaining - dt)
    if (pulling && this.remaining <= cfg.collapse_s) this.collapse()
  }

  /** Apply the field once per simulation step before pedestrian and car collision. */
  attract(game: Game, dt: number) {
    if (!dt || (!this.release && this.remaining <= cfg.collapse_s)) return
    const street = game.street
    const traffic = street.traffic
    for (const car of traffic.cars) this.pull(street, car, dt)
    // takeWheel removes a parked car from its current array.
    for (let i = traffic.parked.length - 1; i >= 0; i--) this.pull(street, traffic.parked[i], dt)
    this.people(game, dt)
    this.release = false
  }

  // Detach only visible street actors. Never keep a reference to their route or queue.
  private people(game: Game, dt: number) {
    const traffic = game.street.traffic
    const foot = traffic.foot
    if (!this.release && scenery.street.pedestrian_chance) {
      // Removing a walker also releases its reserved stop and may shrink the list.
      for (let i = foot.walkers.length - 1; i >= 0; i--) {
        const walker = foot.walkers[i]
        if (!walker.indoors && this.canLift(game, walker.threshold ?? walker.p, walker.variant))
          foot.knockDown(walker)
      }
      for (const crossing of traffic.walkers) {
        if (foot.crossingDown(crossing)) continue
        if (this.canLift(game, walkAt(crossing, traffic.time), crossing.offset))
          foot.knockDownCrossing(crossing, traffic.time)
      }
    }
    // Newly detached walkers, airborne throws and resting bodies share one integration pass.
    for (const person of foot.fallen) {
      if (!game.kinesis.holds(person)) this.pullPerson(game, person, dt)
    }
  }

  private canLift(game: Game, feet: { x: number; y: number; z: number }, variant: number) {
    if ((feet.x - this.centre.x) ** 2 + (feet.z - this.centre.z) ** 2 >= cfg.well_radius_m ** 2)
      return false
    torso.copy(feet)
    torso.y += (cityCombat.height_m * pedestrianSize(variant, size).y) / 2
    delta.subVectors(this.centre, torso)
    return delta.lengthSq() < cfg.well_radius_m ** 2 && this.exposed(game)
  }

  private exposed(game: Game) {
    const distance = delta.length()
    if (!distance) return true
    sight.copy(delta).multiplyScalar(-1 / distance)
    return solidDistance(game, this.centre, sight, distance) >= distance - 1e-6
  }

  private pullPerson(game: Game, person: FallenPedestrian, dt: number) {
    delta.subVectors(this.centre, fallenCentre(person, torso))
    if (delta.lengthSq() >= cfg.well_radius_m ** 2 || !this.exposed(game)) return
    const weight = this.weight()
    if (this.release) {
      if (person.motion) {
        toss(person, this.outward().multiplyScalar(cfg.release_mps * weight))
        releaseBody(person)
      }
      return
    }
    const velocity = person.motion?.velocity
    // Lift people around the upper rim, clear of the cars tumbling at the equator.
    delta.y += cfg.core_radius_m
    this.accelerate(velocity, velocity?.y ?? 0)
    impulse.multiplyScalar(dt * weight * this.strength)
    if (velocity) velocity.add(impulse)
    else toss(person, impulse)
    if (person.motion && torso.y > person.motion.floor + cityCombat.height_m) suspend(person, dt)
  }

  private weight() {
    return 1 - MathUtils.smoothstep(delta.length(), cfg.well_radius_m * 0.65, cfg.well_radius_m)
  }

  private outward() {
    impulse.copy(delta).negate()
    impulse.y = Math.abs(impulse.y) + cfg.core_radius_m
    return impulse.normalize()
  }

  private pull(street: StreetPlay, car: Motor, dt: number) {
    if (car === street.seat?.car || car === street.surf || car.kind === 'bus' || car.burning) return
    delta.subVectors(this.centre, car.p)
    delta.y -= car.height / 2
    if (delta.lengthSq() >= cfg.well_radius_m ** 2) return
    const weight = this.weight()
    if (this.release) {
      if (car.free) {
        car.free.recoil(
          car,
          offset.set(0, car.height / 3, 0),
          this.outward(),
          -cfg.release_mps * weight,
        )
      }
      return
    }
    if (!car.free) street.traffic.takeWheel(car)
    const body = car.free
    if (!body) return
    this.accelerate(body.velocity, body.vertical)
    // Apply just above the chassis centre to induce a slow tumble.
    body.recoil(car, offset.set(0, car.height * 0.06, 0), impulse, -dt * weight * this.strength)
  }

  private accelerate(velocity: Vector3 | undefined, vertical: number) {
    // Damped radial spring with a tangential target speed and gravity compensation.
    const response = cfg.pull_mps2 / cfg.orbit_mps
    const planar = Math.max(cfg.core_radius_m, Math.hypot(delta.x, delta.z))
    const turn = cfg.orbit_mps / planar
    impulse.copy(delta).multiplyScalar(cfg.orbit_mps / (cfg.core_radius_m * 2))
    impulse.x += delta.z * turn - (velocity?.x ?? 0)
    impulse.z -= delta.x * turn + (velocity?.z ?? 0)
    impulse.y -= vertical
    impulse.multiplyScalar(response).clampLength(0, cfg.pull_mps2)
    impulse.y += physics.movement.gravity
  }
}
