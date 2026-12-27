/** The dynamic weather cycle: storm, mist and clearing phases as multipliers. */

import type { WeatherMode } from '../core/weather-mode.ts'
import { MathUtils } from 'three'

import { core } from '../core/config.ts'

/** Weather multipliers at one time and place. Each is 1 at the configured baseline. */
export type Weather = { rain: number; fog: number; wet: number; lightning: number }

/**
 * Weather at time `t` in seconds and world position `x`, `z` in metres.
 * A trailing wet surface outlasts the rain. Local banks pass across the
 * street grid as the front moves through, independently of camera rotation.
 */
export function weatherAt(t: number, x: number, z: number, mode: WeatherMode = 'Auto'): Weather {
  const settings = core.weather
  switch (mode) {
    case 'Clear':
      return { rain: 0, fog: settings.clear_fog_multiplier, wet: 0, lightning: 0 }
    case 'Cloudy':
      return { rain: 0, fog: 1, wet: 0, lightning: 0 }
    case 'Rain':
      return { rain: 1, fog: 1, wet: 1, lightning: 0 }
    case 'Storm':
      return { rain: settings.storm_rain_multiplier, fog: 1, wet: 1, lightning: 1 }
    case 'Fog':
      return { rain: 0, fog: settings.fog_peak_multiplier, wet: 1, lightning: 0 }
  }
  if (!settings.dynamic_weather || !(settings.cycle_seconds > 0))
    return { rain: 1, fog: 1, wet: 1, lightning: 1 }

  // Phase through the cycle from 0 to 1. The ramps below are fractions of it.
  const phase = (t / settings.cycle_seconds) % 1
  const ramp = (start: number, end: number) => MathUtils.smoothstep(phase, start, end)
  const storm = ramp(0.06, 0.16) - ramp(0.22, 0.39)
  const mist = ramp(0.19, 0.34) - ramp(0.38, 0.54)
  const clear = ramp(0.44, 0.61) - ramp(0.76, 0.98)
  const dry = ramp(0.54, 0.7) - ramp(0.78, 0.96)
  const bank = 0.74 + 0.26 * Math.sin(0.019 * x + 0.012 * z - phase * Math.PI * 10)
  // Narrower showers ride the main front. Rain can recede locally before the street film dries.
  const shower = storm * (0.5 + 0.5 * Math.sin(0.035 * x - 0.022 * z - phase * Math.PI * 16))
  return {
    rain:
      (1 + (settings.storm_rain_multiplier - 1) * (storm * 0.55 + shower * 0.45)) *
      (1 - (ramp(0.26, 0.58) - ramp(0.77, 0.97))),
    fog:
      1 +
      (settings.fog_peak_multiplier - 1) * bank * (mist + 0.22 * shower) -
      (1 - settings.clear_fog_multiplier) * clear,
    wet: 1 - 0.57 * dry,
    lightning: 1 - (ramp(0.22, 0.43) - ramp(0.84, 1)),
  }
}
