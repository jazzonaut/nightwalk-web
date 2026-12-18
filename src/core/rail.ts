// Night-line rail layout: which boulevards carry the elevated line, how its
// portal spans and carriages are sized, and the district each point belongs to.

import { worldgen } from './config.ts'

/** Spacing between major roads (boulevards) in metres. */
export const boulevard = worldgen.roads.major_spacing

/** Stagger trains on parallel lines by a fixed number of metres per world metre. */
export const linePhase = 0.32

/**
 * X coordinate in metres of the rail line nearest to `x`. Every second
 * north-south boulevard carries the night line.
 */
export const lineAt = (x: number) =>
  boulevard * (1 + 2 * Math.round((x - boulevard) / (2 * boulevard)))

/** Distance between rail portals in metres: five spans per boulevard. */
export const railSpan = boulevard / 5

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
  if (Math.abs(x - lineAt(x)) < boulevard * 0.3) return 1
  return Math.abs(z - Math.round(z / boulevard) * boulevard) < boulevard * 0.28 ? 0 : 2
}
