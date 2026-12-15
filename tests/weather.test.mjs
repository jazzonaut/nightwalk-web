import test from 'node:test'
import assert from 'node:assert/strict'
import { flashEnvelope, Lightning } from '../src/core/lightning.ts'

test('Godot flash envelopes have bounded peaks and return to darkness', () => {
  for (let pattern = 0; pattern < 4; pattern++) {
    for (const p of [-1, 0, 1, 2]) assert.equal(flashEnvelope(pattern, p), 0)
    for (let i = 0; i <= 1000; i++) {
      const value = flashEnvelope(pattern, i / 1000)
      assert.ok(value >= 0 && value <= 1)
    }
  }
  assert.equal(flashEnvelope(0, 0.1), 1)
  assert.equal(flashEnvelope(1, 0.05), 1)
  assert.ok(Math.abs(flashEnvelope(2, 0.22) - 0.8) < 1e-6)
  assert.equal(flashEnvelope(3, 0.5), 0.85)
})

test('multi-stroke storms are reproducible across frame rates, pauses and seeks', () => {
  const storm = new Lightning()
  const times = [4, 23.08, 24, 24.6, 26, 26.6, 30, 80, 350]
  const samples = times.map((time) => storm.sample(time))
  assert.equal(samples[0], 0)
  for (const index of [1, 3, 5]) assert.ok(samples[index] > 0.25)
  for (const index of [2, 4, 6]) assert.equal(samples[index], 0)
  assert.deepEqual(
    times.map((time) => storm.sample(time)),
    samples,
  )
  const other = new Lightning()
  for (const [i, time] of times.entries()) {
    assert.equal(new Lightning().sample(time), samples[i])
    for (let t = times[i - 1] ?? 0; t < time; t += 1 / 30) other.sample(t)
    assert.equal(other.sample(time), samples[i])
    assert.equal(other.sample(time), samples[i])
    assert.ok(other.x >= 0.1 && other.x <= 0.9 && other.y >= 0.5 && other.y <= 0.95)
  }
})
