// Air traffic: a recycled pool of express, commuter and drifter craft that fly
// along the street grid, land on seeded destinations and lift over obstacles.

import { MathUtils, Vector3 as V } from 'three'

import { core, skycraft, worldgen } from './config.ts'
import { upland } from './uplands.ts'
import { Destinations, type Destination, type Profile } from './destinations.ts'
import { landing as landingGear } from './flight-height.ts'
import { lineAt } from './rail.ts'
import { firstOwner, lastOwner } from './regional-plan.ts'
import { nearestRoad, nextRoad } from './roads.ts'
import { arcade, hall, rise } from './skywalks.ts'
import { approachClearance } from './street-plan.ts'
import { bridgeSolids } from './viaduct.ts'
import { random, type World } from './world.ts'

const { pool, landing, turn } = skycraft
const profiles: Profile[] = ['express', 'commuter', 'drifter']

type Phase = 'cruise' | 'approach' | 'land' | 'rest' | 'rise' | 'return' | 'hover'
type Axis = 'x' | 'z'

/** The horizontal axis perpendicular to `axis`. */
const across = (axis: Axis) => (axis === 'x' ? 'z' : 'x')

/** Sign that treats zero as positive. */
const sign = (n: number) => (n >= 0 ? 1 : -1)

/** The road closest to `p` and the axis it runs along. */
function roadAt(p: V) {
  const x = nearestRoad(p.x),
    z = nearestRoad(p.z)
  return Math.abs(p.z - z.position) <= Math.abs(p.x - x.position)
    ? { axis: 'x' as const, ...z }
    : { axis: 'z' as const, ...x }
}

/** A road followed in one direction (+1 or -1 along its axis). */
type AirLane = ReturnType<typeof roadAt> & { direction: number }

/** Cross-axis coordinate in metres of the lane centre, offset from the road centre. */
function laneCentre(lane: AirLane) {
  return (
    lane.position +
    (lane.axis === 'x' ? -1 : 1) *
      lane.direction *
      Math.min(turn.lane_offset_magnitude, lane.half - 0.5)
  )
}

/** Unit vector of travel along `lane`. Allocates a new vector. */
function laneDirection(lane: AirLane) {
  return new V().setComponent(lane.axis === 'x' ? 0 : 2, lane.direction)
}

/**
 * Whether a drifter may settle at `p`. Only the median of a straight avenue
 * has room for a taxi between opposing lanes; never settle over the zebra
 * markings, on a turn or beside the rail line.
 */
export function medianPad(p: V) {
  const road = roadAt(p),
    cross = nearestRoad(p[road.axis])
  return (
    Math.abs(p.x - lineAt(p.x)) - worldgen.rail.bend_m >
      skycraft.render.wash_radius + skycraft.turn.lane_offset_magnitude &&
    road.half === worldgen.roads.major_width / 2 &&
    road.position === p[across(road.axis)] &&
    Math.abs(p[road.axis] - cross.position) >
      cross.half + approachClearance + skycraft.render.wash_radius
  )
}

/** The rendered subset of an aircraft, shared by {@link Craft} and transit shuttles. */
export type RenderedFlight = { shuttle?: boolean; lift?: number; door?: number } & Pick<
  Craft,
  | 'p'
  | 'scale'
  | 'profile'
  | 'pitch'
  | 'yaw'
  | 'phase'
  | 'speed'
  | 'hue'
  | 'landingHeight'
  | 'fleetId'
>

/** Hull length in metres at unit scale for each profile. */
const hullLength: Record<Profile, number> = { express: 9, commuter: 6, drifter: 5.16 }

/** Hull height in metres at unit scale. */
const hullHeight = 2.1

/** Scratch vector for {@link Craft.fly}. */
const delta = new V()

/** A single aircraft with its own seeded route state. */
export class Craft {
  p = new V()
  phase: Phase = 'cruise'
  speed = 0
  lastYaw = 0
  yaw = 0
  pitch = 0
  scale = 1
  hue = 0

  /** Cruise altitude in metres. */
  altitude = 0

  /** Extra height in metres to clear obstacles, from {@link flightClearance}. */
  lift = 0

  profile: Profile
  readonly fleetId: number

  /** Seconds left resting on the pad. */
  private wait = 0

