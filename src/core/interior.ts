// Walk-in shop and home interiors: the room behind an entrance, its collision shell, seeded
// furniture and staff tasks, visitor paths, and choosing which room the player or a window
// view currently uses.

import { MathUtils, Vector3 } from 'three'

import type { Block } from './buildings.ts'
import { dayPhase, type Entrance, type Venue } from './city-life.ts'
import { physics, scenery, worldgen } from './config.ts'
import { sidewalkTop } from './crosswalks.ts'
import type { Walker } from './foot-traffic.ts'
import type { Game } from './game.ts'
import { fraction, hash } from './seed.ts'
import { shopPower } from './shop-hours.ts'
import { boxContact, type Contact } from './viaduct.ts'

const roomSettings = worldgen.buildings.interior

/** Half the clear opening between the sliding leaves of nightModels.entrance, in metres. */
export const jamb = 0.64

/** Height of the entrance lintel above the pavement, in metres. */
export const lintel = 2.19

/** Most fittings a room may hold. The room shader draws one floor contact shadow per fitting. */
export const maxFittings = 12

/** Gap in metres kept between the room and the block's side walls. */
const WALL_CLEARANCE_M = 0.1

/** Back and front wall thickness in metres. */
const BACK_WALL_M = 0.18
const FRONT_WALL_M = 0.14

/** Depth in metres beyond which rooms are shortened by tenant and seed. */
const SHORTENING_START_M = 8

/** How far outside the doorway, in metres, the player still counts as inside. */
const DOORSTEP_DEPTH_M = 0.25

/** Shop power below which a shop is closed and its door stays shut. */
const OPEN_POWER = 0.1

/** Clearance radius in metres around an occupant's swept task rectangle. */
const TASK_RADIUS_M = 0.34

/** Half width of the clear aisle from the door, in metres. */
const AISLE_HALF_WIDTH_M = 1.54

/** Walk cycle length in metres used by the street pedestrian rig. */
const STRIDE_LENGTH_M = 1.27

/** Throws when the configured walk-in room cannot fit the player or its door. */
export function validateInterior(settings = roomSettings) {
  if (
    !Object.values(settings).every(Number.isFinite) ||
    settings.width_m < 5 ||
    settings.depth_m < 5 ||
    settings.height_m < 3 ||
    settings.open_distance_m <= physics.body.radius ||
    settings.window_distance_m <= 2 * settings.open_distance_m ||
    physics.body.radius >= jamb ||
    physics.body.height >= lintel
  )
    throw RangeError('Invalid walk-in room dimensions')
}

validateInterior()

type Door = Pick<Entrance, 'x' | 'z'>

/**
 * A piece of furniture in room coordinates: centre `x` across and `z` inward, footprint `w`
 * by `d` and height `h` in metres. `side` is -1 or 1 for the wall it stands against, 0 when
 * free-standing.
 */
export type Fitting = {
  kind:
    | 'divider'
    | 'bench'
    | 'workbench'
    | 'counter'
    | 'bar'
    | 'shelf'
    | 'desk'
    | 'sofa'
    | 'table'
    | 'plant'
    | 'chair'
  x: number
  z: number
  w: number
  h: number
  d: number
  side: number
}

/**
 * A short, unobstructed walk parallel to a counter or display, in room coordinates. The
 * occupant paces `dx`/`dz` metres either side of (`x`, `z`) facing `yaw`; `variant` in [0, 1)
 * desynchronises occupants.
 */
type Task = { x: number; z: number; dx: number; dz: number; yaw: number; variant: number }

/**
 * Pose of a staff member at `time` seconds. Writes the room-space position to `out` and
 * returns the facing and rig weights. Occupants return to their task at either end and use
 * the street pedestrian rig.
 */
