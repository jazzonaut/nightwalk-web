import cityLife from '../../data/city-life.json' with { type: 'json' }
export { cityLife }
import basin from '../../data/basin.json' with { type: 'json' }
export { basin }
import physics from '../../data/physics.json' with { type: 'json' }
export { physics }
import worldgen from '../../data/worldgen.json' with { type: 'json' }
export { worldgen }
import settingsMenu from '../../data/settings.json' with { type: 'json' }
export { settingsMenu }
export function supportedSamples(samples: number[], request: number) {
  return samples.findLast((n) => n <= request) ?? 0
}
import controlSettings from '../../data/controls.json' with { type: 'json' }
export { controlSettings }
export function canBind(code: string) {
  return (
    typeof code === 'string' &&
    !!code &&
    code !== 'Escape' &&
    code !== 'F2' &&
    !/^Digit[0-9]$/.test(code)
  )
}
export function validateControls(s = controlSettings) {
  const keys = Object.values(s.bindings).map((b) => b.key)
  if (new Set(keys).size !== keys.length || !keys.every(canBind))
    throw RangeError('Duplicate or reserved control binding')
  function check(text: string, extra: string[] = []) {
    for (const [, token] of text.matchAll(/\{(\w+)\}/g))
      if (!Object.hasOwn(s.bindings, token) && !extra.includes(token))
        throw RangeError('Unknown control token ' + token)
  }
  for (const row of s.help) check(row.text)
  const fields: Record<string, string[]> = {
    explore: ['pause'],
    board: ['vehicle'],
    approach: ['vehicle'],
    platform: ['status'],
    bus: ['status'],
    transfer: ['line'],
    approach_stop: ['line'],
  }
  for (const [id, text] of Object.entries(s.hints)) check(text, fields[id])
}
validateControls()
import roadTraffic from '../../data/road-traffic.json' with { type: 'json' }
export { roadTraffic }
import scenery from '../../data/scenery.json' with { type: 'json' }
export { scenery }
import sceneryEditor from '../../data/scenery-editor.json' with { type: 'json' }
export { sceneryEditor }
import modelEffects from '../../data/model-effects.json' with { type: 'json' }
export { modelEffects }
import beacons from '../../data/beacons.json' with { type: 'json' }
export { beacons }
import gameplay from '../../data/gameplay.json' with { type: 'json' }
export { gameplay }
import resonance from '../../data/resonance.json' with { type: 'json' }
export { resonance }
import tools from '../../data/tools.json' with { type: 'json' }
export { tools }
export function validateDecoy(d = tools.decoy) {
  if (!(
    d.dot_radius > 0 &&
    d.dot_radius < d.range &&
    d.dot_max_screen_fraction > 0 &&
    d.dot_max_screen_fraction <= 1
  ))
    throw RangeError('Decoy radius must be below its range and screen fraction in (0, 1]')
}
validateDecoy()
import skycraft from '../../data/skycraft.json' with { type: 'json' }
export { skycraft }
export function validatePilot(p = skycraft.pilot) {
  if (
    ![
      p.turn_radians_per_second,
      p.acceleration_mps2,
      p.vertical_speed_mps,
      p.boost_multiplier,
    ].every((v) => Number.isFinite(v) && v > 0) ||
    p.boost_multiplier < 1
  )
    throw new RangeError('Invalid skycraft pilot settings')
}
validatePilot()
import audio from '../../data/audio.json' with { type: 'json' }
export { audio }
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
import core from '../../data/core.json' with { type: 'json' }
export { core }
import aliveness from '../../data/aliveness.json' with { type: 'json' }
export { aliveness }
import presets from '../../data/presets.json' with { type: 'json' }
export { presets }
export function validateSkywalks(s = worldgen.skywalks, l = gameplay.lifts) {
  if (
    !Number.isInteger(s.treads_per_flight) ||
    s.treads_per_flight < 12 ||
    s.treads_per_flight > 32 ||
    !(s.level_height_m >= 7 && s.level_height_m <= 9) ||
    s.level_height_m / (2 * s.treads_per_flight) >= physics.body.radius ||
    !(s.maximum_roof_m >= 3 * s.level_height_m && s.maximum_roof_m <= 160) ||
    !(s.minimum_street_m >= 32 && s.minimum_street_m <= 42) ||
    !(l.speed_mps > 0 && l.speed_mps < 20) ||
    !(l.door_seconds >= 0.25 && l.door_seconds <= 5) ||
    !(l.acceleration_seconds > 0 && l.acceleration_seconds <= 4) ||
    !(l.escalator_mps > 0 && l.escalator_mps <= physics.movement.walk_speed / 2)
  )
    throw RangeError('Invalid skywalk layout or lift timing')
}
validateSkywalks()
export function validateAfterDark(d = scenery.after_dark, walk = gameplay.on_foot) {
  for (const key of Object.keys(scenery.after_dark) as (keyof typeof d)[]) {
    const n = d[key]
    const [lo, hi] = sceneryEditor.ranges[key]
    if (!Number.isFinite(n) || n < lo || n > hi) throw RangeError('Invalid after-dark value ' + key)
  }
  if (
    !Object.values(walk).every((n) => Number.isFinite(n) && n >= 0) ||
    walk.settle_seconds === 0 ||
    walk.seat_reach_m === 0 ||
    walk.seated_eye_m <= 0.9 ||
    walk.seated_eye_m >= 2 ||
    walk.bob_m + walk.landing_m > 0.15
  )
    throw RangeError('Invalid walking camera')
}
validateAfterDark()
// Keep the light steep enough to sample nearby casters.
export function validateCityShadows(s = core.graphics.city_shadows) {
  const { resolution, span_m, strength, direction } = s
  if (
    ![512, 1024, 2048, 4096].includes(resolution) ||
    !(span_m >= 64 && span_m <= 512) ||
    !(s.contact_radius_m > 0 && s.contact_radius_m <= 2) ||
    !(s.contact_strength >= 0 && s.contact_strength <= 1) ||
    !(strength >= 0 && strength <= 1) ||
    direction.length !== 3 ||
    !direction.every(Number.isFinite) ||
    !(direction[1] === 1 && Math.hypot(direction[0], direction[2]) <= 1)
  )
    throw new RangeError('Invalid city shadow settings')
}
validateCityShadows()

