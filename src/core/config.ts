// Loads every tunable JSON file under data/ and validates combinations that would otherwise
// break controls, shaders, streaming or generation. Validation runs once at import time, so
// an invalid setting fails fast before any scene is built.

import aliveness from '../../data/aliveness.json' with { type: 'json' }
import audio from '../../data/audio.json' with { type: 'json' }
import basin from '../../data/basin.json' with { type: 'json' }
import beacons from '../../data/beacons.json' with { type: 'json' }
import cityLife from '../../data/city-life.json' with { type: 'json' }
import controlSettings from '../../data/controls.json' with { type: 'json' }
import core from '../../data/core.json' with { type: 'json' }
import gameplay from '../../data/gameplay.json' with { type: 'json' }
import modelEffects from '../../data/model-effects.json' with { type: 'json' }
import physics from '../../data/physics.json' with { type: 'json' }
import presets from '../../data/presets.json' with { type: 'json' }
import resonance from '../../data/resonance.json' with { type: 'json' }
import roadTraffic from '../../data/road-traffic.json' with { type: 'json' }
import sceneryEditor from '../../data/scenery-editor.json' with { type: 'json' }
import scenery from '../../data/scenery.json' with { type: 'json' }
import settingsMenu from '../../data/settings.json' with { type: 'json' }
import skycraft from '../../data/skycraft.json' with { type: 'json' }
import tools from '../../data/tools.json' with { type: 'json' }
import worldgen from '../../data/worldgen.json' with { type: 'json' }

export {
  aliveness,
  audio,
  basin,
  beacons,
  cityLife,
  controlSettings,
  core,
  gameplay,
  modelEffects,
  physics,
  presets,
  resonance,
  roadTraffic,
  scenery,
  sceneryEditor,
  settingsMenu,
  skycraft,
  tools,
  worldgen,
}

/** Shadow map resolutions the renderer supports, in texels per side. */
const SHADOW_RESOLUTIONS = [512, 1024, 2048, 4096]

/** Largest finite value of a half-float render target, the bloom buffer format. */
const HALF_FLOAT_MAX = 65504

/** True when `value` is a finite, non-negative number. */
const isFiniteNonNegative = (value: number) => Number.isFinite(value) && value >= 0

/** True when `value` is a three-component colour of finite, non-negative channels. */
const isRgb = (value: number[]) => value.length === 3 && value.every(isFiniteNonNegative)

/** Returns the largest supported MSAA sample count not above `request`, or 0 when none fit. */
export function supportedSamples(samples: number[], request: number) {
  return samples.findLast((count) => count <= request) ?? 0
}

/** Whether a keyboard `code` may be rebound. Escape, F2 and the digit row are reserved. */
export function canBind(code: string) {
  return (
    typeof code === 'string' &&
    !!code &&
    code !== 'Escape' &&
    code !== 'F2' &&
    !/^Digit[0-9]$/.test(code)
  )
}

/**
 * Throws when bindings collide, use reserved keys, or help and hint text reference an
 * unknown `{token}`. Hints may also use the extra runtime fields listed per hint ID.
 */
export function validateControls(settings = controlSettings) {
  const keys = Object.values(settings.bindings).map((binding) => binding.key)
  if (new Set(keys).size !== keys.length || !keys.every(canBind))
    throw RangeError('Duplicate or reserved control binding')

  function checkTokens(text: string, extraTokens: string[] = []) {
    for (const [, token] of text.matchAll(/\{(\w+)\}/g))
      if (!Object.hasOwn(settings.bindings, token) && !extraTokens.includes(token))
        throw RangeError('Unknown control token ' + token)
  }

  for (const row of settings.help) checkTokens(row.text)

  const runtimeFields: Record<string, string[]> = {
    explore: ['pause'],
    board: ['vehicle'],
    approach: ['vehicle'],
    platform: ['status'],
    bus: ['status'],
    transfer: ['line'],
    approach_stop: ['line'],
  }
  for (const [id, text] of Object.entries(settings.hints)) checkTokens(text, runtimeFields[id])
}

validateControls()

/** Throws unless the decoy dot is smaller than its range and its screen fraction is in (0, 1]. */
export function validateDecoy(decoy = tools.decoy) {
  if (!(
    decoy.dot_radius > 0 &&
    decoy.dot_radius < decoy.range &&
    decoy.dot_max_screen_fraction > 0 &&
    decoy.dot_max_screen_fraction <= 1
  ))
    throw RangeError('Decoy radius must be below its range and screen fraction in (0, 1]')
}

validateDecoy()

