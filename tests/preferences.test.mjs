import { loadPreferences, savePreferences } from '../src/ui/saved-preferences.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import {
  applySettings,
  defaults,
  normalizeSettings,
  performanceLevels,
  sections,
} from '../src/ui/preferences.ts'
import {
  presets,
  detailFraction,
  core,
  physics,
  roadTraffic,
  scenery,
  settingsMenu,
} from '../src/core/config.ts'
import { PlayerCamera } from '../src/core/player-camera.ts'
import { MotorTraffic } from '../src/core/motor.ts'
import { layerVolume } from '../src/audio/soundscape.ts'

test('every player setting has one menu control and a valid default', () => {
  const items = sections.flatMap((group) => group.items)
  const excluded = ['bindings', 'preset']
  assert.deepEqual(
    items.map((i) => i.key).sort(),
    Object.keys(defaults)
      .filter((k) => !excluded.includes(k))
      .sort(),
  )
  for (const i of items) {
    const d = defaults[i.key]
    if (typeof d !== 'number' || i.key === 'msaa') continue
    const [min, max, step] = i.range ?? settingsMenu.slider_range
    assert.ok(min <= d && d <= max && step > 0, i.key)
  }
  const prefs = {
    ...defaults,

    chaseGap: Infinity,
    roadDensity: -1,
    shadowStrength: 5,
    vehicleHints: 'false',
  }
  normalizeSettings(prefs)
  assert.deepEqual(prefs, defaults)
})
test('camera, city and audio switches apply independently and reset without editing scenery', () => {
  const original = structuredClone(scenery)
  try {
    applySettings({
      ...defaults,
      flightFov: false,
      windDebris: false,
      interiors: false,
      lightning: false,
      trafficVolume: 0,
      railVolume: 0.25,
      waterfrontVolume: 0.5,
      streetVolume: 0.75,
    })
    const camera = new PlayerCamera()
    camera.updateFov(1, 100)
    assert.equal(camera.fov, physics.flight.base_fov)
    assert.ok(
      !core.graphics.wind_debris_enabled &&
        !core.graphics.apartment_interiors &&
        !core.sky_effects.lightning_enabled,
    )
    assert.deepEqual(
      ['tyres', 'engine', 'shuttle', 'beep', 'train', 'horn', 'water', 'vinyl', 'canopy'].map(
        layerVolume,
      ),
      [0, 0, 0, 0, 0.25, 0.5, 0.5, 0.75, 0.75 * 0.4],
    )
    assert.deepEqual(scenery, original)
    applySettings(defaults)
    camera.updateFov(1, 100)
    assert.ok(camera.fov > physics.flight.base_fov)
    assert.equal(layerVolume('shuttle'), defaults.trafficVolume)
  } finally {
    applySettings(defaults)
  }
})
test('density changes keep transit and current vehicles intact while new traffic enters', () => {
  const p = new Vector3()
  function district(roadDensity) {
    applySettings({ ...defaults, roadDensity })
    const t = new MotorTraffic()
    t.stream(p)
    assert.ok(t.cars.some((v) => v.kind === 'bus'))
    assert.ok(t.transit.shuttles.length)
    return t
  }
  try {
    const busy = district(1.5),
      quiet = district(0.25)
    assert.ok(busy.cars.length > quiet.cars.length)
    const original = quiet.cars.slice()
    applySettings({ ...defaults, roadDensity: 1.5 })
    quiet.tick(1 / 60, p)
    assert.ok(original.every((v) => quiet.cars.includes(v)))
    assert.ok(quiet.cars.length > original.length)
    assert.ok(quiet.cars.length <= roadTraffic.capacity)
  } finally {
    applySettings(defaults)
  }
})

test('reduced detail keeps fade distances positive and restores full range', () => {
  const levels = performanceLevels([0, 4])
  try {
    for (const level of levels) {
      applySettings({ ...defaults, ...level.values })
      assert.equal(
        detailFraction(),
        level.values.fullDetail ? 1 : core.graphics.reduced_detail_fraction,
      )
    }
    for (const value of [0, -1, 1.1, NaN])
      assert.throws(
        () => detailFraction({ ...core.graphics, reduced_detail_fraction: value }),
        RangeError,
      )
  } finally {
    applySettings(defaults)
  }
})

test('performance levels round-trip through settings on different GPUs', () => {
  for (const samples of [[0], [0, 2], [0, 2, 4, 8]]) {
    const levels = performanceLevels(samples)
    assert.equal(new Set(levels.map((l) => l.name)).size, 5)
    let last = 0
    const initial = {
      ...defaults,
      msaa: samples.findLast((n) => n <= defaults.msaa),
      music: 0.37,
      preset: 3,
      fxaa: false,
    }
    const prefs = { ...initial }
    for (const { values } of levels) {
      assert.ok(samples.includes(values.msaa))
      assert.ok(values.scale > last)
      last = values.scale
      Object.assign(prefs, values)
      normalizeSettings(prefs)
      assert.deepEqual(prefs, { ...initial, ...values })
    }
    assert.deepEqual(prefs, initial)
  }
})

test('retired options are dropped when existing browser preferences are saved again', () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const saved = {
    audioVersion: 2,
    mode: 3,
    showModes: true,
    showFps: !defaults.showFps,
    music: 0.35,
    preset: 1,
    bindings: defaults.bindings,
  }
  let stored = JSON.stringify(saved)
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: () => stored,
      setItem: (key, value) => {
        assert.equal(key, 'nightwalk')
        stored = value
      },
    },
  })
  try {
    const prefs = loadPreferences()
    savePreferences(prefs)
    const restored = JSON.parse(stored)
    for (const key of ['showFps', 'music', 'preset', 'bindings'])
      assert.deepEqual(restored[key], saved[key])
    assert.ok(!('mode' in restored) && !('showModes' in restored))
    const previousDefault = presets.findIndex((p) => p.name === 'Neon Wash')
    stored = JSON.stringify({ ...saved, preset: previousDefault })
    assert.equal(loadPreferences().preset, defaults.preset)
    savePreferences({ ...prefs, preset: previousDefault })
    assert.equal(loadPreferences().preset, previousDefault)
  } finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous)
    else delete globalThis.localStorage
  }
})
