// Cyclists and delivery robots on the pavement. Each dry block has one
// closed cycle circuit that riders follow at a seeded spacing, slowing for
// pedestrians and swinging out to pass anyone who stays in the way.

import { MathUtils, Vector3 } from 'three'

import { scenery, roadTraffic, worldgen, cityLife } from './config.ts'
import { sidewalkTop } from './crosswalks.ts'
import { Nearby, validateCrowd, type Walker } from './foot-traffic.ts'
import type { Obstacles } from './obstacles.ts'
import { roadsBetween, chunkSize } from './roads.ts'
import { hash, fraction } from './seed.ts'
import { localLinks, laneHalf } from './street-plan.ts'
import type { StreetStop } from './transit.ts'
import { touchesChannel } from './waterways.ts'

const roads = worldgen.roads

/** Radius of the circuit's corner arcs, in metres. */
const cornerRadius = 6.6

/** Inset of the corner arcs from the block edge, in metres. */
const cornerInset = 0.55

/** Samples along each quarter-circle corner. */
const arcSamples = 20

/** Smoothing passes that relax the circuit around street furniture. */
const relaxPasses = 9

/** Half the wheelbase used to sample a rider's heading, in metres. */
const halfWheelbase = 0.56

/** Lateral clearance a rider keeps from a pedestrian, in metres. */
const sideGap = 0.88

/** Distance a rider stops short of a pedestrian, in metres. */
const stopGap = 1.65

/** Gap kept behind the rider ahead on the same circuit, in metres. */
const followGap = 2.6

/** Range within which riders react to pedestrians, in metres. */
const reactionRange = 7

/** Square half-size of the pedestrian query around each rider, in metres. */
const walkerReach = 8

/** Lookahead for the bend ahead, in metres. Also converts bend angle to curvature for lean. */
const bendLookahead = 2.3

/** Largest lean angle, in radians. */
const maxLean = 0.27

/** A sample on a cycle circuit. `s` is arc length from the first sample, in metres. */
type TrackSample = { x: number; z: number; s: number }

/** A closed cycle circuit around one dry block. */
type CycleLink = {
  /** Block key from its north-west corner. */
  id: string
  /** True when the block borders an arterial. */
  avenue: boolean
  seed: number
  /** Circuit length, in metres. */
  length: number
  points: TrackSample[]
  /** Index of the segment containing each whole metre of arc length. */
  segmentAtMetre: Uint32Array
  minX: number
  maxX: number
  minZ: number
  maxZ: number
}

/**
 * A lateral bypass around a stopped obstacle. The rider shifts by `offset`
 * metres over `span` metres of travel starting at `start`. `dx`, `dz` is
 * the heading when the pass began.
 */
type Pass = { start: number; span: number; offset: number; dx: number; dz: number }

/** A cyclist. Positions are in world metres, `travel` is arc length along the circuit. */
export type Rider = {
  x: number
  z: number
  yaw: number
  travel: number
  /** Seeded value in [0, 1) for model and speed variation. */
  variant: number
  robot: boolean
  speed: number
  lean: number
  /** Seconds spent blocked by the same obstacle. */
  blocked: number
  pass: Pass | undefined
  /** Distance rolled by the wheels, in metres, for spoke animation. */
  wheelDistance: number
}

/** A circuit and the riders on it, ordered by travel. */
type CycleGroup = { link: CycleLink; riders: Rider[] }

/** A local link that may host a delivery robot. */
type RobotLink = ReturnType<typeof localLinks> extends Generator<infer L> ? L : never

const distance = (p: TrackSample, q: TrackSample) => Math.hypot(p.x - q.x, p.z - q.z)

/** Wrap an angle in radians into (-π, π]. */
const angleDelta = (turn: number) => Math.atan2(Math.sin(turn), Math.cos(turn))

/** Nominal cruising speed, in metres per second. */
const cruiseSpeed = () => (2 * roads.minor_spacing) / roadTraffic.cycle_seconds

