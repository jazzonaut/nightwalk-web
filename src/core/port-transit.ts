// The same anchored paths drive renderer transforms, player support and countdowns.
import type { Game } from './game.ts'
import { physics, worldgen } from './config.ts'
import { boxContact, type Contact } from './viaduct.ts'

const cfg = worldgen.moonport
/** A reversible horizontal, inclined or vertical line. Positions are world metres and times are seconds. */
export type PortLine = {
  kind:
    | 'Gondola'
    | 'Lift'
    | 'Express'
    | 'Bank lift'
    | 'Street lift'
    | 'Sky lift'
    | 'Night tram'
    | 'Comet'
    | 'Local lift'
    | 'Incline'
    | 'Sky liner'
  ride?: number
  width?: number
  length: number
  x: number
  y: number
  z: number
  rise: number
  run: number
  phase: number
  from: string
  to: string
}

// Zero cross-track velocity at both docks, unit displacement at midspan.
function sweep(l: PortLine, t: number) {
  if (l.kind === 'Night tram') {
    // Both end cars must fit on the tangent when either door opens.
    const run = Math.abs(l.run) - l.length
    if (run <= 0) return 0
    const u = (t * Math.abs(l.run) - l.length / 2) / run
    if (u <= 0 || u >= 1) return 0
    return 16 * u * u * (1 - u) * (1 - u) * Math.min(1, (run / (2 * l.length)) ** 2)
  }
  return l.kind === 'Comet' ? 16 * t * t * (1 - t) * (1 - t) : 0
}

/** Guideway centre X in metres at normalised progress [0,1]. */
export function carX(l: PortLine, t: number) {
  return l.x + worldgen.sky_courts.comet_bend_m * sweep(l, t)
}

/** Level floor height in metres at normalised progress [0,1]. */
export function carY(l: PortLine, t: number) {
  return (
    l.y + l.rise * t + (l.kind === 'Comet' ? worldgen.sky_courts.comet_climb_m * sweep(l, t) : 0)
  )
}

/** X in world metres along a walkable floor. Rigid saloons share their joint
 * positions on the guideway. Offset is signed Z from the train centre in metres. */
export function floorX(line: PortLine, t: number, offset: number) {
  if (line.kind !== 'Night tram') return carX(line, t)
  const d = cfg.car_length_m
  const along = Math.min(line.length, Math.max(0, offset + line.length / 2))
  const start = Math.min(2, Math.floor(along / d)) * d
  const a = carX(line, t + (start - line.length / 2) / line.run)
  const b = carX(line, t + (start + d - line.length / 2) / line.run)
  return a + (b - a) * ((along - start) / d)
}

/** Three contiguous carriages share a level floor. */
export const expressLength = 3 * cfg.car_length_m
/** Half the depth of the crosswalk in the centre of the aperture, in metres. */
export const bridgeHalf = 2.5

/** Leave a walking interval between arrivals at the interchange. */
export function portLines(
  x: number,
  dock: number,
  stop: number,
  bridge: number,
  top: number,
  centre: number,
  north: number | undefined,
): PortLine[] {
  const lines: PortLine[] = [
    {
      kind: 'Gondola',
      length: cfg.car_length_m,
      x: x + cfg.tram_offset_m,
      y: 0,
      z: dock,
      rise: bridge,
      run: stop - dock,
      phase: 0,
      from: 'Quay',
      to: 'Gallery',
    },
    {
      kind: 'Lift',
      length: cfg.car_length_m,
      x: x - cfg.tram_offset_m,
      y: bridge,
      z: stop,
      rise: top - bridge,
      run: 0,
      phase: cfg.ride_s - cfg.dwell_s,
      from: 'Gallery',
      to: 'Roof garden',
    },
  ]
  if (north !== undefined) {
    const length = expressLength
    const start = centre - bridgeHalf - length / 2
    const end = north + cfg.car_length_m / 2 + cfg.gallery_m + length / 2
    // Time the two departures for a transfer on foot after the gondola arrives.
    lines.push(
      {
        kind: 'Express',
        length,
        x,
        y: bridge,
        z: start,
        rise: 0,
        run: end - start,
        phase: cfg.ride_s + cfg.dwell_s / 6,
        from: 'Bridge',
        to: 'North station',
      },
      {
        kind: 'Bank lift',
        length: cfg.car_length_m,
        x: x + cfg.tram_offset_m,
        y: 0,
        z: north,
        rise: bridge,
        run: 0,
        phase: cfg.ride_s - (2 * cfg.dwell_s) / 3,
        from: 'North quay',
        to: 'North station',
      },
    )
  }
  return lines
}

/** The fraction along either line at simulation time in seconds. */
export function carProgress(time: number, ride = cfg.ride_s) {
  const leg = ride + cfg.dwell_s,
    t = time % (2 * leg)
  const u = Math.max(0, Math.min(1, ((t % leg) - cfg.dwell_s) / ride))
  const eased = u * u * (3 - 2 * u)
  return t < leg ? eased : 1 - eased
}

