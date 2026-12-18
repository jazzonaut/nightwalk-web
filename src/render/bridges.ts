// Render adapters for the shared bridge geometry in core/bridges.ts. The core module emits
// abstract parts tagged by surface; these wrappers paint them into a Batch with the waterway palette.

import { Color } from 'three'

import { core } from '../core/config.ts'
import * as span from '../core/bridges.ts'
import type { Deck } from '../core/terrain.ts'
import type { Batch } from './batch.ts'

export { quayInterval, bridgeStyle } from '../core/bridges.ts'

const look = core.graphics.waterways

/** Render colour for each abstract bridge surface emitted by core/bridges.ts. */
const palette = {
  steel: new Color(look.bridge_steel),
  edge: new Color(look.bridge_light).multiplyScalar(0.72),
  amber: new Color(look.quay_light).multiplyScalar(1.45),
}

/** Wrap a Batch as a core `BridgeParts` sink that resolves surface names to palette colours. */
function paint(batch: Batch): span.BridgeParts {
  return {
    link: (a, b, width, surface) => batch.link(a, b, width, palette[surface]),
    put: (position, scale, surface) => batch.put(position, scale, palette[surface]),
  }
}

/**
 * Draw the suspension tower portals of channel `id` at the road crossing centred on `x`
 * (metres), spanning `half` metres either side. Adapts core `portals` to a Batch.
 */
export function paintPortals(batch: Batch, id: number, x: number, half: number) {
  span.portals(paint(batch), id, x, half)
}

/**
 * Draw one bridge rail side at `x` between the banks `low` and `high` (metres along the
 * crossing). Same geometry as core `bridgeSide`, which the viaduct also uses for collisions,
 * but painted into a Batch with the render palette.
 */
export function paintBridgeSide(
  batch: Batch,
  style: ReturnType<typeof span.bridgeStyle>,
  x: number,
  low: number,
  high: number,
  deck?: Deck,
) {
  span.bridgeSide(paint(batch), style, x, low, high, deck)
}
