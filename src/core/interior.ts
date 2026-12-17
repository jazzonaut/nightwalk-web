import { MathUtils, Vector3 } from 'three'
import type { Block } from './buildings.ts'
import type { Game } from './game.ts'
import type { Walker } from './footTraffic.ts'
import { physics, scenery, worldgen } from './config.ts'
import { sidewalkTop } from './crosswalks.ts'
import { night, type Entrance, type Venue } from './cityLife.ts'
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
    physics.body.radius >= jamb ||
    physics.body.height >= lintel
  )
    throw RangeError('Invalid walk-in room dimensions')
}
validateInterior()

type Door = Pick<Entrance, 'x' | 'z'>
export type Fitting = {
  kind: 'counter' | 'bar' | 'shelf' | 'desk' | 'sofa' | 'table' | 'plant' | 'chair'
  x: number
  z: number
  w: number
  h: number
  d: number
  side: number
}

// The entrance is the origin. Positive Z runs into the parcel, Y starts at the pavement.
export class Room {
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
  readonly block: Block
  readonly door: Entrance
  readonly face: number
  readonly venue: Venue
  constructor(block: Block, door: Entrance, face: number, venue: Venue) {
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
    const width = Math.min(hi - lo - 0.2, cfg.width_m)
    this.left = MathUtils.clamp(-width / 2, lo + 0.1, hi - 0.1 - width)
    this.right = this.left + width
    const back = Math.max(this.inward(min), this.inward(max))
    this.depth = Math.min(back - 0.18, cfg.depth_m)
    this.height = Math.min(cfg.height_m, max.y - sidewalkTop - 0.1)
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
    if (this.depth >= 4 && width >= 4) {
      const shop = venue === 'shop',
        home = venue === 'home'
      add(
        home ? 'sofa' : shop ? 'counter' : 'desk',
        mid,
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
        add(
          'shelf',
          edge - s * 0.31,
          this.depth * 0.49,
          0.58,
          2.23,
          Math.min(4, this.depth * 0.42),
          s,
        )
        if (this.depth > 6) add('plant', edge - s * 0.65, 1.16, 0.56, 1.34, 0.56, s)
        if (this.depth >= 8 && width >= 6 && Math.abs(edge - mid) > 2.7)
          add('plant', edge - s * 0.65, this.depth - 1.04, 0.63, 1.7, 0.63, s)
        if (Math.abs(edge) > 3.8 && this.depth >= 8) {
          add(
            home ? 'chair' : door.tenant === 'ramen' ? 'bar' : shop ? 'shelf' : 'desk',
            s * 2.3,
            this.depth * 0.48,
            1.16,
            home ? 1.03 : door.tenant === 'ramen' ? 0.98 : shop ? 1.27 : 0.82,
            home ? 1.12 : 2.12,
            s,
          )
          if (!home && !shop) add('chair', s * 2.3, this.depth * 0.48 - 1.5, 0.65, 1.12, 0.66, s)
        }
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
      phase: (progress * Math.PI * 2) / 1.27,
      moving: travel < limit,
    }
  }
  get passable() {
    return this.opening === 1
  }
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
      const block = world.near.find(
        ({ box: { min, max } }) =>
          min.y === 0 && door.x >= min.x && door.x <= max.x && door.z >= min.z && door.z <= max.z,
      )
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
