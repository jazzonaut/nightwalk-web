// Shared locations for civic interiors, pedestrianised shopping streets and their furniture.
import { worldgen } from './config.ts'
import type { Cell } from './reservations.ts'
import { publicSpace } from './places.ts'
import { marketLot } from './viaduct.ts'
import type { localLinks } from './street-plan.ts'

/** Axis of the paired beds, basins and backboards, in metres from the square centre. */
export const furnitureAxis = 5.94

/** Longitudinal distance from a square centre to each fountain bowl in metres. */
export const fountainOffset = 3.74

/** The cell's empty plots whose shorter side is at least `square_min_span` metres. */
export function civicPlots(cell: Cell) {
  return cell.empty
    .map((index) => cell.plots[index])
    .filter(([x, z, X, Z]) => Math.min(X - x, Z - z) >= worldgen.buildings.square_min_span)
}

/** Use the planned centre where present, otherwise the district's seeded square. */
export function civicKind(cell: Cell, plot: Cell['plots'][number]) {
  const [x, z, X, Z] = plot
  return cell.civicSpaces.get(plot) ?? publicSpace((x + X) / 2, (z + Z) / 2, marketLot(x, z, X, Z))
}

/** A converted street's centre line and kerb limits in world metres. */
export type ShoppingLink = ReturnType<typeof localLinks> extends Generator<infer T> ? T : never

/** Signed offset in metres of end bollards and planters from a shopping street's axis. */
export function gardenOffset(side: number) {
  return side * (worldgen.roads.minor_width / 2 - 1.32)
}

/** Centre of a planted seat in link coordinates. Leave the approaches free on short links. */
export function planter(link: ShoppingLink, side: number) {
  const { start, end } = link
  if (end - start < 13) return
  return {
    u: (start + end) / 2 + side * (end - start) * 0.18,
    v: gardenOffset(side),
  }
}
