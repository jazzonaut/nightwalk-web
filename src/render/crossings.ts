import { Color } from 'three'
import { core } from '../core/config.ts'
import * as span from '../core/crossings.ts'
import type { Deck } from '../core/terrain.ts'
import type { Batch } from './batch.ts'
export { quayInterval, bridgeStyle } from '../core/crossings.ts'
const look = core.graphics.waterways
const palette = {
  steel: new Color(look.bridge_steel),
  edge: new Color(look.bridge_light).multiplyScalar(0.72),
  amber: new Color(look.quay_light).multiplyScalar(1.45),
}
function paint(batch: Batch): span.BridgeParts {
  return {
    link: (a, b, w, c) => batch.link(a, b, w, palette[c]),
    put: (p, d, c) => batch.put(p, d, palette[c]),
  }
}
export function portals(batch: Batch, id: number, x: number, half: number) {
  span.portals(paint(batch), id, x, half)
}
export function bridgeSide(
  batch: Batch,
  style: ReturnType<typeof span.bridgeStyle>,
  x: number,
  low: number,
  high: number,
  deck?: Deck,
) {
  span.bridgeSide(paint(batch), style, x, low, high, deck)
}
