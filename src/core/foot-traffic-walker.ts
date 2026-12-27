// A single pedestrian on the pavement graph: route choice, kerb checks,
// steering around other bodies, door visits and getting in or out of a car.
// Walkers tick one at a time, so per-step scratch state lives at module scope.

import { gradeAlong } from './street-elevation.ts'
import { MathUtils, Vector3 } from 'three'

import { activity, dayPhase, trainPulse } from './city-life.ts'
import { cityCombat, scenery, worldgen, roadTraffic, physics, cityLife } from './config.ts'
import { marketFloor } from './market-terrace.ts'
import { lakeFloor } from './lakes.ts'
import { kerbSetback, sidewalkTop } from './crosswalks.ts'
import type { Rider } from './cycles.ts'
import {
  distance,
  type KerbCrossing,
  type Visit,
  type WalkEdge,
  type Waypoint,
} from './foot-traffic-graph.ts'
import { signalAspect } from './lanes.ts'
import type { Motor } from './motor.ts'
import type { Obstacles } from './obstacles.ts'
import { fraction, hash } from './seed.ts'
import { shopPower } from './shop-hours.ts'
import { regular } from './wardrobe.ts'

const { roads } = worldgen
const { street } = scenery

/** Nodes expanded per route search. Bounds the cost of re-planning. */
const routeSearchBudget = 48

/** Distance before a corner at which walkers start to look into the turn, in metres. */
const turnLookahead = 1.65

/** Largest fillet radius at a pavement corner, in metres. */
const filletRadius = 0.85

/** Squared distance beyond which other bodies are ignored, in square metres. */
const avoidRangeSq = 10

/** Box half-size for the neighbour pre-filter, in metres. Roughly the square root of `avoidRangeSq`. */
const avoidBox = 3.2

/** Collision radius used when stepping past fixtures, in metres. */
const stepClearance = 0.33

/** Extra speed allowed on top of the target pace while sliding round a body, in m/s. */
const sideStepSpeed = 1.35

/** Body radii used for avoidance, in metres. */
const walkerRadius = 0.64,
  playerRadius = 0.78,
  riderRadius = 0.94

/** What a pedestrian is doing in the city. Regulars come from their wardrobe. */
type Role =
  'commuter' | 'shopper' | 'resident' | 'shift worker' | 'busker' | 'photographer' | 'backpacker'

/** The part of a walker that persists between visits to the streamed area. */
export type Routine = { trips: number; home?: string; workplace?: string }

/** Choose a role from the walker's seeded wardrobe variant. */
function roleFor(id: number, variant: number): Role {
  const gear = regular(variant)
  if (gear && gear !== 'headphones') return gear
  return (['commuter', 'shopper', 'resident', 'shift worker'] as const)[hash(id, 837) % 4]
}

/** Wrap an angle in radians into (-π, π]. */
const angleDelta = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle))

/**
 * How much a walker wants to visit a waypoint, given its role, the time of
 * day (`time` in seconds) and rain in [0, 1]. Zero rules the spot out.
 */
function preferenceWeight(p: Waypoint, w: Walker, time: number, rain: number) {
  const phase = dayPhase(time)
  const shopping = w.role === 'shopper' || w.role === 'busker'
  const transit = w.role === 'commuter' || w.role === 'backpacker'
  if (p.visit === 'platform') {
    if (w.lastRide + roadTraffic.shuttle_interval_seconds > time) return 0
    if (p.platform?.line === 'taxi') return 0.4 + rain * 3
    return transit ? 8 : 1 + rain
  }
  if (p.visit === 'shelter') return 1 + rain * 5
  if (p.visit === 'kiosk' || p.visit === 'stall') return shopping ? 3 : 1
  const working =
    w.role === 'shift worker'
      ? phase > cityLife.shift_start && phase < cityLife.shift_end
      : phase < cityLife.office_close || phase > cityLife.shift_end
  if (p.venue === 'home') {
    if (w.role !== 'resident' && (working || w.trips % 2)) return 1
    return w.home === p.id ? 24 : 5
  }
  if (p.venue === 'work') {
    if (!working || (!transit && w.role !== 'shift worker')) return 1
    return w.workplace === p.id ? 24 : 5
  }
  if (p.venue === 'shop') {
    const light = shopPower(p.closure!, phase)
    return light < 0.1 ? 0 : (shopping ? 5 : 2) * light
  }
  return w.role === 'photographer' && (p.area === 'quay' || p.area === 'rail') ? 5 : 1
}

/**
 * Select a reachable stop from a bounded shortest-path search and book it.
 * Kerb waits are penalised and visiting a different street is favoured over
 * retracing steps. Returns the route in reverse order, destination first,
 * excluding `start`; empty when nothing suitable is in reach.
 */
