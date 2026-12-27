// Streamed weather masks, signed coordinates and shader settings.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { core, validateVisualSettings } from '../src/core/config.ts'
import { World } from '../src/core/world.ts'
import { WeatherField } from '../src/render/weather-field.ts'

test('weather integration rejects unbounded loops and invalid optical settings', () => {
  for (const patch of [
    { downsample: 0 },
    { downsample: 2.5 },
    { cloud_steps: Infinity },
    { fog_steps: 0 },
    { fog_steps: 49 },
    { cloud_extinction_per_m: -1 },
    { fog_gain: NaN },
  ]) {
    assert.throws(
      () => validateVisualSettings(...Array(7), { ...core.graphics.weather_volume, ...patch }),
      /weather volume/,
    )
  }
})

test('rain shelter follows an underhill gallery and retains heights across a chunk boundary', () => {
  const world = new World()
  const field = new WeatherField()
  function at(x, z) {
    const { grid, width, pixels } = field
    const offset =
      4 *
      (Math.floor((x - grid.x) * grid.z * width) +
        width * Math.floor((z - grid.y) * grid.z * width))
    return [...pixels.slice(offset, offset + 4)]
  }
  world.update(new Vector3(112, 2, -720))
  assert.ok(field.update(world, 0))
  const site = at(112, -720)
  assert.ok(site[2] > site[0] + 2)
  assert.equal(field.update(world, 3), false)
  assert.equal(field.grid.w, 3)
  world.update(new Vector3(134, 2, -720))
  assert.ok(field.update(world, 5))
  assert.deepEqual(at(112, -720), site)
  assert.ok(field.pixels.some((v, i) => i % 4 === 1 && v > 0))
  assert.ok(field.pixels.some((v, i) => i % 4 === 3 && v > 0))
})
