/**
 * The skyline hierarchy: which towers become landmarks and what crown each
 * gets, and which empty plots are large enough for a civic square.
 */

import type { Block } from '../core/buildings.ts'
import { worldgen } from '../core/config.ts'
import type { World } from '../core/world.ts'

import { district } from './districts.ts'

/** Landmark crown styles: clock faces near squares, signal frames in the railway district, terraces elsewhere. */
export type Crown = 'clock' | 'frame' | 'terraces'

type Cells = World['cells']
type Cell = NonNullable<ReturnType<Cells['get']>>

const rules = worldgen.buildings

/**
 * Throw unless the landmark and square thresholds (metres) leave room for
 * the crown and square geometry: at least 30 m tall, 9 m and 24 m spans.
 */
export function validateHierarchy(limits = rules) {
  if (
    ![limits.landmark_min_height, limits.landmark_min_span, limits.square_min_span].every(
      Number.isFinite,
    ) ||
    limits.landmark_min_height < 30 ||
    limits.landmark_min_span < 9 ||
    limits.square_min_span < 24
  )
    throw RangeError('Insufficient clearance for a landmark or civic square')
}

validateHierarchy()

/** The cell's empty plots whose shorter side is at least `square_min_span` metres. */
export function civicPlots(cell: Cell) {
  return cell.empty
    .map((index) => cell.plots[index])
    .filter(([x, z, X, Z]) => Math.min(X - x, Z - z) >= rules.square_min_span)
}

/**
 * Pick at most one landmark per cell: the tallest qualifying tower that is
 * not beaten by a nominee in any of the eight neighbouring cells.
 *
 * Compare the last occupied floor of each tower, ignoring plant rooms.
 * Ties are stable across streaming orders. Incomplete neighbourhoods are
 * always beyond the shared fade distance and cannot nominate a winner.
 */
export function landmarks(cells: Cells) {
  const nominees = new Map<string, Block>()
  const taller = (a: Block, b: Block) =>
    a.box.max.y > b.box.max.y || (a.box.max.y === b.box.max.y && a.id < b.id)
  for (const [key, cell] of cells) {
    let best: Block | undefined
    for (const [index, block] of cell.blocks.entries()) {
      // Only the top section of each tower counts.
      const next = cell.blocks[index + 1]
      if (block.roof || (next?.id === block.id && !next.roof)) continue
      const { min, max } = block.box
      if (
        max.y < rules.landmark_min_height ||
        Math.min(max.x - min.x, max.z - min.z) < rules.landmark_min_span
      )
        continue
      if (!best || taller(block, best)) best = block
    }
    if (best) nominees.set(key, best)
  }
  const selected = new Map<Block, Crown>()
  candidate: for (const [key, block] of nominees) {
    let square = false
    const { i, j } = cells.get(key)!
    for (let x = i - 1; x <= i + 1; x++)
      for (let z = j - 1; z <= j + 1; z++) {
        const neighbour = x + ',' + z
        const other = nominees.get(neighbour)
        const cell = cells.get(neighbour)
        if (!cell || (other && taller(other, block))) continue candidate
        if (cell.empty.length && civicPlots(cell).length) square = true
      }
    const { min, max } = block.box
    const railway = district((min.x + max.x) / 2, (min.z + max.z) / 2) === 1
    selected.set(block, railway ? 'frame' : square ? 'clock' : 'terraces')
  }
  return selected
}
