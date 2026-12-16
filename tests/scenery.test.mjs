import test from 'node:test'
import assert from 'node:assert/strict'
import { modelEffects, scenery, sceneryEditor, worldgen } from '../src/core/config.ts'

const { visibility, hologram, facades, shops, model_scale } = scenery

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
