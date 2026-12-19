// Officer foot routes around local solids, through open doors and up exterior lines.
import { Box3, MathUtils, Ray, Vector3 } from 'three'
import type { Subject } from './blue-hour.ts'
import { blueHour, physics, police, worldgen } from './config.ts'
import { sidewalkTop } from './crosswalks.ts'
import type { Game } from './game.ts'
import type { Motor } from './motor-vehicle.ts'
import type { Room } from './interior.ts'
import { terraceCover } from './mission-cover.ts'
import { groundHeight } from './terrain.ts'

const radius = physics.body.radius
// Leave a small numerical gap so tangent rays do not hit their own corner.
const epsilon = 1e-4
const clearance = radius + epsilon
const ray = new Ray()
const hit = new Vector3()

type Cruiser = { car: Motor; local: Box3 }
const localEnd = new Vector3()
const up = new Vector3(0, 1, 0)

function clear(from: Vector3, to: Vector3, boxes: Box3[], cruisers: Cruiser[]) {
  ray.origin.copy(from)
  const length = ray.direction.subVectors(to, from).lengthSq()
  ray.direction.normalize()
  for (const box of boxes)
    if (
      box.containsPoint(to) ||
      (ray.intersectBox(box, hit) && hit.distanceToSquared(from) < length)
    )
      return false
  // A yawed car's world bounds can enclose its own driver door. Check its
  // footprint in vehicle space so the officer can approach either side.
  for (const { car, local } of cruisers) {
    car.local(from, ray.origin)
    car.local(to, localEnd)
    ray.direction.subVectors(localEnd, ray.origin).normalize()
    if (
      local.containsPoint(localEnd) ||
      (ray.intersectBox(local, hit) && hit.distanceToSquared(ray.origin) < length)
    )
      return false
  }
  return true
}

// A local visibility graph. Expand obstacles by the body radius so a segment also clears
// both shoulders. Generate corners only when the straight route is blocked.
function walk(game: Game, from: Vector3, to: Vector3, room?: Room, roof?: Box3) {
  const y = roof?.max.y ?? 0
  const start = new Vector3(from.x, y, from.z)
  const end = new Vector3(to.x, y, to.z)
  // Keep route searches local even when an interceptor reports a distant getaway.
  if (start.distanceTo(end) > police.spawn_m) return
  const area = new Box3().setFromPoints([start, end]).expandByScalar(police.deploy_m / 2)
  area.min.y = y + radius
  area.max.y = y + physics.body.height
  const boxes: Box3[] = []
  function obstacle(box: Box3) {
    if (!area.intersectsBox(box)) return
    const expanded = box.clone().expandByScalar(radius)
    expanded.min.y = y - radius
    // A dismount at the curb may already overlap a fixture's clearance margin.
    if (expanded.containsPoint(start)) {
      const core = box.clone()
      core.min.y = y - radius
      if (!core.containsPoint(start)) boxes.push(core)
    } else boxes.push(expanded)
  }
  for (const block of game.world.near) {
    if (block !== room?.block) obstacle(block.box)
    else for (const contact of room.contacts) obstacle(contact.box)
  }
  for (const contact of game.world.obstacles) obstacle(contact.box)
  for (const box of terraceCover(game)) obstacle(box)
  const cruisers: Cruiser[] = []
  if (!roof)
    for (const car of game.street.traffic.cars) {
      if (!car.response?.holding || area.distanceToPoint(car.p) > car.length) continue
      const local = new Box3()
        .setFromCenterAndSize(new Vector3(), new Vector3(car.width, car.height * 2, car.length))
        .expandByScalar(radius)
      cruisers.push({ car, local })
    }
  if (boxes.some((b) => b.containsPoint(end))) return
  if (clear(start, end, boxes, cruisers)) return [end]

  const points = [start, end]
  for (const { min, max } of boxes) {
    for (const x of [min.x - epsilon, max.x + epsilon])
      for (const z of [min.z - epsilon, max.z + epsilon]) {
        if (x < area.min.x || x > area.max.x || z < area.min.z || z > area.max.z) continue
        if (
          roof &&
          (x < roof.min.x + radius ||
            x > roof.max.x - radius ||
            z < roof.min.z + radius ||
            z > roof.max.z - radius)
        )
          continue
        const p = new Vector3(x, y, z)
        if (!boxes.some((b) => b.containsPoint(p))) points.push(p)
      }
  }

  for (const { car, local } of cruisers) {
    for (const x of [local.min.x - epsilon, local.max.x + epsilon])
      for (const z of [local.min.z - epsilon, local.max.z + epsilon]) {
        const corner = new Vector3(x, 0, z).applyAxisAngle(up, car.yaw).add(car.p)
        corner.y = y
        if (!boxes.some((box) => box.containsPoint(corner))) points.push(corner)
      }
  }
  const cost = points.map(() => Infinity)
  const estimate = points.map(() => Infinity)
  const previous = new Int32Array(points.length)
  cost[0] = estimate[0] = 0
  while (true) {
    let best = -1
    for (let i = 0; i < points.length; i++)
      if (estimate[i] < (best < 0 ? Infinity : estimate[best])) best = i
    if (best < 0) return
    if (best === 1) {
      const path = []
      for (let i = 1; i !== 0; i = previous[i]) path.push(points[i])
      return path.reverse()
    }
    estimate[best] = Infinity
    const p = points[best]
    for (let i = 1; i < points.length; i++) {
      const next = points[i]
      const distance = cost[best] + p.distanceTo(next)
      if (distance >= cost[i] || !clear(p, next, boxes, cruisers)) continue
      previous[i] = best
      cost[i] = distance
      estimate[i] = distance + next.distanceTo(end)
    }
  }
}

