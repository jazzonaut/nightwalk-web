// Player preferences: defaults from the JSON config, validation of saved
// values against the settings menu, and application to the live config.

import {
  core,
  defaultPreset,
  audio,
  skycraft,
  roadTraffic,
  physics,
  settingsMenu,
  supportedSamples,
} from '../core/config.ts'
import { defaultMode, gameModes, type ModeId } from '../core/game-modes.ts'
import { bindings } from './controls.ts'

/**
 * Default preferences, taken from the JSON config at startup. Volumes and
 * fractions are 0 to 1; `mode` is a stable mode ID and `preset`
 * indexes the expanded list of visual presets.
 */
export const defaults = {
  bindings: { ...bindings },
  showFps: core.ui.show_fps,
  cameraBob: core.ui.camera_bob,
  bulletRain: core.graphics.bullet_rain_effects,
  bulletAudio: audio.sfx.thread.enabled,
  showModes: core.ui.show_mode_cards,
  musicEnabled: audio.music.enabled,
  sfxEnabled: audio.sfx.enabled,
  density: skycraft.density,
  scale: core.graphics.render_scale,
  fullDetail: core.graphics.full_detail,
  msaa: core.graphics.msaa,
  fxaa: core.graphics.fxaa,
  taa: core.graphics.taa,
  wet: core.graphics.street_reflections,
  shadowStrength: core.graphics.city_shadows.strength,
  lightning: core.sky_effects.lightning_enabled,
  aurora: core.sky_effects.aurora_enabled,
  windDebris: core.graphics.wind_debris_enabled,
  interiors: core.graphics.apartment_interiors,
  haze: core.graphics.street_haze_enabled,
  mist: core.graphics.ground_mist_enabled,
  speedEffects: core.graphics.speed_effects,
  vehicleHints: core.ui.vehicle_hints,
  parcelMarkers: core.ui.parcel_markers,
  mph: core.ui.speed_in_mph,
  invertY: core.ui.invert_look_y,
  chaseGap: roadTraffic.driver_view_gap,
  roadDensity: roadTraffic.density_scale,
  flightFov: physics.flight.dynamic_fov,
  trafficVolume: audio.sfx.environment.traffic_volume,
  railVolume: audio.sfx.environment.rail_volume,
  waterfrontVolume: audio.sfx.environment.waterfront_volume,
  rainNoiseVolume: audio.sfx.environment.rain_noise_volume,
  footstepVolume: audio.sfx.player.footstep_volume,
  streetVolume: audio.sfx.environment.street_volume,
  shadows: core.graphics.city_shadows.enabled,
  bloom: core.graphics.bloom_enabled,
  grading: core.graphics.color_grading_enabled,
  chromatic: core.graphics.chromatic_aberration_enabled,
  vignette: core.graphics.vignette_enabled,
  grain: core.graphics.film_grain_enabled,
  rain: core.weather.rain_enabled,
  dynamicWeather: core.weather.dynamic_weather,
  sensitivity: physics.movement.mouse_sensitivity,
  music: audio.music.master_volume,
  sfx: audio.sfx.master_volume,
  ambienceVolume: audio.sfx.ambience_volume,
  ambience: audio.sfx.extra_ambience,
  spatial: audio.sfx.spatial_ambience,
  loop: audio.music.loop_enabled,
  mode: defaultMode as ModeId,
  preset: defaultPreset,
}

/** Saved and live player preferences. */
export type Preferences = typeof defaults

/**
 * Graphics presets for the performance menu, with MSAA clamped to the
 * `samples` counts the device supports. Omitted fields resolve from the
 * original defaults, never the previous level.
 */
export function performanceLevels(samples: number[]) {
  return settingsMenu.performance.levels.map((level) => ({
    name: level.name,
    values: {
      scale: level.scale ?? defaults.scale,
      fullDetail: level.full_detail ?? defaults.fullDetail,
      mist: level.mist ?? defaults.mist,
      msaa: supportedSamples(samples, level.msaa ?? defaults.msaa),
      wet: level.wet ?? defaults.wet,
      shadows: level.shadows ?? defaults.shadows,
      roadDensity: level.road_density ?? defaults.roadDensity,
    },
  }))
}

