// Skywalk stations over pedestrianised streets: the collision parts of
// each lift hall, stair, bridge and market balcony, station planning from
// the streamed city, and the lift cars, escalators and benches in play.

import { MathUtils, Vector3 } from 'three'

import { gameplay, worldgen } from './config.ts'
import type { Game } from './game.ts'
import { lineAt } from './rail.ts'
import { chunkSize } from './roads.ts'
import { hash } from './seed.ts'
import { localLinks } from './street-plan.ts'
import { boxContact, type Contact } from './viaduct.ts'
import type { World } from './world.ts'

const settings = worldgen.skywalks,
  liftDrive = gameplay.lifts

/** Height between public levels, in metres. */
export const rise = settings.level_height_m

/**
 * Dimensions of a single paired flight and a three-metre lift car, in metres
 * relative to the station centre. The public decks all meet the north end
 * of the stair.
 */
export const hall = {
  /** Half-width of the hall across the street. */
  half: 7.6,
  /** Z of the hall's south edge and the lift doors. */
  front: -4,
  /** Z of the hall's north edge. */
  back: -8,
  /** X of the lift shaft centre. */
  lift: 5.5,
  /** Half-size of the lift car. */
  car: 1.5,
  /** Length of one stair flight. */
  flight: 8,
  /** X of the stair centreline. */
  stair: -5.6,
  /** Half-width of the stair. */
  lane: 2,
  /** Half-width of the bridge to the next station. */
  link: 1.8,
  /** Return stair outside the east bridge edge, in metres. */
  returnLeft: 1.94,
  returnRight: 3.8,
  gardenEnd: 15.4,
  /** Clear height under each canopy. */
  ceiling: 3.35,
}

/**
 * Paired shop balconies fit between the escalator exit and the next station.
 * Offsets are measured from the bridge axis and the middle of the shop bay,
 * except `start`, which is measured from the station centre.
 */
export const arcade = {
  edge: 6.3,
  half: 5.6,
  start: 16.5,
  counter: 4.45,
  stall: 1.25,
  bench: 5.62,
  seat: 3.55,
}

/** A collision box with the role that decides how it is drawn. */
type DeckPart = Contact & {
  role: 'deck' | 'step' | 'rail' | 'wall' | 'glazing' | 'canopy' | 'belt'
}

/** Names of the four levels, street first. */
export const floorNames = ['Street', 'Market', 'Skywalk', 'Roof']

type Cell = ReturnType<World['cells']['get']>

const { half, front, back, lift, car, flight, stair, lane, link, ceiling } = hall

/** Balustrade thickness, in metres. */
const railThickness = 0.12

/**
 * A lift hall over a pedestrian street at (x, z), with levels at street,
 * market, skywalk and roof height. `next` is the station a bridge leads to.
 */
export class Station {
  readonly x: number
  readonly z: number
  readonly seed: number
  /** Floor heights in metres: street, market, skywalk and roof or top deck. */
  readonly levels: number[]
  parts: DeckPart[] = []
  /** True when the top level lands on a building roof. */
  readonly roof: boolean
  readonly id: string
  next?: Station
  /** True when another station's bridge arrives here. */
  incoming = false
  /** The open-air deck from the taller station meets this lookout. */
  gardenArrival = false

  /** A third stair fits under the tall roof and terminates at a neighbouring lookout. */
  get highWalk() {
    return !!this.next && !this.next.roof && this.levels[3] >= 4 * rise
  }

  constructor(x: number, z: number, roof?: number) {
    this.x = x
    this.z = z
    this.seed = hash(x, z * 4, worldgen.seed)
    this.id = x + ',' + z
    this.roof = roof !== undefined
    this.levels = [0, rise, rise * 2, roof ?? rise * 3]
  }

  /** World Z of the market balconies on the bridge, if the bridge is long enough. */
  get marketZ() {
    const end = this.next && this.next.z + back
    const start = this.z + arcade.start
    if (end === undefined || end - start < 2 * arcade.half) return
    return start + arcade.half
  }