/** Throws unless every skycraft pilot rate is positive and boost does not slow the craft. */
export function validatePilot(pilot = skycraft.pilot) {
  if (
    ![
      pilot.turn_radians_per_second,
      pilot.acceleration_mps2,
      pilot.vertical_speed_mps,
      pilot.boost_multiplier,
    ].every((value) => Number.isFinite(value) && value > 0) ||
    pilot.boost_multiplier < 1
  )
    throw new RangeError('Invalid skycraft pilot settings')
}

validatePilot()

/**
 * Throws on invalid music and effect gains, wind height or thunder delay. Music gains must
 * rise from midpoint to max below unity; effect gain may boost up to 2x.
 */
export function validateAudio(settings = audio) {
  const { master_volume, midpoint_gain, max_gain } = settings.music
  const { full_wind_height_m, thunder_delay_s } = settings.sfx.environment
  if (!(
    master_volume >= 0 &&
    master_volume <= 1 &&
    settings.sfx.master_volume >= 0 &&
    settings.sfx.master_volume <= 1 &&
    settings.sfx.max_gain >= 1 &&
    settings.sfx.max_gain <= 2 &&
    midpoint_gain > 0 &&
    midpoint_gain < max_gain &&
    max_gain < 1 &&
    Number.isFinite(full_wind_height_m) &&
    full_wind_height_m > 0 &&
    Number.isFinite(thunder_delay_s) &&
    thunder_delay_s >= 0
  ))
    throw new RangeError('Invalid audio gain, wind height or thunder delay')
}

validateAudio()

/**
 * Throws on skywalk stairs or lift timings outside safe ranges. Each tread rise must stay
 * below the body radius so the player can step up it.
 */
export function validateSkywalks(skywalks = worldgen.skywalks, lifts = gameplay.lifts) {
  if (
    !Number.isInteger(skywalks.treads_per_flight) ||
    skywalks.treads_per_flight < 12 ||
    skywalks.treads_per_flight > 32 ||
    !(skywalks.level_height_m >= 7 && skywalks.level_height_m <= 9) ||
    skywalks.level_height_m / (2 * skywalks.treads_per_flight) >= physics.body.radius ||
    !(skywalks.maximum_roof_m >= 3 * skywalks.level_height_m && skywalks.maximum_roof_m <= 160) ||
    !(skywalks.minimum_street_m >= 32 && skywalks.minimum_street_m <= 42) ||
    !(lifts.speed_mps > 0 && lifts.speed_mps < 20) ||
    !(lifts.door_seconds >= 0.25 && lifts.door_seconds <= 5) ||
    !(lifts.acceleration_seconds > 0 && lifts.acceleration_seconds <= 4) ||
    !(lifts.escalator_mps > 0 && lifts.escalator_mps <= physics.movement.walk_speed / 2)
  )
    throw RangeError('Invalid skywalk layout or lift timing')
}

validateSkywalks()

/**
 * Throws when after-dark scenery leaves its editor range or the walking camera settings would
 * divide by zero, seat the eye outside 0.9-2 m, or bob and land more than 0.15 m.
 */
export function validateAfterDark(afterDark = scenery.after_dark, walk = gameplay.on_foot) {
  for (const key of Object.keys(scenery.after_dark) as (keyof typeof afterDark)[]) {
    const value = afterDark[key]
    const [min, max] = sceneryEditor.ranges[key]
    if (!Number.isFinite(value) || value < min || value > max)
      throw RangeError('Invalid after-dark value ' + key)
  }

  if (
    !Object.values(walk).every((value) => Number.isFinite(value) && value >= 0) ||
    walk.settle_seconds === 0 ||
    walk.seat_reach_m === 0 ||
    walk.seated_eye_m <= 0.9 ||
    walk.seated_eye_m >= 2 ||
    walk.bob_m + walk.landing_m > 0.15
  )
    throw RangeError('Invalid walking camera')
}

validateAfterDark()

/**
 * Throws on invalid city shadow settings. The light direction must have a unit Y component and
 * a horizontal length of at most 1, keeping the light steep enough to sample nearby casters.
 */
export function validateCityShadows(shadows = core.graphics.city_shadows) {
  const { resolution, span_m, strength, direction } = shadows
  if (
    !SHADOW_RESOLUTIONS.includes(resolution) ||
    !(span_m >= 64 && span_m <= 512) ||
    !(shadows.contact_radius_m > 0 && shadows.contact_radius_m <= 2) ||
    !(shadows.contact_strength >= 0 && shadows.contact_strength <= 1) ||
    !(strength >= 0 && strength <= 1) ||
    direction.length !== 3 ||
    !direction.every(Number.isFinite) ||
    !(direction[1] === 1 && Math.hypot(direction[0], direction[2]) <= 1)
  )
    throw new RangeError('Invalid city shadow settings')
}