function planRoute(
  start: Waypoint,
  seed: number,
  previous: Waypoint | undefined,
  w: Walker,
  time: number,
  rain: number,
  blocked?: Waypoint,
) {
  const preference: Visit = fraction(seed, 543) < 0.5 ? 'shelter' : 'kiosk'
  const fringe = new Set([start]),
    cost = new Map([[start, 0]]),
    parent = new Map<Waypoint, Waypoint>()
  let best: Waypoint | undefined,
    bestRank = -1
  for (let visited = 0; fringe.size && visited < routeSearchBudget; visited++) {
    let p = fringe.values().next().value!
    for (const q of fringe) if (cost.get(q)! < cost.get(p)!) p = q
    fringe.delete(p)
    if (p !== start && p.visit && !p.exitOnly && !p.booked) {
      const area = p.area ?? 'court'
      const rush = area === 'rail' ? trainPulse(p.x, p.z, time) : 0
      const purpose = preferenceWeight(p, w, time, rain)
      const rank =
        purpose *
        activity(area, time) *
        (1 + rush) *
        fraction(hash(seed, p.x * 100, p.z * 100), 69) *
        (p.face === start.face ? 0.65 : 1) *
        (p.visit === preference ? 3 : p.visit === 'frontage' ? 1 : 2) *
        MathUtils.smoothstep(cost.get(p)!, 0, street.pavement_spacing_m)
      if (rank > 0 && rank > bestRank) {
        bestRank = rank
        best = p
      }
    }
    for (const e of p.edges) {
      if (p === start && e.to === blocked) continue
      // Kerb waits count as walking distance. Turning straight back costs a block.
      const routeCost =
        cost.get(p)! +
        e.length * (e.covered ? 1 - 0.32 * Math.min(1, rain) : 1) +
        (e.cross ? street.curb_wait_seconds * street.walking_speed : 0) +
        (p === start && e.to === previous ? roads.minor_spacing : 0)
      if (routeCost < (cost.get(e.to) ?? Infinity)) {
        cost.set(e.to, routeCost)
        parent.set(e.to, p)
        fringe.add(e.to)
      }
    }
  }
  if (best) best.booked = true
  const path: Waypoint[] = []
  for (let p = best; p && p !== start; p = parent.get(p)) path.push(p)
  return path
}

/**
 * Whether a pedestrian at `from` may step onto `cross` now. Requires a green
 * signal and a gap in traffic, including the time to clear each lane at
 * `pace` metres per second. `time` is in seconds.
 */
export function safeToCross(
  cross: KerbCrossing,
  time: number,
  traffic: readonly Motor[],
  from?: Waypoint,
  pace = street.walking_speed,
) {
  const { walk, signal } = cross
  if (signal.signal && signalAspect(signal, walk.alongX ? 0 : 1, time) !== 'green') return false
  for (const v of traffic) {
    const dx = walk.x - v.p.x,
      dz = walk.z - v.p.z
    const along = walk.alongX ? dz : dx,
      across = walk.alongX ? dx : dz
    if (Math.abs(across) > walk.half + v.width / 2) continue
    const gap = Math.abs(along) - v.length / 2
    if (gap < physics.body.radius) return false
    const approach = v.speed * (walk.alongX ? Math.cos(v.yaw) : Math.sin(v.yaw)) * Math.sign(along)
    // Let moving traffic through if it would reach our lane before we
    // clear it. A stopped driver can still yield to a waiting pedestrian.
    if (from && approach > 0) {
      const lane = walk.alongX ? v.p.x - from.x : v.p.z - from.z
      const clear = Math.abs(lane) + v.width / 2 + physics.body.radius
      if (gap < approach * (clear / pace + roadTraffic.headway_seconds)) return false
    }
    const stopping =
      approach * roadTraffic.headway_seconds + (approach * approach) / (2 * roadTraffic.braking)
    if (approach > 0 && gap < stopping) return false
  }
  return true
}

/**
 * Steering accumulated over one step while avoiding nearby bodies. `nearest`
 * is the smallest squared gap minus squared radius, with the matching body
 * centre and radius in `x`, `z` and `clearance`.
 */
/**
 * Sidestep direction for passing something ahead: +1 is the walker's left, -1 its right.
 * `side` is the obstacle's offset across the direction of travel in metres, positive on the
 * left. A walker already committed to a side (`lateral` beyond 0.35 m) keeps it; otherwise it
 * steps away from an off-centre obstacle and passes head-on meetings on the right, matching
 * the right-hand road lanes so two walkers meeting head-on pick opposite sides.
 */
export function passingSide(side: number, lateral: number) {
  if (Math.abs(lateral) > 0.35) return Math.sign(lateral)
  return side < -0.1 ? 1 : -1
}

const avoidance = { pace: 0, shift: 0, nearest: Infinity, x: 0, z: 0, clearance: 0 }

/** Proposed position for this step, in world metres. */
const stepTarget = { x: 0, z: 0 }

/** Probe point for strafe and corner-join line tests. */
const probe = { x: 0, z: 0 }

/**
 * A pedestrian. Positions are in world metres, angles in radians and times
 * in seconds. `from` is the last waypoint reached and `path` the remaining
 * route in reverse order, so `path.at(-1)` is the next waypoint.
 */
export class Walker {
  id: number
  p: Vector3
  yaw = 0
  /** Previous visible foot position in metres for swept rifle contacts. */
  readonly beforeStep = new Vector3()
  /** Seconds of running after a nearby shot or impact. */
  alarm = 0

  /** Head turn relative to the body, in radians. */
  look = 0
  /** Foot swing along the direction of travel, in metres. */
  reach = 0
  /** Foot lift phase in [-1, 1]. */
  lift = 0
  /** Distance travelled along the current edge, in metres. */
  progress = 0
  /** Remaining dwell time at the current waypoint, in seconds. */
  rest = 0
  speed = 0
  trips = 0
  /** Seeded value in [0, 1) that selects clothing and gait details. */
  variant: number
  role: Role
  home?: string
  workplace?: string
  lastRide = -Infinity
  /** City time of arrival at the current stop, in seconds. */
  arrived = 0
  /** ID of a walking or talking partner. */
  companion?: number
  // During a visit only the approach and departure occupy pavement space.
  threshold?: Vector3
  /** Trip count at the last conversation, so each trip has at most one. */
  lastChat = -1
  visitTime = 0
  visitDuration = 0
  indoors = false
  /** Carrying shopping bags after leaving a shop. */
  shopping = false
  /** Remaining conversation time, in seconds. */
  conversation = 0
  /** Arm gesture weight for talking and hailing. */
  gesture = 0
  /** A van driver carrying a parcel. */
  delivery = false
  /** The parked car this walker is driving, when on an errand. */
  car?: Motor
  /** Time spent in the car door transition, in seconds. */
  boardingTime = 0
  /** Walking back to the car. */
  returning = false
  path: Waypoint[] = []
  previous?: Waypoint
  from: Waypoint

