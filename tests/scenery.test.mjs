import test from 'node:test'
import assert from 'node:assert/strict'
import {
  presets,
  defaultPreset,
  presetAtmospheres,
  modelEffects,
  scenery,
  sceneryEditor,
  worldgen,
  validateAtmosphere,
} from '../src/core/config.ts'
import { boulevard, district, lineAt } from '../src/render/districts.ts'

const { visibility, hologram, facades, shops, model_scale } = scenery

test('districts follow major roads on either side of the origin', () => {
  for (const s of [-1, 1]) {
    assert.equal(district(20 * s, 20 * s), 0)
    assert.equal(district(boulevard * s, 20), 1)
    assert.equal(district(20 * s, (boulevard * s) / 2), 2)
    assert.equal(lineAt((boulevard + 4) * s), s * boulevard)
  }
  assert.equal(scenery.blocks.district_colors.length, 3)
  for (const [name, value] of Object.entries(scenery.blocks)) {
    if (typeof value !== 'number') continue
    const [min, max, step] = sceneryEditor.ranges[name]
    assert.ok(value >= min && value <= max && step > 0, name)
    if (name.endsWith('_chance')) assert.ok(min >= 0 && max <= 1)
  }
  // At minimum headway there is still space between consecutive trains.
  assert.ok(sceneryEditor.ranges.train_speed[0] * sceneryEditor.ranges.train_interval[0] > 70)
})

test('atmosphere looks stay within the controls and keep shader divisors positive', () => {
  for (const look of Object.values(sceneryEditor.atmosphere_looks)) {
    const state = { ...scenery.atmosphere, ...look }
    validateAtmosphere(state)
    for (const [key, value] of Object.entries(state)) {
      if (typeof value === 'number') {
        const [min, , step] = sceneryEditor.ranges[key]
        const n = (value - min) / step
        assert.ok(Math.abs(n - Math.round(n)) < 1e-6, key)
      }
    }
  }
  for (const bad of [
    { medium: 1.5 },
    { medium: 4 },
    { tone_steps: 1 },
    { stroke_size_px: 0 },
    { fog_gain: NaN },
    { skyline_softness: 2.01 },
    { skyline_softness: -0.01 },
    { fog_tint: 'blue' },
  ]) {
    assert.throws(() => validateAtmosphere({ ...scenery.atmosphere, ...bad }), RangeError)
  }
})

test('Amber stencil is the default and leaves the original Neon Wash available', () => {
  const amber = presetAtmospheres[defaultPreset]
  assert.equal(presets[defaultPreset].name, 'Amber stencil')
  assert.deepEqual(amber, {
    ...scenery.atmosphere,
    ...sceneryEditor.atmosphere_looks['Amber stencil'],
  })
  const base = presets.findIndex((p) => p.name === 'Neon Wash')
  assert.deepEqual(presetAtmospheres[base], scenery.atmosphere)
  assert.deepEqual(presets[defaultPreset], { ...presets[base], name: 'Amber stencil' })
  assert.deepEqual(
    [
      amber.mix_strength,
      amber.stroke_size_px,
      amber.paper_grain,
      amber.warmth,
      amber.volume_gain,
      amber.tint_mix,
    ],
    [0.25, 3, 0.35, 0.5, 1.5, 0.5],
  )
  assert.equal(amber.skyline_softness, 2)
  assert.equal(amber.fog_gain, sceneryEditor.atmosphere_looks['Sodium fog'].fog_gain / 2)
  assert.equal(amber.mist_gain, sceneryEditor.atmosphere_looks['Sodium fog'].mist_gain / 2)
})
test('interior settings fit their live controls', () => {
  for (const [key, value] of Object.entries(scenery.interiors)) {
    const [min, max, step] = sceneryEditor.ranges[key]
    assert.ok(min >= 0 && min <= value && value <= max && step > 0, key)
    if (key.endsWith('_chance') || key === 'interior_strength') assert.ok(max <= 1, key)
  }
})

test('street materials and model transforms stay in range', () => {
  const { street } = scenery
  for (const key of ['drain_spacing', 'litter_spacing', 'texture_span']) {
    assert.ok(sceneryEditor.ranges[key][0] > 0 && street[key] > 0)
  }
  for (const key of ['clutter_chance', 'surface_wear', 'decal_strength', 'curb_grime'])
    assert.ok(street[key] >= 0 && street[key] <= 1)
  for (const name of Object.keys(model_scale)) assert.ok(modelEffects.glb_to_effect_space[name] > 0)
})

test('detail fades finish before scenery is streamed out', () => {
  const radius = worldgen.chunks.size * worldgen.chunks.load_radius
  const {
    fade_start_fraction,
    architecture_step,
    model_step,
    trim_end,
    facade_end,
    aerial_end,
    model_end,
  } = visibility
  assert.ok(fade_start_fraction > 0 && fade_start_fraction < 1)
  assert.ok(architecture_step > 0 && model_step > 0)
  assert.ok(trim_end > 0 && trim_end <= facade_end && aerial_end > 0)
  assert.ok(Math.max(facade_end, aerial_end) + architecture_step < radius)
  assert.ok(model_end > 0 && model_end + model_step < radius)
  assert.ok(
    hologram.fade_start >= 0 &&
      hologram.fade_start < hologram.fade_end &&
      hologram.fade_end <= model_end,
  )
})

test('scenery dimensions, palettes and probabilities are usable', () => {
  for (const [name, value] of Object.entries(model_scale)) assert.ok(value > 0, name)
  for (const color of [
    ...scenery.blocks.district_colors,
    ...facades.accent_colors,
    ...shops.canopy_colors,
    facades.steel,
    facades.alloy,
    facades.enamel,
    facades.graphite,
  ])
    assert.match(color, /^#[0-9a-f]{6}$/i)
  assert.ok(facades.accent_colors.length && shops.canopy_colors.length)
  assert.ok(hologram.radius > 0 && shops.bay_width > 0 && facades.balcony_max_width > 0)
  assert.ok(shops.min_brightness >= 0 && shops.min_brightness <= shops.max_brightness)
  assert.ok(facades.balcony_width_fraction > 0 && facades.balcony_width_fraction <= 1)
  for (const chance of [facades.pipe_chance, facades.ac_chance_per_floor])
    assert.ok(chance >= 0 && chance <= 1)
  for (const interval of [
    facades.shade_interval_floors,
    facades.vent_interval_floors,
    facades.balcony_interval_floors,
  ])
    assert.ok(Number.isInteger(interval) && interval > 0)
})