  private rng: () => number

  /** Skip the landing roll once after taking off, so the craft leaves its pad. */
  private immunity = false

  private destination!: Destination
  private lane?: AirLane

  /** Point currently being flown towards. */
  private goal = new V()

  /** Quarter-circle turn onto the next lane, flown after reaching `goal`. */
  private bend?: { center: V; from: V; to: V; radius: number; angle: number; next: AirLane }

  /** Drifters seeded at the start junction pick local destinations. */
  private local = false

  constructor(index: number, profile: Profile, center: V, points: Destinations, slot = Infinity) {
    this.profile = profile
    this.fleetId = index
    this.rng = random(index, 813)
    this.spawn(center, points)

    // Populate both directions at the starting junction before distant traffic arrives.
    if (profile === 'drifter' && slot < skycraft.drifter.local_routes) {
      this.local = true
      this.speed = skycraft.drifter.speed
      const axis = slot % 2 ? 'x' : 'z',
        perpendicular = across(axis),
        direction = [1, -1, -1, 1][slot % 4]
      const lane: AirLane = { axis, ...nearestRoad(center[perpendicular]), direction }
      this.lane = lane
      this.p[axis] = center[axis] - direction * (32 + slot * 14)
      this.p[perpendicular] = laneCentre(lane)
      this.goal.copy(this.p)
      this.goal[axis] = center[axis] + direction * (35 + this.rng() * 50)
      this.phase = 'cruise'
      this.destination = { point: this.goal.clone(), landing: false }
      this.yaw = Math.atan2(this.goal.x - this.p.x, this.goal.z - this.p.z)
    }
  }

  get length() {
    return hullLength[this.profile] * this.scale
  }

  get width() {
    return (this.profile === 'commuter' ? 2.54 : 2.26) * this.scale
  }

  get height() {
    return hullHeight * this.scale
  }

  /** Height of the walkable roof in metres, following the rendered suspension. */
  get roof() {
    return this.p.y - landingGear(this).drop + this.height / 2
  }

  /** Height in metres of the current destination, or zero without one. */
  get landingHeight() {
    return this.destination?.point.y ?? 0
  }

  /** Stop in place for manual control. */
  hover() {
    // Bake the rendered suspension and obstacle lift into the manual position once.
    this.p.y -= landingGear(this).drop
    this.phase = 'hover'
    this.pitch = this.lift = this.speed = 0
  }

  /** Respawn on the pool's spawn ring around `center` with a fresh seeded look. */
  spawn(center: V, points: Destinations) {
    const rng = this.rng,
      tier = skycraft[this.profile]
    const angle = rng() * 2 * Math.PI
    this.scale = tier.base_scale * (1 + (rng() * 2 - 1) * skycraft.render.scale_jitter)
    this.hue = ((rng() * 2 - 1) * skycraft.render.accent_hue_jitter) / 360
    this.altitude = MathUtils.lerp(tier.altitude_min, tier.altitude_max, rng())
    this.p.set(
      center.x + pool.spawn_radius * Math.cos(angle),
      this.altitude,
      center.z + pool.spawn_radius * Math.sin(angle),
    )
    this.speed = this.pitch = 0
    this.lift = 0
    this.immunity = false
    this.pick(points, true)
    // Join at the street centreline rather than crossing a random building
    // or a pier on the way in from the spawn ring.
    if (this.profile === 'drifter') this.p.copy(this.goal)
    this.yaw = Math.atan2(this.goal.x - this.p.x, this.goal.z - this.p.z)
  }

  /**
   * Choose the next destination. Express craft fly straight there; others
   * first `join` the nearest lane, or plan along the current one.
   */
  private pick(points: Destinations, join = false) {
    const destination = points.pick(this.profile, this.rng, this.local)
    if (!destination) return
    this.destination = destination
    this.phase = 'cruise'
    this.bend = undefined
    if (this.profile === 'express') {
      this.goal.copy(destination.point)
      return
    }
    if (join || !this.lane) {
      const road = roadAt(this.p)
      this.lane = {
        ...road,
        direction: sign(destination.point[road.axis] - this.p[road.axis]),
      }
      this.goal.copy(this.p)
      this.goal[across(road.axis)] = laneCentre(this.lane)
      this.goal.y = this.altitude
      this.phase = 'return'
    } else this.plan()
  }

