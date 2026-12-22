import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cafeIndex, recordBranch } from '../src/render/lettering.ts'
import { Rain } from '../src/render/rain.ts'
import {
  validateDecoy,
  tools,
  validateAmbience,
  validateCityShadows,
  core,
  presets,
  scenery,
  skycraft,
  validateVisualSettings,
} from '../src/core/config.ts'
import { shopPower } from '../src/core/shop-hours.ts'
import { DriveEffects } from '../src/render/drive-effects.ts'
test('night effects allow zero but reject invalid gain', () => {
  for (const key of ['tyre_spray', 'shop_spill', 'lamp_shafts']) {
    for (const value of [0, 1, 2]) validateAmbience({ ...scenery.street, [key]: value })
    for (const value of [-1, 2.01, Infinity, NaN])
      assert.throws(() => validateAmbience({ ...scenery.street, [key]: value }), RangeError)
  }
})
test('display light follows the staggered shutters except at all-night shops', () => {
  assert.equal(shopPower(-1, 0.7), 1)
  assert.equal(shopPower(0, 0.2), 1)
  assert.ok(shopPower(0, 0.37) < 0.05)
  assert.equal(shopPower(97, 0.37), 1)
  assert.equal(shopPower(0, 0.95), 1)
})
test('shadow maps require a supported size, finite light slope and bounded strength', () => {
  for (const patch of [
    { resolution: 0 },
    { resolution: 8192 },
    { span_m: Infinity },
    { contact_radius_m: 0 },
    { contact_radius_m: Infinity },
    { contact_strength: -1 },
    { contact_strength: 1.1 },
    { span_m: 0 },
    { strength: NaN },
    { strength: 1.1 },
    { direction: [0, 0, 0] },
    { direction: [2, 1, 0] },
  ])
    assert.throws(
      () => validateCityShadows({ ...core.graphics.city_shadows, ...patch }),
      RangeError,
    )
})
test('bloom peak must exceed all preset thresholds and fit the HDR target', () => {
  for (const limit of [NaN, Infinity, 65536, 0, Math.max(...presets.map((p) => p.bloom_threshold))])
    assert.throws(
      () => validateVisualSettings(undefined, undefined, undefined, undefined, undefined, limit),
      RangeError,
    )
})
const layer = core.graphics.street_haze_layer
test('street haze needs ordered smoothstep edges and a finite linear colour', () => {
  assert.doesNotThrow(() => validateVisualSettings())
  for (const change of [
    { start_distance: layer.full_distance },
    { fade_altitude: layer.end_altitude + 1 },
    { scatter_linear_rgb: [0, 1] },
    { density_per_metre: Infinity },
    { horizon_fade_start_fraction: 0 },
    { horizon_fade_start_fraction: 1 },
    { district_bounce_strength: 1.1 },
  ]) {
    assert.throws(() => validateVisualSettings({ ...layer, ...change }), RangeError)
  }
})
test('invalid figure scales, cycles and lamp counts cannot reach the shader', () => {
  for (const change of [
    { staff_height: 0 },
    { resident_cycle_seconds: 0 },
    { resident_height_fraction: 0 },
    { pendants_per_bay: 1.5 },
    { pendants_per_bay: 0 },
  ]) {
    assert.throws(
      () => validateVisualSettings(layer, { ...scenery.interiors, ...change }),
      RangeError,
    )
  }
})
test('jet bounds cover the full boost, wake and downwash at both scale extremes', () => {
  const cfg = skycraft.render
  const drives = new DriveEffects()
  for (const scale of [1 - cfg.scale_jitter, 1 + cfg.scale_jitter]) {
    const bound = drives.reach(scale)
    assert.ok(bound >= cfg.wash_radius)
    assert.ok(bound >= scale * Math.hypot(cfg.wake_length, cfg.wake_width / 2))
    assert.ok(bound >= scale * Math.hypot(cfg.jet_length + cfg.jet_boost_length, cfg.jet_width / 2))
  }
  for (const change of [
    { jet_length: -1 },
    { drive_linear_rgb: [1, 1, NaN] },
    { gear_height: skycraft.landing.settle_altitude },
  ]) {
    assert.throws(
      () => validateVisualSettings(layer, scenery.interiors, { ...cfg, ...change }),
      RangeError,
    )
  }
})