  /** Gait phase in radians, advanced by distance walked. */
  private phase: number
  /** Sideways offset from the edge centreline, in metres. Positive is left of travel. */
  private lateral = 0
  /** Time without progress towards the next waypoint, in seconds. */
  private stalled = 0
  /** Closest distance to the next waypoint so far, in metres. */
  private closest = Infinity
  /** Stride length, in metres. */
  private stride: number
  /** Personal pace offset in [-1, 1]. */
  private tempo: number

  constructor(
    id: number,
    from: Waypoint,
    time = 0,
    rain = 0,
    routine?: Routine,
    lastRide = -Infinity,
    car?: Motor,
  ) {
    this.id = id
    this.from = from
    this.p = new Vector3(
      from.x,
      from.lake
        ? lakeFloor(from.lake, from.x, from.z)
        : from.market
          ? marketFloor(from.market, from.x, from.z)
          : sidewalkTop,
      from.z,
    )
    this.beforeStep.copy(this.p)
    this.variant = fraction(hash(id, 741), 41)
    this.role = roleFor(id, this.variant)
    this.trips = routine?.trips ?? 0
    this.home = routine?.home
    this.workplace = routine?.workplace
    this.lastRide = lastRide
    this.phase = fraction(hash(id, 921), 5) * 2 * Math.PI
    this.tempo = fraction(hash(id, 817), 73) * 2 - 1
    this.stride = 1.19 + 0.14 * this.tempo + 0.24 * fraction(hash(id, 639), 17)
    if (car) {
      this.car = car
      this.boardingTime = cityLife.exchange_seconds
      this.delivery = car.kind === 'van'
      this.path = [from.edges[0].to]
      this.yaw = this.heading
      return
    }
    const crossing = from.edges.find((e) => e.cross)
    if (crossing) {
      this.path = [crossing.to]
      this.rest = street.curb_wait_seconds * fraction(id, 211)
    } else this.plan(time, rain)
    this.yaw = this.heading
  }

  /** Short description of the walker's goal, for the scenery inspector. */
  get intention() {
    if (this.returning) return 'return to vehicle'
    if (this.delivery) return 'delivery'
    const p = this.path[0] ?? this.from
    return p.platform?.line ?? (p.visit === 'frontage' ? p.venue : p.visit) ?? 'crossing'
  }

  /** Short description of the current activity, for the HUD, audio and inspector. */
  get status() {
    if (this.car && this.returning && !this.next) return 'getting in'
    if (this.car && this.boardingTime) return 'getting out'
    if (this.indoors) {
      if (this.delivery) return 'delivering'
      if (this.from.venue === 'shop') return 'shopping'
      if (this.from.venue === 'home') return 'at home'
      return 'inside'
    }
    if (this.visitDuration) return this.visitTime < this.visitDuration / 2 ? 'entering' : 'leaving'
    if (this.alarm) return 'fleeing'
    if (this.conversation) return 'chatting'
    if (this.returning) return 'returning to vehicle'
    if (this.delivery) return 'carrying parcel'
    if (this.next)
      return this.speed ? 'walking' : this.edge?.cross ? 'checking traffic' : 'yielding'
    if (this.from.platform) return 'queuing'
    if (this.from.visit === 'shelter') return 'sheltering'
    if (this.role === 'busker' && this.from.visit === 'frontage' && this.from.venue !== 'home')
      return 'performing'
    if (this.from.venue === 'home') return 'at home'
    if (this.from.venue === 'shop') return 'browsing'
    return 'visiting'
  }

  /** The next waypoint on the route. */
  get next() {
    return this.path.at(-1)
  }

  /** Yaw towards the next waypoint, or the stop's facing when standing. */
  get heading() {
    return this.next
      ? Math.atan2(this.next.x - this.from.x, this.next.z - this.from.z)
      : (this.from.face ?? this.yaw)
  }

  /** The graph edge currently being walked. */
  get edge() {
    return this.from.edges.find((e) => e.to === this.next)
  }

  /** The kind of stop at the end of the route. */
  get destination() {
    return this.path.length ? this.path[0].visit : this.from.visit
  }

  /** Run from a nearby shot, turning on the pavement only when a safe alternate route exists. */
  flee(point: Vector3, time: number, rain: number) {
    const edge = this.edge
    if (
      !this.alarm &&
      edge &&
      !this.visitDuration &&
      !this.car &&
      (edge.to.x - this.from.x) * (point.x - this.p.x) +
        (edge.to.z - this.from.z) * (point.z - this.p.z) >
        0
    )
      this.redirect(edge, time, rain)
    this.alarm = cityCombat.crowd_alarm_s
    this.rest = this.conversation = 0
    this.companion = undefined
  }

  /** Pick a new route from the current waypoint. `time` is city time in seconds. */
  plan(time = 0, rain = 0) {
    this.closest = Infinity
    this.stalled = 0
    this.lateral = 0
    if (this.car) return
    if (this.from.visit) this.from.booked = false
    this.path = planRoute(this.from, hash(this.id, this.trips++), this.previous, this, time, rain)
    if (!this.path.length) {
      this.rest = roadTraffic.headway_seconds
      if (this.from.visit) this.from.booked = true
    }
  }

