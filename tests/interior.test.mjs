import test from 'node:test'
import assert from 'node:assert/strict'
import { Game } from '../src/core/game.ts'
import {
  maxFittings,
  Room,
  validateInterior,
  jamb,
  taskPose,
  windowRoom,
} from '../src/core/interior.ts'
import { physics, worldgen, scenery } from '../src/core/config.ts'
import { sidewalkTop } from '../src/core/crosswalks.ts'
import { refuges, booth } from '../src/core/refuges.ts'
import { shopPower } from '../src/core/shop-hours.ts'

const dt = 1 / 60
function tick(g, n) {
  for (let i = 0; i < n; i++) g.tick(dt)
}
function start() {
  const g = new Game(1)
  tick(g, 1)
  return g
}
function approach(g, p) {
  const X = Math.round(Math.sin(p.face)),
    Z = Math.round(Math.cos(p.face))
  g.position.set(p.door.x - 2 * X, 0, p.door.z - 2 * Z)
  g.yaw = p.face + Math.PI
  g.velocity.setScalar(0)
  g.ground = true
  g.keys.clear()
}

test('walk in and back out on every orientation without changing the tower or roof', () => {
  const g = start()
  const doors = g.street.traffic.foot.entrances
  for (const face of [0, Math.PI, -Math.PI / 2, Math.PI / 2]) {
    const door = doors.find((p) => p.face === face && Math.hypot(p.x, p.z) < 33)
    approach(g, door)
    tick(g, 1)
    const r = g.room
    assert.ok(r && r.matches(door.door))
    const original = r.block.box.clone()
    assert.ok(!r.passable)
    g.keys.add('KeyW')
    tick(g, 70)
    assert.ok(r.passable && r.inside && r.inward(g.position) > 2)
    assert.equal(g.position.y, sidewalkTop)
    assert.ok(r.fittings.length)
    g.keys.clear()
    g.keys.add('KeyS')
    tick(g, 100)
    assert.ok(r.inward(g.position) < -2)
    assert.ok(original.equals(r.block.box))
    assert.equal(r.contacts[0].id, r.block.id)
    assert.equal(r.contacts[0].box.max.y, original.max.y)
    assert.ok(!g.room?.inside)
  }
})
test('door frame, furnishing, ceiling and rear wall block the player', () => {
  const g = start()
  approach(
    g,
    g.street.traffic.foot.entrances.find((p) => p.venue === 'shop' && Math.hypot(p.x, p.z) < 28),
  )
  tick(g, 40)
  const r = g.room
  const walk = (x, z, n) => {
    g.position.copy(r.world(x, 0, z))
    g.velocity.setScalar(0)
    g.keys.add('KeyW')
    tick(g, n)
    g.keys.clear()
  }
  walk(jamb + 0.2, -1, 30)
  assert.ok(r.inward(g.position) < 0)
  const counter = r.fittings.find((f) => f.kind === 'counter')
  walk(counter.x, counter.z - 1.65, 40)
  assert.ok(r.inward(g.position) <= counter.z - counter.d / 2 - physics.body.radius + 0.001)
  walk(0, 1, 150)
  assert.ok(r.inward(g.position) <= r.depth - physics.body.radius + 0.001)
  g.keys.add('Space')
  for (let i = 0; i < 90; i++) {
    tick(g, 1)
    assert.ok(g.position.y + physics.body.height <= sidewalkTop + r.height + 0.001)
  }
})
test('a closed shop refuses entry and closing time never locks a visitor inside', () => {
  const g = start(),
    traffic = g.street.traffic
  const p = traffic.foot.entrances.find(
    (p) => p.venue === 'shop' && p.closure >= 0 && Math.hypot(p.x, p.z) < 50,
  )
  approach(g, p)
  const late = 0.7 * scenery.blocks.night_cycle_seconds
  assert.ok(shopPower(p.closure, 0.7) < 0.1)
  traffic.cityOffset = late
  tick(g, 45)
  assert.ok(!g.room?.matches(p.door))
  traffic.cityOffset = 0
  g.keys.add('KeyW')
  tick(g, 65)
  assert.ok(g.room?.inside)
  traffic.cityOffset = late
  g.keys.clear()
  g.keys.add('KeyS')
  tick(g, 110)
  assert.ok(!g.room?.inside)
})
test('doors behind street cafés open onto the aisle between tables', () => {
  const g = start()
  let checked = 0
  for (const cell of g.world.cells.values()) {
    for (const { roof, center } of refuges(cell)) {
      if (roof) continue
      for (const p of g.street.traffic.foot.entrances) {
        if (
          p.face !== Math.PI ||
          Math.abs(p.door.x - center.x) > booth.halfWidth ||
          Math.abs(p.z - center.z) > booth.halfDepth
        )
          continue
        assert.equal(p.x, center.x)
        assert.equal(p.door.x, center.x)
        checked++
      }
    }
  }
  assert.ok(checked > 0)
})

