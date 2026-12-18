// The standalone river basin scene: seeded terraced bank strips, tower
// lots on each terrace and sky bridges between neighbouring towers.

import { basin } from './config.ts'
import { random } from './world.ts'

/**
 * Generate the basin for `seed`. Bank strips meet exactly along the same
 * sampled shoreline. Depth runs outward from each quay, leaving the avenue
 * on x = 0 clear for the viaduct. `shore(x, side)` is the bank Z for side ±1.
 */
export function waterfront(seed: number) {
  if (
    !Number.isSafeInteger(basin.blocks_each_side) ||
    !Number.isSafeInteger(basin.terraces) ||
    basin.blocks_each_side < 1 ||
    basin.terraces < 1 ||
    basin.blocks_each_side * basin.terraces > 2048 ||
    basin.block_depth <= 0 ||
    basin.block_width <= 0 ||
    basin.river_width <= 18 ||
    basin.pylon_height <= basin.deck_height + 7
  )
    throw new RangeError('Invalid waterfront dimensions')
  const rng = random(seed, 3)
  const phase = rng() * Math.PI * 2
  // River centreline: two long meanders and a shorter ripple, zero at x = 0.
  const bend = (x: number) =>
    basin.bend * (Math.sin(x / 178 + phase) - Math.sin(phase) + 0.26 * Math.sin(x / 77))
  const shore = (x: number, side: number) =>
    bend(x) + side * (basin.river_width / 2 + 9 * Math.sin(x / 94))

  type Lot = {
    x: number
    z: number
    y: number
    width: number
    depth: number
    angle: number
    height: number
    style: number
    side: number
  }
  const lots: Lot[] = [],
    links: { a: Lot; b: Lot; y: number }[] = [],
    banks: { left: number; right: number; z0: number; z1: number; y: number; side: number }[] = []

  for (const side of [-1, 1]) {
    // Tallest towers cluster around a seeded X on each bank.
    const cluster = (side < 0 ? -1 : 1) * (85 + rng() * 72)
    for (let i = -basin.blocks_each_side; i < basin.blocks_each_side; i++) {
      const left = i * basin.block_width,
        right = left + basin.block_width
      const x = (left + right) / 2,
        z0 = shore(left, side),
        z1 = shore(right, side)
      const angle = -Math.atan2(z1 - z0, basin.block_width)
      let previous: Lot | undefined
      for (let j = 0; j < basin.terraces; j++) {
        const y = 3 + basin.rise * j * (0.54 + 0.46 * Math.sin(x / 128 + phase) ** 2)
        const near = side * j * basin.block_depth
        banks.push({ left, right, z0: z0 + near, z1: z1 + near, y, side })
        const z = (z0 + z1) / 2 + near + side * basin.block_depth * 0.54
        // The two blocks either side of the viaduct are narrower.
        const width = (i === -1 || i === 0 ? 17 : 23) + rng() * 8
        const depth = 22 + rng() * 7
        const peak = Math.exp(-(((x - cluster) / 127) ** 2))
        const height =
          17 +
          (14 + rng() ** 1.6 * (81 + peak * 169)) * (side < 0 ? 1 : 0.72) * (j === 0 ? 0.43 : 1)
        const lot = {
          x: x + Math.sign(x) * (Math.abs(x) < basin.block_width ? 7 : 0),
          z,
          y,
          width,
          depth,
          angle,
          height,
          style: Math.floor(rng() * 4),
          side,
        }
        lots.push(lot)
        // A sky bridge to the terrace below, between their shared floors.
        if (previous && rng() < basin.link_chance) {
          const bottom = Math.max(y, previous.y) + 10
          const top = Math.min(y + height, previous.y + previous.height) - 7
          if (top > bottom) links.push({ a: previous, b: lot, y: bottom + (top - bottom) * 0.48 })
        }
        previous = lot
      }
    }
  }
  return { banks, lots, links, shore }
}