  /**
   * Advance one fixed step. `time` drives signals and idle motion, `cityTime`
   * drives demand and schedules. `others` and `riders` should already be
   * limited to nearby bodies. `alerts` are vehicles that may sound or flash.
   */
  tick(
    dt: number,
    time: number,
    traffic: readonly Motor[],
    others: Walker[],
    player?: Vector3,
    blocks?: Obstacles,
    riders: readonly Rider[] = [],
    rain = 0,
    cityTime = time,
    alerts: readonly Motor[] = traffic,
  ) {
    this.beforeStep.copy(this.threshold ?? this.p)
    if (this.alarm > 0) {
      this.alarm = Math.max(0, this.alarm - dt)
      this.conversation = 0
      this.rest = 0
      this.companion = undefined
      this.gesture = 1
    }
    if (this.car && (this.boardingTime > 0 || (this.returning && !this.next))) {
      this.stepThroughCarDoor(dt, this.car)
      return
    }
    const edge = this.edge
    this.gesture = MathUtils.damp(this.gesture, 0, 7, dt)
    if (this.visitDuration) {
      this.tickVisit(dt, others, player)
      return
    }

    // Let the rail frontage empty in waves as each train passes.
    if (
      !edge &&
      this.from.area === 'rail' &&
      this.from.venue === 'work' &&
      this.role === 'commuter' &&
      trainPulse(this.p.x, this.p.z, cityTime) > 0.9 &&
      cityTime - this.arrived > roadTraffic.headway_seconds
    )
      this.rest = 0

    const waiting = this.rest > 0 || !edge
    let pace = street.walking_speed * (1 + street.pace_variation * this.tempo)
    const peer = this.findCompanion(others)
    if (edge?.cross && this.progress) this.stalled = 0
    if (this.conversation > 0 && this.converse(dt, peer)) return
    if (this.alarm > 0) pace *= cityCombat.crowd_run_multiplier
    else if (!edge?.cross) pace = this.groupPace(pace, peer, traffic)

    const check = edge?.cross && !this.progress
    const hold = waiting || (check && !safeToCross(edge.cross!, time, traffic, this.from, pace))
    const remaining = edge ? edge.length - this.progress : 0
    const after = this.path.at(-2)
    const heading = this.heading
    const haltsAtEnd = !after || !!edge?.to.edges.some((e) => e.to === after && e.cross)

    // Look into turns first and round the body into them near the corner.
    let lead = 0,
      bend = 0
    if (edge && !edge.cross && after && !haltsAtEnd && remaining < turnLookahead) {
      const turn = angleDelta(Math.atan2(after.x - edge.to.x, after.z - edge.to.z) - heading)
      lead = turn * (1 - MathUtils.smoothstep(remaining, 0, turnLookahead))
      bend = turn * (1 - MathUtils.smoothstep(remaining, 0, 0.82))
    }

    let glance = this.gazeTarget(time, heading, !!check, !!edge?.cross, waiting, peer, player)
    if (!check && !edge?.cross) {
      const alert = nearbyAlert(this.p, alerts)
      if (alert) {
        glance = angleDelta(Math.atan2(alert.p.x - this.p.x, alert.p.z - this.p.z) - heading)
        if (!waiting) pace *= 0.8
      }
      if (waiting && this.from.platform?.line === 'taxi' && this.seesFreeTaxi(traffic))
        this.gesture = MathUtils.damp(this.gesture, 2.3, 10, dt)
    }

    const turn = angleDelta(heading + bend * 0.5 - this.yaw)
    const focus = MathUtils.clamp(angleDelta(heading + lead + glance - this.yaw), -0.74, 0.74)
    this.look = MathUtils.damp(this.look, focus, 8, dt)
    this.yaw += MathUtils.clamp(turn * (1 - Math.exp(-dt * 9)), -dt * 4, dt * 4)

    if (hold || !edge) {
      this.speed = 0
      this.reach = MathUtils.damp(this.reach, 0, 13, dt)
      this.lift = MathUtils.damp(this.lift, 0, 16, dt)
      this.rest = Math.max(0, this.rest - dt)
      if (!this.rest && !edge) this.plan(cityTime, rain)
      if (!waiting && check) {
        // Give up on a kerb after one full signal cycle (both phases) without a gap.
        this.stalled += dt
        const cycle =
          2 * (roadTraffic.green_seconds + roadTraffic.amber_seconds + roadTraffic.clear_seconds)
        if (this.stalled > cycle) this.redirect(edge, cityTime, rain)
      }
      return
    }

    this.walkEdge(
      dt,
      edge,
      pace,
      turn,
      lead,
      after,
      haltsAtEnd,
      remaining,
      others,
      player,
      blocks,
      riders,
      rain,
      cityTime,
    )
  }

