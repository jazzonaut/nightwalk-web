import { CanvasTexture } from 'three'

// Four monochrome stencils. Materials supply pigment and emission.
export function lettering() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1024
  const ctx = canvas.getContext('2d')!
  for (const [row, [title, caption]] of [
    ['SOUTH  QUAY', 'BONDED STORES   •   EST. 1936'],
    ['BLUE HOUR', 'J A Z Z   /   B A R'],
    ['KISSA  24', 'C O F F E E   +   T O A S T'],
    ['NIGHT LINE', 'RIVER SERVICE   /   02'],
  ].entries()) {
    const y = row * 256
    ctx.fillStyle = ctx.strokeStyle = 'white'
    ctx.textAlign = 'center'
    ctx.lineWidth = 5
    // The freestanding signs draw their frames in screen space.
    if (row === 0) ctx.strokeRect(28, y + 18, 968, 220)
    ctx.font = 'bold 132px Georgia'
    ctx.fillText(title, 512, y + 151, 900)
    ctx.font = 'bold 40px monospace'
    ctx.fillText(caption, 512, y + 211, 870)
  }
  const map = new CanvasTexture(canvas)
  map.anisotropy = 8
  return map
}
