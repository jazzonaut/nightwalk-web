// Seamless mineral relief for the uplands. RG stores signed slope, B height and A cavity light.
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping } from 'three'
import { hash, Rng } from '../../core/seed.ts'
import { worldgen } from '../../core/config.ts'

const size = 512
const mask = size - 1
const offset = (x: number, y: number) => (y & mask) * size + (x & mask)
const smooth = (t: number) => t * t * (3 - 2 * t)

/** Generate a tile of fractured stone with periodic gradients for filtered bump shading. */
export function ridgeStone() {
  const rng = new Rng(hash(worldgen.seed, 7821))
  const lattice = Float32Array.from({ length: size * size }, () => rng.double())
  function field(x: number, y: number, period: number) {
    const u = Math.floor(x),
      v = Math.floor(y),
      a = smooth(x - u),
      b = smooth(y - v)
    const m = period - 1
    const i = u & m,
      j = (u + 1) & m,
      k = (v & m) * size,
      l = ((v + 1) & m) * size
    return (
      (lattice[k + i] * (1 - a) + lattice[k + j] * a) * (1 - b) +
      (lattice[l + i] * (1 - a) + lattice[l + j] * a) * b
    )
  }
  const heights = new Float32Array(size * size)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = x / size,
        v = y / size
      // Warp bedding planes with broad folds, then break their edges into chips.
      const s = u + 0.067 * field(u * 4, v * 4, 4) + 0.011 * field(u * 16, v * 16, 16)
      const t = v + 0.12 * field(u * 4 + 2, v * 4, 4) + 0.013 * field(u * 32, v * 32, 32)
      let height = 0
      for (let n = 4; n <= 256; n *= 2) height += (field(s * n, t * n, n) - 0.5) / Math.sqrt(n)
      const seam = Math.abs(field(s * 16, t * 16, 16) - 0.5)
      heights[y * size + x] = height - 0.16 * Math.exp(-26 * seam) + 0.034 * (rng.double() - 0.5)
    }
  const pixels = new Uint8ClampedArray(size * size * 4)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = offset(x, y),
        h = heights[i]
      let occlusion = 0
      for (const d of [2, 8, 24]) {
        const avg =
          (heights[offset(x + d, y)] +
            heights[offset(x - d, y)] +
            heights[offset(x, y + d)] +
            heights[offset(x, y - d)]) *
          0.25
        occlusion += Math.max(0, avg - h)
      }
      pixels[4 * i] = 128 + 640 * (heights[offset(x - 1, y)] - heights[offset(x + 1, y)])
      pixels[4 * i + 1] = 128 + 640 * (heights[offset(x, y - 1)] - heights[offset(x, y + 1)])
      pixels[4 * i + 2] = 128 + 245 * h
      pixels[4 * i + 3] = 255 * Math.exp(-3.3 * occlusion)
    }
  const texture = new DataTexture(new Uint8Array(pixels.buffer), size, size)
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.minFilter = LinearMipmapLinearFilter
  texture.magFilter = LinearFilter
  texture.anisotropy = 4
  texture.generateMipmaps = true
  texture.needsUpdate = true
  return texture
}