  /** Move along `edge`, steering round bodies, then update the route cursor. */
  private walkEdge(
    dt: number,
    edge: WalkEdge,
    pace: number,
    turn: number,
    lead: number,
    after: Waypoint | undefined,
    haltsAtEnd: boolean,
    remaining: number,
    others: Walker[],
    player: Vector3 | undefined,
    blocks: Obstacles | undefined,
    riders: readonly Rider[],
    rain: number,
    cityTime: number,
  ) {
    const { length, cross, to } = edge
    const dx = (to.x - this.from.x) / length,
      dz = (to.z - this.from.z) / length
    if (!cross) {
      if (haltsAtEnd) pace *= 0.22 + 0.78 * MathUtils.smoothstep(remaining, 0, 1.2)
      pace *= 1 - 0.28 * Math.min(1, Math.abs(lead))
      // Finish turning away from a counter before stepping off.
      pace *= 1 - MathUtils.smoothstep(Math.abs(turn), 0.65, 1.6)
    }

    // Steer early, then constrain the proposed step against the nearest
    // body. Passing head-on meetings on the right (see `passingSide`) also
    // separates opposing flows on stripes.
    const state = avoidance
    state.pace = pace
    state.shift = 0
    state.nearest = Infinity
    state.x = 0
    state.z = 0
    state.clearance = 0
    const onCrossing = !!cross
    for (const other of others)
      if (
        other !== this &&
        Math.abs(other.p.x - this.p.x) < avoidBox &&
        Math.abs(other.p.z - this.p.z) < avoidBox
      )
        this.avoid(other.p, walkerRadius, other, dx, dz, onCrossing, blocks)
    if (player && Math.abs(player.y - this.p.y) < 2)
      this.avoid(player, playerRadius, undefined, dx, dz, onCrossing, blocks)
    for (const r of riders)
      if (Math.abs(r.x - this.p.x) < avoidBox && Math.abs(r.z - this.p.z) < avoidBox)
        this.avoid(r, riderRadius, undefined, dx, dz, onCrossing, blocks)
    pace = state.pace / Math.hypot(1, gradeAlong(this.p.x, this.p.z, dx, dz))
    const shift = state.shift

    // Nominal position along the edge with a sideways offset.
    this.speed = MathUtils.lerp(this.speed, pace, Math.min(1, dt * 6))
    this.progress = Math.min(length, this.progress + this.speed * dt)
    const s = this.progress
    const stretch = Math.min(s, length - s)
    this.lateral = MathUtils.damp(this.lateral, shift, 5, dt)
    const margin = MathUtils.smoothstep(stretch, 0, 0.8)
    const bypass = shift
      ? MathUtils.clamp(this.lateral, -0.72, 0.72) *
        (after ? 1 : MathUtils.smoothstep(length - s, 0, 0.8))
      : 0
    const drift = MathUtils.lerp(bypass, this.lateral, margin) * (cross ? 0.65 : 1)
    const target = stepTarget
    target.x = this.from.x + dx * s + dz * drift
    target.z = this.from.z + dz * s - dx * drift

    // Quadratic fillets shared by the incoming and outgoing edge. Never
    // cut a corner into a crossing or round away a required stop.
    if (!cross) {
      addFillet(target, this.previous, this.from, s, 1, length, dx, dz)
      addFillet(target, after, to, length - s, -1, length, dx, dz)
    }
    this.constrainStep(target, dt, pace, drift, onCrossing, dx, dz, blocks)
    const x = target.x,
      z = target.z

    // Step down onto the carriageway at the kerb of a surface crossing.
    const y = cross
      ? MathUtils.lerp(
          roads.road_height,
          sidewalkTop,
          MathUtils.smoothstep(kerbSetback - stretch, -0.14, 0.14),
        )
      : sidewalkTop

    // A continuous distance clock keeps a planted foot planted even
    // across very short graph edges. Ease both feet down at a real stop.
    const moved = Math.hypot(x - this.p.x, z - this.p.z)
    this.phase += (moved * 2 * Math.PI) / this.stride
    const lake = this.from.lake ?? to.lake
    const market = this.from.market ?? to.market
    this.p.set(
      x,
      lake
        ? Math.max(y, lakeFloor(lake, x, z))
        : market
          ? Math.max(y, marketFloor(market, x, z))
          : y,
      z,
    )
    const moving = MathUtils.smoothstep(
      Math.min(this.speed, moved / Math.max(dt, Number.EPSILON)),
      0,
      0.65,
    )
    const weight = moving * (haltsAtEnd ? MathUtils.smoothstep(length - s, 0, 0.5) : 1)
    this.reach = ((Math.asin(Math.sin(this.phase)) * this.stride) / (2 * Math.PI)) * weight
    this.lift = Math.cos(this.phase) * weight

    this.followRoute(
      dt,
      edge,
      s,
      dx,
      dz,
      after,
      haltsAtEnd,
      state.clearance,
      blocks,
      rain,
      cityTime,
    )
  }

  /**
   * Accumulate avoidance of one body at `q` with the given radius into the
   * shared `avoidance` state. `dx`, `dz` is the unit direction of travel.
   */
  private avoid(
    q: { x: number; z: number },
    radius: number,
    other: Walker | undefined,
    dx: number,
    dz: number,
    onCrossing: boolean,
    blocks: Obstacles | undefined,
  ) {
    const state = avoidance
    const x = q.x - this.p.x,
      z = q.z - this.p.z
    const gapSq = x * x + z * z
    if (gapSq > avoidRangeSq) return
    if (gapSq - radius * radius < state.nearest) {
      state.nearest = gapSq - radius * radius
      state.x = q.x
      state.z = q.z
      state.clearance = radius
    }
    const front = x * dx + z * dz,
      side = x * dz - z * dx
    if (front < -0.25 || front > 2.9 || Math.abs(side) > radius + 0.32) return
    // Follow someone walking the same way rather than overtaking.
    if (other && other.speed > 0.1 && Math.cos(other.yaw - this.yaw) > 0.7 && front >= 0) {
      state.pace *= MathUtils.smoothstep(front, 0.85, 1.75)
      return
    }
    // Keep the chosen side while passing. Switch only when that
    // side leads into a wall or a street fixture.
    const sign = passingSide(side, this.lateral)
    let strafe = sign * (radius + 0.18)
    if (!onCrossing && blocks && front > 0) {
      if (this.strafeBlocked(blocks, q, dx, dz, strafe))
        strafe = this.strafeBlocked(blocks, q, dx, dz, -strafe) ? 0 : -strafe
    }
    if (Math.abs(strafe) > Math.abs(state.shift)) state.shift = strafe
    if (!onCrossing && front >= 0 && Math.abs(side) < radius * 0.8)
      state.pace *= 0.35 + 0.65 * MathUtils.smoothstep(front, 0.5, 1.45)
  }

  /** Whether stepping sideways by `offset` metres past `q` hits a fixture. */
  private strafeBlocked(
    blocks: Obstacles,
    q: { x: number; z: number },
    dx: number,
    dz: number,
    offset: number,
  ) {
    probe.x = q.x + dz * offset
    probe.z = q.z - dx * offset
    return blocks.hit(this.p, probe, stepClearance)
  }

