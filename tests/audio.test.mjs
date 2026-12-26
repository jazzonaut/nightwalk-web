import test from 'node:test'
import assert from 'node:assert/strict'
import { cues, synthesize } from '../src/audio/synth.ts'
import ref from './fixtures/audio.json' with { type: 'json' }
import { Game } from '../src/core/game.ts'

test('44.1 kHz synth matches reference PCM lengths and 100 ms RMS envelopes', () => {
  for (const cue of cues) {
    const pcm = synthesize(cue, () => 0.375)
    const [length, ...levels] = ref[cue]
    assert.equal(pcm.length, length, cue)
    for (const [i, level] of levels.entries()) {
      const window = pcm.subarray(4410 * i, 4410 * (i + 1))
      const rms = Math.sqrt(window.reduce((n, v) => n + v * v, 0) / window.length)
      assert.ok(Math.abs(rms - level) < 0.0001, cue + ' ' + i + ' ' + rms + ' vs ' + level)
    }
  }
})

test('range cues are finite, audible and decay', () => {
  for (const cue of ['Rifle', 'Confirm', 'Deflect']) {
    assert.ok(cues.includes(cue))
    const pcm = synthesize(cue, () => 0.375)
    assert.ok(pcm.every(Number.isFinite))
    assert.ok(pcm.some((v) => Math.abs(v) > 0.1))
    assert.ok(pcm.slice(-100).every((v) => Math.abs(v) < 0.05))
  }
})

test('Observer pickup sounds once without score and a refund makes no pickup sound', () => {
  const g = new Game(0)
  g.position.set(26.75, 0, 26.75)
  for (let i = 0; i < 10; i++) g.tick(1 / 60)
  assert.equal(g.score, 0)
  assert.deepEqual(g.cues, ['Collectible'])
  g.clearInput()
  g.score += 10
  g.tick(1 / 60)
  assert.deepEqual(g.cues, [])
})
test('thrust timing counts physics ticks and clears on release', () => {
  const g = new Game()
  g.keys.add('Space')
  for (let i = 0; i < 7; i++) g.tick(1 / 60)
  assert.ok(g.thrustTime < 0.12)
  g.tick(1 / 60)
  assert.ok(g.thrustTime > 0.12)
  g.keys.clear()
  g.tick(1 / 60)
  assert.equal(g.thrustTime, 0)
})

import { audio, validateAudio } from '../src/core/config.ts'
import { musicGain, sfxGain, restoreLevels } from '../src/audio/levels.ts'
import { defaults } from '../src/ui/preferences.ts'

test('music keeps the quiet range and leaves room for effects', () => {
  assert.equal(defaults.ambience, true)
  assert.equal(defaults.music, 0.3)
  assert.equal(defaults.sfx, 0.5)
  assert.equal(sfxGain(defaults.sfx), 1)
  assert.equal(sfxGain(0), 0)
  assert.equal(sfxGain(1), 2)
  assert.equal(musicGain(0), 0)
  assert.ok(Math.abs(musicGain(0.5) - 0.02) < 1e-9)
  assert.ok(musicGain(defaults.music) < musicGain(0.5))
  assert.ok(Math.abs(musicGain(1) - audio.music.max_gain) < 1e-9)
  for (let i = 1; i <= 100; i++) assert.ok(musicGain(i / 100) > musicGain((i - 1) / 100))
})

test('invalid music headroom and weather envelopes are rejected', () => {
  for (const gain of [-0.1, 1.01, NaN]) {
    const powerMix = structuredClone(audio)
    powerMix.sfx.powers.scan_gain = gain
    assert.throws(() => validateAudio(powerMix), RangeError)
  }
  const invalid = structuredClone(audio)
  invalid.sfx.thread.beat_s = Infinity
  assert.throws(() => validateAudio(invalid), RangeError)
  const bad = structuredClone(audio)
  bad.music.max_gain = bad.music.midpoint_gain
  assert.throws(() => validateAudio(bad), RangeError)
  bad.music.max_gain = audio.music.max_gain
  bad.sfx.environment.full_wind_height_m = 0
  assert.throws(() => validateAudio(bad), RangeError)
  bad.sfx.environment.full_wind_height_m = 45
  bad.sfx.environment.thunder_delay_s = -1
  assert.throws(() => validateAudio(bad), RangeError)
})

test('old audio levels migrate once, including mute and custom settings', () => {
  assert.deepEqual(restoreLevels({ music: 0.02, sfx: 1 }), { music: 0.5, sfx: 0.5 })
  assert.deepEqual(restoreLevels({ music: 0, sfx: 0 }), { music: 0, sfx: 0 })
  assert.deepEqual(restoreLevels({ audioVersion: 2, music: 0.5, sfx: 0.5 }), {})
  assert.deepEqual(restoreLevels({ music: -1, sfx: 10 }), {})
  const custom = restoreLevels({ music: 0.3, sfx: 0.6 })
  assert.equal(custom.sfx, 0.3)
  assert.ok(Math.abs(musicGain(custom.music) - 0.05714) < 0.002)
})