  /** Generate the collision parts. Part order is the draw order. */
  build() {
    this.buildShaft()
    for (let n = 0; n < 4; n++) {
      const y = this.levels[n]
      if (n) this.buildLanding(n, y)
      if (n < 2) this.buildStairs(y)
    }
    if (this.next) {
      this.buildBridge(this.next)
      this.buildGallery()
      if (this.highWalk) this.buildHighWalk(this.next)
    }
  }

  /** Add a part centred at local (x, y, z) with full size (w, h, d). */
  private put(
    role: DeckPart['role'],
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
  ) {
    const part = boxContact(this.x + x, y, this.z + z, w, h, d, role === 'step' || role === 'belt')
    this.parts.push({ ...part, role })
  }

  /** A 0.36 m floor slab with its top at `y`. */
  private deck(left: number, right: number, start: number, end: number, y: number) {
    this.put(
      'deck',
      (left + right) / 2,
      y - 0.18,
      (start + end) / 2,
      right - left,
      0.36,
      end - start,
    )
  }

  /** A 1.12 m balustrade standing on `y`. */
  private rail(x: number, z: number, y: number, w: number, d: number) {
    this.put('rail', x, y + 0.56, z, w, 1.12, d)
  }

  /** The shaft is closed between stops. A moving gate seals each opening. */
  private buildShaft() {
    const top = this.levels[3]
    for (const s of [-1, 1])
      this.put(
        'glazing',
        lift + s * car,
        (top + ceiling) / 2,
        front + car,
        0.12,
        top + ceiling,
        2 * car,
      )
    this.put('glazing', lift, (top + ceiling) / 2, front + 2 * car, 2 * car, top + ceiling, 0.12)
    this.put('canopy', lift, top + ceiling, front + car, 2 * car, 0.18, 2 * car)
    for (let i = 0; i < 3; i++) {
      const lo = this.levels[i] + ceiling,
        hi = this.levels[i + 1]
      this.put('glazing', lift, (lo + hi) / 2, front, 2 * car, hi - lo, 0.1)
    }
  }

  /** The hall floor, balustrades and canopy of upper level `n` at height `y`. */
  private buildLanding(n: number, y: number) {
    const west =
      n === 3 && this.roof
        ? -(worldgen.roads.minor_width / 2 + worldgen.roads.sidewalk_width)
        : -half
    this.deck(west, half, back, front, y)
    if (n !== 3 || !this.roof) this.rail(west, -6, y, railThickness, 4)
    this.rail(half, -6, y, railThickness, 4)
    if (n === 1) {
      // The market level extends north over the stair head.
      this.deck(-4.35, 4.35, -11, back, y)
      this.rail(0, -11, y, 8.7, railThickness)
      for (const s of [-1, 1]) {
        this.rail(s * 4.35, -9.5, y, railThickness, 3)
        this.rail(s * 5.98, back, y, 3.24, railThickness)
      }
    } else {
      const incoming = (n === 2 && this.incoming) || (n === 3 && this.gardenArrival)
      if (!incoming) this.rail(0, back, y, half * 2, railThickness)
      else
        for (const s of [-1, 1])
          this.rail((s * (half + link)) / 2, back, y, half - link, railThickness)
    }
    if (n === 3) this.rail((lift - car + west) / 2, front, y, lift - car - west, railThickness)
    else {
      this.rail((half + lift + car) / 2, front, y, half - lift - car, railThickness)
      if (n === 2 && !this.highWalk) this.rail(stair - lane / 2, front, y, lane, railThickness)
      const start = stair + lane,
        end = lift - car
      if (!this.next) this.rail((start + end) / 2, front, y, end - start, railThickness)
      else if (n === 2) {
        this.rail((hall.returnRight + end) / 2, front, y, end - hall.returnRight, railThickness)
        this.rail((start - link) / 2, front, y, -link - start, railThickness)
      } else this.rail((hall.returnLeft + end) / 2, front, y, end - hall.returnLeft, railThickness)
    }
    if (n !== 3) this.put('canopy', 0, y + ceiling, -6, half * 2, 0.18, 4)
  }