  /**
   * Follow a road until the next connecting street. A target behind the
   * aircraft requires going around the block instead of reversing in place.
   */
  private plan() {
    const lane = this.lane!,
      axis = lane.axis,
      perpendicular = across(axis),
      target = this.destination.point
    const end = roadAt(target)
    this.goal.copy(this.p)
    this.goal.y = this.altitude

    // Already on the destination road and heading towards it.
    if (
      end.axis === axis &&
      end.position === lane.position &&
      (target[axis] - this.p[axis]) * lane.direction >= 0
    ) {
      this.goal[axis] = target[axis]
      return
    }

    // Turn at the destination's cross street, or the first one far enough
    // ahead to fit the turn radius.
    const minimum = turn.radius + turn.lane_offset_magnitude
    let cross = end.axis === perpendicular ? end.position : nearestRoad(target[axis]).position
    if ((cross - this.p[axis]) * lane.direction <= minimum)
      cross = nextRoad(this.p[axis] + minimum * lane.direction, lane.direction)
    const next: AirLane = {
      axis: perpendicular,
      ...nearestRoad(cross),
      direction: sign(target[perpendicular] - lane.position),
    }
    const from = laneDirection(lane),
      to = laneDirection(next)
    const radius = turn.radius
    this.goal[axis] = laneCentre(next) - radius * lane.direction
    this.goal[perpendicular] = laneCentre(lane)
    this.bend = {
      center: this.goal.clone().addScaledVector(to, radius),
      from,
      to,
      radius,
      angle: 0,
      next,
    }
  }

  private accelerate(desired: number, dt: number) {
    const cap = dt * skycraft[this.profile].acceleration
    this.speed += MathUtils.clamp(desired - this.speed, -cap, cap)
  }

  /** Fly straight towards `goal`. Returns whether it has been reached. */
  private fly(dt: number, speed: number) {
    const offset = delta.subVectors(this.goal, this.p),
      length = offset.length()
    this.accelerate(speed, dt)
    if (offset.x * offset.x + offset.z * offset.z > 0.001) this.yaw = Math.atan2(offset.x, offset.z)
    this.pitch =
      this.profile === 'express' ? Math.atan2(offset.y, Math.hypot(offset.x, offset.z)) : 0
    if (length > 0) this.p.addScaledVector(offset, Math.min(1, (this.speed * dt) / length))
    return this.p.distanceToSquared(this.goal) < 0.001
  }

  /** The median pad a drifter is landing on, resting at or leaving. */
  get occupiedPad() {
    return this.profile === 'drifter' &&
      this.phase !== 'hover' &&
      this.phase !== 'cruise' &&
      this.phase !== 'return'
      ? this.destination.point
      : undefined
  }