export function taskPose(task: Task, time: number, out: Vector3) {
  const life = scenery.interiors
  const clock = time * life.activity_speed
  const phase =
    clock * life.staff_radians_per_second * (0.83 + 0.34 * task.variant) +
    task.variant * 2 * Math.PI
  const cycle = Math.sin(phase)
  const t = MathUtils.smoothstep(cycle, -0.42, 0.42)
  const along = 2 * t - 1
  const moving = task.dx || task.dz ? 4 * t * (1 - t) : 0
  const sign = Math.cos(phase) > 0 ? 1 : -1
  const stride = (Math.hypot(task.dx, task.dz) * along * 2 * Math.PI) / STRIDE_LENGTH_M
  out.set(task.x + along * task.dx, 0, task.z + along * task.dz)
  const direction = Math.sign(task.dx * Math.cos(task.yaw) - task.dz * Math.sin(task.yaw))
  const reach = Math.sin(clock * life.reach_radians_per_second * 2 + task.variant * 31)
  return {
    yaw: task.yaw + direction * sign * Math.PI * 0.5 * Math.sqrt(moving),
    step: 0.21 * moving * Math.sin(stride) * sign,
    lift: moving * Math.cos(stride),
    gesture: (1 - moving) * (0.25 + 0.76 * Math.max(0, reach)),
    look: 0.27 * Math.sin(phase * 2),
  }
}

/**
 * The room behind one entrance. Room coordinates put the entrance at the origin: `x` runs
 * across the frontage, positive `z` runs into the parcel and `y` starts at the pavement.
 * All lengths are metres.
 */
export class Room {
  /** Shop window span across the frontage and its sill and head heights. */
  readonly glass?: { left: number; right: number; sill: number; head: number }

  readonly seed: number

  /** Door opening from 0 (shut) to 1 (open). */
  opening = 0

  /** True while the player is inside. */
  inside = false

  /** Floor extent across the frontage. */
  left: number
  right: number

  depth: number

  height: number

  /** Rounded world-space components of the inward axis (sin and cos of `face`). */
  inwardX: number
  inwardZ: number

  /** Collision shell replacing the block while the door is open. */
  contacts: Contact[] = []

  fittings: Fitting[] = []

  tasks: Task[] = []

  readonly block: Block

  readonly door: Entrance

  /** Inward facing angle in radians. */
  readonly face: number

  readonly venue: Venue

  constructor(block: Block, door: Entrance, face: number, venue: Venue) {
    this.seed = hash(block.seed, Math.round(door.x * 100), Math.round(door.z * 100), 271)
    this.block = block
    this.door = door
    this.face = face
    this.venue = venue
    this.inwardX = Math.round(Math.sin(face))
    this.inwardZ = Math.round(Math.cos(face))

    // Floor width. Centre the floor on its own shop bay, keeping the full door clear for
    // shared café entrances that straddle the divider.
    const { min, max } = block.box
    const acrossMin = this.across(min),
      acrossMax = this.across(max)
    const blockLeft = Math.min(acrossMin, acrossMax),
      blockRight = Math.max(acrossMin, acrossMax)
    const bay = door.bay
    const fitted =
      bay &&
      bay.left < -jamb - WALL_CLEARANCE_M &&
      bay.right > jamb + WALL_CLEARANCE_M &&
      bay.right - bay.left >= 5
    const low = fitted ? bay.left : blockLeft,
      high = fitted ? bay.right : blockRight
    const width = Math.min(high - low - 2 * WALL_CLEARANCE_M, roomSettings.width_m)
    // Keep at least 0.25 m of floor beyond each jamb.
    const start = fitted
      ? MathUtils.clamp((low + high - width) / 2, jamb + 0.25 - width, -jamb - 0.25)
      : -width / 2
    this.left = MathUtils.clamp(start, low + WALL_CLEARANCE_M, high - WALL_CLEARANCE_M - width)
    this.right = this.left + width

    // Depth and height. Compact tenants and some seeds use shallower rooms.
    const back = Math.max(this.inward(min), this.inward(max))
    const full = Math.min(back - BACK_WALL_M, roomSettings.depth_m)
    const compact = door.tenant === 'ramen' || door.tenant === 'repair'
    this.depth =
      full -
      Math.max(0, full - SHORTENING_START_M) * (compact ? 0.72 : 0.35 * fraction(this.seed, 123))
    this.height = Math.min(roomSettings.height_m, max.y - sidewalkTop - WALL_CLEARANCE_M)

    if (bay) {
      const left = Math.max(this.left + 0.16, bay.left + 0.16)
      const right = Math.min(this.right - 0.16, bay.right - 0.16)
      if (right - left > 1)
        this.glass = { left, right, sill: 0.32, head: Math.min(this.height - 0.26, 3.18) }
    }

    this.buildShell(blockLeft, blockRight, back)
    if (this.depth >= 4 && width >= 4) this.furnish(width)
  }