function below(box: Box3, point: Vector3) {
  return (
    box.max.x - box.min.x > 2 * clearance &&
    box.max.z - box.min.z > 2 * clearance &&
    point.x >= box.min.x &&
    point.x <= box.max.x &&
    point.z >= box.min.z &&
    point.z <= box.max.z &&
    box.max.y <= point.y + radius &&
    box.max.y > physics.body.height &&
    point.y - box.max.y <= physics.body.height + radius
  )
}

/** Highest supporting roof under an observed body or eye in world metres. */
export function reportedRoof(game: Game, point: Vector3) {
  let roof: Box3 | undefined
  for (const { box } of game.world.near)
    if (below(box, point) && (!roof || box.max.y > roof.max.y)) roof = box
  for (const box of terraceCover(game))
    if (below(box, point) && (!roof || box.max.y > roof.max.y)) roof = box
  return roof
}

function onRoof(roof: Box3, point: Vector3) {
  return new Vector3(
    MathUtils.clamp(point.x, roof.min.x + clearance, roof.max.x - clearance),
    roof.max.y,
    MathUtils.clamp(point.z, roof.min.z + clearance, roof.max.z - clearance),
  )
}

// Keep the landing away from the suspect and leave shoulder clearance all the way up.
/** Choose a visible rooftop landing for the air crew, or decline an obstructed drop. */
export function landingZone(game: Game, roof: Box3, sighting: Vector3) {
  const shaft = new Box3()
  const point = new Vector3()
  const inset = blueHour.escort_gap_m
  let best = inset * inset
  let landing: Vector3 | undefined
  for (const x of [roof.min.x + inset, roof.max.x - inset])
    for (const z of [roof.min.z + inset, roof.max.z - inset]) {
      if (
        x < roof.min.x + clearance ||
        x > roof.max.x - clearance ||
        z < roof.min.z + clearance ||
        z > roof.max.z - clearance
      )
        continue
      const distance = (x - sighting.x) ** 2 + (z - sighting.z) ** 2
      if (distance <= best) continue
      point.set(x, roof.max.y, z)
      shaft.min.set(x - radius, point.y + epsilon, z - radius)
      shaft.max.set(x + radius, Infinity, z + radius)
      if (
        game.world.near.some((b) => shaft.intersectsBox(b.box)) ||
        game.world.obstacles.some((b) => shaft.intersectsBox(b.box)) ||
        terraceCover(game).some((b) => shaft.intersectsBox(b))
      )
        continue
      landing = point.clone()
      best = distance
    }
  return landing
}