  /** Pull `next` back from fixtures and the nearest body, and cap the step length. */
  private constrainStep(
    next: { x: number; z: number },
    dt: number,
    pace: number,
    drift: number,
    onCrossing: boolean,
    dx: number,
    dz: number,
    blocks: Obstacles | undefined,
  ) {
    // Ease back to the centreline before a narrow gap. Never step
    // sideways through a post when another pedestrian passes it.
    if (!onCrossing && drift && blocks?.hit(this.p, next, 0.34)) {
      next.x -= dz * drift
      next.z += dx * drift
    }
    // Slide around the current side of a stopped body even when
    // the nominal path has already advanced beyond its centre.
    const { nearest, x: ox, z: oz, clearance } = avoidance
    if (nearest < 0.5) {
      const ax = this.p.x - ox,
        az = this.p.z - oz
      const gap = Math.hypot(ax, az)
      if (gap > 0) {
        const penetration = clearance - ((next.x - ox) * ax + (next.z - oz) * az) / gap
        if (penetration > 0) {
          next.x += (ax / gap) * penetration
          next.z += (az / gap) * penetration
        }
      }
    }
    const maxStep = dt * (pace + sideStepSpeed)
    const step = Math.hypot(next.x - this.p.x, next.z - this.p.z)
    if (step > maxStep) {
      const f = maxStep / step
      next.x = MathUtils.lerp(this.p.x, next.x, f)
      next.z = MathUtils.lerp(this.p.z, next.z, f)
    }
    if (!onCrossing) {
      blocks?.project(next, stepClearance)
      const projected = Math.hypot(next.x - this.p.x, next.z - this.p.z)
      if (projected > maxStep) {
        const f = maxStep / projected
        next.x = MathUtils.lerp(this.p.x, next.x, f)
        next.z = MathUtils.lerp(this.p.z, next.z, f)
      }
    }
  }

  /**
   * Update the route cursor after moving to `this.p`. A projected step can be
   * much shorter than the requested stride, so progress is limited to the
   * actual body, allowing for the corner fillet. `s` is the nominal progress.
   */
  private followRoute(
    dt: number,
    edge: WalkEdge,
    s: number,
    dx: number,
    dz: number,
    after: Waypoint | undefined,
    haltsAtEnd: boolean,
    clearance: number,
    blocks: Obstacles | undefined,
    rain: number,
    cityTime: number,
  ) {
    const { length, cross, to } = edge
    const { x, z } = this.p
    const gap = distance(this.p, to)
    // Through traffic may pass a waypoint shoulder to shoulder with a
    // person waiting there. Visits still require reaching the actual spot.
    const tolerance = after
      ? Math.max(physics.body.radius * 2, clearance)
      : to.door
        ? 0.08
        : physics.body.radius

    // A blocked corner may leave us already alongside the outgoing
    // pavement. Join it where we stand, never jumping to a shop or kerb.
    if (
      after &&
      !cross &&
      gap > tolerance &&
      gap < kerbSetback &&
      this.stalled > roadTraffic.headway_seconds &&
      this.joinOutgoing(to, after, tolerance, blocks)
    )
      return

    if (gap > tolerance) {
      const along = (x - this.from.x) * dx + (z - this.from.z) * dz
      this.progress = Math.min(s, Math.max(0, along + physics.body.radius))
      if (!cross) {
        if (gap < this.closest - 0.1) {
          this.closest = gap
          this.stalled = 0
        } else if ((this.stalled += dt) > cityLife.obstruction_seconds)
          this.redirect(edge, cityTime, rain)
      }
    }
    if (s < length || gap > tolerance) return

    // Reached the waypoint.
    this.closest = Infinity
    this.stalled = 0
    if (haltsAtEnd) this.speed = 0
    this.previous = this.from
    this.from = this.path.pop()!
    // A left/right offset is relative to the current direction. Carry
    // over only its projection onto the new edge when turning.
    this.lateral = after
      ? (x - to.x) * Math.cos(this.heading) - (z - to.z) * Math.sin(this.heading)
      : 0
    this.progress = 0
    if (!this.next && !this.from.visit) this.plan(cityTime, rain)
    else if (!this.next) this.arrive(rain, cityTime)
    else if (this.edge?.cross) this.rest = street.curb_wait_seconds * 0.16
  }

  /** Try to continue directly onto the edge from `to` to `after`. Returns true on success. */
  private joinOutgoing(
    to: Waypoint,
    after: Waypoint,
    tolerance: number,
    blocks: Obstacles | undefined,
  ) {
    const exit = to.edges.find((e) => e.to === after)
    if (!exit || exit.cross || after.visit) return false
    const { x, z } = this.p
    const u = (after.x - to.x) / exit.length,
      v = (after.z - to.z) / exit.length
    const forward = (x - to.x) * u + (z - to.z) * v
    const side = (x - to.x) * v - (z - to.z) * u
    probe.x = to.x + forward * u
    probe.z = to.z + forward * v
    if (
      forward <= 0 ||
      forward >= exit.length ||
      Math.abs(side) >= tolerance ||
      blocks?.hit(this.p, probe, stepClearance)
    )
      return false
    this.previous = this.from
    this.from = this.path.pop()!
    this.progress = forward
    this.lateral = side
    this.stalled = 0
    this.closest = Infinity
    return true
  }

