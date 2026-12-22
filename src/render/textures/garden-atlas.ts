// Four mipmapped botanical cutouts for the Moonport terraces. Draw once per renderer.
import { CanvasTexture } from 'three'
import { Rng } from '../../core/seed.ts'

/** One 512 px tile each for laurel, flowering branches, ferns and dropping vines. */
export function gardenAtlas() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1024
  const ctx = canvas.getContext('2d')!
  const rng = new Rng(43215)
  ctx.lineCap = 'round'
  function stem(x: number, y: number, u: number, v: number, r: number, color: string) {
    ctx.strokeStyle = color
    ctx.lineWidth = r
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(u, v)
    ctx.stroke()
  }
  function leaf(x: number, y: number, angle: number, length: number, width: number, light: number) {
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(angle)
    const hue = rng.range(75, 148)
    const color = (l: number) => 'hsl(' + hue + ', ' + rng.range(36, 64) + '%, ' + l + '%)'
    const grad = ctx.createLinearGradient(0, -width, 0, width)
    grad.addColorStop(0, color(light * 0.68))
    grad.addColorStop(0.49, color(light * 0.96))
    grad.addColorStop(0.51, color(light * 0.58))
    grad.addColorStop(1, color(light * 1.14))
    ctx.fillStyle = grad
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.bezierCurveTo(length * 0.34, -width, length * 0.66, -width, length, 0)
    ctx.bezierCurveTo(length * 0.75, width, length * 0.32, width * 1.13, 0, 0)
    ctx.fill()
    stem(0, 0, length * 0.84, 0, 1.05, '#eaffaa75')
    for (let i = 1; i <= 3; i++)
      for (const s of [-1, 1])
        stem(length * i * 0.17, 0, length * (i * 0.17 + 0.16), s * width * 0.53, 0.8, '#dcf7aa53')
    ctx.restore()
  }
  function blossom(x: number, y: number) {
    ctx.save()
    ctx.translate(x, y)
    ctx.fillStyle = rng.double() < 0.5 ? '#ff8b67' : '#ffce99'
    for (let j = 0; j < 5; j++) {
      ctx.rotate((Math.PI * 2) / 5)
      ctx.beginPath()
      ctx.ellipse(6, 0, 7.5, 4.2, 0, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.fillStyle = '#ffedaa'
    ctx.fillRect(-3, -3, 6, 6)
    ctx.restore()
  }
  for (let tile = 0; tile < 4; tile++) {
    ctx.save()
    ctx.translate(512 * (tile % 2), 512 * Math.floor(tile / 2))
    ctx.beginPath()
    ctx.rect(3, 3, 506, 506)
    ctx.clip()
    const vine = tile === 3,
      fern = tile === 2
    for (let branch = 0; branch < 9; branch++) {
      const side = branch % 2 ? 1 : -1
      const spread = branch / 9
      const dx = side * spread * (fern ? 232 : 191)
      const reach = (1 - 0.56 * spread) * rng.range(380, 458)
      let x = vine ? 256 + dx : 256,
        y = 504
      const count = fern ? 20 : 10
      const phase = rng.range(0, 6)
      const color = fern ? '#96ac50' : '#80643d'
      for (let j = 1; j <= count; j++) {
        const t = j / count
        const u = 256 + (vine ? dx + 16 * Math.sin(phase + t * 8) : dx * t) + rng.range(-6, 6)
        const v = 504 - reach * (fern ? Math.sin(t * 1.6) : t)
        stem(x, y, u, v, 5 - 3.6 * t, color)
        const angle = Math.atan2(v - y, u - x)
        x = u
        y = v
        for (const s of [-1, 1]) {
          const size = (fern ? 55 : 65) * rng.range(0.65, 1.16) * (1 - 0.48 * t * t)
          leaf(
            x,
            y,
            angle + s * rng.range(0.62, 1.36),
            size,
            size * (fern ? 0.09 : 0.29),
            rng.range(35, 65) + t * 19,
          )
        }
        if ((tile === 1 || vine) && j > 3 && rng.double() < 0.24) blossom(x, y)
      }
    }
    ctx.restore()
  }
  const map = new CanvasTexture(canvas)
  map.anisotropy = 1
  return map
}
