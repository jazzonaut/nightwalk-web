// Check streetball, public seating and streamed pocket gardens without a GPU.
import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector3 } from 'three'
import { generate } from '../src/core/buildings.ts'
import { scenery, worldgen } from '../src/core/config.ts'
import { fixtures, pocketGardens } from '../src/core/viaduct.ts'
import { Practice, basket } from '../src/core/streetball.ts'
import { validateCrowd } from '../src/core/foot-traffic.ts'
import { PublicLife } from '../src/render/public-life.ts'

test('practice shots clear the central aisle, descend through the hoop and bounce on the paint', () => {
  const ball = new Practice()
  let last = { ...ball.sample(0) }
  for (let i = 1; i <= 600; i++) {
    ball.sample(i / 120)
    assert.ok(ball.y >= basket.surface + basket.radius - 1e-6 && ball.x > 2)
    assert.ok(Math.hypot(ball.x - last.x, ball.y - last.y) < 0.1)
    assert.ok(ball.jump >= 0 && Number.isFinite(ball.catch + ball.shoot))
    last = { ...ball }
  }
  assert.deepEqual(ball, new Practice().sample(0))
  assert.ok(ball.sample(3).y > basket.height)
  assert.ok(Math.abs(ball.sample(3.1).x - (basket.board - basket.rimInset)) < 1e-6)
  assert.ok(Math.abs(ball.y - basket.height) < 1e-6)
  assert.ok(ball.sample(3.2).y < basket.height)
  assert.ok(ball.sample(2.1).jump > 0)
  for (const t of [0.4, 1.2, 4.5])
    assert.ok(Math.abs(ball.sample(t).y - basket.radius - basket.surface) < 1e-6)
})

test('pocket gardens face into the long axis and leave the park site and surrounding pavements clear', () => {
  const orientations = new Set()
  let count = 0
  for (let i = -12; i <= 12; i++)
    for (let j = -12; j <= 12; j++) {
      const cell = generate(i, j, true)
      for (const { x, z, across } of pocketGardens(cell)) {
        count++
        orientations.add(across)
        const w = across ? 1.59 : 3.75,
          d = across ? 3.75 : 1.59
        const margin = worldgen.roads.sidewalk_width
        assert.ok(
          cell.empty.some((index) => {
            const [a, b, X, Z] = cell.plots[index]
            return (
              x - w >= a + margin &&
              x + w <= X - margin &&
              z - d >= b + margin &&
              z + d <= Z - margin
            )
          }),
        )
        const all = fixtures(cell)
        assert.ok(
          all.some(({ box }) =>
            box.containsPoint(new Vector3(x - (across ? 0.55 : 0), 1, z - (across ? 0 : 0.55))),
          ),
        )
        for (const site of cell.sites.filter((s) => s.id.endsWith('/park')))
          assert.ok(Math.abs(site.p.x - x) > w + 3 || Math.abs(site.p.z - z) > d + 3)
      }
    }
  assert.ok(count > 0 && orientations.size === 2)
})

test('quay occupants follow the bench slope and keep their seats as the clock advances', () => {
  const life = new PublicLife(),
    eye = new Vector3()
  const sites = { squares: [], gardens: [] }
  const bench = { x: 44, z: -68, side: 1, slope: -0.15, height: 0.515 }
  const chance = scenery.street.pedestrian_chance
  const actors = []
  const people = {
    resident(p, q, id, look, time, gesture, height) {
      actors.push({ x: p.x, z: p.z, id, look, height })
    },
  }
  try {
    scenery.street.pedestrian_chance = 1
    const frame = (t) => life.draw(people, null, null, sites, [bench], eye, 90, t)
    frame(0)
    frame(1)
    assert.equal(actors.length, 4)
    for (let i = 0; i < 2; i++) {
      const a = actors[i]
      assert.ok(Math.abs(a.z - bench.z - (a.x - bench.x) * bench.slope) < 1e-6)
      assert.equal(a.height, bench.height)
      assert.equal(a.id, actors[i + 2].id)
      assert.notEqual(a.look, actors[i + 2].look)
    }
    scenery.street.pedestrian_chance = 0
    frame(2)
    assert.equal(actors.length, 4)
  } finally {
    scenery.street.pedestrian_chance = chance
  }
  for (const browsing_seconds of [0, Infinity, NaN])
    assert.throws(() => validateCrowd({ ...scenery.street, browsing_seconds }), RangeError)
})
