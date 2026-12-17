import { MathUtils, Vector3 } from 'three'
import { scenery, roadTraffic, worldgen } from './config.ts'
import { localLinks, laneHalf } from './streetPlan.ts'
import { roadsBetween, chunkSize } from './roads.ts'
import { touchesChannel } from './waterways.ts'
import { hash, fraction } from './seed.ts'
import { Nearby, validateCrowd, type Walker } from './footTraffic.ts'
import { sidewalkTop } from './crosswalks.ts'
import type { Obstacles } from './obstacles.ts'

const roads = worldgen.roads
type Sample = { x: number; z: number; s: number }
export type CycleLink = {
  id: string
  avenue: boolean
  seed: number
  length: number
  points: Sample[]
  segmentAtMetre: Uint32Array
}
const dist = (p: Sample, q: Sample) => Math.hypot(p.x - q.x, p.z - q.z)

// One continuous circuit per dry block. Riders stay on the kerb side of
// pedestrians, outside the carriageway, including through the corner arcs.
export function* cycleLinks(
  x: number,
  z: number,
  radius: number,
  obstacles?: Obstacles,
  known?: Map<string, CycleLink>,
  blocked?: Set<string>,
  nextBlocked?: Set<string>,
): Generator<CycleLink> {
  const reach = radius + roads.major_spacing
  const cols = roadsBetween(x - reach, x + reach),
    rows = roadsBetween(z - reach, z + reach)
  for (let i = 1; i < cols.length; i++)
    for (let j = 1; j < rows.length; j++) {
      const a = cols[i - 1],
        b = cols[i],
        c = rows[j - 1],
        d = rows[j]
      const left = a.position + a.half,
        right = b.position - b.half,
        top = c.position + c.half,
        bottom = d.position - d.half
      if (left > x + radius || right < x - radius || top > z + radius || bottom < z - radius)
        continue
      const id = left + ',' + top
      if (blocked?.has(id)) {
        nextBlocked?.add(id)
        continue
      }
      const cached = known?.get(id)
      if (cached) {
        yield cached
        continue
      }
      if (touchesChannel(left, top, right, bottom)) continue
      const seed = hash(worldgen.seed, left * 2, top * 2)
      const avenue = a.half === roads.major_width / 2 || b.half === roads.major_width / 2
      const minX = a.position + Math.min(a.half, laneHalf) + 0.36,
        maxX = b.position - Math.min(b.half, laneHalf) - 0.36
      const minZ = top + 0.18,
        maxZ = bottom - 0.18
      const points: Sample[] = []
      // Corner centres, starting at the north-east. Sample by arc length,
      // then relax the polyline around lamps, piers and street furniture.
      const r = 6.6
      const corners = [
        [right - 0.55 - r, top + 0.55 + r],
        [right - 0.55 - r, bottom - 0.55 - r],
        [left + 0.55 + r, bottom - 0.55 - r],
        [left + 0.55 + r, top + 0.55 + r],
      ]
      for (let k = 0; k < 4; k++) {
        const [cx, cz] = corners[k],
          [nx, nz] = corners[(k + 1) % 4]
        const angle = (k * Math.PI) / 2
        for (let i = 0; i < 20; i++) {
          const t = angle - ((1 - i / 20) * Math.PI) / 2
          points.push({ x: cx + r * Math.cos(t), z: cz + r * Math.sin(t), s: 0 })
        }
        const steps = Math.ceil(Math.hypot(nx - cx, nz - cz) * 2)
        for (let i = 0; i < steps; i++)
          points.push({
            x: cx + r * Math.cos(angle) + ((nx - cx) * i) / steps,
            z: cz + r * Math.sin(angle) + ((nz - cz) * i) / steps,
            s: 0,
          })
      }
      if (seed % 2) points.reverse()
      const n = points.length
      if (obstacles) {
        for (let pass = 0; pass < 9; pass++)
          for (let i = 0; i < n; i++) {
            const p = points[i],
              prev = points[(i + n - 1) % n],
              next = points[(i + 1) % n]
            p.x = (prev.x + 2 * p.x + next.x) / 4
            p.z = (prev.z + 2 * p.z + next.z) / 4
            obstacles.project(p, 0.43, minX, maxX, minZ, maxZ)
          }
        if (
          points.some((p, i) => {
            const q = points[(i + 1) % n]
            return dist(p, q) > 1.1 || obstacles.hit(p, q, 0.32)
          })
        ) {
          nextBlocked?.add(id)
          continue
        }
      }
      for (let i = 1; i < n; i++) points[i].s = points[i - 1].s + dist(points[i], points[i - 1])
      const last = points[n - 1]
      const length = last.s + dist(last, points[0])
      // Each rider samples the circuit five times per tick. Index the
      // polyline at whole metres, then search only the remaining fraction.
      const segmentAtMetre = new Uint32Array(Math.ceil(length))
      for (let metre = 0, segment = 0; metre < length; metre++) {
        while (segment + 1 < n && points[segment + 1].s <= metre) segment++
        segmentAtMetre[metre] = segment
      }
      yield { id, avenue, seed, points, length, segmentAtMetre }
    }
}

