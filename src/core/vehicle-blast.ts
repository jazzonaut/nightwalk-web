// Instantaneous damage and knockback from a destroyed vehicle, independent of the lifetime of its fireball.
import { Euler, Quaternion, Vector3 } from 'three'
import { blacklist, roadTraffic } from './config.ts'
import { walkAt } from './crosswalks.ts'
import type { Game } from './game.ts'
import { solidDistance } from './mission-cover.ts'
import { fallenCentre, toss, type FallenPedestrian } from './pedestrian-motion.ts'
import type { Motor } from './motor.ts'

const { driving } = roadTraffic
const point = new Vector3(),
  ray = new Vector3(),
  centre = new Vector3(),
  local = new Vector3()
const orientation = new Quaternion(),
  inverse = new Quaternion(),
  angles = new Euler()

// The first wall along the line to the exposed panel or torso absorbs the blast.
function exposure(game: Game, origin: Vector3, target: Vector3, radius = driving.blast_radius_m) {
  const distance = ray.subVectors(target, origin).length()
  if (distance >= radius) return 0
  if (distance === 0) return 1
  ray.divideScalar(distance)
  const wall = solidDistance(game, origin, ray, distance, game.range?.deployment?.solids)
  if (wall < distance - 1e-6) return 0
  return Math.min(
    1,
    (driving.blast_radius_m - distance) / (driving.blast_radius_m - driving.blast_core_m),
  )
}

const push = new Vector3()

// Horizontal pressure points away from the source. Ground reflection adds lift.
function impulse(origin: Vector3, target: Vector3, speed: number) {
  push.subVectors(target, origin).setY(0).normalize()
  push.y = driving.blast_lift_ratio
  return push.multiplyScalar(speed)
}

function launch(body: FallenPedestrian | undefined, origin: Vector3, amount: number) {
  if (body) toss(body, impulse(origin, point, amount * driving.blast_person_mps))
}

function damageVehicle(game: Game, origin: Vector3, car: Motor) {
  if (car.p.distanceToSquared(origin) > (driving.blast_radius_m + car.length + car.height) ** 2)
    return
  // Measure to the closest point on the body, including long vehicles and rolled chassis.
  const half = car.height / 2
  centre.set(0, half, 0)
  if (car.free) orientation.copy(car.free.orientation)
  else {
    orientation.setFromEuler(angles.set(car.pitch, car.yaw, 0, 'YXZ'))
    centre.applyQuaternion(orientation)
  }
  centre.add(car.p)
  local.subVectors(origin, centre).applyQuaternion(inverse.copy(orientation).invert())
  point
    .set(
      Math.max(-car.width / 2, Math.min(car.width / 2, local.x)),
      Math.max(-half, Math.min(half, local.y)),
      Math.max(-car.length / 2, Math.min(car.length / 2, local.z)),
    )
    .applyQuaternion(orientation)
    .add(centre)
  const amount = exposure(game, origin, point)
  if (!amount) return
  if (!car.burning) car.strike(car.panel(local), amount)
  if (!car.free) game.street.traffic.takeWheel(car)
  car.free?.blast(car, point.sub(centre), impulse(origin, centre, 1), amount)
}

/** Resolve one detonation at a world-space centre in metres. New fires use the normal burn timer. */
export function applyVehicleBlast(game: Game, origin: Vector3) {
  if (!game.fieldPlay) return
  const traffic = game.street.traffic
  for (const fleet of [traffic.cars, traffic.parked, traffic.express.cars])
    for (const car of fleet) damageVehicle(game, origin, car)

  // Move existing bodies first so newly downed walkers receive the impulse only once.
  const foot = traffic.foot
  for (const body of foot.fallen) {
    fallenCentre(body, point)
    const amount = exposure(game, origin, point, driving.blast_knockdown_m)
    if (amount) launch(body, origin, amount)
  }
  // Walk backwards because knockDown releases the actor's navigation slot.
  for (let i = foot.walkers.length - 1; i >= 0; i--) {
    const walker = foot.walkers[i]
    if (walker.indoors) continue
    point.copy(walker.threshold ?? walker.p)
    point.y += blacklist.height_m / 2
    const amount = exposure(game, origin, point, driving.blast_knockdown_m)
    if (amount) launch(foot.knockDown(walker), origin, amount)
  }
  for (const crossing of traffic.walkers) {
    if (foot.crossingDown(crossing)) continue
    point.copy(walkAt(crossing, traffic.time))
    point.y += blacklist.height_m / 2
    const amount = exposure(game, origin, point, driving.blast_knockdown_m)
    if (amount) launch(foot.knockDownCrossing(crossing, traffic.time), origin, amount)
  }

  // Aim at the physical body even when Thread or a remote prism owns the camera.
  point.copy(game.position)
  point.y += game.eyeHeight / 2
  const amount = exposure(game, origin, point)
  if (!amount || game.range?.resolved) return
  game.takeBlast(amount)
  if (game.range?.health.dead || game.street.aboard || game.vertical.riding) return
  game.resting = undefined
  game.riddenCable = undefined
  game.street.surf = undefined
  game.ground = false
  game.velocity.add(impulse(origin, point, amount * driving.blast_person_mps))
}
