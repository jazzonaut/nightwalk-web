import { test } from 'node:test'
import assert from 'node:assert/strict'
import { core, scenery, skycraft, validateVisualSettings } from '../src/core/config.ts'
import { DriveEffects } from '../src/render/driveEffects.ts'
const layer = core.graphics.street_haze_layer
test('street haze needs ordered smoothstep edges and a finite linear colour', () => {
  assert.doesNotThrow(() => validateVisualSettings())
  for (const change of [
    { start_distance: layer.full_distance },
    { fade_altitude: layer.end_altitude + 1 },
    { scatter_linear_rgb: [0, 1] },
    { density_per_metre: Infinity },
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
