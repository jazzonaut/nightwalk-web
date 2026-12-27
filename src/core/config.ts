// Loads every tunable JSON file under data/ and validates combinations that would otherwise
// break controls, shaders, streaming or generation. Validation runs once at import time, so
// an invalid setting fails fast before any scene is built.

import { rifleBindings } from './actions.ts'
import aliveness from '../../data/aliveness.json' with { type: 'json' }
import audio from '../../data/audio.json' with { type: 'json' }
import basin from '../../data/basin.json' with { type: 'json' }
import cityCombat from '../../data/city-combat.json' with { type: 'json' }
import cityLife from '../../data/city-life.json' with { type: 'json' }
import controlSettings from '../../data/controls.json' with { type: 'json' }
import core from '../../data/core.json' with { type: 'json' }
import gameplay from '../../data/gameplay.json' with { type: 'json' }
import modelEffects from '../../data/model-effects.json' with { type: 'json' }
import physics from '../../data/physics.json' with { type: 'json' }
import basePresets from '../../data/presets.json' with { type: 'json' }
import roadTraffic from '../../data/road-traffic.json' with { type: 'json' }
import sceneryEditor from '../../data/scenery-editor.json' with { type: 'json' }
import scenery from '../../data/scenery.json' with { type: 'json' }
import settingsMenu from '../../data/settings.json' with { type: 'json' }
import skycraft from '../../data/skycraft.json' with { type: 'json' }
import tools from '../../data/tools.json' with { type: 'json' }
import worldgen from '../../data/worldgen.json' with { type: 'json' }

/** Metres and seconds must be positive. Leave room for an orbit and both fades. */
export function validatePowers(p = gameplay.powers) {
  if (
    !Object.values(p).every((value) => Number.isFinite(value) && value > 0) ||
    p.well_duration_s <= 2 * p.collapse_s ||
    p.well_height_m <= p.core_radius_m ||
    p.well_radius_m <= p.well_height_m ||
    p.well_range_m <= p.core_radius_m ||
    p.pull_mps2 <= physics.movement.gravity ||
    p.scan_range_m > 500 ||
    p.fold_fog_scale > 1 ||
    p.fold_radius_m < 1 ||
    // The inverted street must return across the flat reach to pass overhead.
    2 * p.fold_start_m + Math.PI * p.fold_radius_m >
      worldgen.chunks.size * worldgen.chunks.load_radius
  )
    throw RangeError('Invalid gravity well, spectral scan or fold settings')
}
validatePowers()

/** Bound per-body work and reject nonphysical damping, sleep and spin settings. */
export function validateRagdoll(r = physics.ragdoll) {
  if (
    !Object.values(r).every((n) => Number.isFinite(n) && n > 0) ||
    !Number.isInteger(r.solver_passes) ||
    r.solver_passes < 2 ||
    r.solver_passes > 12 ||
    !Number.isInteger(r.max_substeps) ||
    r.max_substeps < 2 ||
    r.max_substeps > 24 ||
    r.launch_spin_rad_s > 2 * Math.PI * 4
  )
    throw RangeError('Invalid ragdoll settings')
}
validateRagdoll()

/** Validate wall capture distances in metres, banking angles in degrees and the jump window. */
export function validateWallRun(w = physics.wall_run) {
  if (
    !Object.values(w).every((value) => Number.isFinite(value) && value > 0) ||
    w.offset_m <= physics.body.radius ||
    w.reach_m <= w.offset_m ||
    w.reach_m >= worldgen.chunks.size ||
    w.climb_cone_deg >= 90 ||
    w.bank_deg > 90 ||
    w.look_up_deg >= 90 - (physics.movement.pitch_margin * 180) / Math.PI ||
    w.gravity_fraction > 1 ||
    w.coast_s >= w.duration_s ||
    w.jump_window_s >= w.coast_s ||
    w.ease_s >= w.duration_s ||
    w.rise_mps >= w.climb_mps
  )
    throw RangeError('Invalid wall run settings')
}
validateWallRun()

