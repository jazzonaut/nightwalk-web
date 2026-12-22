// End-to-end footbridge regression and vehicle sweeps on seeded upper streets.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Box3, Triangle, Vector3 } from 'three'
import { courtShell } from '../src/render/models/sky-courts.ts'
import { Game } from '../src/core/game.ts'
import { roadTraffic, worldgen } from '../src/core/config.ts'
import { courtsNear, courtKit, validateCourts } from '../src/core/sky-courts.ts'
import { MotorTraffic } from '../src/core/motor.ts'
import { Motor } from '../src/core/motor-vehicle.ts'
import { sample } from '../src/core/express-traffic.ts'
import { World } from '../src/core/world.ts'
import { waysNear, wayHeight } from '../src/core/skyway-network.ts'
import { motorwayCell, motorwayHeight } from '../src/core/motorways.ts'
import { axis, frontage, verge, wayKit } from '../src/core/skyway.ts'

test('both market bridge approaches at The Underpass are open', () => {
  const c = courtsNear(640, 80, 2)[0]
  assert.equal(c.name, 'The Underpass')
  for (const sign of [-1, 1]) {
    const g = new Game(0)
    g.position.set(c.x - courtKit.walk, c.market, c.z)
    g.ground = true
    g.world.update(g.position)
    g.yaw = sign > 0 ? Math.PI : 0
    g.keys.add('KeyW')
    for (let i = 0; i < 60 * 20 && sign * (g.position.z - c.z) < c.reach; i++) {
      g.tick(1 / 60)
      assert.ok(g.ground)
      assert.equal(g.position.y, c.market)
    }
    assert.ok(sign * (g.position.z - c.z) >= c.reach, g.position.toArray().join(','))
  }
})
test('the rendered arch clears the market path right through each portal', () => {
  const triangle = new Triangle()
  for (const [x, z] of [
    [0, 80],
    [640, 80],
    [960, 400],
  ]) {
    const c = courtsNear(x, z, 2)[0]
    const mesh = courtShell(c)
    const corridor = new Box3().setFromCenterAndSize(
      new Vector3(-courtKit.walk, c.market + 1.23, 0),
      new Vector3(2, 2.24, 2 * c.reach),
    )
    const pos = mesh.attributes.position
    const indices = mesh.index.array
    for (let i = 0; i < indices.length; i += 3) {
      triangle.a.fromBufferAttribute(pos, indices[i])
      triangle.b.fromBufferAttribute(pos, indices[i + 1])
      triangle.c.fromBufferAttribute(pos, indices[i + 2])
      if (corridor.intersectsTriangle(triangle))
        assert.fail(JSON.stringify({ name: c.name, triangle }))
    }
    mesh.dispose()
  }
})

test('speed and spacing keep the upper street timetable finite', () => {
  for (const patch of [
    { turn_speed_mps: 0 },
    { traffic_speed_mps: Infinity },
    { traffic_spacing_m: 0 },
    { traffic_spacing_m: NaN },
  ])
    assert.throws(() => validateCourts({ ...worldgen.sky_courts, ...patch }), RangeError)
})
test('distant neighbourhoods have varied streets and repeat after cache eviction', () => {
  const sample = (sign) =>
    courtsNear(sign * 32000, -sign * 45000, 1500).map(({ x, z, name, way }) => ({
      x,
      z,
      name,
      way,
    }))
  const first = sample(1)
  for (const sites of [first, sample(-1)]) {
    assert.equal(new Set(sites.map((c) => c.name)).size, 3)
    assert.equal(new Set(sites.map((c) => c.way.profile)).size, 4)
    assert.equal(new Set(sites.map((c) => c.way.lobes)).size, 3)
  }
  courtsNear(0, 0, 3200)
  assert.deepEqual(sample(1), first)
})

const length =
  Math.max(roadTraffic.fleet.taxi[0], roadTraffic.fleet.coupe[0], roadTraffic.fleet.van[0]) / 2
const width =
  Math.max(roadTraffic.fleet.taxi[1], roadTraffic.fleet.coupe[1], roadTraffic.fleet.van[1]) / 2
// Project both oriented vehicle footprints onto each vehicle's two axes.
function separated(a, b) {
  const dx = b.x - a.x,
    dz = b.z - a.z
  const sin = Math.abs(Math.sin(a.yaw - b.yaw)),
    cos = Math.abs(Math.cos(a.yaw - b.yaw))
  for (const p of [a, b]) {
    const s = Math.sin(p.yaw),
      c = Math.cos(p.yaw)
    if (
      Math.abs(dx * s + dz * c) > length * (1 + cos) + width * sin ||
      Math.abs(dx * c - dz * s) > width * (1 + cos) + length * sin
    )
      return true
  }
  return false
}

