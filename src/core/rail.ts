import { worldgen } from './config.ts'
export const boulevard = worldgen.roads.major_spacing
// Stagger trains on parallel lines by a fixed number of metres per world metre.
export const linePhase = 0.32
// Every second north-south boulevard carries the night line. The market
// follows the cross streets. The sheltered interior blocks are residential.
export const lineAt = (x: number) =>
  boulevard * (1 + 2 * Math.round((x - boulevard) / (2 * boulevard)))

// Five portal spans per boulevard. Carriage length includes its coupler.
export const railSpan = boulevard / 5
export const carriageLength = 14,
  carriageCount = 5
export function district(x: number, z: number) {
  if (Math.abs(x - lineAt(x)) < boulevard * 0.3) return 1
  return Math.abs(z - Math.round(z / boulevard) * boulevard) < boulevard * 0.28 ? 0 : 2
}