  /** A pair of flights with a half landing, rising one level from `y`. */
  private buildStairs(y: number) {
    this.deck(stair - lane, stair + lane, 4, 6.6, y + rise / 2)
    this.rail(stair, 6.6, y + rise / 2, 4, railThickness)
    for (const side of [-1, 1])
      this.rail(stair + lane * side, 5.3, y + rise / 2, railThickness, 2.6)
    for (const up of [0, 1]) {
      const steps = settings.treads_per_flight,
        run = flight / steps
      for (let i = 0; i < steps; i++) {
        const h = y + (rise * (up + (i + 1) / steps)) / 2
        const z = (front + (i + 0.5) * run) * (up ? -1 : 1)
        const x = stair + (up ? 1 : -1)
        this.put('step', x, h - 0.12, z, lane, 0.24, run)
        for (const sign of [-1, 1]) this.rail(x + sign, z, h, 0.08, run)
      }
    }
  }

  /** Third stair and an open-air park over the covered bridge. */
  private buildHighWalk(next: Station) {
    this.buildStairs(rise * 2)
    const y = rise * 3
    this.deck(-half, link, back, front, y)
    this.rail(-half, -6, y, railThickness, 4)
    this.rail(link, -6, y, railThickness, 4)
    this.rail((link - half) / 2, back, y, half + link, railThickness)
    this.rail(stair - 1, front, y, lane, railThickness)
    this.rail((stair + lane - link) / 2, front, y, -link - stair - lane, railThickness)
    const end = next.z - this.z + back
    const mid = (end + front) / 2
    this.deck(-link, link, front, end, y)
    // The balustrades flare out to form two planted viewing bays.
    for (const side of [-1, 1]) {
      const offset = side * (link + 1.2)
      this.deck(offset - 1.2, offset + 1.2, mid - 4, mid + 4, y)
      this.rail(side * (link + 2.4), mid, y, railThickness, 8)
      for (const d of [-1, 1]) {
        this.rail(offset, mid + d * 4, y, 2.4, railThickness)
        const run = (end - front) / 2 - 4
        this.rail(side * link, mid + d * (4 + run / 2), y, railThickness, run)
      }
    }
  }

  /** A lower promenade and an open stair back to the opposite end of the upper walk. */
  private buildGallery() {
    const { returnLeft: left, returnRight: right, gardenEnd: end } = hall
    const run = 2 * flight,
      foot = front + run
    this.deck(-link, left, front, foot, rise)
    this.deck(-link, right, foot, end, rise)
    this.rail(-link, (front + end) / 2, rise, 0.1, end - front)
    this.rail(left, (front + foot) / 2, rise, 0.1, run)
    this.rail(right, (foot + end) / 2, rise, 0.1, end - foot)
    this.rail((right - link) / 2, end, rise, right + link, 0.1)
    const count = settings.treads_per_flight * 2
    for (let i = 0; i < count; i++) {
      const y = rise * (2 - i / count),
        z = front + (run * (i + 0.5)) / count
      this.put('step', (left + right) / 2, y - 0.12, z, right - left, 0.24, run / count)
      for (const x of [left, right]) this.rail(x, z, y, 0.08, run / count)
    }
  }

