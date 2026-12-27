// Terrain siting, walkable decks and telescope controls.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { Game } from '../src/core/game.ts'
import { actions } from '../src/core/actions.ts'
import { move } from '../src/core/movement.ts'
import { streetElevation } from '../src/core/street-elevation.ts'
import { ridgeLookout, scopeAt, magnification } from '../src/core/ridge-lookout.ts'
import { upland } from '../src/core/uplands.ts'

test('cross-street decks face downhill, avoid occupied frontages and drain in world space', () => {
  let count = 0,
    south = 0
  for (let i = -6; i <= 6; i++)
    for (let j = -6; j <= 6; j++) {
      const land = upland(i, j)
      const deck = land && ridgeLookout(land)
      if (!deck) continue
      count++
      if (deck.side > 0) south++
      assert.ok(deck.drop > 0)
      const pools = deck.parts.filter((q) => q.kind === 'pool')
      assert.equal(pools.length, 5)
      let last = -Infinity
      for (const { box } of pools) {
        const p = box.getCenter(new Vector3())
        const level = box.max.y + streetElevation(p.x, p.z)
        assert.ok(level > last)
        last = level
        assert.ok(box.min.y <= land.height(p.x, p.z))
      }
      for (const {
        box: { min, max },
      } of deck.parts)
        for (const c of land.cuts)
          assert.ok(max.x <= c.left || min.x >= c.right || max.z <= c.front || min.z >= c.back)
    }
  assert.ok(count > 4 && south > 0 && south < count)
})

test('walk both directions, use the scope from the deck and leave without moving the player', () => {
  const game = new Game(0)
  for (const [i, j] of [
    [-1, -5],
    [-4, 2],
    [2, 2],
    [-14, -3],
  ]) {
    const land = upland(i, j)
    const deck = ridgeLookout(land)
    const { x, z, side } = deck
    game.position.set(x, land.height(x, z), z)
    game.velocity.setScalar(0)
    game.ground = true
    game.flight = false
    game.yaw = side > 0 ? Math.PI : 0
    game.world.update(game.position)
    game.keys.add(actions.forward)
    for (let k = 0; k < 136; k++) move(game, 1 / 60)
    game.keys.clear()
    const at = game.position.clone()
    assert.ok(game.ground && scopeAt(at))
    assert.equal(scopeAt(at.clone().setY(0)), undefined)
    game.key(actions.rest)
    assert.equal(game.lookout, deck)
    assert.ok(game.dir.z * side > 0.9)
    const yaw = game.yaw
    game.look(0.3, 0.04)
    assert.ok(Math.abs(yaw - game.yaw - 0.3 / magnification) < 1e-6)
    game.tick(1 / 60)
    assert.equal(game.lookout, deck)
    game.key(actions.rest)
    assert.equal(game.lookout, undefined)
    assert.deepEqual(game.position, at)
    game.yaw = side < 0 ? Math.PI : 0
    game.keys.add(actions.forward)
    for (let k = 0; k < 84; k++) move(game, 1 / 60)
    game.keys.clear()
    assert.ok(game.ground && Math.abs(game.position.z - z) < 1)
  }
})
