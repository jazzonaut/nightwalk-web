// In-game heads-up display: score and popups, fuel meter, mode
// banner, vehicle and transit readouts, contextual key hints and FPS.
// Elements are looked up once; text only changes when its value changes.

import { createHealthDisplay } from './health.ts'
import { createEquipment, utilityHint } from './equipment.ts'
import { clickAction } from '../core/interactions.ts'
import type { Platform } from '../core/transit.ts'
import { timestep, type Game } from '../core/game.ts'
import { magnification } from '../core/ridge-lookout.ts'
import { floorNames } from '../core/skywalks.ts'
import { core, gameplay, roadTraffic, controlSettings, scenery, worldgen } from '../core/config.ts'
import { courtKit } from '../core/sky-courts.ts'
import { isGarageVehicle } from '../core/motor.ts'
import { portHint } from '../core/port-transit.ts'
import { actions, hintTemplate, hintKey, expandHint, drivingHint } from './controls.ts'

type Focus = ReturnType<Game['street']['focus']>

const byId = (id: string) => document.getElementById(id)!

const hud = byId('hud'),
  optics = byId('valley-optics'),
  valleyBearing = byId('valley-bearing'),
  score = byId('score'),
  popups = byId('popups'),
  fps = byId('fps'),
  mode = byId('mode'),
  hint = byId('hint'),
  points = byId('points'),
  combo = byId('combo'),
  fuelPanel = byId('fuel'),
  fuelValue = byId('fuel-value'),
  objective = byId('objective'),
  gear = byId('gear'),
  thread = byId('thread'),
  gravityWell = byId('gravity-well'),
  parkour = byId('wall-run'),
  updateEquipment = createEquipment(hud),
  updateCityHealth = createHealthDisplay(hud),
  notice = byId('notice')

const board = byId('transit')
const boardHeading = board.querySelector('strong')!
const boardArrival = board.querySelector('span')!

/** Arrows for eight compass sectors, clockwise from straight ahead. */
const arrows = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖']

/** Number of blocks in each segmented meter. */
const meterSegments = 8

/** Most score popups kept on screen at once. */
const maxPopups = 12

/** Seconds the mode banner stays on screen, fading out over the last second. */
const modeBannerSeconds = 4

/** Seconds over which consecutive score losses merge into one popup. */
const lossMergeSeconds = 0.25

const kmPerMile = 1.609344

const numberFormat = new Intl.NumberFormat('en-US')

/** Set text only when it changes, to avoid needless layout work. */
function text(node: HTMLElement, value: string) {
  if (node.textContent !== value) node.textContent = value
}

let lastHint = '',
  lastLabel = ''

/**
 * Show a hint template as groups of text and keycaps. A bullet separates
 * groups so each key wraps with its label. Rebuilds only when the template
 * or the bound key labels change.
 */
function showHint(template: string) {
  const label = expandHint(template)
  if (template === lastHint && label === lastLabel) return
  lastHint = template
  lastLabel = label
  hint.replaceChildren()
  if (!template) return
  for (const part of template.split(/[•·]/)) {
    const group = document.createElement('span')
    // Odd parts of the split are action placeholder names.
    for (const [i, value] of part
      .trim()
      .split(/\{(\w+)\}/)
      .entries()) {
      if (i % 2 === 0) {
        const mouse =
          i === 0 &&
          /^(Ctrl \+ right click|Ctrl \+ click|Right click|Middle click|Click|Wheel|Mouse)\b/.exec(
            value,
          )
        if (mouse) {
          const button = document.createElement('kbd')
          button.textContent = mouse[0]
          group.append(button, value.slice(mouse[0].length))
        } else group.append(value)
        continue
      }
      const key = document.createElement('kbd')
      key.dataset.action = value
      key.textContent = hintKey(value)
      group.append(key)
    }
    hint.append(group)
  }
}

/** Arrow pointing from the player's view towards a point on the ground plane. */
function bearing(game: Game, point: { x: number; z: number }) {
  const angle = Math.atan2(point.x - game.position.x, game.position.z - point.z) + game.yaw
  return arrows[((Math.round((angle * 4) / Math.PI) % 8) + 8) % 8]
}

