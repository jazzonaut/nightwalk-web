// Night-line rail layout: which boulevards carry the elevated line, how its
// portal spans and carriages are sized, and the district each point belongs to.

import { worldgen, scenery, roadTraffic } from './config.ts'

/** Spacing between major roads (boulevards) in metres. */
export const boulevardSpacing = worldgen.roads.major_spacing

/** Stagger trains on parallel lines by a fixed number of metres per world metre. */
export const linePhase = 0.32

/**
 * X coordinate in metres of the rail line nearest to `x`. Every second
 * north-south boulevard carries the night line.
 */
export const lineAt = (x: number) =>
  boulevardSpacing * (1 + 2 * Math.round((x - boulevardSpacing) / (2 * boulevardSpacing)))

/** Distance between rail portals in metres: five spans per boulevard. */
export const railSpan = boulevardSpacing / 5

/** Carriage length in metres, including its coupler. */
export const carriageLength = 14

/** Carriages per train. */
export const carriageCount = 5

/**
 * District index at a world position: 1 along the rail line, 0 for the
 * market strips that follow the cross streets and 2 for the sheltered
 * residential interior blocks.
 */
export function district(x: number, z: number) {
  if (Math.abs(x - lineAt(x)) < boulevardSpacing * 0.3) return 1
  return Math.abs(z - Math.round(z / boulevardSpacing) * boulevardSpacing) < boulevardSpacing * 0.28
    ? 0
    : 2
}

/** R03 stops at one repeated position per train length cycle, in metres. */
export const stationOffset = (railSpan * 3) / 8

/** Distance between successive trains and platform centres, in metres. */
export function trainSpacing() {
  const { train_speed, train_interval } = scenery.blocks
  const spacing = train_speed * train_interval
  if (
    !Number.isFinite(spacing) ||
    spacing < carriageLength * carriageCount ||
    train_speed <= 0 ||
    train_interval <= 0
  )
    throw new RangeError('Train spacing must fit the full train')
  return spacing
}

/** Duration of a station dwell, centred on the timetable boundary, in seconds. */
export function trainDwell() {
  return Math.min(roadTraffic.dwell_seconds, scenery.blocks.train_interval / 3)
}

/** Unwrapped travel in metres. Cosine easing leaves time for the doors at both ends. */
export function trainProgress(time: number) {
  const interval = scenery.blocks.train_interval
  const dwell = trainDwell()
  const cycle = Math.floor((time + dwell / 2) / interval)
  const u = Math.min(1, Math.max(0, (time - cycle * interval - dwell / 2) / (interval - dwell)))
  return stationOffset + trainSpacing() * (cycle + 0.5 - 0.5 * Math.cos(Math.PI * u))
}

/** Derivative of trainProgress in metres per second for the rolling sound and Doppler shift. */
export function trainVelocity(time: number) {
  const interval = scenery.blocks.train_interval,
    dwell = trainDwell()
  const run = interval - dwell
  return (
    ((Math.PI * trainSpacing()) / (2 * run)) *
    Math.sin(Math.PI * Math.max(0, (((time + dwell / 2) % interval) - dwell) / run))
  )
}
