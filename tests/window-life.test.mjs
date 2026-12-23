// The same window must keep its hours and score across chunk reloads.
import test from 'node:test'
import assert from 'node:assert/strict'
import { audio, validateAudio } from '../src/core/config.ts'
import { homeGain, routines } from '../src/core/window-life.ts'
import { homeLoop } from '../src/audio/window-life.ts'

test('households wind down, sleep, and return on a local clock', () => {
  const cycle = 300
  const offset = 0x80000000
  for (const [phase, gain] of [
    [0, 1],
    [0.68, 1],
    [0.7, 0.5],
    [0.8, 0],
    [0.96, 0.5],
    [1, 1],
  ]) {
    for (const key of [0, offset]) {
      const time = (phase + 1 - (key >>> 16) / 65536) * cycle
      assert.ok(Math.abs(homeGain(key, time, cycle) - gain) < 1e-10)
    }
  }
})

test('apartment scores are distinct, finite, unclipped and quiet at loop boundaries', () => {
  const ctx = {
    createBuffer: (_, length) => {
      const samples = new Float32Array(length)
      return { getChannelData: () => samples }
    },
  }
  const peaks = new Set()
  for (const kind of routines) {
    const samples = homeLoop(ctx, kind, 16000).getChannelData(0)
    const peak = samples.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
    assert.ok(peak > 0.05 && peak < 1, kind)
    assert.ok(samples[0] === 0 && samples.at(-1) === 0)
    peaks.add(peak)
  }
  assert.equal(peaks.size, routines.length)
})

test('apartment reach is local and the glass filter stays within the sample band', () => {
  for (const bad of [
    { apartment_range_m: 0 },
    { apartment_range_m: Infinity },
    { apartment_cutoff_hz: 9000 },
  ]) {
    const settings = structuredClone(audio)
    Object.assign(settings.sfx.environment, bad)
    assert.throws(() => validateAudio(settings), RangeError)
  }
})