test('the directed grid meets at signed seams, clears motorway decks and follows the facade', () => {
  const ways = waysNear(0, 0, 1750)
  const starts = new Map()
  for (const b of ways) for (const e of b.edges) starts.set(e.from, e.points[0].p)
  for (const b of ways)
    for (const e of b.edges) {
      const end = e.points.at(-1).p
      if (e.kind !== 'exit' && Math.max(Math.abs(end.x), Math.abs(end.z)) < 1700) {
        assert.ok(starts.get(e.to)?.distanceTo(end) < 0.001, e.to)
      }
      if (e.street) continue
      for (const { p } of e.points) {
        assert.ok(Math.abs(wayHeight(p.x, p.z, p.y + 0.1) - p.y) < 0.01, p.toArray().join(','))
        if (b.court) {
          const x = p.x - b.x,
            z = p.z - b.court.z,
            w = b.court.way
          if (Math.abs(z) < w.gap)
            assert.ok(Math.abs(x - axis(w, z)) + width < verge(w, z) - wayKit.lip)
          if (Math.abs(z) < w.extent) assert.ok(x + width < frontage(w, z) - wayKit.walk)
        }
      }
    }
  for (const b of ways)
    for (const strip of b.strips)
      for (const p of strip.points) {
        const size = worldgen.chunks.size
        const lower = motorwayHeight(
          motorwayCell(Math.floor(p.x / size), Math.floor(p.z / size)),
          p.x,
          p.z,
          p.y + 5.25,
        )
        assert.ok(lower < p.y - 5, p.toArray().join(','))
      }
})
test('signal phases and merge priority keep live vehicles separated', () => {
  const t = new MotorTraffic(),
    eye = new Vector3(610, 49, 320)
  let crossings = 0
  for (let step = 0; step < 2400; step++) {
    t.tick(1 / 30, eye)
    if (step % 4) continue
    const cars = t.express.cars.filter((v) => v.journey.edge.sky)
    for (let i = 0; i < cars.length; i++) {
      const a = cars[i]
      if (a.journey.edge.sky.crossing) crossings++
      if (Math.hypot(a.p.x - eye.x, a.p.z - eye.z) > 220) continue
      for (let j = 0; j < i; j++) {
        const b = cars[j]
        if (a.p.distanceToSquared(b.p) > 36 || Math.abs(a.p.y - b.p.y) > 3) continue
        if (!separated({ x: a.p.x, z: a.p.z, yaw: a.yaw }, { x: b.p.x, z: b.p.z, yaw: b.yaw })) {
          assert.fail('Vehicle overlap at ' + a.p.toArray() + ' and ' + b.p.toArray())
        }
      }
    }
  }
  assert.ok(crossings > 0)
})
test('free driving follows the elevated avenue ramps with solid barriers and no guided handoff', () => {
  const t = new MotorTraffic()
  const world = new World()
  for (const kind of ['entry', 'exit']) {
    const edge = waysNear(480, 320, 2)
      .flatMap((b) => b.edges)
      .find((e) => e.kind === kind)
    const car = new Motor(987, 'coupe', edge.street, edge.streetS, t.network)
    car.p.copy(edge.points[0].p)
    car.yaw = kind === 'exit' ? -Math.PI / 2 : Math.PI / 2
    car.speed = 7
    t.takeWheel(car)
    // Steer using normal driver inputs, without snapping the car to the route.
    let index = 0
    const points = edge.points
    for (let i = 0; i < 60 * 100 && index < points.length - 1; i++) {
      world.update(car.p)
      while (
        index + 1 < points.length &&
        points[index + 1].p.distanceToSquared(car.p) < points[index].p.distanceToSquared(car.p)
      )
        index++
      const target = sample(edge, points[index].s + 6, 0)
      const angle = Math.atan2(target.x - car.p.x, target.z - car.p.z) - car.yaw
      const turn = Math.atan2(Math.sin(angle), Math.cos(angle))
      const keys = new Set()
      if (car.speed < 7) keys.add('KeyW')
      if (Math.abs(turn) > 0.04) keys.add(turn > 0 ? 'KeyA' : 'KeyD')
      car.free.advance(car, keys, t, world, 1 / 60)
      assert.ok(car.speed > 6, kind + ' blocked at ' + car.p.toArray())
    }
    assert.equal(index, points.length - 1)
    assert.ok(Math.abs(car.p.y - points[index].p.y) < 0.1)
    assert.ok(car.free.ready && !car.journey && car.damage === 0)
  }
})

test('board a moving upper car, take the wheel and rejoin the elevated lane', () => {
  const g = new Game(1)
  g.position.set(0, 49, 80)
  g.tick(1 / 60)
  const t = g.street.traffic
  const car = t.express.cars.find(
    (c) => c.journey?.edge.sky && Math.abs(c.p.x) < 5 && c.p.z > 50 && c.p.z < 110 && c.speed > 0,
  )
  assert.ok(car)
  g.position.copy(car.p).setY(car.roof)
  g.pitch = -Math.PI / 2
  g.key('KeyF')
  assert.equal(g.street.seat?.car, car)
  g.key('KeyG')
  assert.ok(car.free && !car.journey)
  assert.ok(t.cars.includes(car) && !t.express.cars.includes(car))
  for (let i = 0; i < 64; i++) g.tick(1 / 60)
  assert.ok(car.p.y > 40)
  g.key('KeyG')
  assert.ok(!car.free && car.journey?.edge.sky)
  assert.ok(!t.cars.includes(car) && t.express.cars.includes(car))
  g.keys.add('ShiftLeft')
  g.key('KeyG')
  g.keys.clear()
  g.key('KeyA')
  assert.equal(car.journey.turn, -1)
  g.key('KeyD')
  assert.equal(car.journey.turn, 1)
  g.key('KeyM')
  assert.equal(car.motorwayRequested, true)
  g.key('KeyF')
  assert.ok(!g.street.seat)
})
