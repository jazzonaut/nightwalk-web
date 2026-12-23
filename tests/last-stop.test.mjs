// Last Stop must be repeatable after streaming, with a working seat and an unobstructed shop.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3, Line3 } from 'three'
import { Game } from '../src/core/game.ts'
import { actions } from '../src/core/actions.ts'
import { lastStop, lastStopIn, van } from '../src/core/last-stop.ts'
import { shopPower } from '../src/core/shop-hours.ts'
import { cityLife, worldgen } from '../src/core/config.ts'
import { footways } from '../src/core/foot-traffic-graph.ts'
import { sleepingCat } from '../src/render/models/sleeping-cat.ts'
import { lastStopModel, stools } from '../src/render/models/last-stop.ts'

test('Last Stop survives streaming and only dresses its original parcel', () => {
  const g = new Game(0)
  const site = lastStop(g.world)
  assert.ok(site)
  const cell = g.world.cells.get(worldgen.last_stop.chunk.join(','))
  assert.equal(lastStopIn({ ...cell, blocks: [] }), undefined)
  const point = site.origin.clone().add(new Vector3(van.x, 1, van.z))
  assert.ok(g.world.contacts(cell).some((c) => c.box.containsPoint(point)))
  const twoAM = (26 - cityLife.start_hour) / cityLife.night_hours
  assert.ok(shopPower(site.closure, twoAM) < 0.1)
  g.world.update(new Vector3(1500, 2, 0))
  assert.equal(lastStop(g.world), undefined)
  g.world.update(site.origin)
  assert.deepEqual(lastStop(g.world), site)
  g.street.traffic.stream(site.origin)
  for (const tenant of ['records', 'ramen'])
    assert.ok(
      g.street.traffic.foot.entrances.some(
        (stop) =>
          stop.door?.tenant === tenant &&
          Math.hypot(stop.door.x - site.origin.x, stop.door.z - site.origin.z) < 4,
      ),
    )
})

test('passing walkers clear all three stools without losing the ramen door', () => {
  const g = new Game(0)
  const { origin } = lastStop(g.world)
  const traffic = g.street.traffic
  traffic.stream(origin)
  const { points } = footways(origin, 30, traffic.obstacles, [], g.world)
  const segment = new Line3(),
    nearest = new Vector3()
  for (const stool of stools) {
    const centre = origin.clone().add(new Vector3(stool.x, 0, stool.z))
    let distance = Infinity
    for (const p of points.values()) {
      segment.start.set(p.x, centre.y, p.z)
      for (const { to } of p.edges) {
        segment.end.set(to.x, centre.y, to.z)
        segment.closestPointToPoint(centre, true, nearest)
        distance = Math.min(distance, centre.distanceTo(nearest))
      }
    }
    // The seats have a 25 cm radius. Leave a further 25 cm for the walker.
    assert.ok(distance > 0.5 && distance < 1, String(distance))
  }
})

test('the north end of the shelter bench supports sit and stand on foot', () => {
  const g = new Game(0)
  const { shelter } = lastStop(g.world)
  g.position.copy(shelter)
  g.position.x -= 0.72
  g.ground = true
  g.key(actions.rest)
  assert.ok(g.resting)
  assert.equal(g.yaw, Math.PI / 2)
  g.key(actions.rest)
  assert.equal(g.resting, undefined)
  g.position.x -= 3
  assert.equal(g.seat, undefined)
})

test('the corner uses one finite merged mesh with room for its animated parts', () => {
  const mesh = lastStopModel()
  mesh.computeBoundingSphere()
  assert.ok(Number.isFinite(mesh.boundingSphere.radius))
  assert.equal(mesh.attributes.joint.count, mesh.attributes.position.count)
  mesh.dispose()
})

test('the tabby rests on the pavement and has complete UVs inside its coat atlas', () => {
  const mesh = sleepingCat()
  const { position, normal, uv, color } = mesh.attributes
  assert.ok(mesh.index)
  for (const attr of [normal, color, uv]) {
    assert.equal(attr.count, position.count)
    assert.ok(attr.array.every(Number.isFinite))
  }
  assert.ok(uv.array.every((v) => v >= 0 && v <= 1))
  mesh.computeBoundingBox()
  const { min, max } = mesh.boundingBox
  assert.ok(min.y >= 0 && min.y < 0.005)
  assert.ok(max.y < van.height && max.z < van.width / 2)
  mesh.dispose()
})
