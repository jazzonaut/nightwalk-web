// Pinnate fern mask with tapered leaflets, veins and small spore clusters.
import { CanvasTexture } from 'three'
import { hash, Rng } from '../../core/seed.ts'
import { worldgen } from '../../core/config.ts'

/** Foliage luminance and coverage, with the stem rooted at UV (0.5, 0). */
export function fernTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 1024
  const ctx = canvas.getContext('2d')!
  const rng = new Rng(hash(worldgen.seed, 6832))
  ctx.translate(256, 1024)
  ctx.beginPath()
  ctx.moveTo(-8, 0)
  ctx.lineTo(0, -1014)
  ctx.lineTo(8, 0)
  ctx.fillStyle = '#bbbbbb'
  ctx.fill()
  for (let j = 0; j < 34; j++)
    for (const side of [-1, 1]) {
      const t = (j + (side > 0 ? 0.48 : 0)) / 34
      ctx.save()
      ctx.translate(0, -(120 + t * 860))
      ctx.scale(side, 1)
      const span =
        (0.24 + 0.76 * Math.sin(Math.PI * (t * 0.85 + 0.15)) ** 0.63) * rng.range(177, 246)
      const lift = span * (0.16 + 0.42 * t) + 14
      const shade = Math.round(rng.range(72, 165) + 60 * t)
      const gradient = ctx.createLinearGradient(0, 0, span, -lift)
      gradient.addColorStop(0, '#383838')
      gradient.addColorStop(0.7, 'rgb(' + [shade, shade, shade].join(',') + ')')
      gradient.addColorStop(1, '#eee')
      ctx.fillStyle = gradient
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.bezierCurveTo(span * 0.28, -32, span * 0.64, -lift - 3, span, -lift)
      ctx.bezierCurveTo(span * 0.6, -lift + 23, span * 0.28, 16, 0, 2)
      ctx.fill()
      ctx.strokeStyle = '#ffffff88'
      ctx.lineWidth = 1.6
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.quadraticCurveTo(span * 0.52, -lift * 0.52, span, -lift)
      ctx.stroke()
      for (let i = 1; i < 13; i++) {
        ctx.fillStyle = i % 2 ? '#ffffff66' : '#00000066'
        ctx.fillRect((i * span) / 15, 5 - (i * lift) / 15, 2.4, 2.4)
      }
      ctx.restore()
    }
  const texture = new CanvasTexture(canvas)
  texture.anisotropy = 4
  return texture
}