validateCityShadows()

/** Throws when wind-blown litter spacing, range, travel, lift or chance leave safe bounds. */
export function validateWindDebris(street = scenery.street, weather = core.weather) {
  const {
    litter_spacing: spacing,
    wind_debris_range_m: range,
    wind_debris_travel_m: travel,
    wind_debris_lift_m: lift,
    wind_debris_chance: chance,
  } = street
  if (!(
    spacing >= 4 &&
    Number.isFinite(spacing) &&
    range >= 4 &&
    range <= 64 &&
    travel >= 1 &&
    travel <= 12 &&
    lift >= 0 &&
    lift <= 3 &&
    chance >= 0 &&
    chance <= 1 &&
    Number.isFinite(Math.hypot(weather.wind_x, weather.wind_z))
  ))
    throw new RangeError('Invalid wind debris settings')
}

validateWindDebris()

/** Throws when shop spill, lamp shafts or tyre spray leave their scenery editor ranges. */
export function validateAmbience(street = scenery.street) {
  for (const key of ['shop_spill', 'lamp_shafts', 'tyre_spray'] as const) {
    const [min, max] = sceneryEditor.ranges[key]
    if (!Number.isFinite(street[key]) || street[key] < min || street[key] > max)
      throw new RangeError('Invalid scenery.street.' + key)
  }
}

validateAmbience()

/**
 * Validates shader inputs before the scene is constructed. The live Life controls in the
 * scenery panel use these same limits.
 */