/**
 * Yield one continuous circuit per dry block within `radius` metres of
 * (x, z). Riders stay on the kerb side of pedestrians, outside the
 * carriageway, including through the corner arcs. `known` supplies cached
 * circuits by ID. Circuits in `blocked` are skipped and re-added to
 * `nextBlocked`. A circuit that cannot clear `obstacles` is added to
 * `nextBlocked` instead of being yielded.
 */
export function* cycleLinks(
  x: number,
  z: number,
  radius: number,
  obstacles?: Obstacles,
  known?: Map<string, CycleLink>,
  blocked?: Set<string>,
  nextBlocked?: Set<string>,
  stops: StreetStop[] = [],
): Generator<CycleLink> {
  const reach = radius + roads.major_spacing
  const cols = roadsBetween(x - reach, x + reach),
    rows = roadsBetween(z - reach, z + reach)
  for (let i = 1; i < cols.length; i++)
    for (let j = 1; j < rows.length; j++) {
      const westRoad = cols[i - 1],
        eastRoad = cols[i],
        northRoad = rows[j - 1],
        southRoad = rows[j]
      const left = westRoad.position + westRoad.half,
        right = eastRoad.position - eastRoad.half,
        top = northRoad.position + northRoad.half,
        bottom = southRoad.position - southRoad.half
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
      const avenue =
        westRoad.half === roads.major_width / 2 || eastRoad.half === roads.major_width / 2
      const minX = westRoad.position + Math.min(westRoad.half, laneHalf) + 0.36,
        maxX = eastRoad.position - Math.min(eastRoad.half, laneHalf) - 0.36
      const minZ = top + 0.18,
        maxZ = bottom - 0.18
      const points = circuitPoints(left, right, top, bottom)
      sweepBehindStops(points, stops, minX, maxX, minZ, maxZ)
      if (seed % 2) points.reverse()
      if (obstacles && !relaxAround(points, obstacles, minX, maxX, minZ, maxZ)) {
        nextBlocked?.add(id)
        continue
      }
      const n = points.length
      for (let k = 1; k < n; k++) points[k].s = points[k - 1].s + distance(points[k], points[k - 1])
      const last = points[n - 1]
      const length = last.s + distance(last, points[0])
      const segmentAtMetre = indexByMetre(points, length)
      yield { id, avenue, seed, points, length, segmentAtMetre, minX, maxX, minZ, maxZ }
    }
}

/**
 * Sample the rounded rectangle inside a block by arc length, clockwise from
 * the north-east corner. Arc lengths are filled in later.
 */
function circuitPoints(left: number, right: number, top: number, bottom: number) {
  const points: TrackSample[] = []
  const r = cornerRadius
  const corners = [
    [right - cornerInset - r, top + cornerInset + r],
    [right - cornerInset - r, bottom - cornerInset - r],
    [left + cornerInset + r, bottom - cornerInset - r],
    [left + cornerInset + r, top + cornerInset + r],
  ]
  for (let k = 0; k < 4; k++) {
    const [cx, cz] = corners[k],
      [nx, nz] = corners[(k + 1) % 4]
    const angle = (k * Math.PI) / 2
    for (let i = 0; i < arcSamples; i++) {
      const t = angle - ((1 - i / arcSamples) * Math.PI) / 2
      points.push({ x: cx + r * Math.cos(t), z: cz + r * Math.sin(t), s: 0 })
    }
    // Straight run to the next corner at two samples per metre.
    const steps = Math.ceil(Math.hypot(nx - cx, nz - cz) * 2)
    for (let i = 0; i < steps; i++)
      points.push({
        x: cx + r * Math.cos(angle) + ((nx - cx) * i) / steps,
        z: cz + r * Math.sin(angle) + ((nz - cz) * i) / steps,
        s: 0,
      })
  }
  return points
}

/**
 * Sweep behind a platform rather than through its queue. Start the bend
 * before the shelter and keep both ends tangent to the path.
 */