// The city board uses real kerbs for the transfer, and numbers the public
// streets in the same storeys as the station plan.
function courtBoard(game: Game) {
  const p = game.position
  for (const c of game.world.courts) {
    if (
      Math.abs(p.x - c.x) > courtKit.edge + 0.5 ||
      Math.abs(p.z - c.z) > c.reach + courtKit.half + courtKit.depth + 4
    )
      continue
    const atStreet =
      p.y < 1 &&
      Math.abs(p.x - c.x + courtKit.lift) < 3 &&
      Math.abs(Math.abs(p.z - c.z) - c.reach - courtKit.half - courtKit.depth / 2) < 6
    const floor = Math.round(p.y / worldgen.facades.floor_height)
    const level =
      Math.abs(p.y - c.market) < 0.35
        ? 'Market'
        : Math.abs(p.y - c.upper) < 0.35
          ? 'High gardens'
          : c.middle && Math.abs(p.y - c.middle) < 0.35
            ? 'Lantern Row'
            : ''
    if (!atStreet && !level) continue
    board.hidden = false
    board.style.setProperty('--route', '#85e3d2')
    text(boardHeading, 'S30  ·  ' + c.name)
    if (atStreet) {
      const next = game.street.traffic.transit.closest(p)
      text(
        boardArrival,
        next
          ? 'Change for ' +
              next.line +
              '  ' +
              bearing(game, next.kerb) +
              '  ' +
              Math.ceil(next.kerb.distanceTo(p)) +
              ' m'
          : 'Boulevard',
      )
    } else {
      const kind =
        level === 'High gardens'
          ? 'Sky lift'
          : level === 'Lantern Row'
            ? 'Local lift'
            : 'Street lift'
      const target = c.lines.find((l) => l.kind === kind && p.z < c.z === l.z < c.z)!
      text(
        boardArrival,
        'L' +
          floor +
          '  ·  ' +
          level +
          '  ·  ' +
          target.kind +
          ' ' +
          bearing(game, target) +
          ' ' +
          Math.ceil(Math.hypot(p.x - target.x, p.z - target.z)) +
          ' m',
      )
    }
    return true
  }
  return false
}

/**
 * Update the transit board for the current shuttle, bus or nearby stop and
 * return the matching hint template, or '' when there is none.
 */
