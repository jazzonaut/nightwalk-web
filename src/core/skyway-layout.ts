// Coordinate-only grid reservations shared with street furnishings.
import { worldgen } from './config.ts'
const { roads, motorway } = worldgen
const span = roads.major_spacing,
  signs = [-1, 1]
/** Junction half length in metres. Traffic enters on the kerb side of each arm. */
export const corner = 7
// Prefer two crossings per motorway region. Shift the entire row together
// when it would fall over the reserved Moon Port river and its tram route.
/** True if this boulevard row hosts a through elevated cross street. */
export function junction(j: number) {
  const rows = motorway.network.region_m[1] / span
  const half = rows / 2
  const region = Math.floor(j / rows)
  const mid = region * rows + half
  const w = worldgen.waterways
  const dry = (row: number) => {
    const river = 4 * w.spacing
    const dz = row * span - w.first_center
    return Math.abs(dz - Math.round(dz / river) * river) > w.bend + w.river_width[1] / 2 + corner
  }
  for (const s of signs) {
    for (let d = Math.floor(half / 2); d >= 0; d--) {
      const row = mid + s * d
      if (!dry(row)) continue
      if (j === row) return true
      break
    }
  }
  return false
}

/** Aim lamp arms parallel to a ramp where its slope passes through the light plane. */
export function underSlip(x: number, z: number) {
  if (!worldgen.sky_courts.enabled || !junction(z / span)) return false
  const pitch = 2 * span
  const u = x - Math.floor(x / pitch) * pitch
  return Math.abs(u - roads.minor_spacing * 1.5) < roads.minor_spacing / 4
}