function sweepBehindStops(
  points: TrackSample[],
  stops: StreetStop[],
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
) {
  for (const {
    kerb,
    lane: { X, Z },
    line,
  } of stops) {
    if (kerb.x < minX || kerb.x > maxX || kerb.z < minZ || kerb.z > maxZ) continue
    const back = line === 'taxi' ? cityLife.cycle_pass_m : roadTraffic.shelter_target.width_m
    const end = roadTraffic.platform_radius
    for (const p of points) {
      const x = p.x - kerb.x,
        z = p.z - kerb.z
      const along = Math.abs(x * X + z * Z),
        inside = z * X - x * Z
      if (inside >= back || along >= end + cornerRadius) continue
      const step = (back - inside) * (1 - MathUtils.smoothstep(along, end, end + cornerRadius))
      p.x -= Z * step
      p.z += X * step
    }
  }
}

/**
 * Relax the closed polyline around lamps, piers and street furniture.
 * Returns false when a gap remains too wide or a segment still hits something.
 */
function relaxAround(
  points: TrackSample[],
  obstacles: Obstacles,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
) {
  const n = points.length
  for (let pass = 0; pass < relaxPasses; pass++)
    for (let i = 0; i < n; i++) {
      const p = points[i],
        prev = points[(i + n - 1) % n],
        next = points[(i + 1) % n]
      p.x = (prev.x + 2 * p.x + next.x) / 4
      p.z = (prev.z + 2 * p.z + next.z) / 4
      obstacles.project(p, 0.43, minX, maxX, minZ, maxZ)
    }
  return !points.some((p, i) => {
    const q = points[(i + 1) % n]
    return distance(p, q) > 1.1 || obstacles.hit(p, q, 0.32)
  })
}

/**
 * Each rider samples the circuit five times per tick. Index the polyline at
 * whole metres so a lookup only searches the remaining fraction.
 */
function indexByMetre(points: TrackSample[], length: number) {
  const n = points.length
  const segmentAtMetre = new Uint32Array(Math.ceil(length))
  for (let metre = 0, segment = 0; metre < length; metre++) {
    while (segment + 1 < n && points[segment + 1].s <= metre) segment++
    segmentAtMetre[metre] = segment
  }
  return segmentAtMetre
}

/** Write the position at arc length `s` (wrapped onto the loop) into `out`. */
function pointAt(link: CycleLink, s: number, out: { x: number; z: number }) {
  const p = link.points
  s = MathUtils.euclideanModulo(s, link.length)
  let lo = link.segmentAtMetre[Math.floor(s)]
  while (lo + 1 < p.length && p[lo + 1].s <= s) lo++
  const hi = lo + 1
  const a = p[lo],
    b = p[hi % p.length]
  const t = (s - a.s) / ((hi === p.length ? link.length : b.s) - a.s)
  out.x = MathUtils.lerp(a.x, b.x, t)
  out.z = MathUtils.lerp(a.z, b.z, t)
}

// Scratch points shared by the heading and passing samplers.
const front = { x: 0, z: 0 },
  rear = { x: 0, z: 0 }

/** Heading yaw in radians at arc length `s`, from the wheel contact points. */
function headingAt(link: CycleLink, s: number) {
  pointAt(link, s + halfWheelbase, front)
  pointAt(link, s - halfWheelbase, rear)
  return Math.atan2(front.x - rear.x, front.z - rear.z)
}

/** Seed the riders on a circuit at city time `time`, in seconds. */
export function* seedRiders(link: CycleLink, time: number): Generator<Rider> {
  validateCrowd()
  // Spread the old one-street population over the four sides of a block.
  const count = Math.round(
    (link.length * scenery.street.cyclist_density) / (4 * scenery.street.cycle_spacing_m),
  )
  const offset = fraction(link.seed, 903)
  for (let i = 0; i < count; i++) {
    const variant = fraction(hash(link.seed, i), 83)
    const travel = (offset + (i + 0.26 * variant) / count) * link.length + time * cruiseSpeed()
    const rider: Rider = {
      x: 0,
      z: 0,
      yaw: headingAt(link, travel),
      travel,
      variant,
      robot: false,
      speed: cruiseSpeed(),
      lean: 0,
      blocked: 0,
      pass: undefined,
      wheelDistance: travel,
    }
    pointAt(link, travel, rider)
    yield rider
  }
}