export function validateVisualSettings(
  haze = core.graphics.street_haze_layer,
  life = scenery.interiors,
  render = skycraft.render,
  blocks = scenery.blocks,
  clouds = core.graphics.cloud_layer_m,
  bloomPeak = core.graphics.bloom_peak_limit,
  halation = core.graphics.halation_strength,
) {
  const fleet = scenery.fleet

  if (!Number.isFinite(scenery.shops.branch_spacing_m) || scenery.shops.branch_spacing_m < 1)
    throw RangeError('Shop branch spacing must be at least one metre')

  if (!(
    Number.isFinite(fleet.nitro_length_m) &&
    fleet.nitro_length_m > 0 &&
    Number.isFinite(fleet.nitro_width_m) &&
    fleet.nitro_width_m > 0 &&
    fleet.nitro_glow >= 0 &&
    fleet.nitro_glow <= 2 &&
    fleet.garage_glow >= 0 &&
    fleet.garage_glow <= 2 &&
    fleet.garage_trail_seconds >= 0.05 &&
    fleet.garage_trail_seconds <= 1 &&
    fleet.garage_pulse_seconds >= 0.1 &&
    fleet.garage_pulse_seconds <= 2 &&
    Number.isFinite(fleet.crush_fraction) &&
    fleet.crush_fraction >= 0 &&
    fleet.crush_fraction <= 1 &&
    fleet.door_seconds > 0 &&
    Number.isFinite(fleet.door_seconds) &&
    fleet.marker_radians_per_second >= 0 &&
    Number.isFinite(fleet.marker_radians_per_second)
  ))
    throw RangeError('Invalid fleet animation settings')

  if (
    ![fleet.headlight_throw_m, fleet.headlight_width_m].every(
      (value) => Number.isFinite(value) && value > 0,
    )
  )
    throw RangeError('Invalid headlight dimensions')

  // Linear RGB. Leave room above every preset's threshold and stay within the finite range of
  // the half-float bloom buffer.
  if (
    !isFiniteNonNegative(halation) ||
    halation > 1 ||
    !isFiniteNonNegative(bloomPeak) ||
    bloomPeak > HALF_FLOAT_MAX ||
    presets.some(
      (preset) =>
        preset.bloom_threshold >= bloomPeak ||
        !(
          Number.isFinite(preset.exposure_scale ?? 1) &&
          (preset.exposure_scale ?? 1) > 0 &&
          isFiniteNonNegative(preset.muted_neon_strength ?? 0) &&
          (preset.muted_neon_strength ?? 0) <= 1
        ),
    )
  )
    throw new RangeError('Invalid bloom peak limit or preset grading')

  if (
    clouds.length !== 2 ||
    !clouds.every(isFiniteNonNegative) ||
    clouds[0] >= clouds[1] ||
    !isFiniteNonNegative(core.graphics.cloud_drift_mps)
  )
    throw new RangeError('Invalid cloud layer in core.json')

  for (const key of [
    'masonry_detail',
    'cloud_cover',
    'runoff_strength',
    'ferry_seconds',
    'terrace_chance',
    'night_cycle_seconds',
    'wheel_period_s',
    'crown_span_fraction',
  ] as const) {
    const [min, max] = sceneryEditor.ranges[key]
    if (!isFiniteNonNegative(blocks[key]) || blocks[key] < min || blocks[key] > max)
      throw new RangeError('Invalid scenery.blocks.' + key)
  }

  if (
    blocks.quarter_colors.length !== 8 ||
    blocks.quarter_colors.some((color) => !/^#[0-9a-f]{6}$/i.test(color)) ||
    !isFiniteNonNegative(worldgen.buildings.heritage_max_height) ||
    !isFiniteNonNegative(worldgen.buildings.renovation_chance) ||
    worldgen.buildings.renovation_chance > 1 ||
    !isFiniteNonNegative(audio.sfx.environment.harbour_range) ||
    audio.sfx.environment.harbour_range === 0
  )
    throw new RangeError('Invalid neighbourhood configuration')

  if (
    !isFiniteNonNegative(core.graphics.waterways.full_wake_mps) ||
    core.graphics.waterways.full_wake_mps === 0
  )
    throw new RangeError('Wake speed must be positive')

  if (
    !Object.values(haze).every((value) =>
      Array.isArray(value) ? isRgb(value) : isFiniteNonNegative(value),
    ) ||
    haze.start_distance >= haze.full_distance ||
    haze.fade_altitude >= haze.end_altitude ||
    !(haze.horizon_fade_start_fraction > 0 && haze.horizon_fade_start_fraction < 1) ||
    haze.district_bounce_strength > 1 ||
    haze.steep_ray_reduction > 1
  )
    throw new RangeError('Invalid street haze layer in core.json')

  for (const [key, value] of Object.entries(life)) {
    const [min, max] = sceneryEditor.ranges[key as keyof typeof life]
    if (!Number.isFinite(value) || value < min || value > max)
      throw new RangeError('Invalid scenery.interiors.' + key)
  }
  if (!Number.isInteger(life.pendants_per_bay))
    throw new RangeError('Pendants per bay must be an integer')

  if (
    !isRgb(render.drive_linear_rgb) ||
    !(render.gear_height > skycraft.landing.settle_altitude) ||
    !(render.idle_height > 0) ||
    ![
      render.gear_stroke,
      render.wake_length,
      render.wake_width,
      render.wake_energy,
      render.jet_length,
      render.jet_width,
      render.jet_boost_length,
      render.jet_energy,
      render.jet_boost_energy,
      render.wash_radius,
      render.wash_energy,
      render.jet_radians_per_second,
      render.wash_radians_per_second,
      render.headlight_glow_size,
      render.backlight_glow_fraction,
    ].every(isFiniteNonNegative)
  )
    throw new RangeError('Invalid skycraft render settings')
}

validateVisualSettings()

/** One difficulty level. See `difficulties` for what each multiplier scales. */
export type Difficulty = {
  name: string
  cost: number
  jetpackCost: number
  reward: number
  ceiling: number
  damage: number
  range: number
  lines: number
}

/**
 * Difficulty levels, indexed by `core.ui.default_difficulty`. Every field except `name` and
 * `lines` multiplies the Explorer baseline: `cost` scales tool prices (0 means free and
 * unlimited prisms), `jetpackCost` scales jetpack energy use, `reward` scales scored resonance
 * (0 turns scoring off), `ceiling` scales the combo ceiling and safe fall speed, `damage` scales
 * fall and flight score loss, and `range` scales zipline reach. `lines` is the zipline count
 * limit.
 */
export const difficulties: Difficulty[] = [
  {
    name: 'Observer',
    cost: 0,
    jetpackCost: 0.3,
    reward: 0,
    ceiling: 1,
    damage: 0,
    range: 1.5,
    lines: Infinity,
  },
  {
    name: 'Explorer',
    cost: 1,
    jetpackCost: 1,
    reward: 1,
    ceiling: 1,
    damage: 1,
    range: 1,
    lines: tools.zipline.max_ziplines,
  },
  {
    name: 'Wanderer',
    cost: 1.5,
    jetpackCost: 1.2,
    reward: 0.75,
    ceiling: 0.85,
    damage: 1.3,
    range: 0.85,
    lines: 4,
  },
  {
    name: 'Architect',
    cost: 2,
    jetpackCost: 1.5,
    reward: 0.5,
    ceiling: 0.7,
    damage: 2,
    range: 0.7,
    lines: 2,
  },
]

if (!Number.isInteger(core.ui.default_difficulty) || !difficulties[core.ui.default_difficulty])
  throw RangeError('Invalid default difficulty')
