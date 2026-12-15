import test from 'node:test'
import assert from 'node:assert/strict'
import { cues, synthesize } from '../src/audio/synth.ts'
import ref from './fixtures/audio.json' with { type: 'json' }
import { Game } from '../src/core/game.ts'

test('44.1 kHz synth matches C# PCM lengths and 100 ms RMS envelopes', () => {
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

test('Observer pickup sounds once without score and a refund makes no pickup sound', () => {
  const g = new Game(0)
  g.p.set(26.75, 0, -26.75)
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