/** Shared cabin cross-section in metres relative to the passenger floor. */
export const cabin = { seatHeight: 0.92, seatWidth: 0.8, roof: 3.72, ceiling: 3.2, floor: 0.36 }

/** Direction along Z from the car to the public platform at either terminus. */
export function platformSide(line: PortLine, atEnd: boolean, centre: number) {
  if (line.run) return Math.sign(line.run) * (atEnd ? 1 : -1)
  const outward = Math.sign(line.z - centre)
  return line.kind === 'Street lift' && !atEnd ? outward : -outward
}

/** Which end may open. Zero means the passenger is between stops. */
export function openSide(line: PortLine, t: number, centre: number) {
  return t === 0 || t === 1 ? platformSide(line, t === 1, centre) : 0
}

/** Landing barriers in metres, relative to their cabin. Used by movement and rendering. */
export const safetyBar = { inset: 0.08, offset: 0.12, thickness: 0.1, height: 1.16 }

function guardStops(
  line: PortLine,
  centre: number,
  progress: number,
  y: number,
  z: number,
  close: Contact[],
) {
  const width = line.width ?? cfg.car_width_m
  const open = openSide(line, progress, centre)
  const { inset, offset, thickness, height } = safetyBar
  for (let sign = -1; sign <= 1; sign += 2) {
    const at = sign === 1
    if (progress !== (at ? 1 : 0)) {
      const dock = line.z + (at ? line.run : 0)
      const side = platformSide(line, at, centre)
      close.push(
        boxContact(
          line.x,
          line.y + (at ? line.rise : 0) + height / 2,
          dock + side * (line.length / 2 + offset),
          width,
          height,
          thickness,
        ),
      )
    }
    if (sign !== open)
      close.push(
        boxContact(
          floorX(line, progress, sign * (line.length / 2 - inset)),
          y + height / 2,
          z + sign * (line.length / 2 - inset),
          width,
          height,
          thickness,
        ),
      )
  }
}

/** Carry a standing passenger by the car displacement during this fixed step. */
export function portRide(game: Game, close: Contact[], dt: number, position = game.position) {
  carry(game, close, dt, position, game.world.ports, false)
  carry(game, close, dt, position, game.world.courts, true)
  carry(game, close, dt, position, game.world.skyLinks, true)
}
function carry(
  game: Game,
  close: Contact[],
  dt: number,
  p: Game['position'],
  sites: readonly { z: number; lines: PortLine[] }[],
  guarded: boolean,
) {
  for (const site of sites)
    for (const line of site.lines) {
      const width = line.width ?? cfg.car_width_m
      const rim = line.width && line.kind !== 'Sky liner' ? 0.12 : cabin.seatWidth
      const { phase, rise, run, length } = line
      if (
        Math.abs(p.x - line.x) > width + worldgen.sky_courts.comet_bend_m ||
        Math.abs(p.z - site.z) > Math.abs(line.z - site.z) + length + Math.abs(run) + 2
      )
        continue
      const t = carProgress(game.time + phase, line.ride),
        old = carProgress(game.time + phase - dt, line.ride)
      const offset = p.z - line.z - old * run,
        previousX = floorX(line, old, offset),
        y = carY(line, t),
        z = line.z + t * run
      const above = p.y - carY(line, old)
      const support = above > 2 ? cabin.roof : above > 0.5 ? cabin.seatHeight : 0
      if (
        p === game.position &&
        game.ground &&
        !game.flight &&
        Math.abs(above - support) < 0.01 &&
        Math.abs(p.z - (line.z + old * run)) < length / 2 &&
        Math.abs(p.x - previousX) < width / 2
      ) {
        p.x += floorX(line, t, offset) - previousX
        p.z += run * (t - old)
        // Keep a passenger leaning against a moving end gate just inside its
        // swept edge. A sub-ulp drift outside would bypass the next axis sweep.
        if (guarded && t > 0 && t < 1 && support === 0) {
          const inset =
            length / 2 - safetyBar.inset - safetyBar.thickness / 2 - physics.body.radius - 1e-6
          p.z = Math.max(z - inset, Math.min(z + inset, p.z))
        }
        p.y = y + support
      }
      if (
        guarded &&
        Math.abs(p.z - site.z) < Math.abs(line.z - site.z) + length + 2 &&
        Math.abs(p.y - y) < Math.abs(rise) + 5
      )
        guardStops(line, site.z, t, y, z, close)
      if (Math.abs(p.z - z) >= length) continue
      // Only the two neighbouring strips can meet a passenger at a gangway.
      const strips = line.kind === 'Night tram' ? 6 : 1
      const step = length / strips
      for (let i = 0; i < strips; i++) {
        const along = (i - (strips - 1) / 2) * step
        if (strips > 1 && Math.abs(p.z - z - along) > step + physics.body.radius) continue
        const x = floorX(line, t, along),
          centre = z + along
        close.push(boxContact(x, y - cabin.floor / 2, centre, width, cabin.floor, step, true))
        for (const s of [-1, 1])
          close.push(
            boxContact(
              x + (s * (width - rim)) / 2,
              y + cabin.seatHeight / 2,
              centre,
              rim,
              cabin.seatHeight,
              step,
              true,
            ),
          )
        close.push(
          boxContact(
            x,
            y + (cabin.ceiling + cabin.roof) / 2,
            centre,
            width,
            cabin.roof - cabin.ceiling,
            step,
            true,
          ),
        )
      }
    }
}

