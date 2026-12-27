// Arching understory ferns for the planted ridges.
import { BufferGeometry, Float32BufferAttribute } from 'three'
import { hash, Rng } from '../../core/seed.ts'
import { worldgen } from '../../core/config.ts'

/** One metre-scale crown. Each twisting frond folds down from its central rib. */
export function ridgeFern() {
  const rng = new Rng(hash(worldgen.seed, 6831))
  const points: number[] = [],
    uv: number[] = [],
    shades: number[] = [],
    indices: number[] = []
  for (let k = 0; k < 11; k++) {
    const yaw = k * 2.399963 + rng.range(-0.16, 0.16)
    const length = rng.range(0.63, 1.14),
      bend = rng.range(-0.39, 0.39)
    const droop = rng.range(0.8, 1.35)
    for (let j = 0; j <= 8; j++) {
      const t = j / 8
      const angle = yaw + bend * t
      const run = length * (1 - k * 0.058) * t
      const rise = length * t * (1.46 - droop * t + k * 0.037) - 0.08
      for (let side = -1; side <= 1; side++) {
        const i = shades.length
        const width = length * 0.19 * side
        points.push(
          Math.cos(angle) * run - Math.sin(angle) * width,
          rise - Math.abs(width) * 0.33 + width * Math.sin(angle + 3 * t) * 0.46,
          Math.sin(angle) * run + Math.cos(angle) * width,
        )
        uv.push((side + 1) / 2, t)
        shades.push(0.28 + 0.54 * t + 0.09 * side + 0.017 * k)
        if (j && side > -1) indices.push(i - 4, i - 3, i - 1, i - 3, i, i - 1)
      }
    }
  }
  const mesh = new BufferGeometry()
  mesh.setAttribute('position', new Float32BufferAttribute(points, 3))
  mesh.setAttribute('shade', new Float32BufferAttribute(shades, 1))
  mesh.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  mesh.setIndex(indices)
  return mesh
}