  /** The covered bridge to `next`, its market balconies and the escalator up to it. */
  private buildBridge(next: Station) {
    const upper = this.levels[2]
    const end = next.z - this.z + back
    this.deck(-link, link, front, end, upper)
    this.put('canopy', 0, upper + ceiling, (end + front) / 2, link * 2, 0.18, end - front)
    for (const side of [-1, 1]) {
      // A gap in the west balustrade opens onto the escalator landing.
      const split = side < 0
      if (split) this.rail(-link, 4, upper, 0.1, 16)
      const start = split ? 14.8 : front
      if (this.marketZ === undefined) {
        this.rail(side * link, (start + end) / 2, upper, 0.1, end - start)
        continue
      }
      const mid = this.marketZ - this.z,
        lo = mid - arcade.half,
        hi = mid + arcade.half
      const depth = arcade.edge - link,
        cx = side * (link + depth / 2)
      this.rail(side * link, (start + lo) / 2, upper, 0.1, lo - start)
      if (end > hi) this.rail(side * link, (hi + end) / 2, upper, 0.1, end - hi)
      this.deck(cx - depth / 2, cx + depth / 2, lo, hi, upper)
      this.put('canopy', cx, upper + ceiling, mid, depth, 0.18, 2 * arcade.half)
      for (const edge of [lo, hi]) this.rail(cx, edge, upper, depth, 0.1)
      this.rail(side * arcade.edge, mid, upper, 0.1, 2 * arcade.half)
      // The counter and return panels separate staff from the public floor.
      const shop = mid + side * arcade.stall
      this.put('wall', side * arcade.counter, upper + 0.52, shop, 0.78, 1.04, 4.6)
      this.put('wall', side * (arcade.edge - 0.1), upper + ceiling / 2, shop, 0.16, ceiling, 4.6)
      for (const edge of [-2.22, 2.22])
        this.put(
          'wall',
          (side * (arcade.edge + arcade.counter)) / 2,
          upper + 0.52,
          shop + edge,
          arcade.edge - arcade.counter,
          1.04,
          0.16,
        )
      this.put('wall', side * arcade.bench, upper + 0.27, mid - side * arcade.seat, 0.6, 0.54, 2.36)
    }
    // A separate ascending escalator. Moving treads use the same grade
    // as the fixed contact surface. The west stairs remain bidirectional.
    const count = settings.treads_per_flight * 2
    for (let i = 0; i < count; i++) {
      const h = rise + (rise * (i + 1)) / count,
        z = front + (16 * (i + 0.5)) / count
      this.put('belt', -2.7, h - 0.12, z, 1.8, 0.24, 16 / count)
      for (const s of [-1, 1]) this.rail(-2.7 + s * 0.9, z, h, 0.08, 16 / count)
    }
    this.deck(-3.6, -link, 12, 14.8, upper)
    this.rail(-3.6, 13.4, upper, 0.1, 2.8)
    this.rail(-2.7, 14.8, upper, 1.8, 0.1)
  }
}

/**
 * Plan stations around chunk centre (cx, cz) and link neighbours one minor
 * block apart. Use pedestrianised north-south streets only. The centre lane
 * remains open below. Match the western landing to a real, exposed roof
 * edge. Parts are reused from `previous` when a station is unchanged.
 */
export function planSkywalks(
  cells: World['cells'],
  cx: number,
  cz: number,
  previous: Station[] = [],
) {
  const out: Station[] = []
  const cellAt = (x: number, z: number): Cell =>
    cells.get(Math.floor(x / chunkSize) + ',' + Math.floor(z / chunkSize))
  const radius = chunkSize * (worldgen.chunks.load_radius - 2)
  const face = worldgen.roads.minor_width / 2 + worldgen.roads.sidewalk_width
  for (const { across, span, start, end, axis: x } of localLinks(cx, cz, radius)) {
    if (across || span || end - start < settings.minimum_street_m || Math.abs(lineAt(x) - x) < 12)
      continue
    const z = (start + end) / 2
    if (Math.abs(z - cz) > radius || Math.abs(x - cx) > radius) continue
    const westCell = cellAt(x - face - 0.1, z - 6),
      eastCell = cellAt(x + face + 0.1, z - 6)
    if (!westCell || !eastCell || westCell.corridor.length || eastCell.corridor.length) continue
    // Both street walls must be built up beside the hall.
    const west = westCell.blocks.filter(
      (b) =>
        Math.abs(b.box.max.x - (x - face)) < 0.01 && b.box.min.z <= z - 6 && b.box.max.z >= z - 6,
    )
    if (
      !west.length ||
      !eastCell.blocks.some(
        (b) =>
          Math.abs(b.box.min.x - (x + face)) < 0.01 && b.box.min.z <= z + 4 && b.box.max.z >= z - 8,
      )
    )
      continue
    // An exposed roof edge across the whole hall, above the skywalk canopy.
    const target = west.find(
      (b) =>
        b.box.min.z <= z - 7.6 &&
        b.box.max.z >= z - 4.4 &&
        b.box.max.y > rise * 2 + ceiling + 1 &&
        b.box.max.y <= settings.maximum_roof_m &&
        !westCell.blocks.some((a) => a.id === b.id && a.box.min.y >= b.box.max.y),
    )
    out.push(new Station(x, z, target?.box.max.y))
  }
  out.sort((a, b) => a.x - b.x || a.z - b.z)
  for (const [i, station] of out.entries()) {
    const next = out[i + 1]
    if (next && station.x === next.x && next.z - station.z <= worldgen.roads.minor_spacing + 0.01) {
      station.next = next
      next.incoming = true
      next.gardenArrival = station.highWalk
    }
    const old = previous.find((p) => p.id === station.id)
    if (
      old &&
      old.gardenArrival === station.gardenArrival &&
      old.highWalk === station.highWalk &&
      old.incoming === station.incoming &&
      old.next?.id === station.next?.id &&
      old.levels[3] === station.levels[3]
    )
      station.parts = old.parts
    else station.build()
  }
  return out
}