/** Whether a reported point in metres warrants investigating this entrance. */
export function nearDoor(room: Room, goal: Vector3) {
  const across = room.across(goal),
    depth = room.inward(goal)
  return (
    goal.y < room.height + sidewalkTop &&
    ((depth >= 0 && depth <= room.depth && across >= room.left && across <= room.right) ||
      Math.hypot(across, depth) <= worldgen.buildings.interior.open_distance_m)
  )
}

/** Officer pursuit pace in metres per second, including contract difficulty. */
export function pursuitSpeed(game: Game) {
  return police.run_mps * game.contractLevel.blacklist.patrol_speed_scale
}

/** A patrol stays on its assigned floor and remembers how to leave an interior. */
export class PoliceRoute {
  private path: Vector3[] = []
  private destination = new Vector3(Infinity, Infinity, Infinity)
  private room?: Room
  private nextPlan = 0
  private targetRoom?: Room
  private roof?: Box3
  cable?: { top: Vector3; landing: Vector3 }

  /** The helicopter is in a stable hover. Begin a vertical descent from its belly. */
  rappel(roof: Box3, top: Vector3, landing: Vector3) {
    this.roof = roof
    this.cable = { top: top.clone(), landing }
  }

  private plan(game: Game, from: Vector3, goal: Vector3, room?: Room) {
    this.destination.copy(goal)
    this.targetRoom = room
    this.nextPlan = game.time + blueHour.reply_delay_s
    this.path = []
    if (this.roof) {
      this.path = walk(game, from, onRoof(this.roof, goal), undefined, this.roof) ?? []
      return
    }
    if (
      this.room &&
      this.room !== room &&
      nearDoor(this.room, from) &&
      this.room.inward(from) > -clearance
    ) {
      const exit = this.room.world(0, 0, -blueHour.escort_gap_m)
      this.path = walk(game, from, exit, this.room) ?? []
      return
    }
    this.room = room
    if (room) {
      // Sweep the open aisle if the last sighting was outside or right on the threshold.
      const depth = MathUtils.clamp(
        room.inward(goal),
        Math.min(room.depth / 2, blueHour.escort_gap_m * 2),
        room.depth - radius,
      )
      const aisle = room.world(0, 0, depth)
      const target = room.inward(goal) > radius ? goal : aisle
      this.path = walk(game, from, target, room) ?? walk(game, from, aisle, room) ?? []
    } else this.path = walk(game, from, goal) ?? []
  }

  /** Follow the last reported point. Finish a committed crossing before accepting new orders. */
  advance(game: Game, person: Subject, goal: Vector3, dt: number) {
    const p = person.position
    const room =
      !this.roof && game.room?.passable && nearDoor(game.room, goal) ? game.room : undefined
    if (this.cable) {
      person.gesture = 'brace'
      person.face(Math.atan2(goal.x - p.x, goal.z - p.z), dt)
      const floor = this.cable.landing.y
      // Brake through the last body length so boots settle onto the roof.
      const speed = police.winch_mps * Math.min(1, Math.sqrt((p.y - floor) / person.height))
      p.y = Math.max(floor, p.y - speed * dt)
      if (p.y === this.cable.landing.y) this.cable = undefined
      return true
    }
    if (
      room !== this.targetRoom ||
      (game.time >= this.nextPlan &&
        (!this.path.length || goal.distanceToSquared(this.destination) > radius ** 2))
    ) {
      this.plan(game, p, goal, room)
    }
    const target = this.path[0]
    if (!target) return false
    if (
      this.path.length === 1 &&
      !this.room &&
      Math.hypot(target.x - p.x, target.z - p.z) <= blueHour.escort_gap_m
    )
      return false
    const x = p.x,
      z = p.z
    if (person.approach(target.x, target.z, dt, pursuitSpeed(game))) {
      this.path.shift()
      if (!this.path.length) this.nextPlan = this.room !== room ? 0 : game.time + blueHour.check_s
    }
    if (!this.roof) {
      const floor = this.room && this.room.inward(p) >= 0 ? sidewalkTop : groundHeight(p.x, p.z)
      if (Math.abs(p.y - floor) > radius) {
        p.set(x, p.y, z)
        person.speed = 0
        return false
      }
      p.y = floor
    }
    return true
  }
}