/** Bound target queries to neighbouring cells and cap history and mesh allocations. */
export function validateKinesis(k = tools.kinesis) {
  if (
    !Object.values(k).every((value) => Number.isFinite(value) && value > 0) ||
    k.reach_m + Math.max(k.ledge_depth_m, k.ledge_width_m / 2) > worldgen.chunks.size ||
    k.grab_margin_m > physics.body.radius ||
    k.air_coast_s > 10 ||
    k.hold_m >= k.reach_m ||
    k.hold_m <= physics.body.height * 2 ||
    k.ledge_width_m <= physics.body.radius * 2 ||
    k.ledge_depth_m <= physics.body.radius * 2 ||
    k.ledge_height_m >= k.ledge_depth_m ||
    !Number.isInteger(k.ledge_limit) ||
    k.ledge_limit > 32 ||
    !Number.isInteger(k.rewind_rate) ||
    k.rewind_rate > 10 ||
    k.rewind_s < 1 ||
    k.rewind_s > 60
  )
    throw RangeError('Invalid Kinesis settings')
}
validateKinesis()

// Append colour variations so saved preset indices remain stable.
/** Neutral values for F2 looks that only specify some atmosphere controls. */
export const neutralAtmosphere = { ...scenery.atmosphere }
const presets = [...basePresets]
for (const base of basePresets) {
  if (!base.ink) continue
  for (const variant of base.variants ?? []) {
    presets.push({ ...base, ...variant, ink: { ...base.ink, ...variant.ink } })
  }
  // Blend scalar lighting and weather parameters with Original. The shader
  // uses the same ink weight for trim, room occupancy, trains and grading.
  const day = basePresets[0]
  for (const { name, weight } of base.blends ?? []) {
    const mix = (a: number, b: number) => a + (b - a) * weight
    const rgb = (a: number[], b: number[]) => a.map((v, i) => mix(v, b[i]))
    presets.push({
      ...base,
      name,
      ink: { ...base.ink, weight },
      color_grading_strength: weight,
      fog_density: mix(day.fog_density, base.fog_density),
      fog_color: rgb(day.fog_color, base.fog_color),
      volumetric_fog_density: mix(day.volumetric_fog_density, base.volumetric_fog_density),
      ambient_color: rgb(day.ambient_color, base.ambient_color),
      ambient_energy: mix(day.ambient_energy, base.ambient_energy),
      bloom_intensity: mix(day.bloom_intensity, base.bloom_intensity),
      bloom_threshold: mix(day.bloom_threshold, base.bloom_threshold),
      rain_intensity: mix(core.weather.rain_intensity, base.rain_intensity),
      vignette_intensity: mix(day.vignette_intensity, base.vignette_intensity),
      film_grain_intensity: mix(day.film_grain_intensity, base.film_grain_intensity),
      chromatic_strength: mix(day.chromatic_strength, base.chromatic_strength),
      muted_neon_strength: mix(core.graphics.muted_neon_strength, base.muted_neon_strength),
    })
  }
}

// Append atmosphere variants last so old saves keep their visual preset indices.
const looks: Record<string, Partial<typeof neutralAtmosphere>> = sceneryEditor.atmosphere_looks
/** Initial F2 values by visual preset. Live edits never change these defaults. */
export const presetAtmospheres = presets.map(() => neutralAtmosphere)
for (const preset of basePresets) {
  for (const { name, atmosphere_variant: variant } of preset.blends ?? []) {
    if (!variant) continue
    const parent = presets.find((p) => p.name === name)
    if (!parent || !Object.hasOwn(looks, variant) || presets.some((p) => p.name === variant))
      throw RangeError('Invalid atmosphere variant ' + variant)
    presets.push({ ...parent, name: variant })
    presetAtmospheres.push({ ...neutralAtmosphere, ...looks[variant] })
  }
}