test('ink lighting requires ordered fade distances, unit fractions and whole floors', () => {
  const ink = presets.find((p) => p.ink).ink
  const original = { ...ink }
  for (const change of [
    { fade_end_m: ink.fade_start_m },
    { trim_fraction: 1.1 },
    { scene_color: 1.2 },
    { weight: -1 },
    { surface_tint: [0, 1] },
    { hall_floors: 0.5 },
  ]) {
    try {
      Object.assign(ink, change)
      assert.throws(() => validateVisualSettings(), /ink lighting/)
    } finally {
      Object.assign(ink, original)
    }
  }
})

test('all rain presets fit one seeded buffer and retain distinct intensities', () => {
  const rain = new Rain()
  const drops = rain.geometry.getAttribute('emit')
  for (const preset of presets) {
    rain.setIntensity(preset.rain_intensity)
    assert.equal(
      rain.geometry.instanceCount,
      Math.floor(core.weather.rain_particle_count * preset.rain_intensity),
    )
    assert.ok(rain.geometry.instanceCount <= drops.count)
    assert.equal(rain.geometry.getAttribute('emit'), drops)
  }
  for (const n of [NaN, -1, Infinity, 1 + drops.count / core.weather.rain_particle_count])
    assert.throws(() => rain.setIntensity(n), RangeError)
})
test('garage effects allow zero gain and require bounded positive lifetimes', () => {
  for (const [key, min, max] of [
    ['garage_glow', 0, 2],
    ['garage_trail_seconds', 0.05, 1],
    ['garage_pulse_seconds', 0.1, 2],
  ]) {
    const saved = scenery.fleet[key]
    try {
      for (const value of [min, max]) {
        scenery.fleet[key] = value
        validateVisualSettings()
      }
      for (const value of [min - 0.01, max + 0.01, Infinity, NaN]) {
        scenery.fleet[key] = value
        assert.throws(() => validateVisualSettings(), /fleet animation/)
      }
    } finally {
      scenery.fleet[key] = saved
    }
  }
})

test('beam dimensions must be positive finite distances', () => {
  for (const key of ['headlight_throw_m', 'headlight_width_m']) {
    const saved = scenery.fleet[key]
    try {
      for (const invalid of [0, -1, Infinity, NaN]) {
        scenery.fleet[key] = invalid
        assert.throws(() => validateVisualSettings(), /headlight dimensions/)
      }
    } finally {
      scenery.fleet[key] = saved
    }
  }
})

test('halation stays within the finite unit range', () => {
  for (const value of [-0.01, 1.01, Infinity, NaN])
    assert.throws(
      () =>
        validateVisualSettings(
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          value,
        ),
      RangeError,
    )
})

test('decoy projection and branch spacing reject invalid dimensions', () => {
  for (const dot_max_screen_fraction of [0, -1, 1.1, NaN])
    assert.throws(() => validateDecoy({ ...tools.decoy, dot_max_screen_fraction }), RangeError)
  assert.throws(() => validateDecoy({ ...tools.decoy, dot_radius: tools.decoy.range }), RangeError)
  const saved = scenery.shops.branch_spacing_m
  try {
    scenery.shops.branch_spacing_m = 0
    assert.throws(() => validateVisualSettings(), RangeError)
  } finally {
    scenery.shops.branch_spacing_m = saved
  }
})
test('nearby café signs vary across signed cells and preserve the opening Blue Hour', () => {
  assert.equal(cafeIndex(-26.75, -13.08), 0)
  const step = scenery.shops.branch_spacing_m
  for (let i = -4; i <= 4; i++)
    for (let j = -4; j <= 4; j++) {
      const index = cafeIndex(i * step, j * step)
      for (const [dx, dz] of [
        [1, 0],
        [0, 1],
        [1, 1],
        [-1, 1],
      ])
        assert.notEqual(index, cafeIndex((i + dx) * step, (j + dz) * step))
    }
})

test('record shops facing each other or flanking a cross street get different neon', () => {
  for (let face = 0; face < 4; face++) {
    const other = face < 2 ? 2 : 0
    const corner = (1 << face) | (1 << other)
    assert.notEqual(
      recordBranch(face, 0, corner),
      recordBranch(face, 0, (1 << face) | (1 << (other + 1))),
    )
    assert.notEqual(recordBranch(face, 0, corner), recordBranch(face ^ 1, 0, corner))
  }
})
