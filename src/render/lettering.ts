// Shop lettering: record-shop colour branches, café sign selection and the
// shared lettering atlas for the quay sign, café signs and the river service.

import { CanvasTexture } from 'three'

import { scenery } from '../core/config.ts'

/** Atlas size in pixels; the canvas is square. */
const atlasSize = 1024

/**
 * Channel orders for the record-shop artwork. Facing shops use separate
 * pairs of colours. On corners, use the side facing the cross street to
 * distinguish the two ends of the same crossing. A shop between crossings can
 * use either colour from its pair.
 */
export const recordPalettes = ['rgb', 'bgr', 'grb', 'rbg'] as const

/**
 * Index into `recordPalettes` for a record shop.
 * `face` is the facade face index (0-3), `seed` the block seed and
 * `streetMask` the 4-bit mask of faces that front a street.
 */
export function recordBranch(face: number, seed: number, streetMask: number) {
  const sides = (streetMask >> (face < 2 ? 2 : 0)) & 3
  const variant = sides === 1 ? 0 : sides === 2 ? 1 : (seed >>> 16) & 1
  return (face % 2) * 2 + variant
}

/** Eight café signs as [title, caption]. They fill the middle two atlas rows at half resolution. */
const cafes = [
  ['BLUE HOUR', 'J A Z Z   /   B A R'],
  ['KISSA 24', 'C O F F E E   +   T O A S T'],
  ['HALF MOON', 'L A T E   K I T C H E N'],
  ['NIGHT OWL', 'E S P R E S S O'],
  ['EMBER', 'G R I L L   /   B A R'],
  ['LOW TIDE', 'T E A   R O O M'],
  ['SIDETRACK', 'J A Z Z   /   V I N Y L'],
  ['COPPER', 'C O F F E E   H O U S E'],
]

/**
 * Café sign index (0-7) for a world position in metres. A staggered repeat
 * keeps the same name out of adjacent and diagonal cells. The pattern is
 * anchored on the original Blue Hour near the starting junction.
 */
export function cafeIndex(x: number, z: number) {
  const step = scenery.shops.branch_spacing_m
  const column = Math.floor(x / step),
    row = Math.floor(z / step)
  return (column + 3 * row + 5) & 7
}

/**
 * Draws the white lettering atlas: the quay sign in the top quarter, the
 * café signs in a 2 x 4 grid below it and the river service in the bottom quarter.
 */
export function letteringAtlas() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = atlasSize
  const context = canvas.getContext('2d')!
  const signs = [
    ['SOUTH  QUAY', 'BONDED STORES   •   EST. 1936'],
    ...cafes,
    ['NIGHT LINE', 'RIVER SERVICE   /   02'],
  ]
  for (const [row, [title, caption]] of signs.entries()) {
    context.save()
    if (row === cafes.length + 1) context.translate(0, 768)
    else if (row > 0) {
      context.translate(((row - 1) % 2) * 512, 256 + Math.floor((row - 1) / 2) * 128)
      context.scale(0.5, 0.5)
    }
    context.fillStyle = context.strokeStyle = 'white'
    context.textAlign = 'center'
    context.lineWidth = 5
    // The freestanding signs draw their frames in screen space.
    if (row === 0) context.strokeRect(28, 18, 968, 220)
    context.font = 'bold 132px Georgia'
    context.fillText(title, 512, 151, 900)
    context.font = 'bold 40px monospace'
    context.fillText(caption, 512, 211, 870)
    context.restore()
  }
  const map = new CanvasTexture(canvas)
  map.anisotropy = 8
  return map
}
