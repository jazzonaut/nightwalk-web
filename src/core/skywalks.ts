import { MathUtils, Vector3 as V } from 'three'
import { gameplay, worldgen } from './config.ts'
import { localLinks } from './streetPlan.ts'
import { chunkSize } from './roads.ts'
import { lineAt } from './rail.ts'
import { solid, type Contact } from './viaduct.ts'
import type { World } from './world.ts'
import type { Game } from './game.ts'
import { hash } from './seed.ts'

const cfg = worldgen.skywalks,
  drive = gameplay.lifts
export const rise = cfg.level_height_m
// Dimensions of a single paired flight and a three-metre lift car.
// The public decks all meet the north end of the stair.
export const hall = {
  half: 7.6,
  front: -4,
  back: -8,
  lift: 5.5,
  car: 1.5,
  flight: 8,
  stair: -5.6,
  lane: 2,
  link: 1.8,
  ceiling: 3.35,
}
// Paired shop balconies fit between the escalator exit and the next station.
// Offsets are measured from the bridge axis and the middle of the shop bay.
export const arcade = {
  edge: 6.3,
  half: 5.6,
  start: 16.5,
  counter: 4.45,
  stall: 1.25,
  bench: 5.62,
  seat: 3.55,
}
export type DeckPart = Contact & {
  role: 'deck' | 'step' | 'rail' | 'wall' | 'glazing' | 'canopy' | 'belt'
}
type Cell = ReturnType<World['cells']['get']>
const { half, front, back, lift, car, flight, stair, lane, link, ceiling } = hall
export const floorNames = ['Street', 'Market', 'Skywalk', 'Roof']
export class Station {
  readonly x: number
  readonly z: number
  readonly seed: number
  readonly levels: number[]
  parts: DeckPart[] = []
  readonly roof: boolean
  readonly id: string
  next?: Station
  get marketZ() {
    const end = this.next && this.next.z + back
    const start = this.z + arcade.start
    if (end === undefined || end - start < 2 * arcade.half) return
    return start + arcade.half
  }
  constructor(x: number, z: number, roof?: number) {
    this.x = x
    this.z = z
    this.seed = hash(x, z * 4, worldgen.seed)
    this.id = x + ',' + z
    this.roof = roof !== undefined
    this.levels = [0, rise, rise * 2, roof ?? rise * 3]
  }
  build() {
    const [, , upper, top] = this.levels
    const put = (
      role: DeckPart['role'],
      x: number,
      y: number,
      z: number,
      w: number,
      h: number,
      d: number,
    ) => {
      const part = solid(this.x + x, y, this.z + z, w, h, d, role === 'step' || role === 'belt')
      this.parts.push({ ...part, role })
    }
    const deck = (left: number, right: number, start: number, end: number, y: number) =>
      put('deck', (left + right) / 2, y - 0.18, (start + end) / 2, right - left, 0.36, end - start)
    const rail = (x: number, z: number, y: number, w: number, d: number) =>
      put('rail', x, y + 0.56, z, w, 1.12, d)
    // The shaft is closed between stops. A moving gate seals each opening.
    for (const s of [-1, 1])
      put('glazing', lift + s * car, (top + ceiling) / 2, front + car, 0.12, top + ceiling, 2 * car)
    put('glazing', lift, (top + ceiling) / 2, front + 2 * car, 2 * car, top + ceiling, 0.12)
    put('canopy', lift, top + ceiling, front + car, 2 * car, 0.18, 2 * car)
    for (let i = 0; i < 3; i++) {
      const lo = this.levels[i] + ceiling,
        hi = this.levels[i + 1]
      put('glazing', lift, (lo + hi) / 2, front, 2 * car, hi - lo, 0.1)
    }
    for (let n = 0; n < 4; n++) {
      const y = this.levels[n]
      if (n) {
        const west =
          n === 3 && this.roof
            ? -(worldgen.roads.minor_width / 2 + worldgen.roads.sidewalk_width)
            : -half
        deck(west, half, back, front, y)
        if (n !== 3 || !this.roof) rail(west, -6, y, 0.12, 4)
        rail(half, -6, y, 0.12, 4)
        if (n === 1) {
          deck(-4.35, 4.35, -11, back, y)
          rail(0, -11, y, 8.7, 0.12)
          for (const s of [-1, 1]) {
            rail(s * 4.35, -9.5, y, 0.12, 3)
            rail(s * 5.98, back, y, 3.24, 0.12)
          }
        } else {
          const incoming = n === 2 && this.incoming
          if (!incoming) rail(0, back, y, half * 2, 0.12)
          else for (const s of [-1, 1]) rail((s * (half + link)) / 2, back, y, half - link, 0.12)
        }
        if (n === 3) rail((lift - car + west) / 2, front, y, lift - car - west, 0.12)
        else {
          rail((half + lift + car) / 2, front, y, half - lift - car, 0.12)
          if (n === 2) rail(stair - lane / 2, front, y, lane, 0.12)
          const start = stair + lane,
            end = lift - car
          if (!this.next) rail((start + end) / 2, front, y, end - start, 0.12)
          else if (n === 2) {
            rail((link + end) / 2, front, y, end - link, 0.12)
            rail((start - link) / 2, front, y, -link - start, 0.12)
          } else rail((start + end) / 2 + 1, front, y, end - start - 2, 0.12)
        }
        if (n !== 3) put('canopy', 0, y + ceiling, -6, half * 2, 0.18, 4)
      }
      if (n >= 2) continue
      deck(stair - lane, stair + lane, 4, 6.6, y + rise / 2)
      rail(stair, 6.6, y + rise / 2, 4, 0.12)
      for (const side of [-1, 1]) rail(stair + lane * side, 5.3, y + rise / 2, 0.12, 2.6)
      for (const up of [0, 1]) {
        const steps = cfg.treads_per_flight,
          run = flight / steps
        for (let i = 0; i < steps; i++) {
          const h = y + (rise * (up + (i + 1) / steps)) / 2
          const z = (front + (i + 0.5) * run) * (up ? -1 : 1)
          const x = stair + (up ? 1 : -1)
          put('step', x, h - 0.12, z, lane, 0.24, run)
          for (const sign of [-1, 1]) rail(x + sign, z, h, 0.08, run)
        }
      }
    }
    if (this.next) {
      const end = this.next.z - this.z + back
      deck(-link, link, front, end, upper)
      put('canopy', 0, upper + ceiling, (end + front) / 2, link * 2, 0.18, end - front)
      for (const side of [-1, 1]) {
        // A gap in the west balustrade opens onto the escalator landing.
        const split = side < 0
        if (split) rail(-link, 4, upper, 0.1, 16)
        const start = split ? 14.8 : front
        if (this.marketZ === undefined) {
          rail(side * link, (start + end) / 2, upper, 0.1, end - start)
          continue
        }
        const mid = this.marketZ - this.z,
          lo = mid - arcade.half,
          hi = mid + arcade.half
        const depth = arcade.edge - link,
          cx = side * (link + depth / 2)
        rail(side * link, (start + lo) / 2, upper, 0.1, lo - start)
        if (end > hi) rail(side * link, (hi + end) / 2, upper, 0.1, end - hi)
        deck(cx - depth / 2, cx + depth / 2, lo, hi, upper)
        put('canopy', cx, upper + ceiling, mid, depth, 0.18, 2 * arcade.half)
        for (const edge of [lo, hi]) rail(cx, edge, upper, depth, 0.1)
        rail(side * arcade.edge, mid, upper, 0.1, 2 * arcade.half)
        // The counter and return panels separate staff from the public floor.
        const shop = mid + side * arcade.stall
        put('wall', side * arcade.counter, upper + 0.52, shop, 0.78, 1.04, 4.6)
        put('wall', side * (arcade.edge - 0.1), upper + ceiling / 2, shop, 0.16, ceiling, 4.6)
        for (const edge of [-2.22, 2.22])
          put(
            'wall',
            (side * (arcade.edge + arcade.counter)) / 2,
            upper + 0.52,
            shop + edge,
            arcade.edge - arcade.counter,
            1.04,
            0.16,
          )
        put('wall', side * arcade.bench, upper + 0.27, mid - side * arcade.seat, 0.6, 0.54, 2.36)
      }
      // A separate ascending escalator. Moving treads use the same grade
      // as the fixed contact surface. The west stairs remain bidirectional.
      const count = cfg.treads_per_flight * 2
      for (let i = 0; i < count; i++) {
        const h = rise + (rise * (i + 1)) / count,
          z = front + (16 * (i + 0.5)) / count
        put('belt', -2.7, h - 0.12, z, 1.8, 0.24, 16 / count)
        for (const s of [-1, 1]) rail(-2.7 + s * 0.9, z, h, 0.08, 16 / count)
      }
      deck(-3.6, -link, 12, 14.8, upper)
      rail(-3.6, 13.4, upper, 0.1, 2.8)
      rail(-2.7, 14.8, upper, 1.8, 0.1)
    }
  }
  incoming = false
}

