import type { Platform } from '../core/transit.ts'
import { timestep, type Game } from '../core/game.ts'
import { floorNames } from '../core/skywalks.ts'
import { hintTemplate, hintKey, expandHint, drivingHint } from './controls.ts'
import { core, gameplay, roadTraffic, controlSettings, scenery } from '../core/config.ts'
import { isGarageVehicle } from '../core/motor.ts'

const el = (id: string) => document.getElementById(id)!
const hud = el('hud'),
  score = el('score'),
  popups = el('popups'),
  fps = el('fps'),
  mode = el('mode')
function text(node: HTMLElement, value: string) {
  if (node.textContent !== value) node.textContent = value
}
const hint = el('hint')
let lastHint = '',
  lastLabel = ''
function showHint(template: string) {
  const label = expandHint(template)
  if (template === lastHint && label === lastLabel) return
  lastHint = template
  lastLabel = label
  hint.replaceChildren()
  if (!template) return
  for (const part of template.split('•')) {
    const group = document.createElement('span')
    for (const [i, value] of part
      .trim()
      .split(/\{(\w+)\}/)
      .entries()) {
      if (i % 2 === 0) {
        group.append(value)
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
const board = el('transit')
const heading = board.querySelector('strong')!
const arrival = board.querySelector('span')!
function bearing(g: Game, p: { x: number; z: number }) {
  const angle = Math.atan2(p.x - g.p.x, g.p.z - p.z) + g.yaw
  return ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'][((Math.round((angle * 4) / Math.PI) % 8) + 8) % 8]
}
function publicTransport(g: Game, lookedAt?: Platform) {
  const street = g.street
  const { air, publicBus: bus, waiting } = street
  const local = street.nearbyStop(g.p)
  const guide = street.guide(g.p)
  const stop = guide ?? local ?? lookedAt
  const near = local && stop?.id === local.id
  board.hidden = !!(g.bird || g.pov || (!air && !bus && (!stop || street.seat || street.sky)))
  if (board.hidden) return ''
  const line = air ? 'A02' : bus ? 'N07' : stop!.line
  const accent = line === 'A02' ? scenery.fleet.shuttle_route_color : scenery.fleet.bus_route_color
  if (board.style.getPropertyValue('--route') !== accent) board.style.setProperty('--route', accent)
  if (air) {
    text(heading, 'A02  ·  ' + air.stops[air.index].heading + 'bound')
    text(
      arrival,
      air.at
        ? 'Departs in ' + Math.ceil(roadTraffic.dwell_seconds - air.clock) + ' s'
        : 'Landing in ' + Math.ceil(air.eta(air.next)) + ' s',
    )
    return hintTemplate(air.at ? 'leave_shuttle' : 'shuttle_arrival')
  }
  if (bus) {
    const at = street.busAt(bus),
      next = street.nextBusStop(bus)
    text(heading, 'N07  ·  ' + (bus.lane.Z > 0 ? 'South' : 'North') + 'bound')
    text(
      arrival,
      at
        ? 'Doors open  ·  ' + Math.ceil(bus.dwell) + ' s'
        : (street.stopRequested ? 'Stop requested' : 'Next stop') +
            (next ? '  ·  ' + Math.round(next.p.distanceTo(g.p)) + ' m' : ''),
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
  text(heading, line + '  ·  ' + stop.heading + 'bound')
  text(
    arrival,
    (near ? '' : bearing(g, stop.kerb) + ' ' + Math.ceil(stop.kerb.distanceTo(g.p)) + ' m   ·   ') +
      info,
  )
  if (near) {
    const status = drivingHint(waiting ? 'leave_queue' : ready ? 'board_now' : 'join_queue')
    return hintTemplate('platform', { status })
  }
  if (local) return hintTemplate('transfer', { line: local.line })
  if (guide) return hintTemplate(line === 'N07' ? 'find_shuttle' : 'hide_guide')
  return hintTemplate('approach_stop', { line })
}

function indicator(id: string) {
  const bar = el(id)
  bar.className = 'segments'
  bar.setAttribute('role', 'meter')
  bar.setAttribute('aria-valuemin', '0')
  bar.setAttribute('aria-valuemax', '8')
  const blocks = Array.from({ length: 8 }, () => bar.appendChild(document.createElement('i')))
  return (value: number, pulse: boolean) => {
    const count = Math.round(value * 8)
    if (bar.getAttribute('aria-valuenow') !== String(count)) {
      bar.setAttribute('aria-valuenow', String(count))
      blocks.forEach((block, i) => block.classList.toggle('lit', i < count))
    }
    bar.classList.toggle('pulse', pulse)
  }
}
const fuel = indicator('power'),
  alert = indicator('danger'),
  exposure = indicator('exposure')
const format = new Intl.NumberFormat('en-US')
function popup(delta: number) {
  const label = document.createElement('b')
  label.textContent = (delta > 0 ? '+' : '') + format.format(delta)
  label.className = delta < 0 ? 'loss' : ''
  label.style.left = 124 + Math.random() * 24 + 'px'
  label.style.top = 52 + Math.random() * 16 + 'px'
  popups.append(label)
  if (popups.childElementCount > 12) popups.firstElementChild!.remove()
  label.onanimationend = (event) => {
    if (event.animationName === 'float') label.remove()
  }
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) setTimeout(() => label.remove(), 3000)
}
let lastGame: Game | undefined,
  displayed = 0,
  target = 0,
  loss = 0,
  until = 0,
  previous = 'Walk',
  modeUntil = 0
let frames = 0,
  start = 0,
  lastTime = 0
function toolHint(g: Game, fallback: string) {
  if (g.flyby || g.rotating || g.ride || g.vertical.riding) return fallback
  if (g.tool === 'Zipline') {
    if (g.hoveredCable) return 'Right click Remove cable'
    if (!g.anchor) return 'Click Set first anchor'
    const { point, normal, range } = g.toolTarget()
    const length = normal.lengthSq()
      ? g.anchor.point.distanceTo(point).toFixed(1) + ' / ' + range + ' m'
      : 'Max ' + range + ' m'
    return 'Click Set second anchor • ' + length + ' • Right click Cancel'
  }
  if (g.tool === 'Prism') return 'Click Place prism on a surface or beam'
  if (g.tool === 'Decoy')
    return g.hoveredDecoy ? 'Right click Recall decoy' : 'Hold click on a surface to charge'
  return fallback
}
export function updateHud(g: Game, showFps: boolean, now: number) {
  if (g !== lastGame) {
    lastGame = g
    popups.replaceChildren()
    displayed = target = loss = modeUntil = frames = lastTime = 0
    start = now
    previous = 'Walk'
    mode.textContent = ''
    fps.textContent = 'FPS: --'
  }
  hud.hidden = g.immersive || !!g.flyby
  fps.hidden = !showFps
  // Ignore the menu interval and the first GPU upload when starting or resuming.
  if (frames === 0 || now - start > 1500) {
    start = now
    frames = 0
  }
  frames++
  if (now - start >= 1000) {
    text(fps, 'FPS: ' + Math.round((frames * 1000) / (now - start)))
    start = now
    frames = 0
  }
  const scored = !!g.difficulty.reward
  el('points').hidden = !scored
  if (scored) {
    const delta = g.score - target
    target = g.score
    if (delta > 0) popup(delta)
    if (delta < 0) {
      loss += delta
      until = g.time + 0.25
    }
    if (loss && g.time >= until) {
      popup(loss)
      loss = 0
    }
    // Apply Godot's tenth-of-the-gap count at the simulation rate.
    for (let n = Math.round((g.time - lastTime) / timestep); n > 0 && displayed !== target; n--) {
      const diff = target - displayed
      displayed +=
        Math.sign(diff) * Math.min(Math.abs(diff), Math.max(1, Math.floor(Math.abs(diff) / 10)))
    }
    text(score, format.format(displayed))
    text(el('combo'), g.combo > 1 ? '×' + g.combo.toFixed(1) : '')
  } else text(score, '')
  lastTime = g.time
  const power = g.energy / gameplay.energy.max_energy
  el('fuel').hidden = !g.flight && power >= 1
  text(el('fuel-value'), Math.round(power * 100) + '%')
  fuel(power, power > 0 && power <= 0.33)
  const r = g.mode
  el('alert').hidden = !r || (r.alert <= 0.01 && r.exposure <= 0.01)
  if (r) {
    alert(r.alert, r.alert >= 0.7)
    exposure(r.exposure, r.exposure > 0)
  }
  const sky = g.street.sky
  const view = sky
    ? sky.piloting
      ? 'Piloting'
      : sky.craft.phase === 'hover'
        ? 'Hovering'
        : 'Passenger'
    : g.street.air
      ? 'Air shuttle'
      : g.street.seat
        ? g.street.seat.drive
          ? 'Driving'
          : 'Passenger'
        : g.bird
          ? "Bird's Eye"
          : g.pov
            ? 'Prism POV'
            : g.ride
              ? 'Riding'
              : g.flight
                ? 'Flight'
                : 'Walk'
  if (previous !== view) {
    previous = view
    modeUntil = g.time + 4
    text(mode, 'Mode: ' + view)
  }
  mode.style.opacity = String(Math.max(0, Math.min(1, modeUntil - g.time)))
  const { seat, goal, deadline, courier, race } = g.street
  const turn = seat?.car.indicator
  const damage = seat ? Math.ceil(seat.car.damage * 100) : 0
  const arrow = goal ? bearing(g, goal) : ''
  const objective = goal
    ? (courier ? 'Courier' : 'Gates ' + race.length) +
      '  ' +
      arrow +
      ' ' +
      Math.ceil(goal.distanceTo(g.p)) +
      ' m  ' +
      Math.ceil(deadline - g.time) +
      ' s'
    : ''
  const raceHint = race.length && g.flight ? ' · ' + drivingHint('race_land') : ''
  text(el('objective'), objective + raceHint)
  const speedLabel = (mps: number) =>
    Math.round((Math.abs(mps) * 3.6) / (core.ui.speed_in_mph ? 1.609344 : 1)) +
    (core.ui.speed_in_mph ? ' mph  ' : ' km/h  ')
  text(
    el('gear'),
    sky
      ? sky.craft.profile.toUpperCase() +
          '   ' +
          speedLabel(sky.craft.speed) +
          Math.round(sky.craft.roof - sky.craft.height / 2) +
          ' m'
      : seat
        ? (seat.car.kind === 'drift' && seat.car.free
            ? 'DRIFT ' + Math.round(seat.car.free.driftCharge * 100) + '%'
            : seat.car.kind.toUpperCase()) +
          '   ' +
          (seat.car.step < 0 ? 'R ' : '') +
          speedLabel(seat.car.step / timestep) +
          (seat.car.free
            ? 'Condition ' + (100 - damage) + '%' + (damage ? ' · reduced power' : '')
            : turn === 3
              ? '←'
              : turn === 1
                ? '→'
                : '↑')
        : g.tool,
  )
  const focus = core.ui.vehicle_hints ? g.street.focus(g) : undefined
  const routeHint = publicTransport(g, focus && 'stop' in focus ? focus.stop : undefined)
  let transit = routeHint
  if (sky) transit = hintTemplate(sky.piloting ? 'pilot' : 'sky_ride')
  else if (focus && 'craft' in focus && (focus.inRange || !g.street.nearbyStop(g.p)))
    transit = hintTemplate(focus.inRange ? 'board' : 'approach', {
      vehicle: focus.craft.profile + ' skycraft',
    })
  else if (seat && !g.street.publicBus) {
    transit = hintTemplate(
      !seat.drive
        ? 'garage'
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
    if (!seat.drive) transit = controlSettings.vehicles[kind] + '  •  ' + transit
    if (seat.drive && free && (!free.overturned || !free.touching) && isGarageVehicle(kind)) {
      transit = hintTemplate(kind) + '  •  ' + transit
    }
  } else if (focus && 'car' in focus && (focus.inRange || !g.street.nearbyStop(g.p))) {
    transit = hintTemplate(focus.inRange ? 'board' : 'approach', {
      vehicle: controlSettings.vehicles[focus.car.kind],
    })
    if (focus.car.kind !== 'bus') transit += '  •  ' + hintTemplate('garage_available')
  } else if (focus && 'air' in focus && !routeHint) {
    transit = hintTemplate('airborne')
  }
  if (!core.ui.vehicle_hints) transit = ''
  const lift = g.vertical.nearby(g)
  const canSit = !!g.seat
  if (lift) {
    const { s, c, inside, floor } = lift
    const target =
      g.vertical.selected === floor ? (floor + 1) % s.levels.length : g.vertical.selected
    transit = c.moving
      ? 'Lift · ' + Math.round(c.y) + ' m → ' + floorNames[c.target]
      : c.door < 1
        ? 'Doors opening'
        : inside
          ? '{floor} / Wheel   ' +
            floorNames[target] +
            ' · ' +
            Math.round(s.levels[target]) +
            ' m     •     {lift}   Travel'
          : floor === c.floor
            ? 'Lift open · Walk inside'
            : '{lift}   Call lift · ' + floorNames[c.floor]
  } else if (g.resting) transit = '{rest}   Stand'
  else if (canSit) transit = '{rest}   Sit'
  else if (!transit && g.flight && !g.bird && !g.street.aboard) transit = hintTemplate('flying')
  else if (!transit && g.walkingOnly && !g.bird && !g.street.aboard)
    transit = g.vertical.direction(g) + '    •    ' + hintTemplate('walking')
  else if (
    !transit &&
    g.ground &&
    !g.flight &&
    !g.bird &&
    !g.ride &&
    !g.flyby &&
    !g.street.aboard &&
    g.time < core.ui.walking_hint_seconds
  )
    transit = hintTemplate('explore')
  el('reticle').hidden = g.bird || (!g.tool && !g.pov && !focus)
  text(el('notice'), g.time < g.until && !/^[+-]\d/.test(g.message) ? g.message : '')
  showHint(
    lift || g.resting || canSit
      ? transit
      : g.bird
        ? ''
        : g.street.aboard || g.street.waiting
          ? transit
          : g.charge
            ? 'Charging ' + g.charge.toFixed(1)
            : g.pov
              ? '{interact}   Exit view     •     Wheel   Zoom'
              : g.hovered
                ? '{interact}   Aim prism' +
                  (g.tool === 'Prism'
                    ? '     •     Drag   Rotate     •     Right click   Remove'
                    : '')
                : g.nearby
                  ? '{interact}   ' +
                    (g.source?.id === g.nearby.id ? 'Cancel sync' : 'Activate beacon')
                  : r?.vulnerable
                    ? 'CORE OPEN   ' + r.contact.toFixed(1) + 's'
                    : toolHint(g, transit),
  )
}
