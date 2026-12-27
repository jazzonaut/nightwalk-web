// Player locomotion: walking, flight, jetpack, zipline riding and the swept collision that
// resolves the body against buildings, vehicles, trains, decks and interiors.

import { berthRails } from './sky-links.ts'
import { portRide } from './port-transit.ts'
import { carriageX, trainProgress } from './rail.ts'
import { streetElevation, gradeAlong } from './street-elevation.ts'
import { actions } from './actions.ts'
import { Euler, MathUtils, Vector3 } from 'three'

import { gameplay, physics, scenery, tools, worldgen } from './config.ts'
import { sidewalkTop } from './crosswalks.ts'
import type { Game } from './game.ts'
import { jamb } from './interior.ts'
import { carriageCount, carriageLength, lineAt, linePhase } from './rail.ts'
import { deckAt, localFloor } from './terrain.ts'
import { uplandAt, rimHeight } from './uplands.ts'
import { boxContact, type Contact } from './viaduct.ts'

const { movement, flight, jetpack, body } = physics
const { zipline } = tools
const { clamp } = MathUtils
const { fall_damage: fallDamage } = gameplay

/** Largest anchor hold as a fraction of the cable, so start and end holds never overlap. */
const MAX_HOLD_FRACTION = 0.49

/**
 * Climb angle in radians above which powered riding is scaled by climb efficiency. The angle
 * is `asin(tangent.y) * input`, so it is positive when moving uphill along the cable.
 */
const STEEP_CLIMB_RADIANS = 0.1

/** Slide acceleration in m/s² below which an unpowered rider is also damped each step. */
const FLAT_SLIDE_ACCELERATION = 0.5
const FLAT_SLIDE_DAMPING = 0.98

/** Aircraft further than this along either axis, in metres, cannot touch the player. */
const AIRCRAFT_CONTACT_RANGE_M = 8

/** Rail line proximity in metres within which the passing train is a solid. */
const TRAIN_CONTACT_RANGE_M = 5

/** Train collision box: centre height above the rail, width and height, in metres. */
const TRAIN_CENTRE_ABOVE_RAIL_M = 1.7
const TRAIN_WIDTH_M = 3.6
const TRAIN_HEIGHT_M = 3.4

/** How far in front of the doorway, between the jambs, the room floor still applies, in metres. */
const DOORSTEP_DEPTH_M = 0.25

/** 1 when `code` is held, else 0. */
function held(game: Game, code: string) {
  return Number(game.keys.has(code))
}

/** True when the player's body overlaps `box`, inflated by the body radius horizontally. */
function bodyOverlaps(p: Vector3, { box }: Contact) {
  return (
    p.y < box.max.y &&
    p.y + body.height > box.min.y &&
    p.x >= box.min.x - body.radius &&
    p.x <= box.max.x + body.radius &&
    p.z >= box.min.z - body.radius &&
    p.z <= box.max.z + body.radius
  )
}

