// Swept skycraft hulls during telekinetic control and the ballistic part of a throw.
import { Box3, Vector3 } from 'three'
import { cityCombat, physics, roadTraffic, tools, worldgen } from './config.ts'
import type { Game } from './game.ts'
import type { Motor } from './motor.ts'
import { localFloor } from './terrain.ts'
import type { Craft } from './traffic.ts'

const { driving } = roadTraffic
const half = new Vector3(),
  travel = new Vector3(),
  normal = new Vector3()
const otherBox = new Box3(),
  centre = new Vector3(),
  size = new Vector3()
const impulse = new Vector3(),
  arm = new Vector3(),
  surface = new Vector3()
const skin = 0.001 // One millimetre of separation after impact.

// Match the yaw-expanded hull used for piloting and landing on the roof.
function footprint(out: Vector3, vehicle: Motor | Craft) {
  const x = Math.abs(Math.cos(vehicle.yaw)),
    z = Math.abs(Math.sin(vehicle.yaw))
  return out.set(
    x * vehicle.width + z * vehicle.length,
    vehicle.height,
    x * vehicle.length + z * vehicle.width,
  )
}

/** A level, gyro-stabilized craft. Its world velocity is m/s, coast time is in seconds. */
export class KineticFlight {
  readonly velocity = new Vector3()
  readonly craft: Craft
  coast = 0
  private fraction = 1
  private car?: Motor
  private lastHit = -Infinity

  constructor(craft: Craft) {
    this.craft = craft
  }

  // Sweep the centre through the expanded box. Ignore existing overlaps so
  // a grabbed craft can leave its landing pad or an intersecting traffic lane.
  private sweep(box: Box3, car?: Motor) {
    const p = this.craft.p
    let entry = 0,
      exit = this.fraction,
      axis = -1
    for (let i = 0; i < 3; i++) {
      const a = p.getComponent(i),
        d = travel.getComponent(i),
        r = half.getComponent(i)
      const lo = box.min.getComponent(i) - r,
        hi = box.max.getComponent(i) + r
      if (!d) {
        if (a <= lo || a >= hi) return
        continue
      }
      const near = ((d > 0 ? lo : hi) - a) / d
      if (near >= entry) {
        entry = near
        axis = i
      }
      exit = Math.min(exit, ((d > 0 ? hi : lo) - a) / d)
      if (entry > exit) return
    }
    if (axis < 0) return
    this.fraction = entry
    this.car = car
    normal.setScalar(0).setComponent(axis, -Math.sign(travel.getComponent(axis)))
  }

  private trace(game: Game) {
    const { world, street } = game,
      traffic = street.traffic
    const p = this.craft.p
    this.fraction = 1
    this.car = undefined
    normal.setScalar(0)
    for (const { box } of world.near) this.sweep(box)
    for (const { box } of world.obstacles) this.sweep(box)
    for (const { box } of world.ledges) this.sweep(box)
    for (const station of world.skywalks) for (const { box } of station.parts) this.sweep(box)

    this.traceFleet(traffic.cars)
    this.traceFleet(traffic.parked)
    this.traceFleet(traffic.express.cars)
    this.traceFleet(game.aircraft.pool)
    this.traceFloor(p)
  }

  private traceFleet(fleet: readonly (Motor | Craft)[]) {
    const p = this.craft.p
    for (const other of fleet) {
      if (
        other === this.craft ||
        Math.abs(p.x - other.p.x) > half.x + Math.abs(travel.x) + other.length ||
        Math.abs(p.z - other.p.z) > half.z + Math.abs(travel.z) + other.length
      )
        continue
      const sky = 'profile' in other
      centre.copy(other.p)
      centre.y = sky ? other.roof - other.height / 2 : other.p.y + other.height / 2
      this.sweep(
        otherBox.setFromCenterAndSize(centre, footprint(size, other)),
        sky ? undefined : other,
      )
    }
  }

  private traceFloor(p: Vector3) {
    const floor =
      localFloor(p.x + travel.x, p.z + travel.z, true, false, p.y) +
      worldgen.roads.road_height +
      half.y
    if (travel.y < 0 && p.y + travel.y * this.fraction <= floor) {
      this.fraction = Math.max(0, (floor - p.y) / travel.y)
      normal.set(0, 1, 0)
      this.car = undefined
    }
  }

  private impact(game: Game, held: boolean) {
    const t = game.street.traffic,
      car = this.car,
      craft = this.craft
    let speed = -normal.dot(this.velocity)
    const extent = Math.abs(half.dot(normal))
    const point = centre.copy(craft.p).addScaledVector(normal, -extent)
    if (
      !held &&
      car &&
      !car.destroyed &&
      !car.burning &&
      !car.free &&
      car.kind !== 'bus' &&
      car !== game.street.seat?.car &&
      speed > driving.damage_start_mps
    )
      t.takeWheel(car)
    const ratio = car?.free && !held ? (craft.width * craft.length) / (car.width * car.length) : 0
    let response = 0
    if (car?.free && ratio) {
      arm.subVectors(point, car.p)
      arm.y -= car.height / 2
      arm.clampLength(0, Math.hypot(car.width, car.length, car.height) / 2)
      surface.crossVectors(car.free.spin, arm).add(car.free.velocity)
      surface.y += car.free.vertical
      speed = Math.max(0, speed + normal.dot(surface))
      response = ratio * car.free.contactResponse(arm, normal)
    }
    const change = (speed * (held ? 1 : 1 + driving.restitution)) / (1 + response)
    this.velocity.addScaledVector(normal, change)
    if (car?.free && ratio)
      car.free.recoil(car, arm, impulse.copy(normal).multiplyScalar(change), ratio)
    if (speed < driving.damage_start_mps || t.time - this.lastHit < cityCombat.impact_s) return
    this.lastHit = t.time
    t.crashes.push({
      p: point.clone(),
      normal: normal.clone(),
      time: t.time,
      power: Math.min(1, speed / driving.wreck_mps),
    })
    if (
      point.distanceToSquared(game.position) < (driving.blast_radius_m * 2) ** 2 &&
      !game.cues.includes('Crash')
    )
      game.cues.push('Crash')
  }

  /** Advance dt simulation seconds. A throw ends when the thrusters have arrested its motion. */
  step(game: Game, dt: number, held: boolean) {
    const v = this.velocity,
      craft = this.craft
    if (!held) {
      const ballistic = Math.min(this.coast, dt)
      this.coast -= ballistic
      v.y -= physics.movement.gravity * ballistic
      v.multiplyScalar(Math.exp(-(dt - ballistic) / tools.kinesis.follow_s))
    }
    footprint(half, craft).multiplyScalar(0.5)
    let remaining = dt
    // At most one independent contact on each axis is needed to slide around a corner.
    for (let pass = 0; pass < 3 && remaining > 0; pass++) {
      travel.copy(v).multiplyScalar(remaining)
      if (!travel.lengthSq()) break
      this.trace(game)
      craft.p.addScaledVector(travel, this.fraction)
      if (!normal.lengthSq()) break
      craft.p.addScaledVector(normal, skin)
      this.impact(game, held)
      // A lighter car can keep moving away from us. Its position advances
      // next tick, so don't hit the same stationary collision box again.
      if (v.dot(normal) < 0) break
      remaining *= 1 - this.fraction
    }
    craft.speed = v.length()
    this.car = undefined
    if (held || this.coast > 0 || craft.speed > roadTraffic.stopped_mps) return false
    craft.speed = 0
    return true
  }
}