/** Position at arc length `s` along a pass, offset sideways by a raised cosine. */
function passingPoint(link: CycleLink, s: number, pass: Pass, out: { x: number; z: number }) {
  pointAt(link, s, out)
  const t = MathUtils.clamp((s - pass.start) / pass.span, 0, 1)
  // Raised cosine has zero lateral speed at both joins.
  const shift = pass.offset * Math.sin(Math.PI * t) ** 2
  out.x += pass.dz * shift
  out.z -= pass.dx * shift
}

/**
 * Find a bypass around the stopped obstacle at `p` whose whole swept path
 * stays inside the block and clear of fixtures, the player and walkers.
 */
function tryPass(
  link: CycleLink,
  rider: Rider,
  p: Vector3,
  walkers: Walker[],
  player?: Vector3,
  blocks?: Obstacles,
) {
  const dx = Math.sin(rider.yaw),
    dz = Math.cos(rider.yaw)
  const ahead = (p.x - rider.x) * dx + (p.z - rider.z) * dz
  const side = (p.x - rider.x) * dz - (p.z - rider.z) * dx
  if (ahead < 1 || ahead > 4) return
  const first = side > 0 ? -1 : 1
  // A shopper at the edge of the track often needs only a small
  // correction. Try that before using the full width of the pavement.
  for (const offset of [
    first * Math.max(0.1, sideGap + 0.1 - Math.abs(side)),
    first * (cityLife.cycle_pass_m - Math.abs(side)),
    first * cityLife.cycle_pass_m,
    -first * cityLife.cycle_pass_m,
  ]) {
    const pass = { start: rider.travel, span: 2 * ahead, offset, dx, dz }
    const q = { x: 0, z: 0 }
    let safe = true
    for (let i = 1; i <= 32; i++) {
      passingPoint(link, rider.travel + (pass.span * i) / 32, pass, q)
      if (
        q.x < link.minX ||
        q.x > link.maxX ||
        q.z < link.minZ ||
        q.z > link.maxZ ||
        (blocks && !blocks.clear(q.x, q.z, 0.34)) ||
        (player &&
          Math.abs(player.y - sidewalkTop) < 2 &&
          Math.hypot(player.x - q.x, player.z - q.z) < sideGap) ||
        walkers.some(
          (w) =>
            !w.indoors &&
            Math.abs(w.p.x - q.x) < sideGap &&
            Math.hypot(w.p.x - q.x, w.p.z - q.z) < sideGap,
        )
      ) {
        safe = false
        break
      }
    }
    if (safe) return pass
  }
}

/**
 * Free distance ahead of the rider being steered, in metres, and the
 * stopped body that limits it. Riders are steered one at a time.
 */
const yielding = { room: Infinity, obstacle: undefined as Vector3 | undefined }

/** Streams cycle circuits around the eye and steers their riders. */
export class CycleTraffic {
  groups: CycleGroup[] = []
  riders: Rider[] = []

  private nearby = new Nearby<Walker>()
  /** Eye position at the last stream. Infinite until the first one. */
  private anchor = new Vector3(Infinity, 0, Infinity)
  /** Circuits rejected for obstacles while their block stays in range. */
  private blocked = new Set<string>()
  /** Settings used for the current population, to detect live changes. */
  private density = -1
  private spacing = -1
  private obstacles?: Obstacles

