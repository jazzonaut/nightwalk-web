import { CanvasTexture } from 'three'
import { scenery } from '../core/config.ts'

// Facing shops use separate pairs of colours. On corners, use the side
// facing the cross street to distinguish the two ends of the same crossing.
// A shop between crossings can use either colour from its pair.
export const recordPalettes = ['rgb', 'bgr', 'grb', 'rbg'] as const
export function recordBranch(face: number, seed: number, streetMask: number) {
  const sides = (streetMask >> (face < 2 ? 2 : 0)) & 3
  const variant = sides === 1 ? 0 : sides === 2 ? 1 : (seed >>> 16) & 1
  return (face % 2) * 2 + variant
}

// The middle two rows hold eight café signs at half resolution.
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
// A staggered repeat keeps the same name out of adjacent and diagonal cells.
// Anchor the pattern on the original Blue Hour near the starting junction.
export function cafeIndex(x: number, z: number) {
  const step = scenery.shops.branch_spacing_m
  const column = Math.floor(x / step),
    row = Math.floor(z / step)
  return (column + 3 * row + 5) & 7
}
export function lettering() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1024
  const ctx = canvas.getContext('2d')!
  for (const [row, [title, caption]] of [
    ['SOUTH  QUAY', 'BONDED STORES   •   EST. 1936'],
    ...cafes,
    ['NIGHT LINE', 'RIVER SERVICE   /   02'],
  ].entries()) {
    ctx.save()
    if (row === cafes.length + 1) ctx.translate(0, 768)
    else if (row > 0) {
      ctx.translate(((row - 1) % 2) * 512, 256 + Math.floor((row - 1) / 2) * 128)
      ctx.scale(0.5, 0.5)
    }
    ctx.fillStyle = ctx.strokeStyle = 'white'
    ctx.textAlign = 'center'
    ctx.lineWidth = 5
    // The freestanding signs draw their frames in screen space.
    if (row === 0) ctx.strokeRect(28, 18, 968, 220)
    ctx.font = 'bold 132px Georgia'
    ctx.fillText(title, 512, 151, 900)
    ctx.font = 'bold 40px monospace'
    ctx.fillText(caption, 512, 211, 870)
    ctx.restore()
  }
  const map = new CanvasTexture(canvas)
  map.anisotropy = 8
  return map
}
