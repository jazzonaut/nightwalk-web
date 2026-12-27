// Player seat on the roof of an aircraft: rides along with the autopilot or,
// when piloting, flies the craft manually against the city's collision boxes.

import { actions } from './actions.ts'
import { MathUtils } from 'three'

import { physics, roadTraffic, skycraft } from './config.ts'
import type { Game } from './game.ts'
import { localFloor } from './terrain.ts'
import type { Craft } from './traffic.ts'

/** +1 when only `positive` is held, -1 when only `negative` is held, otherwise 0. */
function keyAxis(keys: Set<string>, positive: string, negative: string) {
  return Number(keys.has(positive)) - Number(keys.has(negative))
}

/**
 * Whether the vertical span [bottom, top] blocks against an obstacle spanning
 * [low, high]. A moving vehicle or a pad can already overlap the envelope on
 * takeover, so vertical motion out of that overlap is allowed as long as it
 * does not cross a new face.
 */
function overlapsVertically(
  craft: Craft,
  bottom: number,
  top: number,
  previousY: number,
  low: number,
  high: number,
) {
  const y = craft.p.y
  if (bottom >= high || top <= low) return false
  const middle = (low + high) / 2
  if (
    y > previousY &&
    previousY + craft.height / 2 + physics.body.height > low &&
    previousY >= middle
  )
    return false
  if (y < previousY && previousY - craft.height / 2 < high && previousY < middle) return false
  return true
}

/**
 * Whether the craft's collision envelope intersects terrain, a static box or
 * another vehicle. Uses the same yaw-expanded footprint as the player
 * collision pass and reserves headroom above the roof for the player to step
 * off. `previousY` is the craft centre height before the move being tested.
 */
function blocked(game: Game, craft: Craft, previousY = craft.p.y) {
  const { x, y, z } = craft.p
  const sin = Math.abs(Math.sin(craft.yaw)),
    cos = Math.abs(Math.cos(craft.yaw))
  const halfX = (sin * craft.length + cos * craft.width) / 2
  const halfZ = (cos * craft.length + sin * craft.width) / 2
  const bottom = y - craft.height / 2,
    top = craft.roof + physics.body.height

  if (bottom < localFloor(x, z, true, false, previousY) && y <= previousY) return true

  const world = game.world
  for (const group of [world.near, world.obstacles, ...world.skywalks.map((s) => s.parts)])
    for (const {
      box: { min, max },
    } of group) {
      if (
        x + halfX > min.x &&
        x - halfX < max.x &&
        z + halfZ > min.z &&
        z - halfZ < max.z &&
        overlapsVertically(craft, bottom, top, previousY, min.y, max.y)
      )
        return true
    }

  const traffic = game.street.traffic
  for (const fleet of [
    traffic.cars,
    traffic.parked,
    traffic.express.cars,
    traffic.transit.shuttles,
    game.aircraft.pool,
  ])
    for (const other of fleet) {
      if (
        other === craft ||
        Math.abs(x - other.p.x) > halfX + other.length ||
        Math.abs(z - other.p.z) > halfZ + other.length
      )
        continue
      // Shuttles hang from their centre, aircraft extend below the roof and
      // road vehicles stand on their position.
      const low =
        'shuttle' in other
          ? other.p.y - other.width / 2
          : 'profile' in other
            ? other.roof - other.height
            : other.p.y
      if (!overlapsVertically(craft, bottom, top, previousY, low, other.roof)) continue
      const otherSin = Math.abs(Math.sin(other.yaw)),
        otherCos = Math.abs(Math.cos(other.yaw))
      if (
        Math.abs(x - other.p.x) < halfX + (otherSin * other.length + otherCos * other.width) / 2 &&
        Math.abs(z - other.p.z) < halfZ + (otherCos * other.length + otherSin * other.width) / 2
      )
        return true
    }
  return false
}

/** The player's place on an aircraft roof, optionally with manual control. */
export class SkySeat {
  craft: Craft
  piloting = false

  /** Manual forward speed in m/s. */
  private forward = 0

  /** Manual climb rate in m/s. */
  private vertical = 0

  constructor(craft: Craft) {
    this.craft = craft
  }

  /** Switch between riding along and piloting. Either way the craft stops to hover. */
  toggle() {
    this.piloting = !this.piloting
    this.forward = this.piloting ? this.craft.speed : 0
    this.vertical = 0
    this.craft.hover()
  }

  /** Move one axis by `distance` metres. Returns whether the craft actually moved. */
  private tryMove(game: Game, axis: 'x' | 'y' | 'z', distance: number) {
    if (!distance) return false
    const position = this.craft.p
    const before = position[axis]
    position[axis] += distance
    if (!blocked(game, this.craft, axis === 'y' ? before : position.y))
      return position[axis] !== before
    position[axis] = before
    return false
  }

  private fly(game: Game, dt: number) {
    const craft = this.craft,
      pilot = skycraft.pilot,
      keys = game.keys
    const thrust = pilot.acceleration_mps2 * dt
    const speed =
      skycraft[craft.profile].speed * (keys.has(actions.run) ? pilot.boost_multiplier : 1)

    this.forward += MathUtils.clamp(
      keyAxis(keys, actions.forward, actions.back) * speed - this.forward,
      -thrust,
      thrust,
    )
    this.vertical += MathUtils.clamp(
      keyAxis(keys, actions.jump, actions.overhead) * pilot.vertical_speed_mps - this.vertical,
      -thrust,
      thrust,
    )

    const turn = keyAxis(keys, actions.left, actions.right) * pilot.turn_radians_per_second * dt
    if (turn) {
      craft.yaw += turn
      if (blocked(game, craft)) craft.yaw = craft.lastYaw
    }

    // Resolve each axis separately so the craft slides along walls.
    const movedX = this.tryMove(game, 'x', Math.sin(craft.yaw) * this.forward * dt)
    const movedZ = this.tryMove(game, 'z', Math.cos(craft.yaw) * this.forward * dt)
    if (!movedX && !movedZ) this.forward = 0
    if (!this.tryMove(game, 'y', this.vertical * dt)) this.vertical = 0
    craft.speed = Math.abs(this.forward)
  }

  /** Fly if piloting, then place the player on the roof facing forward. */
  advance(game: Game, dt: number) {
    if (this.piloting) this.fly(game, dt)
    const craft = this.craft
    game.position.copy(craft.p).setY(craft.roof)
    game.yaw = craft.yaw + Math.PI
    game.pitch = -roadTraffic.driver_pitch_radians
    game.velocity.setScalar(0)
    game.ground = true
  }
}