// Use pedestrianised north-south streets only. The centre lane remains
// open below. Match the western landing to a real, exposed roof edge.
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
    if (across || span || end - start < cfg.minimum_street_m || Math.abs(lineAt(x) - x) < 12)
      continue
    const z = (start + end) / 2
    if (Math.abs(z - cz) > radius || Math.abs(x - cx) > radius) continue
    const l = cellAt(x - face - 0.1, z - 6),
      r = cellAt(x + face + 0.1, z - 6)
    if (!l || !r || l.corridor.length || r.corridor.length) continue
    const west = l.blocks.filter(
      (b) =>
        Math.abs(b.box.max.x - (x - face)) < 0.01 && b.box.min.z <= z - 6 && b.box.max.z >= z - 6,
    )
    if (
      !west.length ||
      !r.blocks.some(
        (b) =>
          Math.abs(b.box.min.x - (x + face)) < 0.01 && b.box.min.z <= z + 4 && b.box.max.z >= z - 8,
      )
    )
      continue
    const target = west.find(
      (b) =>
        b.box.min.z <= z - 7.6 &&
        b.box.max.z >= z - 4.4 &&
        b.box.max.y > rise * 2 + ceiling + 1 &&
        b.box.max.y <= cfg.maximum_roof_m &&
        !l.blocks.some((a) => a.id === b.id && a.box.min.y >= b.box.max.y),
    )
    out.push(new Station(x, z, target?.box.max.y))
  }
  out.sort((a, b) => a.x - b.x || a.z - b.z)
  for (const [i, station] of out.entries()) {
    const next = out[i + 1]
    if (next && station.x === next.x && next.z - station.z <= worldgen.roads.minor_spacing + 0.01) {
      station.next = next
      next.incoming = true
    }
    const old = previous.find((p) => p.id === station.id)
    if (
      old &&
      old.incoming === station.incoming &&
      old.next?.id === station.next?.id &&
      old.levels[3] === station.levels[3]
    )
      station.parts = old.parts
    else station.build()
  }
  return out
}