function publicTransport(game: Game, lookedAt?: Platform) {
  const street = game.street
  const { air, publicBus: bus, waiting } = street
  const lines = street.lines
  const port = street.portGuide
  if (port && !street.aboard && !game.overheadView) {
    board.hidden = false
    board.style.setProperty('--route', '#ffc58a')
    text(boardHeading, port.line + '  ·  ' + port.name)
    text(
      boardArrival,
      bearing(game, port.p) + ' ' + Math.ceil(port.p.distanceTo(game.position)) + ' m',
    )
    return port.line === 'P04' ? '{run} + {transit}  Next route' : '{run} + {transit}  Hide guide'
  }
  const guide = street.guide(game.position)
  if (
    !guide &&
    !street.aboard &&
    !game.flight &&
    !game.overheadView &&
    !lines.guide &&
    !lines.queued &&
    courtBoard(game)
  )
    return ''
  const nearest = lines.nearby(game.position)
  const landing =
    lines.ride?.from ??
    (!street.aboard && !guide && !game.overheadView ? (lines.guide ?? nearest) : undefined)
  if (landing) {
    board.hidden = false
    board.style.setProperty('--route', landing.line === 'F01' ? '#ffc58a' : '#88faff')
    text(boardHeading, landing.line === 'F01' ? 'F01  ·  River crossing' : 'R03  ·  Night express')
    if (
      !lines.ride &&
      landing.p.distanceToSquared(game.position) > roadTraffic.platform_radius ** 2
    ) {
      text(
        boardArrival,
        bearing(game, landing.p) + ' ' + Math.ceil(landing.p.distanceTo(game.position)) + ' m',
      )
      return hintTemplate('next_service')
    }
    text(
      boardArrival,
      lines.ride ? 'Exit on arrival' : lines.queued ? 'Waiting to board' : 'Passenger entrance',
    )
    return lines.ride
      ? 'Look around  •  Exit on arrival'
      : lines.queued
        ? '{board} Leave queue'
        : '{board} Board ' + landing.line
  }
  const local = street.nearbyStop(game.position)
  const stop = guide ?? local ?? lookedAt
  const near = local && stop?.id === local.id
  board.hidden = !!(game.overheadView || (!air && !bus && (!stop || street.seat || street.sky)))
  if (board.hidden) return ''

  const line = air ? 'A02' : bus ? bus.coach : stop!.line
  const accent = line === 'A02' ? scenery.fleet.shuttle_route_color : scenery.fleet.bus_route_color
  if (board.style.getPropertyValue('--route') !== accent) board.style.setProperty('--route', accent)

  if (air) {
    text(boardHeading, 'A02  ·  ' + air.stops[air.index].heading + 'bound')
    text(
      boardArrival,
      air.at
        ? 'Departs in ' + Math.ceil(roadTraffic.dwell_seconds - air.clock) + ' s'
        : 'Landing in ' + Math.ceil(air.eta(air.next)) + ' s',
    )
    return hintTemplate(air.at ? 'leave_shuttle' : 'shuttle_arrival')
  }

  if (bus) {
    const at = street.busAt(bus),
      next = street.nextBusStop(bus)
    text(
      boardHeading,
      bus.coach +
        '  ·  ' +
        (bus.coach === 'C01'
          ? 'Local loop'
          : bus.coach === 'X09'
            ? bus.lane.X > 0
              ? 'East express'
              : 'West express'
            : bus.coach === 'M05'
              ? bus.lane.X > 0
                ? 'Market east'
                : 'Market west'
              : bus.lane.Z > 0
                ? 'Southbound'
                : 'Northbound'),
    )
    text(
      boardArrival,
      at
        ? 'Doors open  ·  ' + Math.ceil(bus.dwell) + ' s'
        : (street.stopRequested ? 'Stop requested' : 'Next stop') +
            (next ? '  ·  ' + Math.round(next.p.distanceTo(game.position)) + ' m' : ''),
    )
    const status = drivingHint(
      at ? 'alight' : street.stopRequested ? 'cancel_stop' : 'request_stop',
    )
    return hintTemplate('bus', { status })
  }

  if (!stop) return ''
  const shuttle = street.shuttle(stop),
    incoming = street.bus(stop)
  const ready = shuttle?.at?.id === stop.id || (incoming && street.busAt(incoming)?.id === stop.id)
  const info = ready
    ? 'Boarding'
    : shuttle
      ? 'Arrives in ' + Math.ceil(shuttle.eta(stop)) + ' s'
      : incoming
        ? 'Bus  ' + Math.round(incoming.p.distanceTo(stop.p)) + ' m away'
        : 'Awaiting dispatch'
  text(boardHeading, line + '  ·  ' + stop.heading + 'bound')
  text(
    boardArrival,
    (near
      ? ''
      : bearing(game, stop.kerb) +
        ' ' +
        Math.ceil(stop.kerb.distanceTo(game.position)) +
        ' m   ·   ') + info,
  )
  if (near) {
    const status = drivingHint(waiting ? 'leave_queue' : ready ? 'board_now' : 'join_queue')
    return hintTemplate('platform', { status })
  }
  if (local) return hintTemplate('transfer', { line: local.line })
  if (guide)
    return hintTemplate(
      line === 'N07' ? 'find_shuttle' : line === 'A02' ? 'hide_guide' : 'next_service',
    )
  return hintTemplate('approach_stop', { line })
}

/**
 * Turn the element `id` into an accessible segmented meter. Returns a setter
 * taking a 0 to 1 value and whether the meter should pulse.
 */
function indicator(id: string) {
  const bar = byId(id)
  bar.className = 'segments'
  bar.setAttribute('role', 'meter')
  bar.setAttribute('aria-valuemin', '0')
  bar.setAttribute('aria-valuemax', String(meterSegments))
  const blocks = Array.from({ length: meterSegments }, () =>
    bar.appendChild(document.createElement('i')),
  )
  return (value: number, pulse: boolean) => {
    const count = Math.round(value * meterSegments)
    if (bar.getAttribute('aria-valuenow') !== String(count)) {
      bar.setAttribute('aria-valuenow', String(count))
      blocks.forEach((block, i) => block.classList.toggle('lit', i < count))
    }
    bar.classList.toggle('pulse', pulse)
  }
}

const fuelMeter = indicator('power')

