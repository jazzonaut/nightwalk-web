// One shared cross-shaped diffraction sprite for projected lenses.
import * as T from 'three'
let cached: T.DataTexture | undefined

/** Return the cached alpha mask. Callers supply their own colour and world scale. */
export function glintMap() {
  if (cached) return cached
  const n = 128,
    pixels = new Uint8Array(n * n * 4)
  for (let i = 0; i < n * n; i++) {
    const x = (((i % n) + 0.5) / n) * 2 - 1,
      y = ((Math.floor(i / n) + 0.5) / n) * 2 - 1
    const r = Math.hypot(x, y)
    const halo = Math.exp(-r * 9) + Math.exp(-r * r * 240)
    const flare =
      Math.exp(-Math.abs(y) * 95 - Math.abs(x) * 3) + Math.exp(-Math.abs(x) * 85 - Math.abs(y) * 9)
    pixels.fill(255, i * 4, i * 4 + 3)
    pixels[4 * i + 3] = 255 * Math.min(1, halo + flare)
  }
  const texture = new T.DataTexture(pixels, n, n)
  texture.magFilter = T.LinearFilter
  texture.needsUpdate = true
  cached = texture
  return cached
}