/**
 * One lift car. `door` is the open fraction in [0, 1] and `y` the car
 * floor height in metres. Doors close before travel and open on arrival.
 */
export class Lift {
  floor = 0
  target = 0
  door = 1
  y = 0
  /** Car height on the previous tick, in metres. */
  previous = 0
  moving = false
  private elapsed = 0

  /** Send the car to `floor` unless it is already moving or there. */
  request(floor: number) {
    if (this.moving || floor === this.floor) return
    this.target = floor
    this.elapsed = 0
    this.moving = true
  }

  /** Advance by `dt` seconds with a trapezoidal speed profile between `levels`. */
  tick(dt: number, levels: number[]) {
    this.previous = this.y
    if (!this.moving) {
      this.door = Math.min(1, this.door + dt / liftDrive.door_seconds)
      return
    }
    if (this.door > 0) {
      this.door = Math.max(0, this.door - dt / liftDrive.door_seconds)
      return
    }
    const start = levels[this.floor],
      end = levels[this.target],
      distance = Math.abs(end - start)
    const ramp = Math.min(liftDrive.acceleration_seconds, distance / liftDrive.speed_mps)
    const total = distance / liftDrive.speed_mps + ramp
    this.elapsed += dt
    const t = Math.min(this.elapsed, total),
      edge = Math.min(t, total - t)
    const travel = edge < ramp ? (edge * edge) / (2 * ramp) : edge - ramp / 2
    const f = (travel * liftDrive.speed_mps) / distance
    this.y = MathUtils.lerp(start, end, t < total / 2 ? f : 1 - f)
    if (t >= total) {
      this.y = end
      this.floor = this.target
      this.moving = false
    }
  }
}

/** Player interaction with skywalk lifts, escalators, benches and canopies. */
export class VerticalTravel {
  /** Lift car state by station ID. */
  cars = new Map<string, Lift>()
  /** Floor index selected on the car panel. */
  selected = 1
  /** The station whose car the player is riding. */
  riding?: Station
  /** Count of arrivals near the player, for the chime. */
  arrivals = 0

  /** The lift car of `station`, created on first use. */
  car(station: Station) {
    let state = this.cars.get(station.id)
    if (!state) {
      state = new Lift()
      this.cars.set(station.id, state)
    }
    return state
  }