  /** Adds a solid box spanning room-space x1..x2, z1..z2 and absolute heights y1..y2. */
  private fill(
    x1: number,
    x2: number,
    z1: number,
    z2: number,
    y1 = 0,
    y2 = sidewalkTop + this.height,
  ) {
    if (x2 <= x1 || z2 <= z1) return
    const centre = this.world((x1 + x2) / 2, (y1 + y2) / 2 - sidewalkTop, (z1 + z2) / 2)
    this.contacts.push(
      boxContact(
        centre.x,
        centre.y,
        centre.z,
        this.inwardX ? z2 - z1 : x2 - x1,
        y2 - y1,
        this.inwardZ ? z2 - z1 : x2 - x1,
      ),
    )
  }

  /** Walls around the room and the door frame, leaving the block above the ceiling solid. */
  private buildShell(blockLeft: number, blockRight: number, back: number) {
    // Leave the original roof and all higher-level contacts intact.
    this.contacts.push({ id: this.block.id, box: this.block.box.clone() })
    this.contacts[0].box.min.y = sidewalkTop + this.height
    this.fill(blockLeft, this.left, 0, back)
    this.fill(this.right, blockRight, 0, back)
    this.fill(this.left, this.right, this.depth, back)
    this.fill(this.left, -jamb, 0, FRONT_WALL_M)
    this.fill(jamb, this.right, 0, FRONT_WALL_M)
    this.fill(-jamb, jamb, 0, FRONT_WALL_M, sidewalkTop + lintel)
  }

  /** Records a fitting and makes its footprint solid. */
  private addFitting(
    kind: Fitting['kind'],
    x: number,
    z: number,
    w: number,
    h: number,
    d: number,
    side = 1,
  ) {
    this.fittings.push({ kind, x, z, w, h, d, side })
    this.fill(x - w / 2, x + w / 2, z - d / 2, z + d / 2, sidewalkTop, sidewalkTop + h)
  }