  /**
   * Rebuild the circuits when the eye has moved half a chunk, keeping riders
   * on circuits that stay in range. Changed density or spacing reseeds all.
   */
  stream(eye: Vector3, time: number, blocks?: Obstacles, stops: StreetStop[] = []) {
    this.obstacles = blocks
    const settings = scenery.street
    const reset =
      this.density !== settings.cyclist_density || this.spacing !== settings.cycle_spacing_m
    if (!reset && Math.hypot(eye.x - this.anchor.x, eye.z - this.anchor.z) < chunkSize / 2) return
    validateCrowd()
    this.density = settings.cyclist_density
    this.spacing = settings.cycle_spacing_m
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
      stops,
    )) {
      this.groups.push(
        (!reset && old.get(link.id)) || { link, riders: [...seedRiders(link, time)] },
      )
    }
    this.blocked = rejected
    this.riders = this.groups.flatMap((g) => g.riders)
  }

  /** Advance every rider by `dt` seconds around the walkers and the player. */
  tick(dt: number, walkers: Walker[], player?: Vector3) {
    // Riders react to walkers after their step, so the pre-step pedestrian
    // buckets cannot be reused across a tile boundary.
    this.nearby.clear()
    for (const w of walkers) if (!w.indoors) this.nearby.add(w.p.x, w.p.z, w)
    for (const { link, riders } of this.groups)
      for (let i = 0; i < riders.length; i++) this.steer(dt, link, riders, i, walkers, player)
  }

  /** Advance rider `i` on `link`, following the rider ahead and yielding to people. */
  private steer(
    dt: number,
    link: CycleLink,
    riders: Rider[],
    i: number,
    walkers: Walker[],
    player?: Vector3,
  ) {
    const rider = riders[i]
    let bend = angleDelta(headingAt(link, rider.travel + bendLookahead) - rider.yaw)
    if (rider.pass) {
      passingPoint(link, rider.travel + 1.12, rider.pass, front)
      bend = angleDelta(Math.atan2(front.x - rider.x, front.z - rider.z) - rider.yaw)
    }
    let target = (cruiseSpeed() * (0.84 + 0.27 * rider.variant)) / (1 + Math.abs(bend))

    // Free distance to the rider ahead, then to anyone in the way.
    yielding.room = Infinity
    yielding.obstacle = undefined
    if (riders.length > 1) {
      const leader = riders[(i + 1) % riders.length]
      yielding.room =
        MathUtils.euclideanModulo(leader.travel - rider.travel, link.length) - followGap
    }
    const dx = Math.sin(rider.yaw),
      dz = Math.cos(rider.yaw)
    if (player && Math.abs(player.y - sidewalkTop) < 2) yieldTo(link, rider, dx, dz, player)
    const range = scenery.visibility.model_end + 2 * chunkSize
    if (Math.abs(rider.x - this.anchor.x) < range && Math.abs(rider.z - this.anchor.z) < range)
      for (const w of this.nearby.around(rider, walkerReach))
        if (Math.abs(w.p.x - rider.x) < walkerReach && Math.abs(w.p.z - rider.z) < walkerReach)
          yieldTo(link, rider, dx, dz, w.p, w)
    let room = yielding.room
    const obstacle = yielding.obstacle

    // Wait for moving pedestrians. Only commit to a bypass once
    // the complete swept path fits between the kerb and the buildings.
    if (obstacle && !rider.pass && room < sideGap) {
      rider.blocked += dt
      if (rider.blocked >= cityLife.obstruction_seconds * (obstacle === player ? 2 : 1)) {
        rider.pass = tryPass(link, rider, obstacle, walkers, player, this.obstacles)
        rider.blocked = 0
      }
    } else rider.blocked = 0
    if (rider.pass) target = Math.min(target, scenery.street.walking_speed)
    room = Math.max(0, room)
    target = Math.min(
      target,
      Math.sqrt(2 * roadTraffic.braking * room),
      room / roadTraffic.headway_seconds,
    )
    rider.speed += MathUtils.clamp(
      target - rider.speed,
      -roadTraffic.braking * dt,
      roadTraffic.acceleration * dt,
    )

    // Limit speed along the steered path, including lateral travel.
    const slope = rider.pass
      ? ((rider.pass.offset * Math.PI) / rider.pass.span) *
        Math.sin((2 * Math.PI * (rider.travel - rider.pass.start)) / rider.pass.span)
      : 0
    rider.travel += Math.min(room, (rider.speed * dt) / Math.sqrt(1 + slope * slope))
    const x = rider.x,
      z = rider.z
    if (rider.pass) {
      const pass = rider.pass
      passingPoint(link, rider.travel, pass, rider)
      passingPoint(link, rider.travel + halfWheelbase, pass, front)
      passingPoint(link, rider.travel - halfWheelbase, pass, rear)
      const heading = Math.atan2(front.x - rear.x, front.z - rear.z)
      rider.yaw += angleDelta(heading - rider.yaw) * Math.min(1, dt * 8)
      if (rider.travel >= pass.start + pass.span) rider.pass = undefined
    } else {
      pointAt(link, rider.travel, rider)
      rider.yaw = headingAt(link, rider.travel)
    }
    rider.wheelDistance += Math.hypot(rider.x - x, rider.z - z)
    // Lean into the bend: curvature (bend / lookahead) times v² over g.
    rider.lean = MathUtils.damp(
      rider.lean,
      -MathUtils.clamp(
        (bend * rider.speed * rider.speed) / (9.81 * bendLookahead),
        -maxLean,
        maxLean,
      ),
      5,
      dt,
    )
  }
}

