// Exercise generated tunnel clearances, pedestrian openings and streamed contacts.
import test from 'node:test'
import assert from 'node:assert/strict'
import { BoxGeometry, Scene, Vector3 } from 'three'
import { worldgen } from '../src/core/config.ts'
import { move } from '../src/core/movement.ts'
import { actions } from '../src/core/actions.ts'
import { Motor } from '../src/core/motor-vehicle.ts'
import { FreeDrive } from '../src/core/driving.ts'
import { Game } from '../src/core/game.ts'
import { pierAxis, upland } from '../src/core/uplands.ts'
import { tunnelBays, tunnelContacts, bore } from '../src/core/underpasses.ts'
import { incline, cabinDeck } from '../src/core/incline.ts'
import { streetElevation } from '../src/core/street-elevation.ts'
import { sidewalkTop } from '../src/core/crosswalks.ts'
import { Batch } from '../src/render/batch.ts'
import { cabin } from '../src/render/models/ridge-lift.ts'
import { nearestRoad } from '../src/core/roads.ts'

test('road liners protect both footways and shopping arcades keep their sides open', () => {
  let enclosed = 0,
    open = 0
  const point = new Vector3()
  for (let i = -5; i <= 5; i++)
    for (let j = -5; j <= 5; j++) {
      const ridge = upland(i, j)
      if (!ridge) continue
      const contacts = tunnelContacts(ridge)
      const solid = (x, y, d) =>
        contacts.some(({ box }) => box.containsPoint(point.set(x, y, ridge.pathZ + d)))
      for (const { left, right, entry, exit, road } of tunnelBays(ridge)) {
        if (road) enclosed++
        else open++
        const x = (left + right) / 2
        for (const end of [left, right]) {
          const crossing = nearestRoad(end)
          assert.ok(
            Math.abs(end - crossing.position) >= crossing.half + worldgen.roads.sidewalk_width,
          )
        }
        for (const side of [-1, 1]) {
          assert.equal(solid(x, 1, side * pierAxis), road)
          assert.ok(!solid(x, 1, side * (pierAxis + 1.6)))
          assert.ok(!solid(x, 4, (side * worldgen.roads.minor_width) / 2))
        }
        assert.ok(solid(x, bore.crown + 0.05, 0))
        if (entry) assert.ok(solid(left - bore.signOffset, bore.signY, 0))
        if (exit) assert.ok(solid(right + bore.signOffset, bore.signY, 0))
      }
    }
  assert.ok(enclosed > 0 && open > 0)
})

test('cross Lantern tunnel on both sidewalks and the carriageway, and walk through Northlight arcade', () => {
  const g = new Game(0)
  for (const [x, z] of [
    [104, -720],
    [104, -712.5],
    [104, -727.5],
    [-136, -720],
    [344, 384],
  ]) {
    g.position.set(x, 0.31, z)
    g.velocity.setScalar(0)
    g.world.update(g.position)
    g.flight = false
    g.ground = true
    g.yaw = -Math.PI / 2
    g.keys.add(actions.forward)
    for (let i = 0; i < 320; i++) move(g, 1 / 60)
    assert.ok(g.position.x > x + 32)
    assert.ok(Math.abs(g.position.z - z) < 0.1)
    assert.ok(g.ground)
  }
})

test('a tunnel wall blocks walking into the road after streaming out and back', () => {
  const game = new Game(0)
  for (let i = 0; i < 2; i++) {
    game.position.set(112, 0.31, -712.5)
    game.velocity.setScalar(0)
    game.world.update(game.position)
    game.flight = false
    game.ground = true
    game.yaw = 0
    game.keys.add(actions.forward)
    for (let k = 0; k < 60; k++) move(game, 1 / 60)
    assert.ok(game.position.z > -720 + pierAxis && game.position.z < -712.8)
    game.world.update(new Vector3(900, 2, 900))
  }
})

test('drive a coupe through both lanes of Lantern Tunnel under suspension', () => {
  const g = new Game(0)
  g.position.set(112, 0, -720)
  g.world.update(g.position)
  const t = g.street.traffic
  t.stream(g.position)
  for (const direction of [1, -1]) {
    const lane = [...t.network.lanes.values()].find(
      (l) => l.a.z === -720 && l.X === direction && Math.min(l.a.x, l.b.x) === 96,
    )
    const car = new Motor(901, 'coupe', lane, 0, t.network)
    t.cars = [car]
    car.speed = 7
    const drive = new FreeDrive(car)
    const start = car.p.clone(),
      keys = new Set([actions.forward])
    for (let i = 0; i < 180; i++) drive.advance(car, keys, t, g.world, 1 / 60)
    assert.ok(direction * (car.p.x - start.x) > 40)
    assert.ok(Math.abs(car.p.z - start.z) < 0.1)
    assert.ok(Math.abs(car.p.y - start.y) < 0.05)
  }
})

test('lift treads meet the high edge and the carriage stays rigid on a sloping approach', () => {
  const batch = new Batch(new Scene(), new BoxGeometry(), 1, 64)
  let steep = false
  for (let i = -5; i <= 5; i++)
    for (let j = -5; j <= 5; j++) {
      const land = upland(i, j)
      if (!land) continue
      const line = incline(land)
      const origin = line.points[0]
      const base = streetElevation(origin.x, origin.z)
      const underside = base + origin.y - cabinDeck.thickness
      let clearance = Infinity
      for (const sign of [-0.5, 0.5])
        for (const side of [-0.5, 0.5]) {
          const grade = streetElevation(
            origin.x + side * cabinDeck.width,
            origin.z + sign * cabinDeck.depth,
          )
          if (Math.abs(base - grade) > 0.1) steep = true
          clearance = Math.min(clearance, underside - grade - sidewalkTop)
        }
      assert.ok(Math.abs(clearance) < 1e-5)
      batch.count = 0
      cabin(batch, line, 0)
      const data = batch.instanceMatrix.array
      // All four corner uprights stand at the same physical height.
      const posts = []
      for (let k = 0; k < batch.count; k++) {
        const offset = 16 * k
        if (data[offset + 5] > 2) {
          posts.push(data[offset + 13] + streetElevation(data[offset + 12], data[offset + 14]))
        }
      }
      assert.equal(posts.length, 4)
      assert.ok(Math.max(...posts) - Math.min(...posts) < 0.0001)
    }
  assert.ok(steep)
})