export class Lift {
  floor = 0
  target = 0
  door = 1
  y = 0
  previous = 0
  private elapsed = 0
  moving = false
  request(floor: number) {
    if (this.moving || floor === this.floor) return
    this.target = floor
    this.elapsed = 0
    this.moving = true
  }
  tick(dt: number, levels: number[]) {
    this.previous = this.y
    if (!this.moving) {
      this.door = Math.min(1, this.door + dt / drive.door_seconds)
      return
    }
    if (this.door > 0) {
      this.door = Math.max(0, this.door - dt / drive.door_seconds)
      return
    }
    const start = levels[this.floor],
      end = levels[this.target],
      distance = Math.abs(end - start)
    const ramp = Math.min(drive.acceleration_seconds, distance / drive.speed_mps)
    const total = distance / drive.speed_mps + ramp
    this.elapsed += dt
    const t = Math.min(this.elapsed, total),
      edge = Math.min(t, total - t)
    const travel = edge < ramp ? (edge * edge) / (2 * ramp) : edge - ramp / 2
    const f = (travel * drive.speed_mps) / distance
    this.y = MathUtils.lerp(start, end, t < total / 2 ? f : 1 - f)
    if (t >= total) {
      this.y = end
      this.floor = this.target
      this.moving = false
    }
  }
}
export class VerticalTravel {
  cars = new Map<string, Lift>()
  selected = 1
  riding?: Station
  arrivals = 0
  car(s: Station) {
    let state = this.cars.get(s.id)
    if (!state) {
      state = new Lift()
      this.cars.set(s.id, state)
    }
    return state
  }
  direction(g: Game) {
    let nearest: Station | undefined,
      dist = Infinity
    for (const s of g.world.skywalks) {
      const d = Math.hypot(g.p.x - s.x - lift, g.p.z - s.z + 6)
      if (d < dist) {
        dist = d
        nearest = s
      }
    }
    if (!nearest) return 'No nearby skywalk'
    if (dist < 3) return 'Lift entrance · Face the doors'
    const bearing = Math.atan2(nearest.x + lift - g.p.x, g.p.z - nearest.z + 6) + g.yaw
    const arrow = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'][
      MathUtils.euclideanModulo(Math.round((bearing * 4) / Math.PI), 8)
    ]
    return arrow + '   Lift · ' + Math.round(dist) + ' m'
  }
  nearby(g: Game) {
    if (g.bird || g.flight || g.pov || g.street.aboard || g.ride || g.resting || g.flyby) return
    for (const s of g.world.skywalks) {
      const x = g.p.x - s.x - lift,
        z = g.p.z - s.z - front
      if (Math.abs(x) > car || z < -3 || z > 3) continue
      const c = this.car(s)
      const floor = s.levels.findIndex((y) => Math.abs(y - g.p.y) < 0.45)
      if (this.riding?.id === s.id) return { s, c, floor, inside: true }
      if (floor < 0) continue
      return { s, c, floor, inside: z > 0.4 && Math.abs(x) < car - 0.36 && c.floor === floor }
    }
  }
  select(g: Game, dir: number) {
    const here = this.nearby(g)
    if (!here?.inside || here.c.moving) return false
    if (this.selected === here.floor) this.selected = (here.floor + 1) % here.s.levels.length
    do {
      this.selected = MathUtils.euclideanModulo(this.selected + dir, here.s.levels.length)
    } while (this.selected === here.floor)
    return true
  }
  use(g: Game) {
    const here = this.nearby(g)
    if (!here) {
      g.say(this.direction(g))
      return
    }
    const { s, c, floor, inside } = here
    if (c.moving) return
    if (!inside) {
      if (c.floor !== floor) c.request(floor)
      else g.say('Step inside the lift')
      return
    }
    if (this.selected === floor) this.selected = (floor + 1) % s.levels.length
    g.release()
    g.velocity.setScalar(0)
    this.riding = s
    c.request(this.selected)
  }
  tick(g: Game, dt: number) {
    for (const s of g.world.skywalks) {
      const c = this.cars.get(s.id)
      if (!c) continue
      const wasMoving = c.moving
      c.tick(dt, s.levels)
      if (this.riding?.id === s.id) {
        g.p.y = c.y
        g.velocity.setScalar(0)
        g.ground = true
        if (!c.moving && c.door === 1) {
          this.riding = undefined
          this.selected = c.floor === 0 ? 1 : 0
        }
      }
      if (
        wasMoving &&
        !c.moving &&
        Math.hypot(g.p.x - s.x - lift, g.p.z - s.z - front, g.p.y - c.y) < 6
      ) {
        this.arrivals++
        g.say(floorNames[c.floor] + ' · ' + Math.round(c.y) + ' m')
      }
    }
  }
  bench(g: Game) {
    if (Math.abs(g.p.y - 2 * rise) > 0.1) return
    for (const s of g.world.skywalks) {
      const z = s.marketZ
      if (z === undefined) continue
      const side = Math.sign(g.p.x - s.x)
      const seat = new V(s.x + side * arcade.bench, 2 * rise, z - side * arcade.seat)
      if (side && seat.distanceTo(g.p) <= gameplay.on_foot.seat_reach_m) return { seat, side }
    }
  }
  // Return the nearest overhead surface. A single volume follows the
  // physical eye so rain outside the covered route remains visible.
  cover(p: V, stations: Station[]) {
    for (const s of stations) {
      const x = p.x - s.x,
        z = p.z - s.z
      if (Math.abs(x) > half) continue
      if (
        Math.abs(x - lift) < car &&
        z >= front &&
        z < front + 2 * car &&
        p.y < s.levels[3] + ceiling
      )
        return [s.x + lift, s.z + front + car, car, car, s.levels[3] + ceiling]
      const market = s.marketZ
      if (
        market !== undefined &&
        Math.abs(p.z - market) <= arcade.half &&
        Math.abs(x) <= arcade.edge &&
        p.y < rise * 2 + ceiling
      )
        return [
          s.x,
          market,
          arcade.edge,
          arcade.half,
          p.y < rise * 2 ? rise * 2 : rise * 2 + ceiling,
        ]
      if (z >= back && z <= front) {
        for (const h of [rise, rise + ceiling, rise * 2, rise * 2 + ceiling, s.levels[3]])
          if (p.y < h) return [s.x, s.z - 6, half, 2, h]
      }
      if (
        s.next &&
        Math.abs(x) < link &&
        z > front &&
        p.z < s.next.z + back &&
        p.y < rise * 2 + ceiling
      ) {
        const end = s.next.z + back,
          start = s.z + front
        return [
          s.x,
          (start + end) / 2,
          link,
          (end - start) / 2,
          p.y < rise * 2 ? rise * 2 : rise * 2 + ceiling,
        ]
      }
    }
  }
  // Only test the nearby installation. Do not force the collision solver
  // to scan whole districts or add skywalks to optical puzzle occlusion.
  contacts(g: Game, near: Contact[], dt: number) {
    for (const s of g.world.skywalks) {
      const x = g.p.x - s.x,
        z = g.p.z - s.z
      if (Math.abs(x) > 11 || z < -14 || z > Math.max(17, (s.next?.z ?? s.z) - s.z)) continue
      const c = this.car(s)
      if (
        s.next &&
        g.ground &&
        !g.flight &&
        x > -3.6 &&
        x < -1.8 &&
        z >= front &&
        z < 12 &&
        Math.abs(g.p.y - rise * (1 + (z - front) / 16)) < 0.7
      )
        g.p.z += drive.escalator_mps * dt
      const reach = 1 + dt * g.velocity.length()
      for (const part of s.parts) {
        const { min, max } = part.box
        if (
          g.p.x < min.x - reach ||
          g.p.x > max.x + reach ||
          g.p.z < min.z - reach ||
          g.p.z > max.z + reach ||
          g.p.y > max.y + reach ||
          g.p.y + 3 < min.y - reach
        )
          continue
        near.push(part)
      }
      near.push(solid(s.x + lift, c.y - 0.14, s.z + front + car, 3, 0.28, 3, true))
      for (const [i, y] of s.levels.entries()) {
        if (c.floor !== i || c.door < 0.95)
          near.push(solid(s.x + lift, y + ceiling / 2, s.z + front, 3, ceiling, 0.1))
      }
    }
  }
}
