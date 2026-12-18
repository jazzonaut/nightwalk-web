// Detached pedestrian poses. Blast victims pivot about their centre of mass until they settle.
import { Vector3 } from 'three'
import { blacklist, physics, roadTraffic, worldgen } from './config.ts'
import { sidewalkTop, type Walk } from './crosswalks.ts'
import type { Game } from './game.ts'
import { clearance } from './roads.ts'
import { groundHeight } from './terrain.ts'
import { pedestrianSize } from './wardrobe.ts'

const { driving } = roadTraffic
const size = new Vector3(),
  offset = new Vector3(),
  previous = new Vector3()

/** Feet in world metres, heading in radians and fall time in seconds. No navigation references. */
export type FallenPedestrian = {
  id?: number
  crossing?: Walk
  p: Vector3
  yaw: number
  variant: number
  elapsed: number
  motion?: { centre: Vector3; velocity: Vector3; floor: number; skipSeconds: number }
}

/** Forward rotation in radians. A launched body starts tipping while rising. */
export function fallAngle(body: FallenPedestrian) {
  const fraction = body.elapsed / blacklist.pedestrian_fall_s
  return (Math.PI / 2) * (body.motion ? fraction : fraction * fraction)
}

// The renderer raises the feet by half the projected torso depth during a fall.
function centreOffset(body: FallenPedestrian) {
  const angle = fallAngle(body)
  pedestrianSize(body.variant, size)
  const half = (blacklist.height_m * size.y) / 2
  const reach = Math.sin(angle) * half
  return offset.set(
    Math.sin(body.yaw) * reach,
    Math.cos(angle) * half + (Math.sin(angle) * size.z * blacklist.depth_m) / 2,
    Math.cos(body.yaw) * reach,
  )
}

/** Torso position in metres for another blast, even halfway through an ordinary fall. */
export function fallenCentre(body: FallenPedestrian, out: Vector3) {
  return body.motion ? out.copy(body.motion.centre) : out.copy(body.p).add(centreOffset(body))
}

/** Add a world velocity in m/s. Skip any seconds already elapsed before contact this tick. */
export function toss(body: FallenPedestrian, impulse: Vector3, skipSeconds = 0) {
  const motion = (body.motion ??= {
    centre: fallenCentre(body, new Vector3()),
    velocity: new Vector3(),
    floor: body.p.y,
    skipSeconds,
  })
  if (!body.elapsed) body.yaw = Math.atan2(impulse.x, impulse.z)
  motion.velocity.add(impulse).clampLength(0, driving.top_speed_mps)
}

function inRoad(value: number) {
  const r = worldgen.roads
  const major = Math.round(value / r.major_spacing) * r.major_spacing
  const minor = Math.round(value / r.minor_spacing) * r.minor_spacing
  return (
    Math.abs(value - major) < r.major_width / 2 ||
    (Math.abs(minor - major) >= clearance && Math.abs(value - minor) < r.minor_width / 2)
  )
}

// Keep the projected torso clear of walls and let it land on horizontal surfaces.
function support(game: Game, body: FallenPedestrian) {
  const { centre: p, velocity: v } = body.motion!
  const radius = (size.x * blacklist.width_m) / 2
  const x = Math.max(radius, Math.abs(offset.x))
  const z = Math.max(radius, Math.abs(offset.z))
  let floor = groundHeight(p.x, p.z) + worldgen.roads.road_height
  if (floor >= 0 && !inRoad(p.x) && !inRoad(p.z)) floor = Math.max(floor, sidewalkTop)
  for (let group = 0; group < 3; group++) {
    const list =
      group === 0
        ? game.world.near
        : group === 1
          ? game.world.obstacles
          : game.range?.deployment?.panels
    if (!list) continue
    for (const {
      box: { min, max },
    } of list) {
      if (p.x + x <= min.x || p.x - x >= max.x || p.z + z <= min.z || p.z - z >= max.z) continue
      if (previous.y - offset.y >= max.y - 1e-6) {
        floor = Math.max(floor, max.y)
        continue
      }
      if (p.y - offset.y >= max.y || p.y + offset.y <= min.y) continue
      if (previous.y + offset.y <= min.y) {
        p.y = min.y - offset.y
        v.y = Math.min(0, v.y)
      } else if (previous.x <= min.x || previous.x >= max.x) {
        p.x = previous.x <= min.x ? min.x - x : max.x + x
        v.x *= -driving.restitution
      } else if (previous.z <= min.z || previous.z >= max.z) {
        p.z = previous.z <= min.z ? min.z - z : max.z + z
        v.z *= -driving.restitution
      }
    }
  }
  return floor
}

/** Integrate airborne and sliding poses over a fixed simulation step in seconds. */
export function advanceThrown(game: Game, step: number) {
  for (const body of game.street.traffic.foot.fallen) {
    const motion = body.motion
    if (!motion) continue
    const dt = Math.max(0, step - motion.skipSeconds)
    motion.skipSeconds = 0
    if (!dt) continue
    const { centre, velocity } = motion
    previous.copy(centre)
    const gravity = physics.movement.gravity
    centre.addScaledVector(velocity, dt)
    centre.y -= (gravity * dt * dt) / 2
    velocity.y -= gravity * dt
    centreOffset(body)
    motion.floor = support(game, body)
    if (centre.y - offset.y <= motion.floor && velocity.y <= 0) {
      centre.y = motion.floor + offset.y
      const normalSpeed = -velocity.y
      velocity.y = 0
      const speed = velocity.length()
      const friction = driving.body_friction * normalSpeed
      if (speed > 0) velocity.multiplyScalar(Math.max(0, 1 - friction / speed))
      if (normalSpeed * driving.restitution > gravity * dt)
        velocity.y = normalSpeed * driving.restitution
      if (
        body.elapsed >= blacklist.pedestrian_fall_s &&
        velocity.length() < roadTraffic.stopped_mps
      )
        body.motion = undefined
    }
    body.p.subVectors(centre, offset)
  }
}
