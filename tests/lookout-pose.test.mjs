// Keep the physical eye level on an overlook and independent of the deck above it.
import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector3 } from 'three'
import { eyeHeight } from '../src/core/player-camera.ts'
import { ridgeLookout } from '../src/core/ridge-lookout.ts'
import { streetElevation } from '../src/core/street-elevation.ts'
import { upland } from '../src/core/uplands.ts'
import { lookoutRise } from '../src/render/models/ridge-lookout.ts'

test('the Cascade Garden deck and telescope share a floor even as the road drops away', () => {
  const deck = ridgeLookout(upland(-1, -5))
  const p = new Vector3(deck.x, deck.y + eyeHeight, deck.z)
  const base = streetElevation(p.x, p.z)
  let max = 0
  for (let i = 0; i <= 100; i++) {
    p.z = deck.z + ((deck.seat.z - deck.z) * i) / 100
    const grade = streetElevation(p.x, p.z)
    const correction = lookoutRise(deck, p, grade)
    max = Math.max(max, Math.abs(correction))
    assert.ok(Math.abs(grade + correction - base) < 1e-6)
  }
  assert.ok(max > 0.5)
  const grade = streetElevation(p.x, p.z)
  p.y += 1
  const partial = Math.abs(lookoutRise(deck, p, grade))
  assert.ok(partial > 0 && partial < max)
  p.y += 20
  assert.equal(Math.abs(lookoutRise(deck, p, grade)), 0)
})