/** Float a score change near the counter. Removed when its animation ends. */
function popup(delta: number) {
  const label = document.createElement('b')
  label.textContent = (delta > 0 ? '+' : '') + numberFormat.format(delta)
  label.className = delta < 0 ? 'loss' : ''
  label.style.left = 124 + Math.random() * 24 + 'px'
  label.style.top = 52 + Math.random() * 16 + 'px'
  popups.append(label)
  if (popups.childElementCount > maxPopups) popups.firstElementChild!.remove()
  label.onanimationend = (event) => {
    if (event.animationName === 'float') label.remove()
  }
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) setTimeout(() => label.remove(), 3000)
}

// State that resets whenever a new Game starts.
let lastGame: Game | undefined,
  /** Score currently shown by the counting animation. */
  displayed = 0,
  /** Score the counter is moving towards. */
  target = 0,
  /** Accumulated loss waiting to be shown as one popup. */
  loss = 0,
  /** Game time at which the accumulated loss is shown. */
  lossUntil = 0,
  previousMode = 'Walk',
  modeUntil = 0
let frames = 0,
  fpsStart = 0,
  lastTime = 0

/** Hint for the equipped tool, or `fallback` when no tool hint applies. */
function toolHint(game: Game, fallback: string) {
  if (game.vertical.riding) return fallback
  return utilityHint(game) || fallback
}

/** Clear popups and counters when a new Game starts. */
function resetForGame(game: Game, now: number) {
  lastGame = game
  popups.replaceChildren()
  displayed = target = loss = modeUntil = frames = lastTime = 0
  fpsStart = now
  previousMode = 'Walk'
  mode.textContent = ''
  fps.textContent = 'FPS: --'
}

/** Average frames per second over roughly one-second windows. */
function updateFps(now: number) {
  // Ignore the menu interval and the first GPU upload when starting or resuming.
  if (frames === 0 || now - fpsStart > 1500) {
    fpsStart = now
    frames = 0
  }
  frames++
  if (now - fpsStart >= 1000) {
    text(fps, 'FPS: ' + Math.round((frames * 1000) / (now - fpsStart)))
    fpsStart = now
    frames = 0
  }
}

/** Score counter, combo and popups. Hidden in difficulties without rewards. */
function updateScore(game: Game) {
  const scored = !!game.difficulty.reward
  points.hidden = !scored
  if (!scored) {
    text(score, '')
    return
  }

  const delta = game.score - target
  target = game.score
  if (delta > 0) popup(delta)
  if (delta < 0) {
    loss += delta
    lossUntil = game.time + lossMergeSeconds
  }
  if (loss && game.time >= lossUntil) {
    popup(loss)
    loss = 0
  }

  // Apply Godot's tenth-of-the-gap count at the simulation rate.
  for (let n = Math.round((game.time - lastTime) / timestep); n > 0 && displayed !== target; n--) {
    const gap = target - displayed
    displayed +=
      Math.sign(gap) * Math.min(Math.abs(gap), Math.max(1, Math.floor(Math.abs(gap) / 10)))
  }
  text(score, numberFormat.format(displayed))
  text(combo, game.combo > 1 ? '×' + game.combo.toFixed(1) : '')
}

/** Jetpack fuel as a fraction of capacity. */
function updateMeters(game: Game) {
  const power = game.energy / gameplay.energy.max_energy
  fuelPanel.hidden = !game.flight && power >= 1
  text(fuelValue, Math.round(power * 100) + '%')
  fuelMeter(power, power > 0 && power <= 0.33)
}

/** Display name of the current movement or vehicle mode. */
function modeName(game: Game) {
  const { sky, air, seat } = game.street
  if (sky) return sky.piloting ? 'Piloting' : sky.craft.phase === 'hover' ? 'Hovering' : 'Passenger'
  if (air) return 'Air shuttle'
  if (seat) return seat.drive ? 'Driving' : 'Passenger'
  if (game.overheadView) return "Bird's Eye"
  if (game.riddenCable) return 'Riding'
  if (game.flight) return 'Flight'
  return 'Walk'
}