  /** Settle at the destination: set the dwell, start a door visit or head back to the car. */
  private arrive(rain: number, cityTime: number) {
    const here = this.from
    this.arrived = cityTime
    if (here.venue === 'home') this.home ??= here.id
    if (here.venue === 'work') this.workplace ??= here.id
    this.rest = here.platform
      ? roadTraffic.bus_interval_seconds * cityLife.patience_intervals
      : street.curb_wait_seconds *
        (here.visit === 'shelter' ? 1.35 : here.visit === 'kiosk' ? 0.78 : 0.38) *
        (0.6 + 0.8 * fraction(hash(this.id, this.trips), 712))
    if (here.visit === 'stall' || here.visit === 'square')
      this.rest = street.browsing_seconds * (0.75 + 0.5 * this.variant)
    if (here.visit === 'shelter') this.rest *= 1 + rain
    if (here.venue === 'home' || this.role === 'busker') this.rest *= 3
    if (!here.platform) this.rest /= activity(here.area ?? 'court', cityTime)
    if (
      here.door &&
      (this.car || this.role !== 'busker') &&
      (here.venue !== 'shop' || shopPower(here.closure!, dayPhase(cityTime)) > 0.1)
    ) {
      this.rest = 0
      this.visitTime = 0
      const walk = (distance(here, here.door) + physics.body.radius) / street.walking_speed
      const stay = this.delivery
        ? cityLife.delivery_seconds
        : cityLife.visit_seconds * (0.75 + this.variant)
      this.visitDuration = 2 * (walk + 2 * scenery.fleet.door_seconds) + stay
      this.p.set(here.x, here.lake ? lakeFloor(here.lake, here.x, here.z) : sidewalkTop, here.z)
    } else if (this.car && !this.returning) {
      this.returning = true
      this.path = [this.previous!]
      this.rest = 0
    }
  }

  /** The current companion among `others`, if still nearby. */
  private findCompanion(others: Walker[]) {
    if (this.companion === undefined) return undefined
    for (const q of others) if (q.id === this.companion) return q
    return undefined
  }

  /** Run a conversation step. Returns true while the walker stays put to talk. */
  private converse(dt: number, peer: Walker | undefined) {
    this.conversation = peer ? Math.max(0, this.conversation - dt) : 0
    if (!this.conversation || !peer) return false
    const turn = angleDelta(Math.atan2(peer.p.x - this.p.x, peer.p.z - this.p.z) - this.yaw)
    this.yaw += MathUtils.clamp(turn, -dt * 3, dt * 3)
    this.look = MathUtils.damp(this.look, MathUtils.clamp(turn, -0.6, 0.6), 7, dt)
    this.speed = 0
    this.reach = MathUtils.damp(this.reach, 0, 12, dt)
    this.lift = MathUtils.damp(this.lift, 0, 12, dt)
    // Partners take turns to speak, in antiphase.
    const speaking = Math.sin(this.conversation * 4) * (this.id < peer.id ? 1 : -1)
    this.gesture = MathUtils.damp(this.gesture, Math.max(0, speaking) * 1.25, 12, dt)
    return true
  }

  /** Match a companion's pace and hurry towards a bus that is already boarding. */
  private groupPace(pace: number, peer: Walker | undefined, traffic: readonly Motor[]) {
    if (peer && peer.next === this.next && peer.from === this.from) {
      const gap = this.progress - peer.progress
      if (gap > cityLife.companion_gap_m) pace *= 0.35
      else if (gap > 0)
        pace = Math.min(pace, street.walking_speed * (1 + street.pace_variation * peer.tempo))
    }
    const goal = this.path[0]
    if (
      goal?.platform &&
      distance(this.p, goal) < roadTraffic.platform_radius * 2 &&
      traffic.some((v) => v.dwell && v.lane.key === goal.platform?.lane.key)
    )
      pace *= 1.2
    return pace
  }

  /**
   * Head turn target relative to `heading`, in radians. At a crossing, check
   * both directions while standing on the kerb. At a shelter, look along
   * the road for the bus. Glance at a companion and briefly at the player.
   */
  private gazeTarget(
    time: number,
    heading: number,
    checking: boolean,
    onCrossing: boolean,
    waiting: boolean,
    peer: Walker | undefined,
    player: Vector3 | undefined,
  ) {
    const idle =
      !checking && (waiting || peer)
        ? Math.sin(time * (0.53 + 0.21 * this.variant) + (this.id % 31))
        : 0
    let glance = checking
      ? 0.76 * Math.sin(time * 2.3 + (this.id % 31))
      : waiting
        ? (this.from.visit === 'shelter' ? 0.68 : 0.23) * idle ** 3
        : 0
    if (peer && !checking && !onCrossing && idle > 0)
      glance += idle * angleDelta(Math.atan2(peer.p.x - this.p.x, peer.p.z - this.p.z) - heading)
    // Brief eye contact while passing. Crossing checks always take priority.
    if (
      player &&
      !checking &&
      !onCrossing &&
      Math.abs(player.y - this.p.y) < 2 &&
      this.variant > 0.38
    ) {
      const x = player.x - this.p.x,
        z = player.z - this.p.z,
        d2 = x * x + z * z
      if (d2 < 10) {
        const angle = angleDelta(Math.atan2(x, z) - heading)
        glance +=
          angle *
          (1 - MathUtils.smoothstep(Math.abs(angle), 0.83, 1.62)) *
          (1 - MathUtils.smoothstep(d2, 2, 10))
      }
    }
    return glance
  }

  /** Whether a moving taxi is close enough to hail. */
  private seesFreeTaxi(traffic: readonly Motor[]) {
    for (const v of traffic)
      if (v.kind === 'taxi' && !v.dwell && distance(this.p, v.p) < street.pavement_spacing_m)
        return true
    return false
  }

