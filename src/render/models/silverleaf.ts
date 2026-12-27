// Folded leaves on the wet slopes. Each rib carries a pair of curved, veined lobes.
import * as T from 'three'
import { hash, Rng } from '../../core/seed.ts'
import { worldgen } from '../../core/config.ts'

/** One tapered frond with a silver midrib, fine veins and torn margins. */
export function silverleafTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 512
  const ctx = canvas.getContext('2d')!
  const rng = new Rng(hash(worldgen.seed, 617))
  const gradient = ctx.createLinearGradient(0, 512, 0, 0)
  gradient.addColorStop(0, '#262626')
  gradient.addColorStop(0.63, '#787878')
  gradient.addColorStop(1, '#fafafa')
  ctx.lineCap = 'round'
  for (let side of [-1, 1]) {
    for (let i = 0; i < 78; i++) {
      const f = i / 78
      const y = 490 - f * 448
      const w = 120 * side * Math.sin(f * Math.PI) ** 0.62 * rng.range(0.84, 1)
      const dy = rng.range(12, 46)
      ctx.beginPath()
      ctx.moveTo(128, y)
      ctx.quadraticCurveTo(128 + w * 0.63, y - dy * 0.27, 128 + w, y - dy)
      ctx.lineWidth = rng.range(5, 11)
      ctx.strokeStyle = gradient
      ctx.stroke()
      ctx.lineWidth = rng.range(0.4, 1.8)
      ctx.strokeStyle = i % 2 ? '#ffffff90' : '#05050570'
      ctx.stroke()
    }
  }
  ctx.strokeStyle = '#ededed'
  ctx.beginPath()
  ctx.moveTo(125, 512)
  ctx.lineTo(128, 18)
  ctx.lineTo(131, 512)
  ctx.fillStyle = '#eeeeee'
  ctx.fill()
  const map = new T.CanvasTexture(canvas)
  map.anisotropy = 4
  return map
}

/** A metre-scale rosette of curled, ribbed leaves, sharing the pine shader's attributes. */
export function silverleaf() {
  const positions: number[] = [],
    uv: number[] = [],
    shade: number[] = [],
    indices: number[] = []
  const rng = new Rng(hash(worldgen.seed, 618))
  for (let k = 0; k < 13; k++) {
    const angle = k * 2.399963
    const length = rng.range(0.64, 1.05)
    const spread = (0.9 - 0.06 * k) * length
    for (let j = 0; j <= 6; j++) {
      const t = j / 6
      for (let side = -1; side <= 1; side++) {
        const along = t * spread,
          across = side * 0.19 * length
        const y =
          -0.12 +
          length * (t * (1.85 - 0.035 * k) - t * t * (1.5 - 0.085 * k)) -
          0.055 * Math.abs(side)
        const index = shade.length
        positions.push(
          along * Math.cos(angle) - across * Math.sin(angle),
          y,
          along * Math.sin(angle) + across * Math.cos(angle),
        )
        uv.push((side + 1) / 2, t)
        shade.push(0.44 + 0.38 * t + 0.12 * side + 0.015 * k)
        if (j && side > -1)
          indices.push(index - 4, index - 3, index - 1, index - 3, index, index - 1)
      }
    }
  }
  const mesh = new T.BufferGeometry()
  mesh.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  mesh.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  mesh.setAttribute('shade', new T.Float32BufferAttribute(shade, 1))
  mesh.setIndex(indices)
  return mesh
}