/**
 * Shorten `yielding.room` for a body at `p` in the rider's path. A moving
 * walker's sideways drift is predicted to the moment the rider reaches it.
 * Only stopped bodies become an `obstacle` worth passing.
 */
function yieldTo(
  link: CycleLink,
  rider: Rider,
  dx: number,
  dz: number,
  p: Vector3,
  walker?: Walker,
) {
  const x = p.x - rider.x,
    z = p.z - rider.z
  const ahead = x * dx + z * dz
  if (ahead <= 0 || ahead >= reactionRange) return
  const lateral = x * dz - z * dx
  const prediction = walker
    ? walker.speed *
      Math.sin(walker.yaw - rider.yaw) *
      Math.min(1, ahead / Math.max(1, rider.speed))
    : 0
  if (
    Math.min(lateral, lateral + prediction) > sideGap ||
    Math.max(lateral, lateral + prediction) < -sideGap
  )
    return
  if (rider.pass) {
    // A waiting pedestrian can step away during the manoeuvre.
    // Check the remaining arc instead of braking for its tangent.
    let conflict = false
    for (let j = 1; j <= 8; j++) {
      passingPoint(link, rider.travel + (j * stopGap) / 8, rider.pass, front)
      if (Math.hypot(front.x - p.x, front.z - p.z) < sideGap) {
        conflict = true
        break
      }
    }
    if (!conflict) return
  }
  if (ahead - stopGap < yielding.room) {
    yielding.room = ahead - stopGap
    yielding.obstacle = !walker || walker.speed < roadTraffic.stopped_mps ? p : undefined
  }
}

/** Yield the local links that host a delivery robot. Robots keep their short local routes. */
export function* robots(x: number, z: number, radius: number) {
  for (const link of localLinks(x, z, radius)) {
    const { axis, start, across } = link
    if (!link.span && fraction(hash(axis * 2, start * 2, +across, worldgen.seed), 72) < 0.5)
      yield link
  }
}

/**
 * Pose of the robot on `link` at `time` seconds. It shuttles along one
 * side of the link and U-turns at each end on a 0.64 m radius.
 */
export function robotAt(link: RobotLink, time: number) {
  const { axis, start, end, across } = link
  const straight = end - start - 6,
    turnRadius = 0.64,
    half = straight + Math.PI * turnRadius
  const phase =
    time / (roadTraffic.cycle_seconds * Math.max(1, straight / roads.minor_spacing)) +
    (axis + start) / (2 * Math.PI)
  const s = MathUtils.euclideanModulo(phase * half * 2 + straight / 2, half * 2),
    u = s % half
  const a = Math.max(0, u - straight) / turnRadius,
    sign = s < half ? 1 : -1
  const along =
    (start + end) / 2 + sign * (Math.min(u, straight) - straight / 2 + turnRadius * Math.sin(a))
  const lateral = axis + sign * turnRadius * Math.cos(a)
  return {
    x: across ? along : lateral,
    z: across ? lateral : along,
    yaw: (across ? Math.PI / 2 + a : -a) + (sign < 0 ? Math.PI : 0),
  }
}