function sample(l: CycleLink, s: number, out: { x: number; z: number }) {
  const p = l.points
  s = MathUtils.euclideanModulo(s, l.length)
  let lo = l.segmentAtMetre[Math.floor(s)]
  while (lo + 1 < p.length && p[lo + 1].s <= s) lo++
  const hi = lo + 1
  const a = p[lo],
    b = p[hi % p.length]
  const t = (s - a.s) / ((hi === p.length ? l.length : b.s) - a.s)
  out.x = MathUtils.lerp(a.x, b.x, t)
  out.z = MathUtils.lerp(a.z, b.z, t)
}
const front = { x: 0, z: 0 },
  rear = { x: 0, z: 0 }
function direction(link: CycleLink, s: number) {
  sample(link, s + 0.56, front)
  sample(link, s - 0.56, rear)
  return Math.atan2(front.x - rear.x, front.z - rear.z)
}
const cruise = () => (2 * roads.minor_spacing) / roadTraffic.cycle_seconds
export function* cycles(link: CycleLink, time: number) {
  validateCrowd()
  // Spread the old one-street population over the four sides of a block.
  const count = Math.round(
    (link.length * scenery.street.cyclist_density) / (4 * scenery.street.cycle_spacing_m),
  )
  const offset = fraction(link.seed, 903)
  for (let i = 0; i < count; i++) {
    const variant = fraction(hash(link.seed, i), 83)
    const travel = (offset + (i + 0.26 * variant) / count) * link.length + time * cruise()
    const rider = {
      x: 0,
      z: 0,
      yaw: direction(link, travel),
      travel,
      variant,
      robot: false,
      speed: cruise(),
      lean: 0,
    }
    sample(link, travel, rider)
    yield rider
  }
}