/** Startup look in the expanded list. Keep saved indices independent of the default. */
export const defaultPreset = presets.findIndex(
  (preset) => preset.name === settingsMenu.default_visual_preset,
)
if (defaultPreset < 0) throw RangeError('Unknown default visual preset')

/** Positive dimensions, seconds and speeds. Even a vertical shot must reach the configured range. */
export function validateCityCombat(c = cityCombat) {
  if (
    !Object.values(c).every((n) => Number.isFinite(n) && n > 0) ||
    !Number.isSafeInteger(c.max_hp) ||
    c.zoom_min < 1 ||
    c.zoom_max < c.zoom_min ||
    c.zoom_step <= 1 ||
    c.speed_mps ** 2 <= 2 * c.gravity_mps2 * c.range_m ||
    c.vehicle_damage_fraction > 1 ||
    c.overclock_scale > 1 ||
    c.thread_brake_fraction > 1 ||
    c.thread_terminal_mps > c.speed_mps ||
    c.thread_fov_deg >= c.thread_wide_deg ||
    c.thread_wide_deg >= 180 ||
    c.thread_turn_rad >= Math.PI / 2 ||
    c.crowd_run_multiplier < 1
  )
    throw new RangeError('Invalid city combat settings')
}
validateCityCombat()

export {
  aliveness,
  audio,
  basin,
  cityCombat,
  cityLife,
  controlSettings,
  core,
  gameplay,
  modelEffects,
  physics,
  presets,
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
  for (const [id, text] of Object.entries(settings.hints))
    checkTokens(text, id.startsWith('range_') ? Object.keys(rifleBindings) : runtimeFields[id])
}

validateControls()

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
  if (!Object.values(settings.sfx.powers).every((gain) => gain >= 0 && gain <= 1))
    throw new RangeError('Invalid power effect gain in audio.json')
  const { beat_s, pulse_gain, air_gain, duck } = settings.sfx.thread
  if (!(
    beat_s >= 0.3 &&
    beat_s <= 3 &&
    [pulse_gain, air_gain, duck].every((value) => value >= 0 && value <= 1)
  ))
    throw new RangeError('Invalid Thread mix in audio.json')
  const { master_volume, midpoint_gain, max_gain } = settings.music
  const {
    behind_wall_gain,
    behind_wall_cutoff_hz,
    full_wind_height_m,
    thunder_delay_s,
    apartment_range_m,
    apartment_cutoff_hz,
    audible_range,
  } = settings.sfx.environment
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
    apartment_range_m > 0 &&
    apartment_range_m <= audible_range &&
    apartment_cutoff_hz >= 80 &&
    apartment_cutoff_hz <= 8000 &&
    behind_wall_gain >= 0 &&
    behind_wall_gain <= 1 &&
    behind_wall_cutoff_hz >= 80 &&
    behind_wall_cutoff_hz <= 8000 &&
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

/** Require finite corner and crown dimensions in metres and at least one facade colour. */
export function validateIndigoFinishes(settings = scenery.indigo_tower) {
  const {
    corner_radius_m: radius,
    lantern_height_m: height,
    glazes,
    module_fade_seconds: fade,
    salon_spill: spill,
    stone_brightness: brightness,
  } = settings
  if (
    !(radius >= 1.5 && radius <= 3.5 && height >= 7 && height <= 18) ||
    !(
      fade >= 0.1 &&
      fade <= 2 &&
      spill >= 0 &&
      spill <= 3 &&
      brightness >= 0.5 &&
      brightness <= 3
    ) ||
    !glazes.length ||
    glazes.some((color) => !/^#[0-9a-f]{6}$/i.test(color))
  )
    throw RangeError('Invalid Indigo Tower finishes')
}

validateIndigoFinishes()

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
    walk.bob_stop_s === 0 ||
    walk.seat_reach_m === 0 ||
    walk.seated_eye_m <= 0.9 ||
    walk.seated_eye_m >= 2 ||
    walk.bob_m + walk.landing_m > 0.15
  )
    throw RangeError('Invalid walking camera')
}

