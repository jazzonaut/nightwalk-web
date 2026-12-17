import { MathUtils } from 'three'
import { landform } from './terrain.ts'
import { pairAt, crossingHalf } from './waterways.ts'
import type { Flight as Craft } from './traffic.ts'
import { lineAt } from './rail.ts'
import { core, roadTraffic, scenery, skycraft, worldgen } from './config.ts'
// Lower the chassis as the short suspension struts extend. The physical
// waypoint stays fixed and every scale lands flush on its own surface.
export const foldedDepth = 0.84 + 0.114 / 2
// The light pass and vehicle batch share this offset. Ease the lowest
// traffic up before the treeline or a raised deck, keeping stops at grade.
function clearance(c: Craft) {
  if (c.profile !== 'drifter') return 0
  const { x, y, z } = c.p
  // Height-only suspension samples have no surrounding terrain.
  if (!Number.isFinite(x) || !Number.isFinite(z)) return 0
  const id = pairAt(z)
  const spacing = worldgen.roads.major_spacing
  const n = Math.floor(x / spacing)
  const { hill } = landform(id, n)
  const distance = Math.max(hill.min.x - x, x - hill.max.x, hill.min.z - z, z - hill.max.z)
  const margin = worldgen.waterways.island_clearance
  const treeTop = hill.max.y + core.graphics.waterways.island_tree_height[1]
  const grove = hill.isEmpty()
    ? 0
    : Math.max(0, treeTop + skycraft.drifter.altitude_min - y) *
      (1 - MathUtils.smoothstep(distance, 0, margin))
  const i = Math.round(x / spacing)
  const deck = landform(id, i).deck
  const span = deck
    ? deck.height(z) *
      (1 - MathUtils.smoothstep(Math.abs(x - i * spacing), crossingHalf, crossingHalf + margin))
    : 0
  // Lift low taxis into a separate band over cross-town shuttles and
  // over the train roofs. Settle only on the open road median.
  const bay = worldgen.roads.major_width / 2 - roadTraffic.parking_clearance
  const boulevardDistance = Math.abs(z - Math.round(z / spacing) * spacing - bay)
  const buffer = skycraft.render.wash_radius
  const shuttle =
    Math.max(0, roadTraffic.shuttle_height + 2 * buffer - y) *
    (1 - MathUtils.smoothstep(boulevardDistance, buffer, bay))
  const rail =
    Math.max(0, scenery.blocks.rail_height + skycraft.drifter.altitude_min - y) *
    (1 - MathUtils.smoothstep(Math.abs(x - lineAt(x)), buffer, buffer + margin))
  return Math.max(span, grove, shuttle, rail)
}
export function landing(c: Craft) {
  if (c.phase === 'hover') return { idle: 0, travel: 0, drop: 0 }
  const { render, landing } = skycraft
  const height = ['rest', 'land', 'rise'].includes(c.phase)
    ? c.p.y - c.landingHeight - landing.settle_altitude
    : Infinity
  const idle = 1 - MathUtils.smoothstep(height, 0, render.idle_height)
  const open = 1 - MathUtils.smoothstep(height, 0, render.gear_height)
  const road = c.profile === 'drifter' || c.shuttle ? worldgen.roads.road_height : 0
  const stroke = render.gear_stroke
  return {
    idle,
    travel: stroke * open,
    drop:
      (landing.settle_altitude - road - c.scale * (foldedDepth + stroke)) * open -
      Math.max(clearance(c), c.lift ?? 0) * (1 - open),
  }
}
