// Shop opening and closing over the night cycle, shared by the CPU (street spill, door logic)
// and the GPU (shop atlas shaders) so both dim identically.

import { MathUtils } from 'three'

// The shop atlas encodes the face in the low 97 values and the bay in multiples of 97. The
// recessed shop, lightbox and street spill share one cycle. All times are fractions of the
// night cycle in [0, 1].

/** Night fraction at which the first shop starts closing. */
const closeStart = 0.32

/** Extra delay per face index and per bay group, staggering closures along a street. */
const faceStagger = 0.003
const bayOffset = 0.048

/** Night fraction a single shop takes to close. */
const closeDuration = 0.026

/** Night fractions over which every shop reopens before the cycle wraps. */
const reopenStart = 0.89
const reopenEnd = 0.93

/** Closed fraction over which power fades, and how much of it is lost when fully closed. */
const dimStart = 0.06
const dimEnd = 0.4
const attenuation = 0.96

/**
 * Lighting power of shop `id` at `clock`, the night cycle fraction in [0, 1]. Returns 1 when
 * open and 0.04 when shut. Negative IDs are always open.
 */
export function shopPower(id: number, clock: number) {
  if (id < 0) return 1
  const begin = closeStart + faceStagger * (id % 97) + bayOffset * (Math.floor(id / 97) % 5)
  const shut =
    MathUtils.smoothstep(clock, begin, begin + closeDuration) *
    (1 - MathUtils.smoothstep(clock, reopenStart, reopenEnd))
  return 1 - attenuation * MathUtils.smoothstep(shut, dimStart, dimEnd)
}

/** GLSL equivalent of `shopPower`, split into `shutter(id)` and `shopPower(shut)`. */
export const closingTime = `
uniform float nightCycle;
float shutter(float id){
 float clock=fract(time/nightCycle);
 float start=${closeStart}+${faceStagger}*mod(id,97.)+${bayOffset}*mod(floor(id/97.),5.);
 return smoothstep(start,start+${closeDuration},clock)*(1.-smoothstep(${reopenStart},${reopenEnd},clock));
}
float shopPower(float shut){
 return 1.-${attenuation}*smoothstep(${dimStart},${dimEnd},shut);
}
`