  /** Step the flight state machine by `dt` seconds. `others` share landing pads. */
  advance(dt: number, points: Destinations, others: Craft[] = []) {
    if (!this.destination || dt <= 0) return
    const tier = skycraft[this.profile],
      rng = this.rng,
      target = this.destination.point
    switch (this.phase) {
      case 'return':
        if (this.fly(dt, tier.speed)) {
          this.phase = 'cruise'
          this.plan()
        }
        break

      case 'cruise': {
        const arc = this.bend
        if (arc) {
          const slow = tier.speed * turn.curve_speed_factor
          // Spend a step either on the straight or on the curve, never twice.
          if (arc.angle === 0 && this.p.distanceToSquared(this.goal) > 1e-10) {
            this.fly(dt, this.p.distanceTo(this.goal) < turn.decel_distance ? slow : tier.speed)
            return
          }
          this.accelerate(slow, dt)
          arc.angle = Math.min(Math.PI / 2, arc.angle + (this.speed * dt) / arc.radius)
          const sin = Math.sin(arc.angle),
            cos = Math.cos(arc.angle)
          this.p
            .copy(arc.center)
            .addScaledVector(arc.from, sin * arc.radius)
            .addScaledVector(arc.to, -cos * arc.radius)
          this.yaw = Math.atan2(
            arc.from.x * cos + arc.to.x * sin,
            arc.from.z * cos + arc.to.z * sin,
          )
          if (arc.angle === Math.PI / 2) {
            this.lane = arc.next
            this.bend = undefined
            this.plan()
          }
          return
        }
        this.fly(dt, tier.speed)
        if (
          Math.hypot(this.p.x - this.goal.x, this.p.z - this.goal.z) >=
          (this.profile === 'drifter' ? turn.lane_offset_magnitude + 1 : landing.approach_radius)
        )
          return
        // Godot compares the raw TOML threshold to NextDouble, including values above one.
        const available =
          this.profile !== 'drifter' ||
          (medianPad(target) &&
            !others.some(
              (other) =>
                other !== this &&
                other.occupiedPad &&
                other.occupiedPad.distanceToSquared(target) <
                  (2 * skycraft.render.wash_radius) ** 2,
            ))
        if (
          !this.immunity &&
          this.destination.landing &&
          rng() < tier.landing_chance &&
          available
        ) {
          this.phase = 'approach'
          this.goal.copy(target)
          this.goal.y =
            this.profile === 'commuter' ? this.altitude : target.y + landing.takeoff_clearance * 0.5
        } else {
          this.immunity = false
          this.pick(points)
        }
        break
      }

      case 'approach':
        if (this.fly(dt, tier.speed * 0.4)) {
          this.phase = 'land'
          this.speed = 0
        }
        break

      case 'land':
        if (this.profile === 'drifter') {
          // Align with the median during descent, taking the shorter turn.
          const angle = roadAt(target).axis === 'x' ? Math.PI / 2 : 0
          const error = angle - this.yaw
          const correction = 0.5 * Math.atan2(Math.sin(2 * error), Math.cos(2 * error))
          this.yaw +=
            correction *
            Math.min(
              1,
              (landing.descent_speed * dt) /
                Math.max(0.001, this.p.y - target.y - skycraft.drifter.altitude_min),
            )
        }
        this.p.y = Math.max(
          target.y + landing.settle_altitude,
          this.p.y - landing.descent_speed * dt,
        )
        if (this.p.y === target.y + landing.settle_altitude) {
          this.phase = 'rest'
          this.wait =
            this.profile === 'commuter'
              ? MathUtils.lerp(landing.commuter_dwell_min, landing.commuter_dwell_max, rng())
              : MathUtils.lerp(landing.drifter_dwell_min, landing.drifter_dwell_max, rng())
        }
        break

      case 'rest':
        if ((this.wait -= dt) <= 0) {
          this.phase = 'rise'
          this.altitude = Math.max(
            this.p.y,
            MathUtils.lerp(tier.altitude_min, tier.altitude_max, rng()),
          )
          this.immunity = true
        }
        break

      case 'rise':
        this.p.y = Math.min(this.altitude, this.p.y + landing.takeoff_speed * dt)
        if (this.p.y === this.altitude) this.pick(points, true)
    }
  }
}

/**
 * Lift in metres that eases `craft` over nearby skywalks, motorway decks,
 * bridges, buildings and lamp heads. A roof approach stays above the street
 * network until directly over the pad, and pad selection reserves the
 * vertical column for landing gear, so landing phases need no lift.
 */