  /** Directions to the nearest lift entrance, relative to the player's yaw. */
  direction(game: Game) {
    let nearest: Station | undefined,
      nearestDistance = Infinity
    for (const station of game.world.skywalks) {
      const d = Math.hypot(game.position.x - station.x - lift, game.position.z - station.z + 6)
      if (d < nearestDistance) {
        nearestDistance = d
        nearest = station
      }
    }
    if (!nearest) return 'No nearby skywalk'
    if (nearestDistance < 3) return 'Lift entrance · Face the doors'
    const bearing =
      Math.atan2(nearest.x + lift - game.position.x, game.position.z - nearest.z + 6) + game.yaw
    const arrow = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'][
      MathUtils.euclideanModulo(Math.round((bearing * 4) / Math.PI), 8)
    ]
    return arrow + '   Lift · ' + Math.round(nearestDistance) + ' m'
  }

  /**
   * The lift the player is standing at or riding: its `station`, `liftCar`,
   * the floor index the player is on and whether they are inside the car.
   */
  nearby(game: Game) {
    if (
      game.overheadView ||
      game.flight ||
      game.viewPrism ||
      game.street.aboard ||
      game.riddenCable ||
      game.resting ||
      game.flyby
    )
      return
    for (const station of game.world.skywalks) {
      const x = game.position.x - station.x - lift,
        z = game.position.z - station.z - front
      if (Math.abs(x) > car || z < -3 || z > 3) continue
      const liftCar = this.car(station)
      const floor = station.levels.findIndex((y) => Math.abs(y - game.position.y) < 0.45)
      if (this.riding?.id === station.id) return { station, liftCar, floor, inside: true }
      if (floor < 0) continue
      const inside = z > 0.4 && Math.abs(x) < car - 0.36 && liftCar.floor === floor
      return { station, liftCar, floor, inside }
    }
  }

  /** Step the floor selection by `dir`, skipping the current floor. */
  select(game: Game, dir: number) {
    const here = this.nearby(game)
    if (!here?.inside || here.liftCar.moving) return false
    const floors = here.station.levels.length
    if (this.selected === here.floor) this.selected = (here.floor + 1) % floors
    do {
      this.selected = MathUtils.euclideanModulo(this.selected + dir, floors)
    } while (this.selected === here.floor)
    return true
  }

  /** Call the car from outside, or ride to the selected floor from inside. */
  use(game: Game) {
    const here = this.nearby(game)
    if (!here) {
      game.say(this.direction(game))
      return
    }
    const { station, liftCar, floor, inside } = here
    if (liftCar.moving) return
    if (!inside) {
      if (liftCar.floor !== floor) liftCar.request(floor)
      else game.say('Step inside the lift')
      return
    }
    if (this.selected === floor) this.selected = (floor + 1) % station.levels.length
    game.release()
    game.velocity.setScalar(0)
    this.riding = station
    liftCar.request(this.selected)
  }

  /** Advance every active car and carry the riding player. */
  tick(game: Game, dt: number) {
    for (const station of game.world.skywalks) {
      const liftCar = this.cars.get(station.id)
      if (!liftCar) continue
      const wasMoving = liftCar.moving
      liftCar.tick(dt, station.levels)
      if (this.riding?.id === station.id) {
        game.position.y = liftCar.y
        game.velocity.setScalar(0)
        game.ground = true
        if (!liftCar.moving && liftCar.door === 1) {
          this.riding = undefined
          this.selected = liftCar.floor === 0 ? 1 : 0
        }
      }
      if (
        wasMoving &&
        !liftCar.moving &&
        Math.hypot(
          game.position.x - station.x - lift,
          game.position.z - station.z - front,
          game.position.y - liftCar.y,
        ) < 6
      ) {
        this.arrivals++
        game.say(floorNames[liftCar.floor] + ' · ' + Math.round(liftCar.y) + ' m')
      }
    }
  }

  /** The market bench seat within reach of the player, if on the skywalk level. */
  bench(game: Game) {
    if (Math.abs(game.position.y - 2 * rise) > 0.1) return
    for (const station of game.world.skywalks) {
      const z = station.marketZ
      if (z === undefined) continue
      const side = Math.sign(game.position.x - station.x)
      const seat = new Vector3(station.x + side * arcade.bench, 2 * rise, z - side * arcade.seat)
      if (side && seat.distanceTo(game.position) <= gameplay.on_foot.seat_reach_m)
        return { seat, side }
    }
  }

  /**
   * The first overhead surface found above `p` as [x, z, halfX, halfZ, height].
   * A single volume follows the physical eye so rain outside the covered
   * route remains visible.
   */
  cover(p: Vector3, stations: Station[]) {
    for (const station of stations) {
      const x = p.x - station.x,
        z = p.z - station.z
      if (Math.abs(x) > half) continue
      const top = station.levels[3] + ceiling
      if (Math.abs(x - lift) < car && z >= front && z < front + 2 * car && p.y < top)
        return [station.x + lift, station.z + front + car, car, car, top]
      if (
        station.next &&
        x >= -link &&
        x < (z < front + flight * 2 ? hall.returnLeft : hall.returnRight) &&
        z >= front &&
        z < hall.gardenEnd &&
        p.y < rise
      ) {
        return [
          station.x + (hall.returnLeft - link) / 2,
          station.z + (front + hall.gardenEnd) / 2,
          (hall.returnLeft + link) / 2,
          (hall.gardenEnd - front) / 2,
          rise,
        ]
      }
      if (station.highWalk && station.next && p.y >= rise * 2 + ceiling && p.y < rise * 3) {
        const end = station.next.z + back
        const mid = (end + station.z + front) / 2
        if (z >= front && p.z <= end) {
          if (Math.abs(p.z - mid) < 4 && Math.abs(x) <= link + 2.4)
            return [station.x, mid, link + 2.4, 4, 3 * rise]
          if (Math.abs(x) <= link)
            return [station.x, mid, link, (end - station.z - front) / 2, 3 * rise]
        }
        if (z >= back && z <= front && x < link)
          return [station.x + (link - half) / 2, station.z - 6, (link + half) / 2, 2, 3 * rise]
      }
      const market = station.marketZ
      if (
        market !== undefined &&
        Math.abs(p.z - market) <= arcade.half &&
        Math.abs(x) <= arcade.edge &&
        p.y < rise * 2 + ceiling
      )
        return [
          station.x,
          market,
          arcade.edge,
          arcade.half,
          p.y < rise * 2 ? rise * 2 : rise * 2 + ceiling,
        ]
      if (z >= back && z <= front) {
        for (const h of [rise, rise + ceiling, rise * 2, rise * 2 + ceiling, station.levels[3]])
          if (p.y < h) return [station.x, station.z - 6, half, 2, h]
      }
      if (
        station.next &&
        Math.abs(x) < link &&
        z > front &&
        p.z < station.next.z + back &&
        p.y < rise * 2 + ceiling
      ) {
        const end = station.next.z + back,
          start = station.z + front
        return [
          station.x,
          (start + end) / 2,
          link,
          (end - start) / 2,
          p.y < rise * 2 ? rise * 2 : rise * 2 + ceiling,
        ]
      }
    }
  }

  /**
   * Push nearby station parts, the car floor and closed doors into `near`,
   * and carry the player up the escalator. Only test the nearby installation.
   * Do not force the collision solver to scan whole districts or add
   * skywalks to optical puzzle occlusion.
   */
  contacts(game: Game, near: Contact[], dt: number) {
    for (const station of game.world.skywalks) {
      const x = game.position.x - station.x,
        z = game.position.z - station.z
      if (
        Math.abs(x) > 11 ||
        z < -14 ||
        z > Math.max(17, (station.next?.z ?? station.z) - station.z)
      )
        continue
      const liftCar = this.car(station)
      // The escalator rises one level over 16 m.
      if (
        station.next &&
        game.ground &&
        !game.flight &&
        x > -3.6 &&
        x < -1.8 &&
        z >= front &&
        z < 12 &&
        Math.abs(game.position.y - rise * (1 + (z - front) / 16)) < 0.7
      )
        game.position.z += liftDrive.escalator_mps * dt
      const reach = 1 + dt * game.velocity.length()
      for (const part of station.parts) {
        const { min, max } = part.box
        if (
          game.position.x < min.x - reach ||
          game.position.x > max.x + reach ||
          game.position.z < min.z - reach ||
          game.position.z > max.z + reach ||
          game.position.y > max.y + reach ||
          game.position.y + 3 < min.y - reach
        )
          continue
        near.push(part)
      }
      near.push(
        boxContact(station.x + lift, liftCar.y - 0.14, station.z + front + car, 3, 0.28, 3, true),
      )
      for (const [i, y] of station.levels.entries()) {
        if (liftCar.floor !== i || liftCar.door < 0.95)
          near.push(
            boxContact(station.x + lift, y + ceiling / 2, station.z + front, 3, ceiling, 0.1),
          )
      }
    }
  }
}