/** Moves the player along a zipline: anchor holds, climbing, sliding and the attach ease. */
function ride(game: Game, line: Vector3[], dt: number, forward: number, run: boolean) {
  const last = line.length - 1
  const length = line[0].distanceTo(line[last])
  const segment = Math.min(last - 1, Math.floor(game.rideIndex))
  const tangent = new Vector3().subVectors(line[segment + 1], line[segment]).normalize()
  const view = game.dir
  const input = forward * (tangent.x * view.x + tangent.z * view.z >= 0 ? 1 : -1)
  const acceleration = -tangent.y * zipline.gravity_slide_acceleration
  const boost = run ? zipline.run_speed_multiplier : 1
  const maxSpeed = zipline.max_slide_speed * boost
  const hold = Math.min(MAX_HOLD_FRACTION, zipline.anchor_hold_distance / length) * last
  const nearStart = game.rideIndex <= hold

  if (game.attachTime >= zipline.attach_transition_duration) {
    if (!input && (nearStart || game.rideIndex >= last - hold)) {
      // Idle near an anchor: snap to the hold point.
      game.rideSpeed = 0
      const offset = Math.min(hold, (zipline.anchor_hold_offset / length) * last)
      const target = nearStart ? offset : last - offset
      if (game.rideIndex !== target) {
        game.rideIndex = target
        game.attachFrom.copy(game.position)
        game.attachTime = 0
      }
    } else {
      if (input) {
        // Powered riding climbs at climb speed, slower on steep pitches, and slides downhill.
        const climbAngle = Math.asin(tangent.y) * input
        const efficiency = Math.max(
          zipline.min_climb_efficiency,
          1 - (Math.abs(climbAngle) * 2) / Math.PI,
        )
        const speed =
          climbAngle > STEEP_CLIMB_RADIANS
            ? zipline.climb_speed * boost * efficiency
            : climbAngle > 0
              ? zipline.climb_speed * boost
              : maxSpeed
        const step = zipline.climb_acceleration * dt
        game.rideSpeed += clamp(input * speed - game.rideSpeed, -step, step)
      } else {
        game.rideSpeed += acceleration * dt
        if (Math.abs(acceleration) < FLAT_SLIDE_ACCELERATION) game.rideSpeed *= FLAT_SLIDE_DAMPING
      }
      game.rideSpeed = clamp(game.rideSpeed, -maxSpeed, maxSpeed)
      game.rideIndex = clamp(game.rideIndex + (dt * game.rideSpeed * last) / length, 0, last)
      if (game.rideIndex === 0 || game.rideIndex === last) game.rideSpeed = 0
    }
  }

  // Hang below the cable, easing in from where the player attached.
  const current = Math.min(last - 1, Math.floor(game.rideIndex))
  game.position.lerpVectors(line[current], line[current + 1], game.rideIndex - current)
  game.position.y = Math.max(0, game.position.y - body.origin_height)
  game.attachTime += dt
  if (game.attachTime < zipline.attach_transition_duration)
    game.position.lerp(
      game.attachFrom,
      1 - MathUtils.smoothstep(game.attachTime, 0, zipline.attach_transition_duration),
    )
  game.velocity.setScalar(0)
  game.ground = false
}

/** Advance movement by `dt` seconds. Return whether directional input is active. */
export function move(game: Game, dt: number) {
  const forward = held(game, actions.forward) - held(game, actions.back),
    right = held(game, actions.right) - held(game, actions.left),
    run = game.keys.has(actions.run) || game.keys.has('ShiftRight')
  const vel = game.velocity
  game.cooldown -= dt
  if (!game.flight && !game.riddenCable && !game.detaching)
    game.riddenCable = game.findCable(zipline.attachment_distance)
  const active = !!(forward || right)

  if (game.riddenCable) {
    // Drop off the cable if riding it would push the body into an obstacle.
    const start = game.position.clone()
    ride(game, game.riddenCable, dt, forward, run)
    const overlaps = (obstacle: Contact) => bodyOverlaps(game.position, obstacle)
    if (game.world.obstacles.some(overlaps)) {
      game.position.copy(start)
      game.riddenCable = undefined
      game.detaching = true
    }
  } else {
    const wish = new Vector3(right, 0, -forward)
      .normalize()
      .applyEuler(new Euler(game.flight ? game.pitch : 0, game.yaw, 0, 'YXZ'))
    if (!game.detaching && !game.wallRun.move(game, dt, forward > 0, run)) {
      if (game.flight && !active) {
        // Coasting in flight: friction on the full velocity, no gravity.
        const speed = vel.length()
        if (speed) vel.multiplyScalar(Math.max(0, 1 - (movement.friction * dt) / speed))
      } else {
        const rate = (active ? movement.acceleration : movement.friction) * dt
        wish.multiplyScalar(
          game.flight
            ? flight.speed * (run ? flight.sprint_multiplier : 1)
            : run
              ? movement.run_speed
              : movement.walk_speed,
        )
        // Walking speed is measured along the incline, not in map distance.
        if (game.ground && !game.flight && active) {
          const speed = wish.length()
          if (speed > 0)
            wish.divideScalar(
              Math.hypot(
                1,
                gradeAlong(game.position.x, game.position.z, wish.x / speed, wish.z / speed),
              ),
            )
        }
        // Keep scoped strafing proportional to the visible field of view.
        if (game.range) wish.divideScalar(game.range.zoom)
        if (game.ground && !game.flight && game.position.y < -worldgen.waterways.water_drop_m)
          wish.multiplyScalar(worldgen.waterways.wading_speed_fraction)
        vel.x += clamp(wish.x - vel.x, -rate, rate)
        vel.z += clamp(wish.z - vel.z, -rate, rate)

        // Vertical: steer in flight, jump on the ground, otherwise jetpack or fall.
        if (game.flight) vel.y += clamp(wish.y - vel.y, -rate, rate)
        else if (game.ground) {
          if (game.jumpPressed) vel.y = physics.jump.force
        } else if (!game.walkingOnly && held(game, actions.jump) && game.energy > 0) {
          vel.y = Math.min(jetpack.max_vertical_speed, vel.y + jetpack.ascend_force * dt)
          game.energy = Math.max(
            0,
            game.energy - dt * jetpack.energy_cost_per_second * game.difficulty.jetpackCost,
          )
        } else
          vel.y -=
            movement.gravity *
            dt *
            (!game.walkingOnly && held(game, actions.jump) ? jetpack.hover_gravity_scale : 1)
      }
    }
    collide(game, dt)
    game.wallRun.afterSweep(game)
  }

  // Active flight drains whole points from the score.
  if (game.flight && active) {
    game.flightDrain += dt * flight.score_drain_rate * game.difficulty.damage
    const cost = Math.floor(game.flightDrain + 1e-9)
    game.flightDrain -= cost
    game.score = Math.max(0, game.score - cost)
  } else game.flightDrain = 0
  if (!held(game, actions.jump) && vel.y >= 0)
    game.energy = Math.min(
      gameplay.energy.max_energy,
      game.energy + dt * gameplay.energy.regen_rate,
    )
  return active
}