function flightClearance(world: World, craft: Craft) {
  if (craft.phase === 'land' || craft.phase === 'rise' || craft.phase === 'rest') return 0
  const { x, y, z } = craft.p,
    margin = worldgen.waterways.island_clearance
  const radius = (craft.profile === 'express' ? 5 : 3.6) * craft.scale
  let lift = 0
  const spacing = worldgen.roads.major_spacing
  const ridge = upland(Math.floor(x / spacing), Math.floor(z / spacing))
  if (ridge) {
    const gap = Math.max(Math.abs(x - ridge.x), Math.abs(z - ridge.z)) - worldgen.uplands.radius_m
    const above = ridge.bounds.max.y + core.graphics.waterways.island_tree_height[1] + radius
    lift = Math.max(0, above - y) * (1 - MathUtils.smoothstep(gap, radius, radius + margin))
  }

  if (craft.profile !== 'drifter')
    for (const { lines } of world.skyLinks ?? []) {
      const l = lines[0]
      const gap = Math.max(
        Math.abs(x - l.x) - l.width! / 2,
        l.z - l.length / 2 - z,
        z - l.z - l.run - l.length / 2,
      )
      if (gap < radius + margin)
        lift = Math.max(
          lift,
          (Math.max(l.y, l.y + l.rise) + 6 + radius - y) *
            (1 - MathUtils.smoothstep(gap, radius, radius + margin)),
        )
    }
  // Median drifters use the reserved undercroft below the lower street.
  if (craft.profile !== 'drifter')
    for (const c of world.courts ?? []) {
      const gap = Math.max(Math.abs(x - c.x) - 15, Math.abs(z - c.z) - c.reach - 10)
      if (gap < radius + margin)
        lift = Math.max(
          lift,
          (c.top + radius - y) * (1 - MathUtils.smoothstep(gap, radius, radius + margin)),
        )
    }
  // Clear the entire crown, including the moving car's approach to the gallery.
  for (const port of world.ports ?? []) {
    const c = worldgen.moonport
    const dx = Math.abs(x - port.x) - port.radius - c.pier_width_m
    const gap = Math.max(
      dx,
      Math.abs(z - port.z) - Math.max(port.halo, c.depth_m / 2 + c.gallery_m + c.car_length_m),
    )
    if (gap < radius + margin)
      lift = Math.max(
        lift,
        (port.roof + 6 + radius - y) * (1 - MathUtils.smoothstep(gap, radius, radius + margin)),
      )
    if (port.north !== undefined) {
      const railGap = Math.max(
        Math.abs(x - port.x) - Math.abs(c.tram_offset_m) - c.car_width_m,
        port.north - c.car_length_m - z,
        z - port.z,
      )
      if (railGap < radius + margin)
        lift = Math.max(
          lift,
          (port.bridge + 6 + radius - y) *
            (1 - MathUtils.smoothstep(railGap, radius, radius + margin)),
        )
    }
    const tramGap = Math.max(
      Math.abs(x - port.x - c.tram_offset_m) - c.car_width_m,
      port.z - z,
      z - port.dock - c.car_length_m,
    )
    if (tramGap < radius + margin)
      lift = Math.max(
        lift,
        (port.bridge + 5 + radius - y) *
          (1 - MathUtils.smoothstep(tramGap, radius, radius + margin)),
      )
  }
  for (const skywalk of world.skywalks ?? []) {
    const dx = Math.abs(x - skywalk.x)
    if (dx > radius + margin + hall.half) continue
    // Low traffic can pass under the roof link and the high bridge.
    // Ease over the shaft on both axes, including the approach to it.
    const clear = (gap: number, height: number) =>
      (height + radius - y) * (1 - MathUtils.smoothstep(gap, radius, radius + margin))
    const shaft =
      Math.max(
        Math.abs(x - skywalk.x - hall.lift),
        Math.abs(z - skywalk.z - hall.front - hall.car),
      ) - hall.car
    const station = Math.max(dx - hall.half, skywalk.z + hall.back - z, z - skywalk.z - 6.6)
    const roof = skywalk.levels[3]
    lift = Math.max(
      lift,
      clear(shaft, roof + hall.ceiling),
      clear(station, y + radius >= roof - 0.36 ? roof : rise * 2 + hall.ceiling),
    )
    if (skywalk.next && y + radius >= rise * 2 - 0.36) {
      const span = Math.max(
        dx - hall.link,
        skywalk.z + hall.front - z,
        z - skywalk.next.z - hall.back,
      )
      const market = skywalk.marketZ
      const gap =
        market === undefined
          ? span
          : Math.min(span, Math.max(dx - arcade.edge, Math.abs(z - market) - arcade.half))
      lift = Math.max(lift, clear(gap, rise * 2 + hall.ceiling))
      if (skywalk.highWalk) {
        const park = Math.max(
          dx - hall.link - 2.4,
          skywalk.z + hall.front - z,
          z - skywalk.next.z - hall.back,
        )
        lift = Math.max(lift, clear(Math.min(park, station), 3 * rise + hall.ceiling))
      }
    }
  }

  for (let i = firstOwner(x - radius - margin); i <= lastOwner(x + radius + margin); i++)
    for (let j = firstOwner(z - radius - margin); j <= lastOwner(z + radius + margin); j++) {
      const cell = world.cells.get(i + ',' + j)
      if (!cell) continue

      if (craft.profile === 'drifter')
        for (const { a, b } of cell.corridor) {
          // Keep low craft beneath the high deck. Lift over
          // low slip roads using the same envelope as street furniture.
          const height = Math.max(a.p.y, b.p.y)
          const low = Math.min(a.p.y, b.p.y) - worldgen.motorway.deck_m
          if (low > skycraft.drifter.altitude_max + skycraft.drifter.altitude_min) continue
          const distance = Math.hypot((a.p.x + b.p.x) / 2 - x, (a.p.z + b.p.z) / 2 - z)
          const span = a.half + 2
          lift = Math.max(
            lift,
            (height + skycraft.drifter.altitude_min - y) *
              (1 - MathUtils.smoothstep(distance, span + radius, span + radius + margin)),
          )
        }

      // Drifters fly below rooftops, so only bridges matter to them.
      const surfaces = craft.profile === 'drifter' ? bridgeSolids(cell) : cell.blocks
      for (const {
        box: { min, max },
      } of surfaces) {
        if (max.y + radius <= y) continue
        const gap = Math.max(min.x - x, x - max.x, min.z - z, z - max.z)
        lift = Math.max(
          lift,
          (max.y + radius - y) * (1 - MathUtils.smoothstep(gap, radius, radius + margin)),
        )
      }

      if (craft.profile === 'drifter')
        for (const lamp of cell.street?.lamps ?? []) {
          const gap = Math.hypot(x - lamp.x, z - lamp.z) - worldgen.street_lights.arm_reach
          const height = worldgen.street_lights.light_height + skycraft.render.wash_radius
          lift = Math.max(
            lift,
            (height - y) * (1 - MathUtils.smoothstep(gap, radius, radius + margin)),
          )
        }
    }
  return lift
}