validateAfterDark()

/** Reject non-finite gains, invalid colour swatches and fractional style indices. */
export function validateAtmosphere(settings = scenery.atmosphere) {
  for (const key of Object.keys(scenery.atmosphere) as (keyof typeof settings)[]) {
    if (key === 'fog_tint') {
      if (!/^#[0-9a-f]{6}$/i.test(settings[key])) throw RangeError('Invalid fog tint')
      continue
    }
    const [min, max, step] = sceneryEditor.ranges[key]
    const value = settings[key]
    if (
      !Number.isFinite(value) ||
      value < min ||
      value > max ||
      (step === 1 && !Number.isInteger(value))
    )
      throw RangeError('Invalid atmosphere value ' + key)
  }
}
validateAtmosphere()
for (const look of Object.values(sceneryEditor.atmosphere_looks))
  validateAtmosphere({ ...scenery.atmosphere, ...look })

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

/** Fraction of each decorative fade distance to retain, in (0, 1]. */
export function detailFraction(graphics = core.graphics) {
  const fraction = graphics.reduced_detail_fraction
  if (!(fraction > 0 && fraction <= 1)) throw new RangeError('Invalid reduced detail fraction')
  return graphics.full_detail ? 1 : fraction
}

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

/** Validate street ambience and bound the number of people on both market lanes. */
export function validateAmbience(street = scenery.street) {
  if (!(street.tea_walker_spacing_m >= 6 && street.tea_walker_spacing_m <= 36))
    throw new RangeError('Invalid scenery.street.tea_walker_spacing_m')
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
  air = core.graphics.weather_volume,
) {
  if (
    !(core.weather.overcast_multiplier >= 1 && core.weather.overcast_multiplier <= 3) ||
    ![air.cloud_steps, air.fog_steps].every((n) => Number.isInteger(n) && n >= 4 && n <= 48) ||
    !Number.isInteger(air.downsample) ||
    air.downsample < 2 ||
    air.downsample > 6 ||
    !(
      air.cloud_extinction_per_m >= 0 &&
      air.cloud_extinction_per_m <= 1 &&
      air.fog_gain >= 0 &&
      air.fog_gain <= 4 &&
      Math.abs(core.graphics.volumetric_fog_anisotropy) < 1
    )
  )
    throw RangeError('Invalid weather volume')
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

  for (const { ink } of presets) {
    if (!ink) continue
    // Probabilities and gain are unit fractions. Keep GLSL smoothstep edges ordered.
    if (
      ![
        ink.trim_fraction,
        ink.window_gain,
        ink.dark_floor_fraction,
        ink.occupied_fraction,
        ink.warm_fraction,
        ink.paper_strength,
        ink.weight,
        ink.scene_color,
        ink.accent_mix,
      ].every((v) => isFiniteNonNegative(v) && v <= 1) ||
      ink.surface_tint.length !== 3 ||
      !ink.surface_tint.every(isFiniteNonNegative) ||
      !Number.isInteger(ink.hall_floors) ||
      ink.hall_floors < 1 ||
      !isFiniteNonNegative(ink.fade_start_m) ||
      !Number.isFinite(ink.fade_end_m) ||
      ink.fade_end_m <= ink.fade_start_m
    )
      throw RangeError('Invalid ink lighting preset')
  }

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
 * Difficulty levels, indexed by `core.ui.default_difficulty`. Each city field except `name` and
 * `lines` multiplies the Explorer baseline: `cost` scales tool prices (0 means free), `jetpackCost` scales jetpack energy use, `reward` scales points earned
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

/** Fixed simulation step in seconds for active play and routine previews. */
export const timestep = 1 / 60