/**
 * Adds a moving solid to the contact list and, if the player already overlaps it, pushes the
 * player out along the shallower horizontal axis.
 */
function addMovingContact(contacts: Contact[], p: Vector3, contact: Contact) {
  const radius = body.radius
  contacts.push(contact)
  const { min, max } = contact.box
  if (
    p.y >= max.y ||
    p.y + body.height <= min.y ||
    p.x <= min.x - radius ||
    p.x >= max.x + radius ||
    p.z <= min.z - radius ||
    p.z >= max.z + radius
  )
    return
  const x = p.x < (max.x + min.x) / 2 ? min.x - radius : max.x + radius,
    z = p.z < (max.z + min.z) / 2 ? min.z - radius : max.z + radius
  if (Math.abs(p.x - x) < Math.abs(p.z - z)) p.x = x
  else p.z = z
}

const nearbyContacts: Contact[] = []
function gather(game: Game, p: Vector3, dt: number) {
  const vel = game.velocity,
    radius = body.radius
  // Gather contacts: nearby structure, the open room's interior in place of its block, lifts
  // and stairs, obstacles in sweep range, aircraft and the passing train.
  const close = nearbyContacts
  close.length = 0
  for (const block of game.world.near) close.push(block)
  for (const ledge of game.world.ledges) close.push(ledge)
  const room = game.room
  if (room?.passable) {
    const blockIndex = close.indexOf(room.block)
    if (blockIndex >= 0) close.splice(blockIndex, 1, ...room.contacts)
  }
  game.vertical.contacts(game, close, dt, p)
  portRide(game, close, dt, p)
  berthRails(game.world.courts, game.world.skyLinks, p, close)
  for (const hit of game.world.obstacles) {
    const { min, max } = hit.box
    if (
      p.x < min.x - radius - Math.abs(vel.x * dt) ||
      p.x > max.x + radius + Math.abs(vel.x * dt) ||
      p.z < min.z - radius - Math.abs(vel.z * dt) ||
      p.z > max.z + radius + Math.abs(vel.z * dt)
    )
      continue
    close.push(hit)
  }
  for (const craft of game.aircraft.pool) {
    if (
      Math.abs(craft.p.x - p.x) > AIRCRAFT_CONTACT_RANGE_M ||
      Math.abs(craft.p.z - p.z) > AIRCRAFT_CONTACT_RANGE_M
    )
      continue
    const sin = Math.abs(Math.sin(craft.yaw)),
      cos = Math.abs(Math.cos(craft.yaw))
    addMovingContact(
      close,
      p,
      boxContact(
        craft.p.x,
        craft.roof - craft.height / 2,
        craft.p.z,
        sin * craft.length + cos * craft.width,
        craft.height,
        cos * craft.length + sin * craft.width,
      ),
    )
  }
  const rail = lineAt(p.x)
  if (Math.abs(p.x - rail) < TRAIN_CONTACT_RANGE_M + worldgen.rail.bend_m) {
    const { train_speed, train_interval, rail_height } = scenery.blocks
    const phase = trainProgress(game.railTime) + rail * linePhase
    const repeat = train_speed * train_interval
    const middle = phase + repeat * Math.round((p.z - phase) / repeat)
    for (let i = 0; i < carriageCount; i++) {
      const centre = middle + (i - (carriageCount - 1) / 2) * carriageLength
      if (Math.abs(p.z - centre) > carriageLength) continue
      // Short contact strips follow the rigid chord, not the curved rail underneath.
      const step = carriageLength / 4
      for (let j = 0; j < 4; j++) {
        const z = centre - carriageLength / 2 + (j + 0.5) * step
        addMovingContact(
          close,
          p,
          boxContact(
            carriageX(rail, centre, z, repeat),
            rail_height + TRAIN_CENTRE_ABOVE_RAIL_M,
            z,
            TRAIN_WIDTH_M,
            TRAIN_HEIGHT_M,
            step,
          ),
        )
      }
    }
  }

  return close
}