test('ground-floor shops take precedence over apartments and match their display bays', () => {
  const g = start()
  const doors = g.street.traffic.foot.entrances
  // Fixed examples from the default seed, including the clinic below apartments.
  for (const [x, z, tenant] of [
    [-14.5, 16.328, 'pharmacy'],
    [14.5, 17.593, 'records'],
    [39, 16.665, 'ramen'],
    [-16.09, 39, 'repair'],
    [27.95, 14.5, 'hotel'],
  ]) {
    const entry = doors.find((p) => Math.hypot(p.door.x - x, p.door.z - z) < 0.001)
    assert.equal(entry?.door.tenant, tenant)
    assert.equal(entry.venue, 'shop')
    assert.equal(entry.closure === -1, tenant === 'repair' || tenant === 'hotel')
  }
  const pharmacy = doors.find((p) => p.door.x === -14.5 && p.door.tenant === 'pharmacy')
  approach(g, pharmacy)
  tick(g, 40)
  assert.equal(g.room.door.tenant, 'pharmacy')
  assert.ok(g.room.fittings.some((f) => f.kind === 'counter'))
  assert.ok(!g.room.fittings.some((f) => f.kind === 'sofa'))
})

test('window previews reuse the same layout without opening a door or exposing a closed shop', () => {
  const g = start()
  const traffic = g.street.traffic
  const p = traffic.foot.entrances.find(
    (p) => p.door.tenant === 'pharmacy' && Math.hypot(p.x, p.z) < 32,
  )
  approach(g, p)
  const direction = g.position.clone().set(Math.sin(p.face), 0, Math.cos(p.face))
  g.position.addScaledVector(direction, -4)
  const room = windowRoom(g, g.position, direction)
  assert.ok(room.matches(p.door) && room.glass)
  assert.equal(room.passable, false)
  assert.equal(g.room, undefined)
  assert.equal(windowRoom(g, g.position, direction, room), room)
  assert.equal(windowRoom(g, g.position.clone().setY(50), direction), undefined)
  approach(g, p)
  tick(g, 1)
  assert.deepEqual(g.room.fittings, room.fittings)
  assert.deepEqual(g.room.tasks, room.tasks)
  traffic.cityOffset = 0.7 * scenery.blocks.night_cycle_seconds
  assert.ok(shopPower(p.closure, 0.7) < 0.1)
  assert.ok(!windowRoom(g, g.position, direction, room)?.matches(p.door))
})

test('furnished rooms fit their parcels and leave a direct aisle for visitors', () => {
  const g = start()
  const venues = new Set()
  let count = 0
  for (const entry of g.street.traffic.foot.entrances) {
    const { door, face, venue } = entry
    const block = g.world.near.find(
      ({ box: { min, max } }) =>
        min.y === 0 && door.x >= min.x && door.x <= max.x && door.z >= min.z && door.z <= max.z,
    )
    if (!block) continue
    const r = new Room(block, door, face, venue)
    venues.add(venue)
    if (door.tenant) {
      assert.ok(r.glass && r.glass.left >= door.bay.left && r.glass.right <= door.bay.right)
      assert.ok(r.tasks.length)
    }
    const pos = g.position.clone()
    for (const task of r.tasks) {
      for (let i = 0; i < 36; i++) {
        const pose = taskPose(task, i * 0.5, pos)
        assert.ok(Object.values(pose).every(Number.isFinite))
        assert.ok(pos.x > r.left && pos.x < r.right && pos.z > 0 && pos.z < r.depth)
        for (const f of r.fittings)
          assert.ok(
            Math.abs(pos.x - f.x) >= f.w / 2 + 0.33 || Math.abs(pos.z - f.z) >= f.d / 2 + 0.33,
          )
      }
    }
    count++
    // The room shader has one floor shadow slot per fitting.
    assert.ok(r.fittings.length <= maxFittings, venue + ' room with ' + r.fittings.length)
    assert.ok(
      r.fittings.some((f) => f.kind === { home: 'sofa', shop: 'counter', work: 'desk' }[venue]),
    )
    for (const [i, f] of r.fittings.entries()) {
      assert.ok(f.x - f.w / 2 >= r.left && f.x + f.w / 2 <= r.right)
      assert.ok(f.z - f.d / 2 > 0 && f.z + f.d / 2 <= r.depth)
      for (const q of r.fittings.slice(i + 1)) {
        assert.ok(Math.abs(q.x - f.x) >= (q.w + f.w) / 2 || Math.abs(q.z - f.z) >= (q.d + f.d) / 2)
      }
      if (f.z - f.d / 2 < r.depth - (venue === 'home' ? 4.25 : 3))
        assert.ok(Math.abs(f.x) - f.w / 2 > physics.body.radius)
    }
  }
  assert.ok(count > 0)
  assert.deepEqual(venues, new Set(['shop', 'work', 'home']))
})

test('interior settings reject impossible layouts', () => {
  for (const change of [
    { width_m: 0 },
    { depth_m: 2 },
    { height_m: 1 },
    { open_distance_m: Infinity },
    { window_distance_m: worldgen.buildings.interior.open_distance_m },
  ]) {
    assert.throws(() => validateInterior({ ...worldgen.buildings.interior, ...change }), RangeError)
  }
})