/** Show the mode banner when the mode changes, then fade it out. */
function updateModeBanner(game: Game) {
  const name = modeName(game)
  if (previousMode !== name) {
    previousMode = name
    modeUntil = game.time + modeBannerSeconds
    text(mode, 'Mode: ' + name)
  }
  mode.style.opacity = String(Math.max(0, Math.min(1, modeUntil - game.time)))
}

/** Courier or race target with bearing, distance and remaining time. */
function updateObjective(game: Game) {
  const { goal, deadline, courier, race } = game.street
  const description = goal
    ? (courier ? 'Courier' : 'Gates ' + race.length) +
      '  ' +
      bearing(game, goal) +
      ' ' +
      Math.ceil(goal.distanceTo(game.position)) +
      ' m  ' +
      Math.ceil(deadline - game.time) +
      ' s'
    : ''
  const raceHint = race.length && game.flight ? ' · ' + drivingHint('race_land') : ''
  text(objective, description + raceHint)
}

/** Speed in the preferred unit, with trailing spacing for the gear readout. */
function speedLabel(metresPerSecond: number) {
  return (
    Math.round((Math.abs(metresPerSecond) * 3.6) / (core.ui.speed_in_mph ? kmPerMile : 1)) +
    (core.ui.speed_in_mph ? ' mph  ' : ' km/h  ')
  )
}

/** Vehicle readout: skycraft profile, car kind, speed and condition. */
function updateGear(game: Game) {
  const { sky, seat } = game.street
  if (sky) {
    const craft = sky.craft
    text(
      gear,
      craft.profile.toUpperCase() +
        '   ' +
        speedLabel(craft.speed) +
        Math.round(craft.roof - craft.height / 2) +
        ' m',
    )
    return
  }
  if (!seat) {
    text(gear, '')
    return
  }

  const car = seat.car
  const damage = car.damagePercent
  const turn = car.indicator
  text(
    gear,
    (car.kind === 'drift' && car.free
      ? 'DRIFT ' + Math.round(car.free.driftCharge * 100) + '%'
      : car.kind.toUpperCase()) +
      '   ' +
      (car.step < 0 ? 'R ' : '') +
      speedLabel(car.step / timestep) +
      (car.burning
        ? 'ON FIRE · Get off'
        : car.free
          ? 'Damage ' + damage + '%' + (damage ? ' · reduced power' : '')
          : turn === 3
            ? '←'
            : turn === 1
              ? '→'
              : '↑'),
  )
}

/** Hint for the current or focused vehicle, falling back to `routeHint`. */
function vehicleHint(game: Game, focus: Focus, routeHint: string) {
  if (game.street.lines.ride || (!game.street.aboard && game.street.lines.nearby(game.position)))
    return routeHint
  const { sky, seat } = game.street
  if (sky) return hintTemplate(sky.piloting ? 'pilot' : 'sky_ride')

  if (focus && 'craft' in focus && (focus.inRange || !game.street.nearbyStop(game.position)))
    return hintTemplate(focus.inRange ? 'board' : 'approach', {
      vehicle: focus.craft.profile + ' skycraft',
    })

  if (seat && !game.street.publicBus) {
    let hint = hintTemplate(
      !seat.drive
        ? 'garage'
        : seat.car.journey?.edge.sky
          ? 'skyway'
          : seat.car.motorwayRequested
            ? 'queued'
            : seat.car.journey
              ? 'express'
              : seat.car.free
                ? !seat.car.free.touching
                  ? 'air_roll'
                  : seat.car.free.overturned
                    ? 'recover'
                    : 'free'
                : 'drive',
    )
    const { kind, free } = seat.car
    if (!seat.drive) hint = controlSettings.vehicles[kind] + '  •  ' + hint
    if (seat.drive && free && (!free.overturned || !free.touching) && isGarageVehicle(kind))
      hint = hintTemplate(kind) + '  •  ' + hint
    return hint
  }

  if (focus && 'car' in focus && (focus.inRange || !game.street.nearbyStop(game.position))) {
    if (focus.car.burning) return 'Vehicle on fire · Stand clear'
    let hint = hintTemplate(focus.inRange ? 'board' : 'approach', {
      vehicle: controlSettings.vehicles[focus.car.kind],
    })
    if (focus.car.kind !== 'bus') hint += '  •  ' + hintTemplate('garage_available')
    return hint
  }

  if (focus && 'air' in focus && !routeHint) return hintTemplate('airborne')
  return routeHint
}

