import { landing as suspension } from './flightHeight.ts'
import { arcade, hall, rise } from './skywalks.ts'
import { bridgeSolids } from './viaduct.ts'
import { lineAt } from './rail.ts'
import { MathUtils, Vector3 as V } from 'three'
import { skycraft as cfg, worldgen } from './config.ts'
import { approachClearance } from './streetPlan.ts'
import { nearestRoad, nextRoad } from './roads.ts'
import { random, type World } from './world.ts'
import { Destinations, type Destination, type Profile } from './destinations.ts'

const { pool, landing, turn } = cfg
const profiles: Profile[] = ['express', 'commuter', 'drifter']
type Phase = 'cruise' | 'approach' | 'land' | 'rest' | 'rise' | 'return' | 'hover'
type Axis = 'x' | 'z'
const across = (axis: Axis) => (axis === 'x' ? 'z' : 'x')
const sign = (n: number) => (n >= 0 ? 1 : -1)
function roadAt(p: V) {
  const x = nearestRoad(p.x),
    z = nearestRoad(p.z)
  return Math.abs(p.z - z.position) <= Math.abs(p.x - x.position)
    ? { axis: 'x' as const, ...z }
    : { axis: 'z' as const, ...x }
}
type Lane = ReturnType<typeof roadAt> & { direction: number }
function offset(lane: Lane) {
  return (
    lane.position +
    (lane.axis === 'x' ? -1 : 1) *
      lane.direction *
      Math.min(turn.lane_offset_magnitude, lane.half - 0.5)
  )
}
function heading(lane: Lane) {
  return new V().setComponent(lane.axis === 'x' ? 0 : 2, lane.direction)
}
// Only the median of a straight avenue has room for a taxi between
// opposing lanes. Never settle over the zebra markings or on a turn.
export function medianPad(p: V) {
  const road = roadAt(p),
    cross = nearestRoad(p[road.axis])
  return (
    Math.abs(p.x - lineAt(p.x)) > cfg.render.wash_radius + cfg.turn.lane_offset_magnitude &&
    road.half === worldgen.roads.major_width / 2 &&
    road.position === p[across(road.axis)] &&
    Math.abs(p[road.axis] - cross.position) >
      cross.half + approachClearance + cfg.render.wash_radius
  )
}
export type Flight = { shuttle?: boolean; lift?: number; door?: number } & Pick<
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
const delta = new V()
export class Craft {
  p = new V()
  phase: Phase = 'cruise'
  speed = 0
  lastYaw = 0
  get length() {
    return (this.profile === 'express' ? 9 : this.profile === 'commuter' ? 6 : 5.16) * this.scale
  }
  get width() {
    return (this.profile === 'commuter' ? 2.54 : 2.26) * this.scale
  }
  get height() {
    return 2.1 * this.scale
  }
  get roof() {
    return this.p.y - suspension(this).drop + this.height / 2
  }
  hover() {
    // Bake the rendered suspension and obstacle lift into the manual position once.
    this.p.y -= suspension(this).drop
    this.phase = 'hover'
    this.pitch = this.lift = this.speed = 0
  }
  yaw = 0
  pitch = 0
  scale = 1
  hue = 0
  altitude = 0
  lift = 0
  private wait = 0
  private rng: () => number
  private immunity = false
  private destination!: Destination
  private lane?: Lane
  private goal = new V()
  private bend?: { center: V; from: V; to: V; radius: number; angle: number; next: Lane }
  private local = false
  readonly fleetId: number
  get landingHeight() {
    return this.destination?.point.y ?? 0
  }
  constructor(index: number, profile: Profile, center: V, points: Destinations, slot = Infinity) {
    this.profile = profile
    this.fleetId = index
    this.rng = random(index, 813)
    this.spawn(center, points)
    // Populate both directions at the starting junction before distant traffic arrives.
    if (profile === 'drifter' && slot < cfg.drifter.local_routes) {
      this.local = true
      this.speed = cfg.drifter.speed
      const axis = slot % 2 ? 'x' : 'z',
        perp = across(axis),
        direction = [1, -1, -1, 1][slot % 4]
      const lane: Lane = { axis, ...nearestRoad(center[perp]), direction }
      this.lane = lane
      this.p[axis] = center[axis] - direction * (32 + slot * 14)
      this.p[perp] = offset(lane)
      this.goal.copy(this.p)
      this.goal[axis] = center[axis] + direction * (35 + this.rng() * 50)
      this.phase = 'cruise'
      this.destination = { point: this.goal.clone(), landing: false }
      this.yaw = Math.atan2(this.goal.x - this.p.x, this.goal.z - this.p.z)
    }
  }
  profile: Profile
  spawn(center: V, points: Destinations) {
    const r = this.rng,
      tier = cfg[this.profile]
    const angle = r() * 2 * Math.PI
    this.scale = tier.base_scale * (1 + (r() * 2 - 1) * cfg.render.scale_jitter)
    this.hue = ((r() * 2 - 1) * cfg.render.accent_hue_jitter) / 360
    this.altitude = MathUtils.lerp(tier.altitude_min, tier.altitude_max, r())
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
  private pick(points: Destinations, join = false) {
    const d = points.pick(this.profile, this.rng, this.local)
    if (!d) return
    this.destination = d
    this.phase = 'cruise'
    this.bend = undefined
    if (this.profile === 'express') {
      this.goal.copy(d.point)
      return
    }
    if (join || !this.lane) {
      const road = roadAt(this.p)
      this.lane = { ...road, direction: sign(d.point[road.axis] - this.p[road.axis]) }
      this.goal.copy(this.p)
      this.goal[across(road.axis)] = offset(this.lane)
      this.goal.y = this.altitude
      this.phase = 'return'
    } else this.plan()
  }
  // Follow a road until the next connecting street. A target behind the
  // aircraft requires going around the block instead of reversing in place.
  private plan() {
    const lane = this.lane!,
      axis = lane.axis,
      perp = across(axis),
      target = this.destination.point
    const end = roadAt(target)
    this.goal.copy(this.p)
    this.goal.y = this.altitude
    if (
      end.axis === axis &&
      end.position === lane.position &&
      (target[axis] - this.p[axis]) * lane.direction >= 0
    ) {
      this.goal[axis] = target[axis]
      return
    }
    const minimum = turn.radius + turn.lane_offset_magnitude
    let cross = end.axis === perp ? end.position : nearestRoad(target[axis]).position
    if ((cross - this.p[axis]) * lane.direction <= minimum)
      cross = nextRoad(this.p[axis] + minimum * lane.direction, lane.direction)
    const next: Lane = {
      axis: perp,
      ...nearestRoad(cross),
      direction: sign(target[perp] - lane.position),
    }
    const from = heading(lane),
      to = heading(next)
    const radius = turn.radius
    this.goal[axis] = offset(next) - radius * lane.direction
    this.goal[perp] = offset(lane)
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
    const cap = dt * cfg[this.profile].acceleration
    this.speed += MathUtils.clamp(desired - this.speed, -cap, cap)
  }
  private fly(dt: number, speed: number) {
    const d = delta.subVectors(this.goal, this.p),
      length = d.length()
    this.accelerate(speed, dt)
    if (d.x * d.x + d.z * d.z > 0.001) this.yaw = Math.atan2(d.x, d.z)
    this.pitch = this.profile === 'express' ? Math.atan2(d.y, Math.hypot(d.x, d.z)) : 0
    if (length > 0) this.p.addScaledVector(d, Math.min(1, (this.speed * dt) / length))
    return this.p.distanceToSquared(this.goal) < 0.001
  }
  get occupiedPad() {
    return this.profile === 'drifter' &&
      this.phase !== 'hover' &&
      this.phase !== 'cruise' &&
      this.phase !== 'return'
      ? this.destination.point
      : undefined
  }
  advance(dt: number, points: Destinations, others: Craft[] = []) {
    if (!this.destination || dt <= 0) return
    const tier = cfg[this.profile],
      r = this.rng,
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
          const s = Math.sin(arc.angle),
            c = Math.cos(arc.angle)
          this.p
            .copy(arc.center)
            .addScaledVector(arc.from, s * arc.radius)
            .addScaledVector(arc.to, -c * arc.radius)
          this.yaw = Math.atan2(arc.from.x * c + arc.to.x * s, arc.from.z * c + arc.to.z * s)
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
                other.occupiedPad.distanceToSquared(target) < (2 * cfg.render.wash_radius) ** 2,
            ))
        if (!this.immunity && this.destination.landing && r() < tier.landing_chance && available) {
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
          const turn = 0.5 * Math.atan2(Math.sin(2 * error), Math.cos(2 * error))
          this.yaw +=
            turn *
            Math.min(
              1,
              (landing.descent_speed * dt) /
                Math.max(0.001, this.p.y - target.y - cfg.drifter.altitude_min),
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
              ? MathUtils.lerp(landing.commuter_dwell_min, landing.commuter_dwell_max, r())
              : MathUtils.lerp(landing.drifter_dwell_min, landing.drifter_dwell_max, r())
        }
        break
      case 'rest':
        if ((this.wait -= dt) <= 0) {
          this.phase = 'rise'
          this.altitude = Math.max(
            this.p.y,
            MathUtils.lerp(tier.altitude_min, tier.altitude_max, r()),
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

// A roof approach stays above the street network until directly over
// the pad. Pad selection reserves the vertical column for landing gear.
function flightClearance(world: World, c: Craft) {
  if (c.phase === 'land' || c.phase === 'rise' || c.phase === 'rest') return 0
  const { x, y, z } = c.p,
    margin = worldgen.waterways.island_clearance
  const size = worldgen.chunks.size
  const radius = (c.profile === 'express' ? 5 : 3.6) * c.scale
  let lift = 0
  for (const s of world.skywalks ?? []) {
    const dx = Math.abs(x - s.x)
    if (dx > radius + margin + hall.half) continue
    // Low traffic can pass under the roof link and the high bridge.
    // Ease over the shaft on both axes, including the approach to it.
    const clear = (gap: number, height: number) =>
      (height + radius - y) * (1 - MathUtils.smoothstep(gap, radius, radius + margin))
    const shaft =
      Math.max(Math.abs(x - s.x - hall.lift), Math.abs(z - s.z - hall.front - hall.car)) - hall.car
    const station = Math.max(dx - hall.half, s.z + hall.back - z, z - s.z - 6.6)
    const roof = s.levels[3]
    lift = Math.max(
      lift,
      clear(shaft, roof + hall.ceiling),
      clear(station, y + radius >= roof - 0.36 ? roof : rise * 2 + hall.ceiling),
    )
    if (s.next && y + radius >= rise * 2 - 0.36) {
      const span = Math.max(dx - hall.link, s.z + hall.front - z, z - s.next.z - hall.back)
      const market = s.marketZ
      const gap =
        market === undefined
          ? span
          : Math.min(span, Math.max(dx - arcade.edge, Math.abs(z - market) - arcade.half))
      lift = Math.max(lift, clear(gap, rise * 2 + hall.ceiling))
    }
  }
  for (
    let i = Math.floor((x - radius - margin) / size);
    i <= Math.floor((x + radius + margin) / size);
    i++
  )
    for (
      let j = Math.floor((z - radius - margin) / size);
      j <= Math.floor((z + radius + margin) / size);
      j++
    ) {
      const cell = world.cells.get(i + ',' + j)
      if (!cell) continue
      if (c.profile === 'drifter')
        for (const { a, b } of cell.corridor) {
          // Keep low craft beneath the high deck. Lift over
          // low slip roads using the same envelope as street furniture.
          const height = Math.max(a.p.y, b.p.y)
          const low = Math.min(a.p.y, b.p.y) - worldgen.motorway.deck_m
          if (low > cfg.drifter.altitude_max + cfg.drifter.altitude_min) continue
          const distance = Math.hypot((a.p.x + b.p.x) / 2 - x, (a.p.z + b.p.z) / 2 - z)
          const span = a.half + 2
          lift = Math.max(
            lift,
            (height + cfg.drifter.altitude_min - y) *
              (1 - MathUtils.smoothstep(distance, span + radius, span + radius + margin)),
          )
        }
      const surfaces = c.profile === 'drifter' ? bridgeSolids(cell) : cell.blocks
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
      if (c.profile === 'drifter')
        for (const p of cell.street?.lamps ?? []) {
          const gap = Math.hypot(x - p.x, z - p.z) - worldgen.street_lights.arm_reach
          const height = worldgen.street_lights.light_height + cfg.render.wash_radius
          lift = Math.max(
            lift,
            (height - y) * (1 - MathUtils.smoothstep(gap, radius, radius + margin)),
          )
        }
    }
  return lift
}
export class Traffic {
  pool: Craft[] = []
  private points = new Destinations()
  private elapsed = 0
  private sequence = 0
  private reserve: Record<Profile, Craft[]> = { express: [], commuter: [], drifter: [] }
  private recycle(index: number) {
    const [craft] = this.pool.splice(index, 1)
    this.reserve[craft.profile].push(craft)
  }
  update(center: V, dt: number, world: World, occupied?: Craft) {
    this.elapsed += dt
    if (this.elapsed >= pool.spawn_check_interval) {
      this.elapsed %= pool.spawn_check_interval
      this.points.update(world, center)
      const count = Math.round(MathUtils.clamp(cfg.density / 100, 0, 1) * pool.max_pool_size)
      for (const profile of profiles) {
        const budget = Math.round(count * cfg.mix[profile])
        let active = occupied?.profile === profile ? 1 : 0
        for (let k = 0; k < this.pool.length; k++) {
          if (this.pool[k] === occupied || this.pool[k].profile !== profile) continue
          if (active >= budget) this.recycle(k--)
          else active++
        }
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
