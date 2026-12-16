import { core } from '../core/config.ts'
import { MathUtils } from 'three'

// A trailing wet surface outlasts the rain. Local banks pass across the
// street grid as the front moves through, independently of camera rotation.
export function weatherAt(t: number, x: number, z: number) {
  const w = core.weather
  if (!w.dynamic_weather || !(w.cycle_seconds > 0)) return { rain: 1, fog: 1, wet: 1, lightning: 1 }
  const phase = (t / w.cycle_seconds) % 1
  const ramp = (lo: number, hi: number) => MathUtils.smoothstep(phase, lo, hi)
  const storm = ramp(0.06, 0.16) - ramp(0.22, 0.39)
  const mist = ramp(0.19, 0.34) - ramp(0.38, 0.54)
  const clear = ramp(0.44, 0.61) - ramp(0.76, 0.98)
  const dry = ramp(0.54, 0.7) - ramp(0.78, 0.96)
  const bank = 0.74 + 0.26 * Math.sin(0.019 * x + 0.012 * z - phase * Math.PI * 10)
  return {
    rain: (1 + (w.storm_rain_multiplier - 1) * storm) * (1 - (ramp(0.26, 0.58) - ramp(0.77, 0.97))),
    fog: 1 + (w.fog_peak_multiplier - 1) * bank * mist - (1 - w.clear_fog_multiplier) * clear,
    wet: 1 - 0.57 * dry,
    lightning: 1 - (ramp(0.22, 0.43) - ramp(0.84, 1)),
  }
}