/** Hint for lifts, seats and on-foot movement, overriding `transit` when relevant. */
function movementHint(
  game: Game,
  transit: string,
  lift: ReturnType<Game['vertical']['nearby']>,
  canSit: boolean,
) {
  if (lift) {
    const { station: skywalk, liftCar: car, inside, floor } = lift
    const nextFloor =
      game.vertical.selected === floor
        ? (floor + 1) % skywalk.levels.length
        : game.vertical.selected
    if (car.moving) return 'Lift · ' + Math.round(car.y) + ' m → ' + floorNames[car.target]
    if (car.door < 1) return 'Doors opening'
    if (inside)
      return (
        '{floor} / Wheel   ' +
        floorNames[nextFloor] +
        ' · ' +
        Math.round(skywalk.levels[nextFloor]) +
        ' m     •     {lift}   Travel'
      )
    return floor === car.floor
      ? 'Lift open · Walk inside'
      : '{lift}   Call lift · ' + floorNames[car.floor]
  }
  const lookout = game.lookout
  if (lookout)
    return (
      magnification +
      '×  ·  ' +
      Math.round(lookout.drop) +
      ' m valley drop     {rest}   Leave telescope'
    )
  if (game.incline) return '{rest}   Exit ridge lift at stop'
  if (game.resting) return '{rest}   Stand'
  if (canSit && 'lake' in (game.seat ?? {})) return '{rest}   Sit by the lake'
  if (canSit && 'lookout' in (game.seat ?? {})) return '{rest}   Use lookout telescope'
  if (canSit && 'line' in (game.seat ?? {})) return '{rest}   Ride ridge lift'
  if (canSit) return '{rest}   Sit'
  if (!game.flight && !game.street.aboard && !game.overheadView) {
    const port = portHint(game)
    if (port) return port
  }
  if (transit) return transit

  const onFoot = !game.overheadView && !game.street.aboard
  if (game.flight && onFoot) return hintTemplate('flying')
  if (game.walkingOnly && onFoot)
    return game.vertical.direction(game) + '    •    ' + hintTemplate('walking')
  if (
    game.ground &&
    !game.flight &&
    !game.riddenCable &&
    onFoot &&
    game.time < core.ui.walking_hint_seconds
  )
    return hintTemplate('explore')
  return transit
}

/**
 * Pick the hint for the most specific context, from lifts and seats down
 * to tools and finally the movement hint.
 */
function contextHint(game: Game, transit: string, overrides: boolean) {
  if (overrides) return transit
  if (game.overheadView) return ''
  if (game.street.aboard || game.street.waiting) return transit

  return toolHint(game, transit)
}

/** Combine equipment and nearby transport actions without covering the optical centre. */
function fieldHint(
  game: Game,
  prompt: string,
  movement: string,
  nearLift: boolean,
  board: boolean,
) {
  const range = game.range!
  if (game.street.aboard || game.vertical.riding || game.street.waiting) return prompt
  if (game.tool === 'Rifle')
    prompt = range.scoped
      ? 'Click Fire • Right click Lower • Wheel Zoom'
      : 'Click Fire • Right click Aim • Wheel Equipment'
  if (!game.tool) prompt = 'Wheel Equipment • Middle click Actions'
  if (board) prompt = (game.tool ? '' : 'Click / ') + '{board} Board • ' + prompt
  else if (nearLift && !range.scoped) prompt = movement
  if (game.tool === 'Rifle' && !range.scoped && !board && !nearLift)
    prompt += ' • Middle click Actions'
  return prompt
}

const abilityHintRow = byId('ability-hint')
const abilityKey = byId('ability-key')

function showingAbilities(game: Game) {
  return game.keys.has(actions.ability_labels) || game.keys.has('AltRight')
}

// Build each key once. Use wall time so Overclock doesn't prolong the slide-out.
function abilityHint(row: HTMLElement, id: keyof typeof controlSettings.hints) {
  const key = document.createElement('kbd')
  const label = document.createElement('span')
  row.append(key, label)
  const [, token, name] = hintTemplate(id).split(/[{}]/)
  let session: Game | undefined
  let until = 0

  return (game: Game, now: number, active: boolean, suffix = '') => {
    const changed =
      row.classList.contains('active') !== active || label.textContent !== name + suffix
    if (game !== session || row.hidden || game.immersive) until = 0
    else if (changed) until = now + core.ui.ability_label_seconds * 1000
    session = game
    text(key, hintKey(token))
    text(label, name + suffix)
    row.classList.toggle('active', active)
    row.classList.toggle('revealed', now < until || showingAbilities(game))
  }
}