const probe = new Vector3()
/** Test a teleport destination in metres against the same contacts as player motion. */
export function canStand(game: Game, p: Vector3) {
  const land = uplandAt(p.x, p.z)
  if (land && p.y + body.height > worldgen.uplands.clearance_m && p.y < land.height(p.x, p.z))
    return false
  const contacts = gather(game, probe.copy(p), 0)
  if (!probe.equals(p)) return false
  for (const {
    box: { min, max },
  } of contacts) {
    if (p.y >= max.y || p.y + body.height <= min.y) continue
    const x = Math.max(0, min.x - p.x, p.x - max.x)
    const z = Math.max(0, min.z - p.z, p.z - max.z)
    if (x * x + z * z < body.radius ** 2 - 1e-10) return false
  }
  const traffic = game.street.traffic
  for (const fleet of [
    traffic.cars,
    traffic.parked,
    traffic.express.cars,
    traffic.transit.shuttles,
  ])
    for (const car of fleet) {
      if (
        p.y >= car.roof ||
        p.y + body.height <= car.p.y ||
        Math.abs(p.x - car.p.x) > car.length ||
        Math.abs(p.z - car.p.z) > car.length
      )
        continue
      const local = car.local(p)
      if (
        Math.abs(local.x) < car.width / 2 + body.radius &&
        Math.abs(local.z) < car.length / 2 + body.radius
      )
        return false
    }
  return true
}

/**
 * Sweeps the circular footprint along each horizontal axis, then resolves vertical contacts
 * with flat caps, landing and fall damage. Contacts without an `id` use the taller eye
 * clearance; building contacts keep the original body capsule.
 */
