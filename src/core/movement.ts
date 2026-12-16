import { Vector3 as V, MathUtils, Euler } from 'three'
import type { Game } from './game.ts'
import { groundHeight, deckAt } from './terrain.ts'
import { physics, gameplay as cfg, tools, worldgen } from './config.ts'
const { movement: m, flight: f, jetpack: j, body } = physics,
  { zipline: z } = tools
const { clamp } = MathUtils,
  { fall_damage: fall } = cfg

function ride(game: Game, line: V[], dt: number, forward: number, run: boolean) {
  const last = line.length - 1
  const length = line[0].distanceTo(line[last])
  const i = Math.min(last - 1, Math.floor(game.index))
  const tangent = new V().subVectors(line[i + 1], line[i]).normalize()
  const dir = game.dir
  const input = forward * (tangent.x * dir.x + tangent.z * dir.z >= 0 ? 1 : -1)
  const acceleration = -tangent.y * z.gravity_slide_acceleration
  const boost = run ? z.run_speed_multiplier : 1
  const max = z.max_slide_speed * boost
  const hold = Math.min(0.49, z.anchor_hold_distance / length) * last
  const nearStart = game.index <= hold
  if (game.attachTime >= z.attach_transition_duration) {
    if (!input && (nearStart || game.index >= last - hold)) {
      game.speed = 0
      const offset = Math.min(hold, (z.anchor_hold_offset / length) * last)
      const target = nearStart ? offset : last - offset
      if (game.index !== target) {
        game.index = target
        game.attachFrom.copy(game.p)
        game.attachTime = 0
      }
    } else {
      if (input) {
        const angle = Math.asin(-tangent.y) * input
        const efficiency = Math.max(z.min_climb_efficiency, 1 - (Math.abs(angle) * 2) / Math.PI)
        const speed =
          angle > 0.1 ? z.climb_speed * boost * efficiency : angle > 0 ? max : z.climb_speed * boost
        const step = z.climb_acceleration * dt
        game.speed += clamp(input * speed - game.speed, -step, step)
      } else {
        game.speed += acceleration * dt
        if (Math.abs(acceleration) < 0.5) game.speed *= 0.98
      }
      game.speed = clamp(game.speed, -max, max)
      game.index = clamp(game.index + (dt * game.speed * last) / length, 0, last)
      if (game.index === 0 || game.index === last) game.speed = 0
    }
  }
  const k = Math.min(last - 1, Math.floor(game.index))
  game.p.lerpVectors(line[k], line[k + 1], game.index - k)
  game.p.y = Math.max(0, game.p.y - body.origin_height)
  game.attachTime += dt
  if (game.attachTime < z.attach_transition_duration)
    game.p.lerp(
      game.attachFrom,
      1 - MathUtils.smoothstep(game.attachTime, 0, z.attach_transition_duration),
    )
  game.velocity.setScalar(0)
  game.ground = false
}

export function move(game: Game, dt: number) {
  const key = (code: string) => Number(game.keys.has(code)),
    forward = key('KeyW') - key('KeyS'),
    right = key('KeyD') - key('KeyA'),
    run = game.keys.has('ShiftLeft') || game.keys.has('ShiftRight')
  const vel = game.velocity
  game.cooldown -= dt
  if (!game.flight && !game.ride && !game.detaching)
    game.ride = game.findCable(z.attachment_distance)
  const active = !!(forward || right)
  if (game.ride) ride(game, game.ride, dt, forward, run)
  else {
    const wish = new V(right, 0, -forward)
      .normalize()
      .applyEuler(new Euler(game.flight ? game.pitch : 0, game.yaw, 0, 'YXZ'))
    if (!game.detaching) {
      if (game.flight && !active) {
        const speed = vel.length()
        if (speed) vel.multiplyScalar(Math.max(0, 1 - (m.friction * dt) / speed))
      } else {
        const rate = (active ? m.acceleration : m.friction) * dt
        wish.multiplyScalar(
          game.flight
            ? f.speed * (run ? f.sprint_multiplier : 1)
            : run
              ? m.run_speed
              : m.walk_speed,
        )
        if (game.ground && !game.flight && game.p.y < 0)
          wish.multiplyScalar(worldgen.waterways.wading_speed_fraction)
        vel.x += clamp(wish.x - vel.x, -rate, rate)
        vel.z += clamp(wish.z - vel.z, -rate, rate)
        if (game.flight) vel.y += clamp(wish.y - vel.y, -rate, rate)
        else if (game.ground) {
          if (game.jumpPressed) vel.y = physics.jump.force
        } else if (key('Space') && game.energy > 0) {
          vel.y = Math.min(j.max_vertical_speed, vel.y + j.ascend_force * dt)
          game.energy = Math.max(
            0,
            game.energy - dt * j.energy_cost_per_second * game.difficulty.jet,
          )
        } else vel.y -= m.gravity * dt * (key('Space') ? j.hover_gravity_scale : 1)
      }
    }
    collide(game, dt)
  }
  if (game.flight && active) {
    game.flightDrain += dt * f.score_drain_rate * game.difficulty.damage
    const cost = Math.floor(game.flightDrain + 1e-9)
    game.flightDrain -= cost
    game.score = Math.max(0, game.score - cost)
  } else game.flightDrain = 0
  if (!key('Space') && vel.y >= 0)
    game.energy = Math.min(cfg.energy.max_energy, game.energy + dt * cfg.energy.regen_rate)
}