  /** Abandon a blocked route, turning back along the same pavement if part way along. */
  private redirect(edge: WalkEdge, time: number, rain: number) {
    this.stalled = 0
    if (this.car) {
      // A blocked outbound walk can be abandoned without stranding the car.
      if (!this.returning) {
        this.returning = true
        this.path = [this.from]
        this.from = edge.to
        this.progress = edge.length - this.progress
        this.lateral *= -1
      }
      return
    }
    // A crossing is a commitment. A pedestrian can change their mind
    // on the kerb, but must always finish crossing once on the road.
    if (edge.cross && this.progress) return
    const alternate = planRoute(
      this.from,
      hash(this.id, this.trips),
      this.previous,
      this,
      time,
      rain,
      edge.to,
    )
    if (!alternate.length) return
    const old = this.path[0]
    if (old.visit) old.booked = false
    if (this.progress > 0) {
      // Walk back along the same pavement. Reversing both the position
      // along the edge and the side offset preserves the physical pose.
      alternate.push(this.from)
      this.from = edge.to
      this.progress = edge.length - this.progress
      this.lateral = -this.lateral
      this.previous = undefined
    }
    this.path = alternate
    this.closest = Infinity
    this.speed = 0
  }

  /**
   * Walk through a shop or house door and back out. The rendered pose
   * (`threshold`) passes the jamb, but the collision body (`p`) stays on the
   * public side of the wall even while the visitor is inside.
   */
  private tickVisit(dt: number, others: Walker[], player?: Vector3) {
    const point = this.from,
      door = point.door!
    const walk = distance(point, door) + physics.body.radius
    const stepTime = walk / street.walking_speed
    const slide = scenery.fleet.door_seconds
    const left = this.visitDuration - this.visitTime
    const leaving = left < this.visitDuration / 2
    // Wait indoors until the doorway is clear.
    if (
      leaving &&
      this.indoors &&
      left <= stepTime + slide + dt &&
      (others.some((w) => w !== this && !w.indoors && distance(w.p, point) < 0.8) ||
        (player && Math.abs(player.y - sidewalkTop) < 2 && distance(player, point) < 0.8))
    )
      return
    this.visitTime = Math.min(this.visitDuration, this.visitTime + dt)
    const elapsed = Math.min(this.visitTime, this.visitDuration - this.visitTime)
    const f = MathUtils.clamp((elapsed - slide) / stepTime, 0, 1)
    point.opening =
      MathUtils.smoothstep(elapsed, 0, slide) *
      (1 - MathUtils.smoothstep(elapsed, stepTime + slide, stepTime + 2 * slide))
    this.indoors = f >= 1
    const heading = Math.atan2(door.x - point.x, door.z - point.z) + (leaving ? Math.PI : 0)
    this.yaw += angleDelta(heading - this.yaw) * Math.min(1, dt * 10)
    this.look = 0
    // Clip the last step behind the drawn jamb.
    const span = walk / (walk - physics.body.radius)
    const x = MathUtils.lerp(point.x, door.x, f * span),
      z = MathUtils.lerp(point.z, door.z, f * span)
    const pose = (this.threshold ??= this.p.clone())
    const moved = Math.hypot(pose.x - x, pose.z - z)
    pose.set(x, sidewalkTop, z)
    const outside = Math.min(f * span, 1 - physics.body.radius / distance(point, door))
    this.p.set(
      MathUtils.lerp(point.x, door.x, outside),
      sidewalkTop,
      MathUtils.lerp(point.z, door.z, outside),
    )
    this.speed = moved / Math.max(dt, Number.EPSILON)
    this.phase += (moved * 2 * Math.PI) / this.stride
    this.reach = this.speed ? Math.sin(this.phase) * 0.21 : 0
    this.lift = this.speed ? Math.cos(this.phase) : 0
    if (leaving && point.venue === 'shop' && !this.delivery) this.shopping = true
    if (leaving && point.venue === 'home') this.shopping = false
    if (this.visitTime >= this.visitDuration) {
      this.visitDuration = 0
      this.threshold = undefined
      this.rest = 0
      if (this.car) {
        this.returning = true
        this.path = [this.previous!]
      }
    }
  }

  /** Animate getting out of (or back into) the parked car, drawn through `threshold`. */
  private stepThroughCarDoor(dt: number, car: Motor) {
    this.boardingTime = MathUtils.clamp(
      this.boardingTime + (this.returning ? dt : -dt),
      0,
      cityLife.exchange_seconds,
    )
    const f = this.boardingTime / cityLife.exchange_seconds
    const side = car.lane.X
    const pose = (this.threshold ??= this.p.clone())
    pose.copy(this.p).lerp(car.p, f)
    pose.y = sidewalkTop - 0.38 * f * f
    this.yaw = (this.returning ? side > 0 : side < 0) ? Math.PI : 0
    this.reach = Math.sin(f * 2 * Math.PI) * 0.2
    this.lift = Math.cos(f * 2 * Math.PI)
    if (!f) this.threshold = undefined
  }
}

/**
 * Round a pavement corner at `vertex` with a quadratic fillet, offsetting
 * `out` towards the neighbour `a`. `d` is the distance from the vertex and
 * `sign` is +1 for the incoming edge, -1 for the outgoing one.
 */
function addFillet(
  out: { x: number; z: number },
  a: Waypoint | undefined,
  vertex: Waypoint,
  d: number,
  sign: number,
  length: number,
  dx: number,
  dz: number,
) {
  if (!a || d >= filletRadius || vertex.visit) return
  const other = vertex.edges.find((e) => e.to === a)
  if (!other || other.cross) return
  const radius = Math.min(filletRadius, length / 2, other.length / 2)
  if (d >= radius) return
  const weight = (radius - d) ** 2 / (4 * radius)
  out.x += weight * ((a.x - vertex.x) / other.length + dx * sign)
  out.z += weight * ((a.z - vertex.z) / other.length + dz * sign)
}

/** The first honking or moving emergency vehicle within pavement spacing, if any. */
function nearbyAlert(p: Vector3, alerts: readonly Motor[]) {
  for (const v of alerts) {
    if (!(v.honking || (v.kind === 'rescue' && v.speed > roadTraffic.stopped_mps))) continue
    if (distance(p, v.p) > street.pavement_spacing_m) continue
    return v
  }
  return undefined
}
