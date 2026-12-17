import { MathUtils, Vector3 } from 'three'
import type { Block } from './buildings.ts'
import type { Game } from './game.ts'
import type { Walker } from './footTraffic.ts'
import { physics, scenery, worldgen } from './config.ts'
import { sidewalkTop } from './crosswalks.ts'
import { night, type Entrance, type Venue } from './cityLife.ts'
import { fraction, hash } from './seed.ts'
import { shopPower } from './shopHours.ts'
import { solid, type Contact } from './viaduct.ts'

const cfg = worldgen.buildings.interior
// Clear opening between the sliding leaves of nightModels.entrance.
export const jamb = 0.64,
  lintel = 2.19
export function validateInterior(s = cfg) {
  if (
    !Object.values(s).every(Number.isFinite) ||
    s.width_m < 5 ||
    s.depth_m < 5 ||
    s.height_m < 3 ||
    s.open_distance_m <= physics.body.radius ||
    s.window_distance_m <= 2 * s.open_distance_m ||
    physics.body.radius >= jamb ||
    physics.body.height >= lintel
  )
    throw RangeError('Invalid walk-in room dimensions')
}
validateInterior()

type Door = Pick<Entrance, 'x' | 'z'>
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

// Short, unobstructed walks parallel to a counter or display. Occupants
// return to their task at either end and use the street pedestrian rig.
type Task = { x: number; z: number; dx: number; dz: number; yaw: number; variant: number }
export function taskPose(task: Task, time: number, out: Vector3) {
  const cfg = scenery.interiors
  const clock = time * cfg.activity_speed
  const phase =
    clock * cfg.staff_radians_per_second * (0.83 + 0.34 * task.variant) + task.variant * 2 * Math.PI
  const cycle = Math.sin(phase)
  const t = MathUtils.smoothstep(cycle, -0.42, 0.42)
  const along = 2 * t - 1
  const moving = task.dx || task.dz ? 4 * t * (1 - t) : 0
  const sign = Math.cos(phase) > 0 ? 1 : -1
  const stride = (Math.hypot(task.dx, task.dz) * along * 2 * Math.PI) / 1.27
  out.set(task.x + along * task.dx, 0, task.z + along * task.dz)
  const direction = Math.sign(task.dx * Math.cos(task.yaw) - task.dz * Math.sin(task.yaw))
  const reach = Math.sin(clock * cfg.reach_radians_per_second * 2 + task.variant * 31)
  return {
    yaw: task.yaw + direction * sign * Math.PI * 0.5 * Math.sqrt(moving),
    step: 0.21 * moving * Math.sin(stride) * sign,
    lift: moving * Math.cos(stride),
    gesture: (1 - moving) * (0.25 + 0.76 * Math.max(0, reach)),
    look: 0.27 * Math.sin(phase * 2),
  }
}
// The entrance is the origin. Positive Z runs into the parcel, Y starts at the pavement.
export class Room {
  readonly glass?: { left: number; right: number; sill: number; head: number }
  readonly seed: number
  opening = 0
  inside = false
  left: number
  right: number
  depth: number
  height: number
  X: number
  Z: number
  contacts: Contact[] = []
  fittings: Fitting[] = []
  tasks: Task[] = []
  readonly block: Block
  readonly door: Entrance
  readonly face: number
  readonly venue: Venue
  constructor(block: Block, door: Entrance, face: number, venue: Venue) {
    this.seed = hash(block.seed, Math.round(door.x * 100), Math.round(door.z * 100), 271)
    this.block = block
    this.door = door
    this.face = face
    this.venue = venue
    const X = (this.X = Math.round(Math.sin(face))),
      Z = (this.Z = Math.round(Math.cos(face)))
    const { min, max } = block.box
    const a = this.across(min),
      b = this.across(max)
    const lo = Math.min(a, b),
      hi = Math.max(a, b)
    // Centre the floor on its own shop bay, keeping the full door clear
    // for shared café entrances that straddle the divider.
    const bay = door.bay
    const fitted =
      bay && bay.left < -jamb - 0.1 && bay.right > jamb + 0.1 && bay.right - bay.left >= 5
    const low = fitted ? bay.left : lo,
      high = fitted ? bay.right : hi
    const width = Math.min(high - low - 0.2, cfg.width_m)
    const start = fitted
      ? MathUtils.clamp((low + high - width) / 2, jamb + 0.25 - width, -jamb - 0.25)
      : -width / 2
    this.left = MathUtils.clamp(start, low + 0.1, high - 0.1 - width)
    this.right = this.left + width
    const back = Math.max(this.inward(min), this.inward(max))
    const full = Math.min(back - 0.18, cfg.depth_m)
    const compact = door.tenant === 'ramen' || door.tenant === 'repair'
    this.depth = full - Math.max(0, full - 8) * (compact ? 0.72 : 0.35 * fraction(this.seed, 123))
    this.height = Math.min(cfg.height_m, max.y - sidewalkTop - 0.1)
    if (bay) {
      const left = Math.max(this.left + 0.16, bay.left + 0.16)
      const right = Math.min(this.right - 0.16, bay.right - 0.16)
      if (right - left > 1)
        this.glass = { left, right, sill: 0.32, head: Math.min(this.height - 0.26, 3.18) }
    }
    const top = sidewalkTop + this.height
    const fill = (x1: number, x2: number, z1: number, z2: number, y1 = 0, y2 = top) => {
      if (x2 <= x1 || z2 <= z1) return
      const p = this.world((x1 + x2) / 2, (y1 + y2) / 2 - sidewalkTop, (z1 + z2) / 2)
      this.contacts.push(
        solid(p.x, p.y, p.z, X ? z2 - z1 : x2 - x1, y2 - y1, Z ? z2 - z1 : x2 - x1),
      )
    }
    // Leave the original roof and all higher-level contacts intact.
    this.contacts.push({ id: block.id, box: block.box.clone() })
    this.contacts[0].box.min.y = top
    fill(lo, this.left, 0, back)
    fill(this.right, hi, 0, back)
    fill(this.left, this.right, this.depth, back)
    fill(this.left, -jamb, 0, 0.14)
    fill(jamb, this.right, 0, 0.14)
    fill(-jamb, jamb, 0, 0.14, sidewalkTop + lintel)
    const add = (
      kind: Fitting['kind'],
      x: number,
      z: number,
      w: number,
      h: number,
      d: number,
      side = 1,
    ) => {
      this.fittings.push({ kind, x, z, w, h, d, side })
      fill(x - w / 2, x + w / 2, z - d / 2, z + d / 2, sidewalkTop, sidewalkTop + h)
    }
    const mid = (this.left + this.right) / 2
    const feature = this.right > -this.left ? 1 : -1
    if (this.depth >= 4 && width >= 4) {
      const shop = venue === 'shop',
        home = venue === 'home'
      add(
        home ? 'sofa' : shop ? 'counter' : 'desk',
        mid + (shop && width >= 8 ? (door.tenant === 'hotel' ? -feature : feature) * 0.58 : 0),
        this.depth - 1.25,
        Math.min(width - 1.6, 3.2),
        home ? 0.88 : shop ? 1.02 : 0.82,
        0.84,
      )
      // Reserve the rear seating group and the two desk chairs in the
      // same footprint list used to draw contact shadows.
      if (home && this.depth >= 8) add('table', mid, this.depth - 2.95, 1.85, 0.42, 0.86, 0)
      for (const s of [-1, 1]) {
        const edge = s < 0 ? this.left : this.right
        if (Math.abs(edge) < 2) continue
        // Reception has a seating nook, the workshop a side workbench.
        const lounge = door.tenant === 'hotel' && s === feature && Math.abs(edge) > 4
        const bench = door.tenant === 'repair' && s === feature && Math.abs(edge) > 4
        if (lounge) add('bench', edge - s * 0.52, this.depth * 0.5, 0.91, 1.06, 3.15, s)
        else if (bench) add('workbench', edge - s * 0.61, this.depth * 0.5, 1.1, 0.91, 3.4, s)
        else
          add(
            'shelf',
            edge - s * 0.31,
            this.depth * (this.depth >= 8 ? 0.46 + 0.08 * fraction(this.seed, 314 + s) : 0.49),
            0.58,
            2.23,
            Math.min(3.1 + fraction(this.seed, 604 + s), this.depth * 0.42),
            s,
          )
        // A return wall screens the desk group or the lounge from the
        // street while leaving a clear gap at the end of the shelving.
        if (s === feature && (home || lounge || !shop) && this.depth >= 9 && Math.abs(edge) > 4.5) {
          const span = Math.min(3, Math.abs(edge) - 2)
          add('divider', edge - s * (span / 2 + 0.12), 1.95, span, this.height - 0.28, 0.16, s)
        }
        if (this.depth > 6) add('plant', edge - s * 0.65, 1.16, 0.56, 1.34, 0.56, s)
        if (this.depth >= 8 && width >= 6 && Math.abs(edge - mid) > 2.7)
          add('plant', edge - s * 0.65, this.depth - 1.04, 0.63, 1.7, 0.63, s)
        if (
          lounge ||
          bench ||
          (shop && s !== feature && door.tenant !== 'records' && door.tenant !== 'pharmacy')
        )
          continue
        if (Math.abs(edge) > 3.8 && this.depth >= 8) {
          const rowZ = this.depth * (s === feature ? 0.5 : 0.414)
          const rowX = s * (shop && Math.abs(edge) > 5 ? 2.65 : 2.3)
          add(
            home ? 'chair' : door.tenant === 'ramen' ? 'bar' : shop ? 'shelf' : 'desk',
            rowX,
            rowZ,
            1.16,
            home ? 1.03 : door.tenant === 'ramen' ? 0.98 : shop ? 1.27 : 0.82,
            home ? 1.12 : 2.12,
            s,
          )
          if (!home && !shop) add('chair', rowX, rowZ - 1.5, 0.65, 1.12, 0.66, s)
        }
      }
      // Test the complete swept rectangle against furnishings, the entrance
      // route and the other occupants before reserving a task.
      const reserve = (x: number, z: number, dx: number, dz: number, yaw: number, aisle = true) => {
        const radius = 0.34
        if (
          x - dx < this.left + radius ||
          x + dx > this.right - radius ||
          z - dz < radius ||
          z + dz > this.depth - radius
        )
          return
        if (aisle && Math.abs(x) - dx < 1.54) return
        if (
          this.fittings.some(
            (f) =>
              Math.abs(f.x - x) < dx + f.w / 2 + radius &&
              Math.abs(f.z - z) < dz + f.d / 2 + radius,
          )
        )
          return
        if (
          this.tasks.some(
            (t) =>
              Math.abs(t.x - x) < dx + t.dx + 2 * radius &&
              Math.abs(t.z - z) < dz + t.dz + 2 * radius,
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
      const counter = this.fittings[0]
      if (shop) {
        const reach = counter.w * scenery.interiors.staff_travel_fraction
        reserve(
          counter.x - 0.32,
          counter.z + counter.d / 2 + 0.395,
          Math.min(0.68, reach),
          0,
          Math.PI,
          false,
        )
      }
      for (const f of this.fittings) {
        if (f.kind !== 'shelf' && f.kind !== 'workbench') continue
        if (f.side !== feature && !shop) continue
        const toward = (f.side * Math.PI) / 2
        const x = f.x - f.side * (f.w / 2 + 0.48)
        reserve(x, f.z, 0, Math.min(0.93, f.d * 0.31), toward)
      }
      if (shop && this.tasks.length < 3) {
        const side = counter.x < 0 ? -1 : 1
        reserve(counter.x + side * 0.86, counter.z - 0.96, 0.22, 0, 0)
      }
    }
  }
  world(x: number, y: number, z: number, out = new Vector3()) {
    return out.set(
      this.door.x + x * this.Z + z * this.X,
      sidewalkTop + y,
      this.door.z - x * this.X + z * this.Z,
    )
  }
  across(p: Door) {
    return (p.x - this.door.x) * this.Z - (p.z - this.door.z) * this.X
  }
  inward(p: Door) {
    return (p.x - this.door.x) * this.X + (p.z - this.door.z) * this.Z
  }
  matches(p: Door) {
    return p.x === this.door.x && p.z === this.door.z
  }
  // Continue the existing visitor's stride into the aisle, pause to browse
  // and return on the same visit clock. Leave a clear path down the centre.
  visitor(w: Walker, out: Vector3) {
    const edge = w.from
    const elapsed = Math.min(w.visitTime, w.visitDuration - w.visitTime)
    const stride = scenery.street.walking_speed
    const crossing =
      scenery.fleet.door_seconds +
      (Math.hypot(edge.x - this.door.x, edge.z - this.door.z) + physics.body.radius) / stride
    const travel = Math.max(0, (elapsed - crossing) * stride)
    const limit = Math.max(
      0,
      Math.min(
        this.depth - (this.venue === 'home' ? 4.25 : 3),
        (w.visitDuration / 2 - crossing) * stride * 0.75,
      ),
    )
    const progress = Math.min(limit, travel)
    const sign = this.right > -this.left ? 1 : -1
    const turn = MathUtils.smoothstep(progress, 0, 1.8)
    this.world(sign * 0.81 * turn, 0, physics.body.radius + progress, out)
    return {
      yaw: this.face + (w.visitTime > w.visitDuration / 2 ? Math.PI : 0),
      gesture:
        travel > limit
          ? Math.max(0, Math.sin(w.visitTime * scenery.interiors.reach_radians_per_second))
          : 0,
      phase: (progress * Math.PI * 2) / 1.27,
      moving: travel < limit,
    }
  }
  get passable() {
    return this.opening === 1
  }
}

// A render-only preview cannot open doors or change the player's collision set.
export function windowRoom(g: Game, eye: Vector3, direction: Vector3, previous?: Room) {
  const range = cfg.window_distance_m
  if (eye.y > sidewalkTop + cfg.height_m || eye.y < 0) return
  let best = Infinity,
    selected
  const traffic = g.street.traffic
  for (const entry of traffic.foot.entrances) {
    if (!entry.door?.tenant) continue
    const dx = entry.door.x - eye.x,
      dz = entry.door.z - eye.z
    const d2 = dx * dx + dz * dz
    if (d2 >= range * range) continue
    const X = Math.sin(entry.face!),
      Z = Math.cos(entry.face!)
    if (dx * X + dz * Z <= 0) continue
    // A passer-by looking sideways through a window may have already
    // passed the door. Score the bay centre, with a bias for the current shop.
    const bay = entry.door.bay
    if (!bay) continue
    const center = (bay.left + bay.right) / 2
    const x = dx + Z * center,
      z = dz - X * center
    const ahead = x * direction.x + z * direction.z
    if (ahead < 0 && dx * direction.x + dz * direction.z < 0) continue
    const score =
      (0.5 * d2 + 0.5 * (x * x + z * z) - 0.45 * Math.max(0, ahead) ** 2) *
      (previous?.matches(entry.door) ? 0.85 : 1)
    if (score >= best || shopPower(entry.closure!, night(traffic.cityTime)) < 0.1) continue
    selected = entry
    best = score
  }
  if (!selected) return
  const door = selected.door!
  if (previous?.matches(door) && g.world.near.includes(previous.block)) return previous
  const block = groundAt(g, door)
  if (block) return new Room(block, door, selected.face!, 'shop')
}
function groundAt(g: Game, door: Door) {
  return g.world.near.find(
    ({ box: { min, max } }) =>
      min.y === 0 && door.x >= min.x && door.x <= max.x && door.z >= min.z && door.z <= max.z,
  )
}

export function updateRoom(g: Game, dt: number) {
  const { p, world } = g,
    traffic = g.street.traffic
  let room = g.room
  if (room) {
    const x = room.across(p),
      z = room.inward(p)
    const inside =
      z >= -0.25 &&
      z <= room.depth + 0.1 &&
      x >= room.left &&
      x <= room.right &&
      p.y < room.height + sidewalkTop
    if (
      !world.near.includes(room.block) ||
      g.street.aboard ||
      (!inside && (Math.hypot(x, z) > cfg.open_distance_m + 1 || p.y > sidewalkTop + lintel))
    )
      room = undefined
    else room.inside = inside
  }
  if (!room && !g.street.aboard && !g.ride && p.y < sidewalkTop + lintel) {
    let best = cfg.open_distance_m
    for (const entry of traffic.foot.entrances) {
      const door = entry.door!
      const distance = Math.hypot(door.x - p.x, door.z - p.z)
      if (
        distance >= best ||
        (entry.venue === 'shop' && shopPower(entry.closure!, night(traffic.cityTime)) < 0.1)
      )
        continue
      const block = groundAt(g, door)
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
  if (room) {
    const near = room.inside || Math.hypot(room.across(p), room.inward(p)) <= cfg.open_distance_m
    room.opening = MathUtils.clamp(
      room.opening + (near ? dt : -dt) / scenery.fleet.door_seconds,
      0,
      1,
    )
    if (!near && !room.opening) room = undefined
  }
  g.room = room
}
