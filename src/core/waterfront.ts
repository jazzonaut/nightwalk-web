import { basin as c } from './config.ts'
import { random } from './world.ts'

// Bank strips meet exactly along the same sampled shoreline. Depth runs
// outward from each quay, leaving the avenue on x=0 clear for the viaduct.
export function waterfront(seed: number) {
  if (
    !Number.isSafeInteger(c.blocks_each_side) ||
    !Number.isSafeInteger(c.terraces) ||
    c.blocks_each_side < 1 ||
    c.terraces < 1 ||
    c.blocks_each_side * c.terraces > 2048 ||
    c.block_depth <= 0 ||
    c.block_width <= 0 ||
    c.river_width <= 18 ||
    c.pylon_height <= c.deck_height + 7
  )
    throw new RangeError('Invalid waterfront dimensions')
  const r = random(seed, 3)
  const phase = r() * Math.PI * 2
  const bend = (x: number) =>
    c.bend * (Math.sin(x / 178 + phase) - Math.sin(phase) + 0.26 * Math.sin(x / 77))
  const shore = (x: number, side: number) =>
    bend(x) + side * (c.river_width / 2 + 9 * Math.sin(x / 94))
  const lots = [],
    links = [],
    banks = []
  for (const side of [-1, 1]) {
    const cluster = (side < 0 ? -1 : 1) * (85 + r() * 72)
    for (let i = -c.blocks_each_side; i < c.blocks_each_side; i++) {
      const left = i * c.block_width,
        right = left + c.block_width
      const x = (left + right) / 2,
        z0 = shore(left, side),
        z1 = shore(right, side)
      const angle = -Math.atan2(z1 - z0, c.block_width)
      let prev
      for (let j = 0; j < c.terraces; j++) {
        const y = 3 + c.rise * j * (0.54 + 0.46 * Math.sin(x / 128 + phase) ** 2)
        const near = side * j * c.block_depth
        banks.push({ left, right, z0: z0 + near, z1: z1 + near, y, side })
        const z = (z0 + z1) / 2 + near + side * c.block_depth * 0.54
        const width = (i === -1 || i === 0 ? 17 : 23) + r() * 8
        const depth = 22 + r() * 7
        const peak = Math.exp(-(((x - cluster) / 127) ** 2))
        const height =
          17 + (14 + r() ** 1.6 * (81 + peak * 169)) * (side < 0 ? 1 : 0.72) * (j === 0 ? 0.43 : 1)
        const lot = {
          x: x + Math.sign(x) * (Math.abs(x) < c.block_width ? 7 : 0),
          z,
          y,
          width,
          depth,
          angle,
          height,
          style: Math.floor(r() * 4),
          side,
        }
        lots.push(lot)
        if (prev && r() < c.link_chance) {
          const bottom = Math.max(y, prev.y) + 10
          const top = Math.min(y + height, prev.y + prev.height) - 7
          if (top > bottom) links.push({ a: prev, b: lot, y: bottom + (top - bottom) * 0.48 })
        }
        prev = lot
      }
    }
  }
  return { banks, lots, links, shore }
}