/** The aircraft pool around the player, kept to the configured density and profile mix. */
export class AirTraffic {
  pool: Craft[] = []
  private points = new Destinations()

  /** Seconds since the last spawn check. */
  private elapsed = 0

  /** Next fleet ID for a newly created craft. */
  private sequence = 0

  /** Despawned craft per profile, reused before allocating new ones. */
  private reserve: Record<Profile, Craft[]> = { express: [], commuter: [], drifter: [] }

  private recycle(index: number) {
    const [craft] = this.pool.splice(index, 1)
    this.reserve[craft.profile].push(craft)
  }

  /**
   * Advance every craft by `dt` seconds around `center`. The `occupied` craft
   * carries the player: it is never recycled but still counts towards its profile's budget.
   */
  update(center: V, dt: number, world: World, occupied?: Craft) {
    this.elapsed += dt
    if (this.elapsed >= pool.spawn_check_interval) {
      this.elapsed %= pool.spawn_check_interval
      this.points.update(world, center)
      const count = Math.round(MathUtils.clamp(skycraft.density / 100, 0, 1) * pool.max_pool_size)
      for (const profile of profiles) {
        const budget = Math.round(count * skycraft.mix[profile])
        let active = occupied?.profile === profile ? 1 : 0
        for (let k = 0; k < this.pool.length; k++) {
          if (this.pool[k] === occupied || this.pool[k].profile !== profile) continue
          if (active >= budget) this.recycle(k--)
          else active++
        }
        // Enter gradually: at most four new craft per profile per check.
        for (let i = 0; i < Math.min(4, budget - active) && this.pool.length < count; i++) {
          const reused = this.reserve[profile].pop()
          if (reused) reused.spawn(center, this.points)
          this.pool.push(
            reused ?? new Craft(this.sequence++, profile, center, this.points, active + i),
          )
        }
      }
    }

    for (let i = this.pool.length - 1; i >= 0; i--) {
      const craft = this.pool[i]
      craft.lastYaw = craft.yaw
      if (
        craft !== occupied &&
        Math.hypot(craft.p.x - center.x, craft.p.z - center.z) > pool.despawn_radius
      )
        this.recycle(i)
      else if (craft.phase !== 'hover') {
        craft.advance(dt, this.points, this.pool)
        craft.lift = flightClearance(world, craft)
      }
    }
  }
}