const updateOverclock = abilityHint(byId('overclock'), 'range_focus')
const updateThread = abilityHint(thread, 'range_thread')
const updateWell = abilityHint(gravityWell, 'gravity_well')
const updateFold = abilityHint(byId('fold'), 'fold')
const updateSpectral = abilityHint(byId('spectral'), 'spectral')
const updateWeather = abilityHint(byId('weather-mode'), 'weather')
const updateParkour = abilityHint(parkour, 'wall_run')

/** Keep the shared abilities visible while the rifle-specific key yields to boarding. */
function updateAbilities(game: Game, board: boolean, now: number) {
  const { range, powers } = game
  const binding = hintKey('ability_labels')
  if (abilityKey.textContent !== binding) {
    text(abilityKey, binding)
    abilityHintRow.setAttribute('aria-label', drivingHint('ability_labels'))
  }
  abilityHintRow.hidden = showingAbilities(game)
  updateOverclock(game, now, !!range?.overclock)

  thread.hidden = game.tool !== 'Rifle' || board || game.overheadView || !!game.street.aboard
  updateThread(game, now, !!range?.armed, range?.guidance === false ? ' / PASSIVE' : '')

  gravityWell.hidden = game.overheadView && !powers.active
  updateWell(game, now, powers.active)
  updateSpectral(game, now, powers.spectral)
  updateFold(game, now, powers.folding)
  const run = game.wallRun
  updateWeather(game, now, game.weatherMode !== 'Auto', ' · ' + game.weatherMode)
  updateParkour(game, now, run.enabled)
  parkour.classList.toggle('running', run.active)
  parkour.classList.toggle('edge', run.warning > 0)
  if (run.active) parkour.style.setProperty('--grip', run.grip.toFixed(3))
}

/** Refresh the HUD for one frame of active play. `now` is the frame time in milliseconds. */
export function updateHud(game: Game, showFps: boolean, now: number, overlay = false) {
  if (game !== lastGame) resetForGame(game, now)
  hud.hidden = game.immersive
  optics.hidden = !game.lookout
  if (!optics.hidden) {
    const degrees = ((Math.round((-game.yaw * 180) / Math.PI) % 360) + 360) % 360
    const direction = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(degrees / 45) % 8]
    text(valleyBearing, direction + '  ' + String(degrees).padStart(3, '0') + '°')
  }
  hud.classList.toggle('with-optics', overlay)
  fps.hidden = !showFps
  updateFps(now)
  updateScore(game)
  lastTime = game.time
  updateMeters(game)
  updateCityHealth(game.range?.health.source ? game.range : undefined, game.time)
  updateModeBanner(game)
  updateObjective(game)
  updateGear(game)

  const focus = core.ui.vehicle_hints || overlay ? game.street.focus(game) : undefined
  const routeHint = publicTransport(game, focus && 'stop' in focus ? focus.stop : undefined)
  const transit = core.ui.vehicle_hints ? vehicleHint(game, focus, routeHint) : ''
  const lift = game.vertical.nearby(game)
  const canSit = !!game.seat
  const movement = movementHint(game, transit, lift, canSit)

  updateEquipment(game, !!focus)
  text(notice, game.time < game.messageUntil && !/^[+-]\d/.test(game.message) ? game.message : '')
  let prompt = contextHint(game, movement, !!(lift || game.resting || canSit))
  if (!game.tool && !game.street.aboard && prompt.startsWith('{')) {
    const command = clickAction(game, false)
    if (command && prompt.startsWith('{' + command + '}')) prompt = 'Click / ' + prompt
  }
  const board =
    overlay && !game.street.aboard && !game.range?.scoped && game.street.canBoard(game, focus)
  updateAbilities(game, board, now)
  if (overlay) prompt = fieldHint(game, prompt, movement, !!lift, board)
  showHint(game.wallRun.active ? hintTemplate('wall_jump') : prompt)
}
