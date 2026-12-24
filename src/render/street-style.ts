// Architectural vocabulary for ordinary lots. No draws from the building generator.
import type { Block } from '../core/buildings.ts'
import type { Frontage } from '../core/frontage.ts'
import { quarters } from '../core/places.ts'
import { hash } from '../core/seed.ts'

/** Shop fittings in the order used by the instanced canopy and divider meshes. */
export const shopStyles = ['original', 'bow', 'timber', 'iron', 'tile'] as const
/** Construction used for one street-facing elevation. */
export type ShopStyle = (typeof shopStyles)[number]

/** The original café has a custom marquee and a low first cornice beneath the neon. */
export const nightOwlLot = '0/-1/r2/0/-48/1'

/** Match shopfront() in GLSL. Zero retains the original painted sign. */
export function shopEdition(code: number, bay: number) {
  return ((code ^ (code >>> 13) ^ Math.imul(bay, 0x9e3779b1)) >>> 0) % 5
}

// A district has two common trades. Individual lots also retain older fittings
// or pick up the styles of neighbouring trades.
const trades: Record<(typeof quarters)[number], readonly [ShopStyle, ShopStyle]> = {
  Exchange: ['bow', 'iron'],
  'Lantern Row': ['timber', 'tile'],
  Foundry: ['iron', 'original'],
  'West Gardens': ['tile', 'timber'],
  'Theatre Mile': ['bow', 'timber'],
  'Northline Central': ['iron', 'tile'],
  'Museum Quarter': ['bow', 'tile'],
  Marina: ['tile', 'iron'],
}

/** Choose a stable elevation for each exposed face. Leave station and gallery structures intact. */
export function streetStyle(block: Block, plan: Frontage, face: number): ShopStyle {
  if (
    block.indigo ||
    block.gallery ||
    block.stationFace ||
    block.box.min.y !== 0 ||
    face === plan.service ||
    !(plan.streetMask & (1 << face))
  )
    return 'original'
  if (block.id === nightOwlLot || (block.id === '1/-1/r2/48/-48/0' && face === 2)) return 'bow'
  // Do not cover the painted south wall of a warehouse.
  if (face === 3 && (block.seed & 3) === 3 && plan.area !== 1) return 'original'
  const key = hash(block.seed, plan.streetBlock, face, 0x68bb)
  const ward = quarters[plan.quarter]
  if (!ward) return 'original'
  if (block.landUse?.use === 'workshops') return key % 3 === 0 ? 'original' : 'iron'
  const local = trades[ward]
  const choice = key % 5
  if (choice === 0) return 'original'
  if (choice === 1) return shopStyles[1 + ((key >>> 12) % 4)]
  return local[choice === 2 ? hash(plan.streetBlock, plan.quarter) % 2 : (key >>> 16) & 1]
}
