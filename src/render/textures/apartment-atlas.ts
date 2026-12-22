// Furnished room elevations behind the Moonport window frames. No network textures.
import { CanvasTexture } from 'three'
import { Rng } from '../../core/seed.ts'

/** Sixteen variations of a 256 px room, with gutters for mipmapped parallax sampling. */
export function apartmentAtlas() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1024
  const ctx = canvas.getContext('2d')!
  const rng = new Rng(232153)
  const wood = '#613439',
    shade = '#492e35'
  function rect(x: number, y: number, w: number, h: number, color: string) {
    ctx.fillStyle = color
    ctx.fillRect(x, y, w, h)
  }
  function pool(x: number, y: number, r: number) {
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, r)
    gradient.addColorStop(0, '#fff7c0')
    gradient.addColorStop(0.24, '#ffb955bf')
    gradient.addColorStop(1, '#fb732600')
    ctx.fillStyle = gradient
    ctx.fillRect(x - r, y - r, r * 2, r * 2)
  }
  for (let tile = 0; tile < 16; tile++) {
    ctx.save()
    ctx.translate(256 * (tile % 4), 256 * Math.floor(tile / 4))
    ctx.beginPath()
    ctx.rect(0, 0, 256, 256)
    ctx.clip()
    rect(0, 0, 256, 256, ['#c58051', '#c0856d', '#ab7163', '#9e8072'][tile % 4])
    const lampX = rng.range(73, 186)
    const lampY = rng.range(53, 99)
    pool(lampX, lampY, 164)
    rect(0, 217, 256, 39, wood)
    rect(0, 18, 256, 9, '#633737')
    for (let j = 0; j < 3; j++) {
      const x = 36 + j * 61
      rect(x, 100, 49, 46, wood)
      rect(x + 3, 103, 43, 40, '#e9b888')
      rect(x + 7, 107, 35, 32, ['#805452', '#be7657', '#615558'][rng.int(3)])
      rect(x + 10, 119, 24, 7, '#e4b987')
    }
    const shelf = tile % 2 === 0 ? 18 : 175
    rect(shelf, 62, 64, 158, wood)
    for (let j = 0; j < 5; j++) {
      const y = 68 + 30 * j
      rect(shelf + 4, y, 56, 25, '#2c2230')
      for (let i = 0; i < 6; i++) {
        const height = rng.range(10, 24)
        rect(
          shelf + 6 + i * 9,
          y + 25 - height,
          7,
          height,
          ['#bb744f', '#cc975d', '#5f6a67', '#9e5241'][rng.int(4)],
        )
      }
    }
    const x = tile % 2 === 0 ? 121 : 45
    rect(x, 183, 94, 12, shade)
    for (const u of [x + 6, x + 80]) rect(u, 194, 6, 40, shade)
    if (tile % 3) {
      rect(x + 21, 159, 4, 26, shade)
      pool(x + 22, 158, 45)
      rect(x + 6, 148, 32, 14, '#ffefb0')
      rect(x + 62, 169, 17, 14, '#70423b')
      for (let j = 0; j < 14; j++) {
        ctx.fillStyle = j % 2 ? '#43402c' : '#65713a'
        ctx.beginPath()
        ctx.ellipse(
          x + 69 + rng.range(-10, 10),
          158 + rng.range(-8, 7),
          4,
          13,
          rng.range(-1, 1),
          0,
          Math.PI * 2,
        )
        ctx.fill()
      }
    } else {
      rect(x + 19, 149, 44, 31, shade)
      rect(x + 21, 151, 40, 26, '#7a8ea3')
      rect(x + 36, 176, 9, 9, shade)
    }
    if (tile % 4 === 0) {
      // A low couch and a mountain print replace the desk wall in the sitting rooms.
      rect(0, 51, 256, 141, '#be8864')
      pool(lampX, lampY, 154)
      rect(53, 78, 147, 67, wood)
      rect(58, 83, 137, 57, '#efb772')
      for (let j = 0; j < 3; j++) {
        ctx.fillStyle = ['#b36d51', '#735054', '#4b3b40'][j]
        ctx.beginPath()
        ctx.moveTo(58, 140)
        for (let i = 0; i < 9; i++) ctx.lineTo(58 + i * 17, 103 + 10 * j + rng.range(-14, 6))
        ctx.lineTo(195, 140)
        ctx.fill()
      }
      rect(32, 171, 192, 46, '#724448')
      for (let i = 0; i < 3; i++) rect(36 + 62 * i, 174, 59, 25, '#996455')
      for (const u of [22, 207]) rect(u, 182, 27, 42, wood)
    } else if (tile % 4 === 1) {
      // Sliding rice paper screen.
      rect(12, 65, 136, 157, '#f3bb81')
      for (let i = 0; i <= 6; i++) rect(12 + i * 22, 65, 3, 157, wood)
      for (let i = 0; i < 8; i++) rect(12, 65 + i * 22, 136, 3, wood)
      rect(40, 183, 120, 14, shade)
      rect(60, 163, 32, 20, '#3b4541')
      rect(65, 154, 22, 10, wood)
    }
    rect(lampX - 1, 0, 2, lampY, shade)
    rect(lampX - 16, lampY - 5, 32, 11, '#ffefc0')
    for (const side of [0, 1]) {
      const w = rng.int(36) + 10
      for (let i = 0; i < w; i += 3)
        rect(side ? 253 - i : i, 0, 3, 256, i % 2 ? '#522d34ba' : '#281927cc')
    }
    ctx.restore()
  }
  return new CanvasTexture(canvas)
}
