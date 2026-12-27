// Independent, seamless 3D noise for broad fronts and turbulent cloud edges.
import * as T from 'three'
import { Rng } from '../../core/seed.ts'
import { worldgen } from '../../core/config.ts'

/** Three independent random channels, filtered across the wrap on every axis. */
export function cloudNoise() {
  const side = 32
  const generator = new Rng(worldgen.seed ^ 0x434c4f55)
  const data = new Uint8Array(4 * side ** 3)
  for (let i = 0; i < data.length; i++) data[i] = generator.next() >>> 24
  const noise = new T.Data3DTexture(data, side, side, side)
  noise.wrapS = noise.wrapT = noise.wrapR = T.RepeatWrapping
  noise.minFilter = noise.magFilter = T.LinearFilter
  noise.needsUpdate = true
  return noise
}
