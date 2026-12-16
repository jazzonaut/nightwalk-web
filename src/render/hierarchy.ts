import { district } from './districts.ts'
import { worldgen } from '../core/config.ts'
import type { Block } from '../core/buildings.ts'
import type { World } from '../core/world.ts'

export type Crown = 'clock' | 'frame' | 'terraces'
const rules = worldgen.buildings
export function validateHierarchy(b = rules) {
  if (
    ![b.landmark_min_height, b.landmark_min_span, b.square_min_span].every(Number.isFinite) ||
    b.landmark_min_height < 30 ||
    b.landmark_min_span < 9 ||
    b.square_min_span < 24
  )
    throw RangeError('Insufficient clearance for a landmark or civic square')
}
validateHierarchy()
type Cells = World['cells']
type Cell = NonNullable<ReturnType<Cells['get']>>
export function civicPlots(cell: Cell) {
  return cell.empty
    .map((index) => cell.plots[index])
    .filter(([x, z, X, Z]) => Math.min(X - x, Z - z) >= rules.square_min_span)
}

// Compare the last occupied floor of each tower, ignoring plant rooms.
// Ties are stable across streaming orders. Incomplete neighbourhoods are
// always beyond the shared fade distance and cannot nominate a winner.
export function landmarks(cells: Cells) {
  const nominees = new Map<string, Block>()
  const taller = (a: Block, b: Block) =>
    a.box.max.y > b.box.max.y || (a.box.max.y === b.box.max.y && a.id < b.id)
  for (const [key, cell] of cells) {
    let best: Block | undefined
    for (const [k, block] of cell.blocks.entries()) {
      const next = cell.blocks[k + 1]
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