/** A preference with a control in the settings menu. */
type SettingKey = Exclude<keyof Preferences, 'bindings' | 'mode' | 'preset'>

/**
 * One settings menu item from data/settings.json. `range` is [min, max, step]
 * and defaults to `slider_range`. `requires` lists space-separated boolean
 * settings that must be on for this control to be enabled.
 */
export type Setting = {
  key: SettingKey
  title: string
  hint: string
  range?: number[]
  unit?: string
  requires?: string
}

/** Settings menu sections, each shown under one tab. */
export const sections = settingsMenu.sections as {
  tab: string
  heading: string
  items: Setting[]
}[]

/** Boolean settings that must be enabled for `item` to be editable. */
export function dependencies(item: Setting) {
  return (item.requires?.split(' ') ?? []) as SettingKey[]
}

/**
 * Replace invalid or out-of-range saved values with their defaults in place.
 * Throws a RangeError when the menu configuration itself is invalid.
 */
export function normalizeSettings(prefs: Preferences) {
  if (typeof prefs.mode !== 'string' || !Object.hasOwn(gameModes, prefs.mode))
    prefs.mode = defaults.mode
  for (const section of sections)
    for (const item of section.items) {
      const { key } = item
      const value = prefs[key]
      if (
        !Object.hasOwn(defaults, key) ||
        dependencies(item).some((dependency) => typeof defaults[dependency] !== 'boolean')
      )
        throw RangeError('Unknown menu setting or dependency ' + key)
      if (typeof defaults[key] === 'boolean') {
        if (typeof value !== 'boolean') Object.assign(prefs, { [key]: defaults[key] })
      } else if (key !== 'msaa') {
        const [min, max, step] = item.range ?? settingsMenu.slider_range
        if (!(Number.isFinite(min + max + step) && min < max && step > 0))
          throw RangeError('Invalid menu slider ' + key)
        if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max)
          Object.assign(prefs, { [key]: defaults[key] })
      }
    }
}

/**
 * Copy preferences into the live config objects read by the simulation,
 * renderer and audio. Keep the editor's scenery values separate from player
 * effect switches.
 */
export function applySettings(prefs: Preferences) {
  core.graphics.full_detail = prefs.fullDetail
  skycraft.density = prefs.density
  core.graphics.city_shadows.enabled = prefs.shadows
  core.graphics.color_grading_enabled = prefs.grading
  core.graphics.chromatic_aberration_enabled = prefs.chromatic
  core.graphics.vignette_enabled = prefs.vignette
  core.graphics.film_grain_enabled = prefs.grain
  core.weather.rain_enabled = prefs.rain
  core.weather.dynamic_weather = prefs.dynamicWeather

  core.graphics.city_shadows.strength = prefs.shadowStrength
  core.sky_effects.lightning_enabled = prefs.lightning
  core.sky_effects.aurora_enabled = prefs.aurora
  core.graphics.wind_debris_enabled = prefs.windDebris
  core.graphics.apartment_interiors = prefs.interiors
  core.graphics.ground_mist_enabled = prefs.mist
  core.graphics.street_haze_enabled = prefs.haze
  core.graphics.speed_effects = prefs.speedEffects
  core.ui.camera_bob = prefs.cameraBob
  core.graphics.bullet_rain_effects = prefs.bulletRain
  audio.sfx.thread.enabled = prefs.bulletAudio
  core.ui.vehicle_hints = prefs.vehicleHints
  core.ui.parcel_markers = prefs.parcelMarkers
  core.ui.speed_in_mph = prefs.mph
  roadTraffic.driver_view_gap = prefs.chaseGap
  roadTraffic.density_scale = prefs.roadDensity
  physics.flight.dynamic_fov = prefs.flightFov

  const env = audio.sfx.environment
  env.traffic_volume = prefs.trafficVolume
  env.rail_volume = prefs.railVolume
  env.waterfront_volume = prefs.waterfrontVolume
  env.rain_noise_volume = prefs.rainNoiseVolume
  audio.sfx.player.footstep_volume = prefs.footstepVolume
  env.street_volume = prefs.streetVolume
}
