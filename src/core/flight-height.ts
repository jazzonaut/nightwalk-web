// Visual ride height of low skycraft: landing gear extension and the extra lift that carries
// road-level drifters over islands, decks, shuttles and trains.

import { MathUtils } from 'three'

import { core, roadTraffic, scenery, skycraft, worldgen } from './config.ts'
import { lineAt } from './rail.ts'
import { landform } from './terrain.ts'
import type { RenderedFlight as Craft } from './traffic.ts'
import { crossingHalf, pairAt } from './waterways.ts'

const { smoothstep } = MathUtils

/**
 * Folded chassis depth below the waypoint in model units, scaled by each craft. Lower the
 * chassis as the short suspension struts extend. The physical waypoint stays fixed and every
 * scale lands flush on its own surface.
 */
export const foldedDepth = 0.84 + 0.114 / 2

/**
 * Extra height in metres for a low drifter. The light pass and vehicle batch share this
 * offset. Eases the lowest traffic up before the treeline or a raised deck, keeping stops at
 * grade.
 */
function clearance(craft: Craft) {
  if (craft.profile !== 'drifter') return 0
  const { x, y, z } = craft.p
  // Height-only suspension samples have no surrounding terrain.
  if (!Number.isFinite(x) || !Number.isFinite(z)) return 0

  // Clear the island treeline, fading out over the island clearance margin.
  const id = pairAt(z)
  const spacing = worldgen.roads.major_spacing
  const span = Math.floor(x / spacing)
  const { hill } = landform(id, span)
  const distance = Math.max(hill.min.x - x, x - hill.max.x, hill.min.z - z, z - hill.max.z)
  const margin = worldgen.waterways.island_clearance
  const treeTop = hill.max.y + core.graphics.waterways.island_tree_height[1]
  const grove = hill.isEmpty()
    ? 0
    : Math.max(0, treeTop + skycraft.drifter.altitude_min - y) *
      (1 - smoothstep(distance, 0, margin))

  // Ride over the nearest crossing deck.
  const crossing = Math.round(x / spacing)
  const deck = landform(id, crossing).deck
  const deckLift = deck
    ? deck.height(z) *
      (1 - smoothstep(Math.abs(x - crossing * spacing), crossingHalf, crossingHalf + margin))
    : 0

  // Lift low taxis into a separate band over cross-town shuttles and over the train roofs.
  // Settle only on the open road median.
  const bay = worldgen.roads.major_width / 2 - roadTraffic.parking_clearance
  const boulevardDistance = Math.abs(z - Math.round(z / spacing) * spacing - bay)
  const buffer = skycraft.render.wash_radius
  const shuttle =
    Math.max(0, roadTraffic.shuttle_height + 2 * buffer - y) *
    (1 - smoothstep(boulevardDistance, buffer, bay))
  const rail =
    Math.max(0, scenery.blocks.rail_height + skycraft.drifter.altitude_min - y) *
    (1 - smoothstep(Math.abs(x - lineAt(x)) - worldgen.rail.bend_m, buffer, buffer + margin))
  return Math.max(deckLift, grove, shuttle, rail)
}

/**
 * Landing gear state of a craft: `idle` and gear `open` weights in [0, 1] become `idle`,
 * strut `travel` in model units, and `drop`, the vertical render offset in metres.
 */
export function landing(craft: Craft) {
  if (craft.phase === 'hover') return { idle: 0, travel: 0, drop: 0 }
  const { render, landing } = skycraft
  const height = ['rest', 'land', 'rise'].includes(craft.phase)
    ? craft.p.y - craft.landingHeight - landing.settle_altitude
    : Infinity
  const idle = 1 - smoothstep(height, 0, render.idle_height)
  const open = 1 - smoothstep(height, 0, render.gear_height)
  const road = craft.profile === 'drifter' || craft.shuttle ? worldgen.roads.road_height : 0
  const stroke = render.gear_stroke
  return {
    idle,
    travel: stroke * open,
    drop:
      (landing.settle_altitude - road - craft.scale * (foldedDepth + stroke)) * open -
      Math.max(clearance(craft), craft.lift ?? 0) * (1 - open),
  }
}