  /**
   * Furnishes the room by venue and tenant, then reserves staff tasks. Fitting order is part of
   * the layout: the counter or desk is always first. Dimensions are in metres.
   */
  private furnish(width: number) {
    const door = this.door
    const mid = (this.left + this.right) / 2
    // The wider side of the room holds the feature furniture.
    const feature = this.right > -this.left ? 1 : -1
    const shop = this.venue === 'shop',
      home = this.venue === 'home'

    // Rear counter, desk or sofa.
    this.addFitting(
      home ? 'sofa' : shop ? 'counter' : 'desk',
      mid + (shop && width >= 8 ? (door.tenant === 'hotel' ? -feature : feature) * 0.58 : 0),
      this.depth - 1.25,
      Math.min(width - 1.6, 3.2),
      home ? 0.88 : shop ? 1.02 : 0.82,
      0.84,
    )
    // Deeper homes add a low table in front of the sofa. Every fitting also feeds the renderer's
    // contact-shadow footprints.
    if (home && this.depth >= 8)
      this.addFitting('table', mid, this.depth - 2.95, 1.85, 0.42, 0.86, 0)

    for (const side of [-1, 1]) {
      const edge = side < 0 ? this.left : this.right
      if (Math.abs(edge) < 2) continue

      // Reception has a seating nook, the workshop a side workbench, others shelving.
      const lounge = door.tenant === 'hotel' && side === feature && Math.abs(edge) > 4
      const bench = door.tenant === 'repair' && side === feature && Math.abs(edge) > 4
      if (lounge)
        this.addFitting('bench', edge - side * 0.52, this.depth * 0.5, 0.91, 1.06, 3.15, side)
      else if (bench)
        this.addFitting('workbench', edge - side * 0.61, this.depth * 0.5, 1.1, 0.91, 3.4, side)
      else
        this.addFitting(
          'shelf',
          edge - side * 0.31,
          this.depth * (this.depth >= 8 ? 0.46 + 0.08 * fraction(this.seed, 314 + side) : 0.49),
          0.58,
          2.23,
          Math.min(3.1 + fraction(this.seed, 604 + side), this.depth * 0.42),
          side,
        )

      // A return wall screens the desk group or the lounge from the street while leaving a
      // clear gap at the end of the shelving.
      if (
        side === feature &&
        (home || lounge || !shop) &&
        this.depth >= 9 &&
        Math.abs(edge) > 4.5
      ) {
        const span = Math.min(3, Math.abs(edge) - 2)
        this.addFitting(
          'divider',
          edge - side * (span / 2 + 0.12),
          1.95,
          span,
          this.height - 0.28,
          0.16,
          side,
        )
      }

      // Plants by the window and, in larger rooms, at the back.
      if (this.depth > 6) this.addFitting('plant', edge - side * 0.65, 1.16, 0.56, 1.34, 0.56, side)
      if (this.depth >= 8 && width >= 6 && Math.abs(edge - mid) > 2.7)
        this.addFitting('plant', edge - side * 0.65, this.depth - 1.04, 0.63, 1.7, 0.63, side)

      // A middle row of chairs, bar seats, shelving or desks.
      if (
        lounge ||
        bench ||
        (shop && side !== feature && door.tenant !== 'records' && door.tenant !== 'pharmacy')
      )
        continue
      if (Math.abs(edge) > 3.8 && this.depth >= 8) {
        const rowZ = this.depth * (side === feature ? 0.5 : 0.414)
        const rowX = side * (shop && Math.abs(edge) > 5 ? 2.65 : 2.3)
        this.addFitting(
          home ? 'chair' : door.tenant === 'ramen' ? 'bar' : shop ? 'shelf' : 'desk',
          rowX,
          rowZ,
          1.16,
          home ? 1.03 : door.tenant === 'ramen' ? 0.98 : shop ? 1.27 : 0.82,
          home ? 1.12 : 2.12,
          side,
        )
        if (!home && !shop) this.addFitting('chair', rowX, rowZ - 1.5, 0.65, 1.12, 0.66, side)
      }
    }

    // Staff tasks: behind the shop counter, along the shelving, then beside the counter.
    const counter = this.fittings[0]
    if (shop) {
      const reach = counter.w * scenery.interiors.staff_travel_fraction
      this.reserveTask(
        counter.x - 0.32,
        counter.z + counter.d / 2 + 0.395,
        Math.min(0.68, reach),
        0,
        Math.PI,
        false,
      )
    }
    for (const fitting of this.fittings) {
      if (fitting.kind !== 'shelf' && fitting.kind !== 'workbench') continue
      if (fitting.side !== feature && !shop) continue
      const toward = (fitting.side * Math.PI) / 2
      const x = fitting.x - fitting.side * (fitting.w / 2 + 0.48)
      this.reserveTask(x, fitting.z, 0, Math.min(0.93, fitting.d * 0.31), toward)
    }
    if (shop && this.tasks.length < 3) {
      const side = counter.x < 0 ? -1 : 1
      this.reserveTask(counter.x + side * 0.86, counter.z - 0.96, 0.22, 0, 0)
    }
  }