export type Rider = ReturnType<typeof cycles> extends Generator<infer R> ? R : never
type Group = { link: CycleLink; riders: Rider[] }
const delta = (turn: number) => Math.atan2(Math.sin(turn), Math.cos(turn))
export class CycleTraffic {
  private nearby = new Nearby<Walker>()
  private anchor = new Vector3(Infinity, 0, Infinity)
  private blocked = new Set<string>()
  private density = -1
  private spacing = -1
  groups: Group[] = []
  riders: Rider[] = []
  stream(eye: Vector3, time: number, blocks?: Obstacles) {
    const s = scenery.street
    const reset = this.density !== s.cyclist_density || this.spacing !== s.cycle_spacing_m
    if (!reset && Math.hypot(eye.x - this.anchor.x, eye.z - this.anchor.z) < chunkSize / 2) return
    validateCrowd()
    this.density = s.cyclist_density
    this.spacing = s.cycle_spacing_m
    this.anchor.copy(eye)

    const old = new Map(this.groups.map((g) => [g.link.id, g]))
    const known = new Map(this.groups.map((g) => [g.link.id, g.link]))
    this.groups = []
    // Remember rejected routes only while their block remains in range.
    const rejected = new Set<string>()
    for (const link of cycleLinks(
      eye.x,
      eye.z,
      roadTraffic.radius,
      blocks,
      known,
      this.blocked,
      rejected,
    )) {
      this.groups.push((!reset && old.get(link.id)) || { link, riders: [...cycles(link, time)] })
    }
    this.blocked = rejected
    this.riders = this.groups.flatMap((g) => g.riders)
  }
  tick(dt: number, walkers: Walker[], player?: Vector3) {
    // Riders react to walkers after their step, so the pre-step pedestrian
    // buckets cannot be reused across a tile boundary.
    this.nearby.clear()
    for (const w of walkers) this.nearby.add(w.p.x, w.p.z, w)
    const reach = 8
    for (const { link, riders } of this.groups)
      for (let i = 0; i < riders.length; i++) {
        const r = riders[i]
        const bend = delta(direction(link, r.travel + 2.3) - r.yaw)
        let target = (cruise() * (0.84 + 0.27 * r.variant)) / (1 + Math.abs(bend))
        let room = Infinity
        if (riders.length > 1) {
          const leader = riders[(i + 1) % riders.length]
          room = MathUtils.euclideanModulo(leader.travel - r.travel, link.length) - 2.6
        }
        const dx = Math.sin(r.yaw),
          dz = Math.cos(r.yaw)
        const yieldTo = (p: Vector3, walker?: Walker) => {
          const x = p.x - r.x,
            z = p.z - r.z
          const ahead = x * dx + z * dz
          if (ahead <= 0 || ahead >= 7) return
          const lateral = x * dz - z * dx
          const prediction = walker
            ? walker.speed *
              Math.sin(walker.yaw - r.yaw) *
              Math.min(1, ahead / Math.max(1, r.speed))
            : 0
          if (Math.abs(lateral) < 0.88 || Math.abs(lateral + prediction) < 0.88)
            room = Math.min(room, ahead - 1.65)
        }
        if (player && Math.abs(player.y - sidewalkTop) < 2) yieldTo(player)
        if (
          Math.abs(r.x - this.anchor.x) < scenery.visibility.model_end + 2 * chunkSize &&
          Math.abs(r.z - this.anchor.z) < scenery.visibility.model_end + 2 * chunkSize
        )
          for (const w of this.nearby.around(r, reach))
            if (Math.abs(w.p.x - r.x) < reach && Math.abs(w.p.z - r.z) < reach) yieldTo(w.p, w)
        room = Math.max(0, room)
        target = Math.min(
          target,
          Math.sqrt(2 * roadTraffic.braking * room),
          room / roadTraffic.headway_seconds,
        )
        r.speed += MathUtils.clamp(
          target - r.speed,
          -roadTraffic.braking * dt,
          roadTraffic.acceleration * dt,
        )
        r.travel += Math.min(room, r.speed * dt)
        sample(link, r.travel, r)
        r.yaw = direction(link, r.travel)
        r.lean = MathUtils.damp(
          r.lean,
          -MathUtils.clamp((bend * r.speed * r.speed) / (9.81 * 2.3), -0.27, 0.27),
          5,
          dt,
        )
      }
  }
}

// Delivery robots retain their short local routes.
export function* robots(x: number, z: number, radius: number) {
  for (const link of localLinks(x, z, radius)) {
    const { axis, start, across } = link
    if (!link.span && fraction(hash(axis * 2, start * 2, +across, worldgen.seed), 72) < 0.5)
      yield link
  }
}
export function robotAt(
  link: ReturnType<typeof robots> extends Generator<infer R> ? R : never,
  time: number,
) {
  const { axis, start, end, across } = link
  const straight = end - start - 6,
    r = 0.64,
    half = straight + Math.PI * r
  const phase =
    time / (roadTraffic.cycle_seconds * Math.max(1, straight / roads.minor_spacing)) +
    (axis + start) / (2 * Math.PI)
  const s = MathUtils.euclideanModulo(phase * half * 2 + straight / 2, half * 2),
    u = s % half
  const a = Math.max(0, u - straight) / r,
    sign = s < half ? 1 : -1
  const along = (start + end) / 2 + sign * (Math.min(u, straight) - straight / 2 + r * Math.sin(a))
  const lateral = axis + sign * r * Math.cos(a)
  return {
    x: across ? along : lateral,
    z: across ? lateral : along,
    yaw: (across ? Math.PI / 2 + a : -a) + (sign < 0 ? Math.PI : 0),
  }
}