export function validateWindDebris(s = scenery.street, wind = core.weather) {
  const {
    litter_spacing: spacing,
    wind_debris_range_m: range,
    wind_debris_travel_m: travel,
    wind_debris_lift_m: lift,
    wind_debris_chance: chance,
  } = s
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
    Number.isFinite(Math.hypot(wind.wind_x, wind.wind_z))
  ))
    throw new RangeError('Invalid wind debris settings')
}
validateWindDebris()
export function validateAmbience(s = scenery.street) {
  for (const key of ['shop_spill', 'lamp_shafts', 'tyre_spray'] as const) {
    const [min, max] = sceneryEditor.ranges[key]
    if (!Number.isFinite(s[key]) || s[key] < min || s[key] > max)
      throw new RangeError('Invalid scenery.street.' + key)
  }
}
validateAmbience()
// Validate the shader inputs before constructing the scene. The live Life
// controls use these same limits in the scenery panel.
export function validateVisualSettings(
  haze = core.graphics.street_haze_layer,
  life = scenery.interiors,
  render = skycraft.render,
  blocks = scenery.blocks,
  clouds = core.graphics.cloud_layer_m,
  bloomPeak = core.graphics.bloom_peak_limit,
  halation = core.graphics.halation_strength,
) {
  if (!Number.isFinite(scenery.shops.branch_spacing_m) || scenery.shops.branch_spacing_m < 1)
    throw RangeError('Shop branch spacing must be at least one metre')
  if (!(
    Number.isFinite(scenery.fleet.nitro_length_m) &&
    scenery.fleet.nitro_length_m > 0 &&
    Number.isFinite(scenery.fleet.nitro_width_m) &&
    scenery.fleet.nitro_width_m > 0 &&
    scenery.fleet.nitro_glow >= 0 &&
    scenery.fleet.nitro_glow <= 2 &&
    scenery.fleet.garage_glow >= 0 &&
    scenery.fleet.garage_glow <= 2 &&
    scenery.fleet.garage_trail_seconds >= 0.05 &&
    scenery.fleet.garage_trail_seconds <= 1 &&
    scenery.fleet.garage_pulse_seconds >= 0.1 &&
    scenery.fleet.garage_pulse_seconds <= 2 &&
    Number.isFinite(scenery.fleet.crush_fraction) &&
    scenery.fleet.crush_fraction >= 0 &&
    scenery.fleet.crush_fraction <= 1 &&
    scenery.fleet.door_seconds > 0 &&
    Number.isFinite(scenery.fleet.door_seconds) &&
    scenery.fleet.marker_radians_per_second >= 0 &&
    Number.isFinite(scenery.fleet.marker_radians_per_second)
  ))
    throw RangeError('Invalid fleet animation settings')
  if (
    ![scenery.fleet.headlight_throw_m, scenery.fleet.headlight_width_m].every(
      (v) => Number.isFinite(v) && v > 0,
    )
  )
    throw RangeError('Invalid headlight dimensions')
  const finite = (v: number) => Number.isFinite(v) && v >= 0
  // Linear RGB. Leave room above every preset's threshold and stay
  // within the finite range of the half-float bloom buffer.
  if (
    !finite(halation) ||
    halation > 1 ||
    !finite(bloomPeak) ||
    bloomPeak > 65504 ||
    presets.some(
      (p) =>
        p.bloom_threshold >= bloomPeak ||
        !(
          Number.isFinite(p.exposure_scale ?? 1) &&
          (p.exposure_scale ?? 1) > 0 &&
          finite(p.muted_neon_strength ?? 0) &&
          (p.muted_neon_strength ?? 0) <= 1
        ),
    )
  )
    throw new RangeError('Invalid bloom peak limit or preset grading')
  if (
    clouds.length !== 2 ||
    !clouds.every(finite) ||
    clouds[0] >= clouds[1] ||
    !finite(core.graphics.cloud_drift_mps)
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
    const [lo, hi] = sceneryEditor.ranges[key]
    if (!finite(blocks[key]) || blocks[key] < lo || blocks[key] > hi)
      throw new RangeError('Invalid scenery.blocks.' + key)
  }
  if (
    blocks.quarter_colors.length !== 8 ||
    blocks.quarter_colors.some((c) => !/^#[0-9a-f]{6}$/i.test(c)) ||
    !finite(worldgen.buildings.heritage_max_height) ||
    !finite(worldgen.buildings.renovation_chance) ||
    worldgen.buildings.renovation_chance > 1 ||
    !finite(audio.sfx.environment.harbour_range) ||
    audio.sfx.environment.harbour_range === 0
  )
    throw new RangeError('Invalid neighbourhood configuration')
  if (!finite(core.graphics.waterways.full_wake_mps) || core.graphics.waterways.full_wake_mps === 0)
    throw new RangeError('Wake speed must be positive')
  const rgb = (v: number[]) => v.length === 3 && v.every(finite)
  if (
    !Object.values(haze).every((v) => (Array.isArray(v) ? rgb(v) : finite(v))) ||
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
    !rgb(render.drive_linear_rgb) ||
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
    ].every(finite)
  )
    throw new RangeError('Invalid skycraft render settings')
}
validateVisualSettings()

export const difficulties = [
  {
    name: 'Observer',
    cost: 0,
    jet: 0.3,
    reward: 0,
    cap: 1,
    damage: 0,
    range: 1.5,
    lines: Infinity,
  },
  {
    name: 'Explorer',
    cost: 1,
    jet: 1,
    reward: 1,
    cap: 1,
    damage: 1,
    range: 1,
    lines: tools.zipline.max_ziplines,
  },
  {
    name: 'Wanderer',
    cost: 1.5,
    jet: 1.2,
    reward: 0.75,
    cap: 0.85,
    damage: 1.3,
    range: 0.85,
    lines: 4,
  },
  { name: 'Architect', cost: 2, jet: 1.5, reward: 0.5, cap: 0.7, damage: 2, range: 0.7, lines: 2 },
]
if (!Number.isInteger(core.ui.default_difficulty) || !difficulties[core.ui.default_difficulty])
  throw RangeError('Invalid default difficulty')