function collide(game: Game, dt: number) {
  const { position: p, velocity: vel } = game
  const { radius, height } = body
  // Protect the first-person eye under suspended structures.
  const clearance = Math.max(height, game.eyeHeight + radius / 4)
  const grounded = game.ground
  const oldDatum = streetElevation(p.x, p.z)

  const close = gather(game, p, dt)
  const room = game.room
  // Horizontal sweep, one axis at a time.
  const thickness = worldgen.waterways.deck_thickness
  const vault = worldgen.uplands.clearance_m
  const oldDeck = deckAt(p.x, p.z)
  const under = oldDeck && p.y + height <= oldDeck.height(p.z) - thickness + 1e-6
  for (const axis of ['x', 'z'] as const) {
    if (!vel[axis]) continue
    const other = axis === 'x' ? 'z' : 'x'
    const before = p[axis]
    const forward = vel[axis] > 0
    p[axis] += vel[axis] * dt
    // Step onto a ramp from the bank, or pass under the raised span. Do not push a wading
    // player up through the deck as the gap closes.
    const next = deckAt(p.x, p.z)
    // Entering from a cut must hit the retaining face, not snap up to its crest.
    const ridge = p.y + clearance > vault + 1e-6 ? uplandAt(p.x, p.z) : undefined
    if (
      ridge &&
      p.y < ridge.height(p.x, p.z) - radius &&
      (p.y < rimHeight || !ridge.contains(axis === 'x' ? before : p.x, axis === 'z' ? before : p.z))
    ) {
      p[axis] = before
      vel[axis] = 0
      continue
    }
    if (
      next &&
      (under || !oldDeck) &&
      p.y + height > next.height(p.z) - thickness + 1e-6 &&
      next.height(p.z) >
        p.y + worldgen.waterways.water_drop_m + worldgen.waterways.wading_depth + body.radius
    ) {
      p[axis] = before
      vel[axis] = 0
      continue
    }
    for (const {
      box: { min, max },
      grade,
      id,
    } of close) {
      if (grade && grounded && p.y >= max.y - radius) continue
      if (p.y >= max.y || p.y + (id === undefined ? clearance : height) <= min.y) continue
      const gap = Math.max(0, min[other] - p[other], p[other] - max[other])
      if (gap >= radius) continue
      const margin = gap ? Math.sqrt(radius * radius - gap * gap) : radius
      const edge = forward ? min[axis] - margin : max[axis] + margin
      if (forward ? before <= edge && p[axis] > edge : before >= edge && p[axis] < edge) {
        p[axis] = edge
        vel[axis] = 0
      }
    }
  }

  // Vertical: deck ceilings, then the floor from terrain, room, contacts and street.
  // Airborne bodies keep their absolute altitude over a changing street datum.
  if (game.flight || !grounded) p.y += oldDatum - streetElevation(p.x, p.z)
  const previous = p.y
  game.street.separate(game, previous)
  p.y += vel.y * dt
  const deck = deckAt(p.x, p.z)
  const ceiling = deck ? deck.height(p.z) - thickness : Infinity
  if (previous + clearance <= vault + 1e-6 && p.y + clearance > vault && uplandAt(p.x, p.z)) {
    p.y = vault - clearance
    vel.y = 0
  }
  const below = !!deck && previous + height <= ceiling + 1e-6
  if (below && p.y + height > ceiling) {
    p.y = ceiling - height
    vel.y = 0
  }
  let floor = localFloor(p.x, p.z, game.flight, below, previous),
    roof: string | undefined
  if (game.world.marketRows.length) floor = Math.max(floor, game.world.marketGround(p.x, p.z))
  if (game.world.lakes.length) floor = Math.max(floor, game.world.lakeGround(p.x, p.z))
  if (room?.passable) {
    const across = room.across(p),
      inward = room.inward(p)
    if (
      inward <= room.depth &&
      across >= room.left &&
      across <= room.right &&
      (inward >= 0 || (inward >= -DOORSTEP_DEPTH_M && Math.abs(across) < jamb))
    )
      floor = Math.max(floor, sidewalkTop)
  }
  for (const {
    box: { min, max },
    id,
    grade,
  } of close) {
    const head = id === undefined ? clearance : height
    const low = Math.min(p.y, previous) - (grade && grounded && vel.y <= 0 ? radius : 0)
    if (low > max.y || Math.max(previous, p.y) + head < min.y) continue
    const dx = Math.max(0, min.x - p.x, p.x - max.x)
    const dz = Math.max(0, min.z - p.z, p.z - max.z)
    if (dx * dx + dz * dz >= radius * radius - 1e-10) continue
    if ((previous >= max.y || (grade && grounded && previous >= max.y - radius)) && max.y > floor) {
      floor = max.y
      roof = id
    } else if (previous + head <= min.y && p.y + head > min.y) {
      p.y = min.y - head
      vel.y = 0
    }
  }
  floor = game.street.floor(game, previous, floor)

  // Follow descending grades without alternating between falling and walking.
  if (grounded && vel.y <= 0 && previous > 0 && previous - floor <= body.radius)
    p.y = Math.min(p.y, floor)
  game.ground = p.y <= floor
  if (!game.ground) return

  // Landed: record climbed roofs and charge for hard falls.
  if (roof && !game.flight) game.climbed.add(roof)
  const excess = -vel.y - fallDamage.velocity_threshold * game.difficulty.ceiling
  if (!grounded && excess > 0 && !game.flight && game.difficulty.damage) {
    game.cues.push('FallPenalty')
    game.combo = 1
    game.award(
      -Math.trunc(
        clamp(
          excess * fallDamage.points_per_velocity * game.difficulty.damage,
          fallDamage.min_penalty,
          fallDamage.max_penalty,
        ),
      ),
    )
  }
  p.y = floor
  vel.y = 0
}
