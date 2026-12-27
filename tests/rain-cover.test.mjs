// Verify sub-metre roof edges, rebuilds and independence from the automatic clock.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { RainCover, RoofSet } from '../src/render/rain-cover.ts'
import { weatherAt } from '../src/render/weather.ts'
import { weatherModes } from '../src/core/weather-mode.ts'
import { actions } from '../src/core/actions.ts'
import { Game } from '../src/core/game.ts'
import { Rain } from '../src/render/rain.ts'

test('narrow adjacent awnings keep their exact footprint across negative tiles and rebuilds', () => {
  const roofs = new RoofSet(),
    cover = new RainCover()
  const eye = new Vector3(-3.12, 2, -6.2)
  roofs.add(-3, -6, 0.25, 3, 14)
  roofs.add(-3, -6, 0.1, 1, 16)
  cover.update(eye, [roofs])
  assert.ok(cover.covered(eye, 11))
  assert.ok(!cover.covered(eye, 13))
  eye.x = -3
  assert.ok(cover.covered(eye, 13))
  assert.ok(!cover.covered(eye, 14))
  eye.x = -3.13
  assert.ok(!cover.covered(eye, 11))
  eye.x = -2.9
  cover.update(eye, [roofs])
  assert.ok(cover.covered(eye, 11))
  roofs.reset()
  cover.update(eye, [roofs])
  assert.ok(!cover.covered(eye, 11))
})

test('weather cycle returns to Auto without changing game time or overriding the saved look', () => {
  const game = new Game(0)
  const rain = new Rain()
  rain.setIntensity(0)
  const t = game.time
  for (const mode of [...weatherModes.slice(1), 'Auto']) {
    game.key(actions.weather)
    assert.equal(game.weatherMode, mode)
    assert.equal(game.time, t)
    const weather = weatherAt(0, 0, 0, mode)
    if (mode === 'Auto') assert.deepEqual(weather, weatherAt(0, 0, 0))
    else {
      assert.deepEqual(weather, weatherAt(100, 300, -40, mode))
      assert.equal(weather.lightning > 0, mode === 'Storm')
      assert.equal(weather.rain > 0, mode === 'Storm' || mode === 'Rain')
    }
    rain.selectWeather(mode === 'Storm' || mode === 'Rain')
    assert.equal(rain.geometry.instanceCount > 0, mode === 'Storm' || mode === 'Rain')
  }
})
