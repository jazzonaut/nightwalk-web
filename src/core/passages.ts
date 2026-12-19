// Discover real gaps between street walls without altering building or site draws.
import type { Block } from './buildings.ts'
import { frontage } from './frontage.ts'
import { quarter } from './places.ts'
import { hash } from './seed.ts'

/** Centreline and width in metres. Across passages follow X, the rest follow Z. */
export type Passage = {
  across: boolean
  line: number
  start: number
  end: number
  width: number
  seed: number
  ward: number
  covered: boolean
  display?: number
}
/** Metres above the pavement at the outside edge of the glazed canopy. */
export const canopyHeight = 5.66

const known = new WeakMap<Block[], Passage[]>()

/** Each pair of facing, ground-level parcels contributes at most one passage. */
export function passages(blocks: Block[]) {
  const cached = known.get(blocks)
  if (cached) return cached
  const list: Passage[] = []
  for (const a of blocks) {
    if (a.box.min.y) continue
    for (const b of blocks) {
      if (b.box.min.y || a === b) continue
      for (const across of [true, false]) {
        const along = across ? 'x' : 'z',
          cross = across ? 'z' : 'x'
        const width = b.box.min[cross] - a.box.max[cross]
        // A string of lanterns can span at most six metres. A three-metre lane leaves room for two walkers.
        if (width < 3 || width > 6) continue
        const start = Math.max(a.box.min[along], b.box.min[along])
        const end = Math.min(a.box.max[along], b.box.max[along])
        if (end - start < 5) continue
        const line = a.box.max[cross] + width / 2
        const mid = (start + end) / 2
        // Stay on a blind wall away from the shop door and utility cabinets.
        const face = across ? 2 : 0
        const display =
          end - start >= 12 &&
          width >= 3.75 &&
          frontage(a).front !== face &&
          !(frontage(a).streetMask & (1 << face))
            ? across
              ? end - 4
              : start + 4
            : undefined
        list.push({
          across,
          line,
          start,
          end,
          width,
          display,
          seed: hash(a.seed, b.seed),
          ward: quarter(across ? mid : line, across ? line : mid),
          covered: !across && a.seed % 2 === 0 && end - start >= 12,
        })
      }
    }
  }
  known.set(blocks, list)
  return list
}

/** Display cabinet outer dimensions in metres, including its lit header. */
export const caseSize = { length: 2.84, depth: 0.72, height: 2.74 }
