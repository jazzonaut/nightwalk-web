import { MathUtils } from 'three'

// The shop atlas encodes the face in the low 97 values and the bay in
// multiples of 97. The recessed shop, lightbox and street spill share one cycle.
const start = 0.32,
  stagger = 0.003,
  offset = 0.048,
  duration = 0.026,
  open = 0.89,
  finish = 0.93
const dimStart = 0.06,
  dimEnd = 0.4,
  attenuation = 0.96

export function shopPower(id: number, clock: number) {
  if (id < 0) return 1
  const begin = start + stagger * (id % 97) + offset * (Math.floor(id / 97) % 5)
  const shut =
    MathUtils.smoothstep(clock, begin, begin + duration) *
    (1 - MathUtils.smoothstep(clock, open, finish))
  return 1 - attenuation * MathUtils.smoothstep(shut, dimStart, dimEnd)
}

export const closingTime = `
uniform float nightCycle;
float shutter(float id){
 float clock=fract(time/nightCycle);
 float start=${start}+${stagger}*mod(id,97.)+${offset}*mod(floor(id/97.),5.);
 return smoothstep(start,start+${duration},clock)*(1.-smoothstep(${open},${finish},clock));
}
float shopPower(float shut){
 return 1.-${attenuation}*smoothstep(${dimStart},${dimEnd},shut);
}
`