// Sweep the circular footprint along each axis. Vertical contacts use flat caps.
function collide(game: Game, dt: number) {
  const { p, velocity: vel } = game
  const { radius: r, height } = body
  const grounded = game.ground
  const thickness = worldgen.waterways.deck_thickness
  const oldDeck = deckAt(p.x, p.z)
  const under = oldDeck && p.y + height <= oldDeck.height(p.z) - thickness + 1e-6
  for (const axis of ['x', 'z'] as const) {
    if (!vel[axis]) continue
    const other = axis === 'x' ? 'z' : 'x'
    const before = p[axis]
    p[axis] += vel[axis] * dt
    // Step onto a ramp from the bank, or pass under the raised span.
    // Do not push a wading player up through the deck as the gap closes.
    const next = deckAt(p.x, p.z)
    if (
      next &&
      (under || !oldDeck) &&
      p.y + height > next.height(p.z) - thickness + 1e-6 &&
      next.height(p.z) > p.y + worldgen.waterways.wading_depth + body.radius
    ) {
      p[axis] = before
      vel[axis] = 0
      continue
    }
    for (const {
      box: { min, max },
    } of game.world.near) {
      if (p.y >= max.y || p.y + height <= min.y) continue
      const gap = Math.max(0, min[other] - p[other], p[other] - max[other])
      if (gap >= r) continue
      const margin = gap ? Math.sqrt(r * r - gap * gap) : r
      const edge = vel[axis] > 0 ? min[axis] - margin : max[axis] + margin
      if (vel[axis] > 0 ? before <= edge && p[axis] > edge : before >= edge && p[axis] < edge) {
        p[axis] = edge
        vel[axis] = 0
        break
      }
    }
  }
  const previous = p.y
  game.street.separate(game, previous)
  p.y += vel.y * dt
  const deck = deckAt(p.x, p.z)
  const ceiling = deck ? deck.height(p.z) - thickness : Infinity
  const below = !!deck && previous + height <= ceiling + 1e-6
  if (below && p.y + height > ceiling) {
    p.y = ceiling - height
    vel.y = 0
  }
  let floor = groundHeight(p.x, p.z, game.flight, below),
    roof: string | undefined
  for (const {
    box: { min, max },
    id,
  } of game.world.near) {
    if (p.y > max.y || p.y + height < min.y) continue
    const dx = Math.max(0, min.x - p.x, p.x - max.x)
    const dz = Math.max(0, min.z - p.z, p.z - max.z)
    if (dx * dx + dz * dz >= r * r - 1e-10) continue
    if (previous >= max.y && max.y > floor) {
      floor = max.y
      roof = id
    } else if (previous + height <= min.y && vel.y > 0) {
      p.y = min.y - height
      vel.y = 0
    }
  }
  floor = game.street.floor(game, previous, floor)
  // Follow descending grades without alternating between falling and walking.
  if (grounded && vel.y <= 0 && previous > 0 && previous - floor <= body.radius)
    p.y = Math.min(p.y, floor)
  game.ground = p.y <= floor
  if (!game.ground) return
  if (roof && !game.flight) game.climbed.add(roof)
  const excess = -vel.y - fall.velocity_threshold * game.difficulty.cap
  if (!grounded && excess > 0 && !game.flight && game.difficulty.damage) {
    game.cues.push('FallPenalty')
    game.combo = 1
    game.award(
      -Math.trunc(
        clamp(
          excess * fall.points_per_velocity * game.difficulty.damage,
          fall.min_penalty,
          fall.max_penalty,
        ),
      ),
    )
  }
  p.y = floor
  vel.y = 0
}