  /**
   * Adds a task if its complete swept rectangle clears the walls, the entrance aisle (when
   * `aisle` is set), the furnishings and the other occupants.
   */
  private reserveTask(x: number, z: number, dx: number, dz: number, yaw: number, aisle = true) {
    const radius = TASK_RADIUS_M
    if (
      x - dx < this.left + radius ||
      x + dx > this.right - radius ||
      z - dz < radius ||
      z + dz > this.depth - radius
    )
      return
    if (aisle && Math.abs(x) - dx < AISLE_HALF_WIDTH_M) return
    if (
      this.fittings.some(
        (fitting) =>
          Math.abs(fitting.x - x) < dx + fitting.w / 2 + radius &&
          Math.abs(fitting.z - z) < dz + fitting.d / 2 + radius,
      )
    )
      return
    if (
      this.tasks.some(
        (task) =>
          Math.abs(task.x - x) < dx + task.dx + 2 * radius &&
          Math.abs(task.z - z) < dz + task.dz + 2 * radius,
      )
    )
      return
    this.tasks.push({
      x,
      z,
      dx,
      dz,
      yaw,
      variant: fraction(this.seed, 509 + Math.imul(2654435761, this.tasks.length)),
    })
  }

  /** Converts room coordinates to world space, writing to `out`. */
  world(x: number, y: number, z: number, out = new Vector3()) {
    return out.set(
      this.door.x + x * this.inwardZ + z * this.inwardX,
      sidewalkTop + y,
      this.door.z - x * this.inwardX + z * this.inwardZ,
    )
  }

  /** Room-space x of a world point. */
  across(p: Door) {
    return (p.x - this.door.x) * this.inwardZ - (p.z - this.door.z) * this.inwardX
  }

  /** Room-space z of a world point. */
  inward(p: Door) {
    return (p.x - this.door.x) * this.inwardX + (p.z - this.door.z) * this.inwardZ
  }

  /** Whether this room belongs to the entrance at `p`. */
  matches(p: Door) {
    return p.x === this.door.x && p.z === this.door.z
  }

  /**
   * World position (written to `out`) and pose of a visiting pedestrian. Continues the
   * visitor's stride into the aisle, pauses to browse and returns on the same visit clock,
   * leaving a clear path down the centre.
   */
  visitor(walker: Walker, out: Vector3) {
    const edge = walker.from
    const elapsed = Math.min(walker.visitTime, walker.visitDuration - walker.visitTime)
    const stride = scenery.street.walking_speed
    const crossing =
      scenery.fleet.door_seconds +
      (Math.hypot(edge.x - this.door.x, edge.z - this.door.z) + physics.body.radius) / stride
    const travel = Math.max(0, (elapsed - crossing) * stride)
    const limit = Math.max(
      0,
      Math.min(
        this.depth - (this.venue === 'home' ? 4.25 : 3),
        (walker.visitDuration / 2 - crossing) * stride * 0.75,
      ),
    )
    const progress = Math.min(limit, travel)
    const sign = this.right > -this.left ? 1 : -1
    const turn = MathUtils.smoothstep(progress, 0, 1.8)
    this.world(sign * 0.81 * turn, 0, physics.body.radius + progress, out)
    return {
      yaw: this.face + (walker.visitTime > walker.visitDuration / 2 ? Math.PI : 0),
      gesture:
        travel > limit
          ? Math.max(0, Math.sin(walker.visitTime * scenery.interiors.reach_radians_per_second))
          : 0,
      phase: (progress * Math.PI * 2) / STRIDE_LENGTH_M,
      moving: travel < limit,
    }
  }

  /** True once the door is fully open and the interior collision applies. */
  get passable() {
    return this.opening === 1
  }
}

/**
 * The open shop the eye is most likely looking into through a window, scored by distance to
 * the door and bay centre, with a bias for `previous`. A render-only preview: it cannot open
 * doors or change the player's collision set.
 */
