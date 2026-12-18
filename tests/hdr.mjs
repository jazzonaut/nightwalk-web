import { DataUtils } from 'three'
import { core } from '../src/core/config.ts'

// Read the resolved scene before bloom spreads a single bad sample and
// tone mapping hides its magnitude. Keep GPU readbacks in browser tests.
export function peakMagnitude(renderer, target, region) {
  const [x, y, width, height] = region ?? [0, 0, target.width, target.height]
  const pixels = new Uint16Array(width * height * 4)
  renderer.readRenderTargetPixels(target, x, y, width, height, pixels)
  // Absolute half floats sort as unsigned integers, with infinities and NaNs last.
  let bits = 0
  for (let j = 0; j < pixels.length; j += 4)
    bits = Math.max(bits, pixels[j] & 0x7fff, pixels[j + 1] & 0x7fff, pixels[j + 2] & 0x7fff)
  return DataUtils.fromHalfFloat(bits)
}

export function checkHighlights(view, label, region) {
  const peak = peakMagnitude(view.renderer, view.antiAlias.target, region)
  // Allow bright neon and lightning. The broken cafe fittings exceeded 8000.
  if (!(peak > 0 && peak < core.graphics.bloom_peak_limit))
    throw Error(label + ' has an unexpected linear HDR peak of ' + peak)
  return peak
}