function exitHint(line: PortLine, upper: boolean, gardens: boolean) {
  if (line.kind === 'Express')
    return upper ? ' · Exit north for the lift' : ' · Exit south for the gallery'
  if (line.kind === 'Bank lift')
    return upper ? ' · Exit south for the express' : ' · Exit north for the quay'
  if (line.kind === 'Gondola' && !upper) return ' · Exit toward the quay'
  return gardens ? ' · Exit toward the gardens' : ' · Exit toward the arch'
}

/** Contextual advice at landings and in transit. Times count down in simulation seconds. */
export function portHint(game: Game) {
  const p = game.position
  for (const group of [game.world.skyLinks, game.world.courts, game.world.ports])
    for (const port of group) {
      for (const line of port.lines) {
        const width = line.width ?? cfg.car_width_m
        if (Math.abs(p.x - line.x) > width * ('gardens' in port ? 1 : 0.75)) continue
        const clock = game.time + line.phase,
          t = carProgress(clock, line.ride),
          leg = (line.ride ?? cfg.ride_s) + cfg.dwell_s
        const goingUp = clock % (2 * leg) < leg
        const wait = Math.ceil(leg - (clock % leg))
        const label = port.name + ' · '
        if (
          Math.abs(p.x - floorX(line, t, p.z - line.z - t * line.run)) < width / 2 &&
          Math.abs(p.z - (line.z + t * line.run)) < line.length / 2 &&
          Math.abs(p.y - carY(line, t)) < 1
        )
          return (
            label +
            (t === 1 || t === 0
              ? (t === 1 ? line.to : line.from) +
                ('gardens' in port
                  ? exitHint(line, t === 1, port.gardens)
                  : ' · Exit ' + (platformSide(line, t === 1, port.z) > 0 ? 'south' : 'north')) +
                ' · Departs in ' +
                Math.ceil(cfg.dwell_s - (clock % leg)) +
                ' s'
              : (goingUp ? line.to : line.from) + ' in ' + wait + ' s')
          )
        for (const upper of [false, true]) {
          if (
            Math.abs(p.z - (line.z + (upper ? line.run : 0))) > line.length / 2 + 7 ||
            Math.abs(p.y - (line.y + (upper ? line.rise : 0))) > 1
          )
            continue
          const service = line.kind + ' to ' + (upper ? line.from : line.to)
          if (t === (upper ? 1 : 0))
            return (
              label + service + ' · Walk aboard · ' + Math.ceil(cfg.dwell_s - (clock % leg)) + ' s'
            )
          return label + service + ' in ' + (wait + (goingUp === upper ? 0 : leg)) + ' s'
        }
      }
      if ('south' in port) continue
      if ('market' in port) {
        if (Math.abs(p.x - port.x) < 13 && Math.abs(p.z - port.z) < port.reach + 6) {
          if (Math.abs(p.y - port.upper) < 1)
            return (
              port.name +
              (port.middle
                ? ' · Lantern Row west · Market east'
                : ' · Gardens · Lifts east at both ends')
            )
          if (port.middle && Math.abs(p.y - port.middle) < 1)
            return 'Lantern Row · Garden lifts west · Incline at south end'
          if (Math.abs(p.y - port.market) < 1)
            return (
              port.name +
              ' · Street lift west · Tram centre · Gardens east' +
              (port.middle && p.z < port.z ? ' · Incline to Lantern Row' : '')
            )
        }
        continue
      }
      if (
        port.north !== undefined &&
        Math.abs(p.y - port.bridge) < 1 &&
        Math.abs(p.x - port.x - cfg.tram_offset_m / 2) <
          Math.abs(cfg.tram_offset_m) / 2 + cfg.car_width_m &&
        Math.abs(p.z - port.north - cfg.car_length_m / 2 - cfg.gallery_m / 2) < cfg.gallery_m
      )
        return (
          port.name +
          (cfg.tram_offset_m < 0
            ? ' · Bank lift west · Express east'
            : ' · Bank lift east · Express west')
        )
      if (
        Math.abs(p.y - port.bridge) < 1 &&
        Math.abs(p.x - port.x) < port.radius + cfg.pier_width_m &&
        Math.abs(p.z - port.z) < cfg.depth_m / 2 + cfg.gallery_m + 1
      )
        return (
          port.name +
          (cfg.tram_offset_m < 0
            ? ' · Gondola west · Roof lift east'
            : ' · Gondola east · Roof lift west') +
          (port.north === undefined ? '' : ' · Express at centre')
        )
    }
  return ''
}