export function windowRoom(game: Game, eye: Vector3, direction: Vector3, previous?: Room) {
  const range = roomSettings.window_distance_m
  if (eye.y > sidewalkTop + roomSettings.height_m || eye.y < 0) return
  let best = Infinity,
    selected
  const traffic = game.street.traffic
  for (const entry of traffic.foot.entrances) {
    if (!entry.door?.tenant) continue
    const dx = entry.door.x - eye.x,
      dz = entry.door.z - eye.z
    const distanceSq = dx * dx + dz * dz
    if (distanceSq >= range * range) continue
    const inwardX = Math.sin(entry.face!),
      inwardZ = Math.cos(entry.face!)
    if (dx * inwardX + dz * inwardZ <= 0) continue
    // A passer-by looking sideways through a window may have already passed the door. Score
    // the bay centre, with a bias for the current shop.
    const bay = entry.door.bay
    if (!bay) continue
    const center = (bay.left + bay.right) / 2
    const x = dx + inwardZ * center,
      z = dz - inwardX * center
    const ahead = x * direction.x + z * direction.z
    if (ahead < 0 && dx * direction.x + dz * direction.z < 0) continue
    const score =
      (0.5 * distanceSq + 0.5 * (x * x + z * z) - 0.45 * Math.max(0, ahead) ** 2) *
      (previous?.matches(entry.door) ? 0.85 : 1)
    if (score >= best || shopPower(entry.closure!, dayPhase(traffic.cityTime)) < OPEN_POWER)
      continue
    selected = entry
    best = score
  }
  if (!selected) return
  const door = selected.door!
  if (previous?.matches(door) && game.world.near.includes(previous.block)) return previous
  const block = groundAt(game, door)
  if (block) return new Room(block, door, selected.face!, 'shop')
}

/** The nearby street-level block containing a door. */
function groundAt(game: Game, door: Door) {
  return game.world.near.find(
    ({ box: { min, max } }) =>
      min.y === 0 && door.x >= min.x && door.x <= max.x && door.z >= min.z && door.z <= max.z,
  )
}

/**
 * Keeps the player's current room, or picks the nearest open entrance in reach, and animates
 * its door. Rooms are dropped once the player leaves and the door has closed.
 */
export function updateRoom(game: Game, dt: number) {
  const { position: p, world } = game,
    traffic = game.street.traffic
  let room = game.room

  // Keep the current room while the player is inside or near its door.
  if (room) {
    const across = room.across(p),
      inward = room.inward(p)
    const inside =
      inward >= -DOORSTEP_DEPTH_M &&
      inward <= room.depth + 0.1 &&
      across >= room.left &&
      across <= room.right &&
      p.y < room.height + sidewalkTop
    if (
      !world.near.includes(room.block) ||
      game.street.aboard ||
      (!inside &&
        (Math.hypot(across, inward) > roomSettings.open_distance_m + 1 ||
          p.y > sidewalkTop + lintel))
    )
      room = undefined
    else room.inside = inside
  }

  // Otherwise choose the nearest open entrance whose room fits the player.
  if (!room && !game.street.aboard && !game.riddenCable && p.y < sidewalkTop + lintel) {
    let best = roomSettings.open_distance_m
    for (const entry of traffic.foot.entrances) {
      const door = entry.door!
      const distance = Math.hypot(door.x - p.x, door.z - p.z)
      if (
        distance >= best ||
        (entry.venue === 'shop' &&
          shopPower(entry.closure!, dayPhase(traffic.cityTime)) < OPEN_POWER)
      )
        continue
      const block = groundAt(game, door)
      if (!block) continue
      const candidate = new Room(block, door, entry.face!, entry.venue!)
      if (
        candidate.height < lintel ||
        candidate.depth < 2 * physics.body.radius ||
        candidate.inward(p) > 0
      )
        continue
      best = distance
      room = candidate
    }
  }

  // Open the door while near, close it after leaving.
  if (room) {
    const near =
      room.inside || Math.hypot(room.across(p), room.inward(p)) <= roomSettings.open_distance_m
    room.opening = MathUtils.clamp(
      room.opening + (near ? dt : -dt) / scenery.fleet.door_seconds,
      0,
      1,
    )
    if (!near && !room.opening) room = undefined
  }
  game.room = room
}
