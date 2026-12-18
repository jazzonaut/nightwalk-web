import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 as V } from 'three'
import { worldgen, roadTraffic } from '../src/core/config.ts'
import { Motor, validateTraffic, MotorTraffic } from '../src/core/motor.ts'
import {
  networkNear,
  validateNetwork,
  motorwayCell,
  motorwayHeight,
  motorwayContacts,
} from '../src/core/motorways.ts'
import { laneHalf, laneWidth, passingCenter, outsideCenter } from '../src/core/street-plan.ts'
import { rejoin } from '../src/core/driving.ts'
import { sample } from '../src/core/express-traffic.ts'
import { generate, World } from '../src/core/world.ts'
import { clear, footways } from '../src/core/reservations.ts'
import { fixtures, pierBase, pierOffset, supports, portalFits } from '../src/core/viaduct.ts'
import { Game } from '../src/core/game.ts'
const cfg = worldgen.motorway.network
const junction = () => networkNear(1600, 0, 100)[0]
test('motorway layout rejects invalid regions, crossing heights and lane changes', () => {
  for (const patch of [
    { region_m: [0, 1280] },
    { region_m: [3200, 500] },
    { sweep_m: Infinity },
    { access_run_m: 0 },
    { level_gap_m: 5 },
    { loop_chance: -1 },
    { approach_m: 32 },
    { loop_radius_m: 0 },
    { surface_turn_m: 0 },
  ])
    assert.throws(() => validateNetwork({ ...cfg, ...patch }), RangeError)
  for (const patch of [
    { motorway_turn_chance: 1.1 },
    { motorway_lane_change_m: 0 },
    { motorway_ramp_mps: 42 },
  ])
    assert.throws(() => validateTraffic({ ...roadTraffic, ...patch }), RangeError)
})
test('every exit joins a directed lane at the same position after signed region eviction', () => {
  const initial = junction().edges
  for (let x = -12; x < 12; x++) networkNear(x * 3200, 1280, 100)
  const rebuilt = junction().edges
  assert.notEqual(initial[0], rebuilt[0])
  assert.deepEqual(
    initial.map((e) => e.points),
    rebuilt.map((e) => e.points),
  )
  for (const x of [-1600, 1600]) {
    const nearby = networkNear(x, 0, 1800).flatMap((r) => r.edges)
    for (const e of networkNear(x, 0, 100)[0].edges) {
      const end = sample(e, e.length, 0)
      if (e.kind === 'exit') {
        const lane = e.street
        assert.ok(end.distanceTo(lane.point(e.streetS)) < 0.1)
        continue
      }
      const choices = nearby.filter((b) => b.from === e.to)
      assert.ok(
        choices.some((b) => b.kind === 'main'),
        e.to,
      )
      for (const b of choices)
        assert.ok(end.distanceTo(sample(b, 0, 0)) < 0.01, e.to + ' ' + b.kind)
    }
  }
})
test('loop and directional ramps clear buildings, barriers, rail and columns at car height', () => {
  const cells = new Map()
  for (const e of junction().edges) {
    for (let s = 0; s < e.length; s += 2) {
      const p = sample(e, s, 0)
      const x = Math.floor(p.x / 64),
        z = Math.floor(p.z / 64),
        key = x + ',' + z
      if (!cells.has(key)) {
        const c = generate(x, z, true)
        cells.set(key, [...c.blocks, ...fixtures(c), ...motorwayContacts(motorwayCell(x, z))])
      }
      const hit = cells
        .get(key)
        .find(
          ({ box, grade }) =>
            !grade &&
            box.min.y < p.y + 3 &&
            box.max.y > p.y + 0.1 &&
            p.x > box.min.x - 1.15 &&
            p.x < box.max.x + 1.15 &&
            p.z > box.min.z - 1.15 &&
            p.z < box.max.z + 1.15,
        )
      assert.ok(!hit, e.kind + ' ' + p.toArray())
    }
  }
  const w = new World()
  for (const y of [49, 61]) {
    const top = () => w.hit(new V(1600, y + 4, 0), new V(0, -1, 0), 7).y
    assert.equal(top(), y)
    w.update(new V(-1900, 0, 960))
    assert.equal(top(), y)
  }
})
test('free driving follows the entrance and exit slopes with solid barriers and no guided handoff', () => {
  const t = new MotorTraffic()
  const world = new World()
  for (const kind of ['entry', 'exit']) {
    const edge = junction().edges.find((e) => e.kind === kind && e.street.X === 1)
    const car = new Motor(987, 'coupe', edge.street, edge.streetS, t.network)
    if (kind === 'exit') car.p.copy(edge.points[0].p)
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
      const turn = Math.atan2(target.x - car.p.x, target.z - car.p.z) - car.yaw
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
test('motorway support selects the reachable deck at stacked crossings and leaves the street clear', () => {
  const chords = motorwayCell(25, 0)
  assert.equal(motorwayHeight(chords, 1600, 0, 1), -Infinity)
  assert.equal(motorwayHeight(chords, 1600, 0, 50), 49)
  assert.equal(motorwayHeight(chords, 1600, 0, 62), 61)
  assert.equal(motorwayHeight([], 0, 0, 50), 49)
  assert.equal(motorwayHeight([], 0, 0, 1), -Infinity)
})
test('free driving stays on the correct level above and below the central viaduct', () => {
  const t = new MotorTraffic(),
    world = new World()
  const lane = t.network.lane(t.network.node(0, 0), 0)
  for (const elevated of [false, true]) {
    const car = new Motor(100, 'coupe', lane, 10, t.network)
    if (elevated) car.p.y = motorwayHeight([], car.p.x, car.p.z, Infinity)
    t.takeWheel(car)
    world.update(car.p)
    const keys = new Set(['KeyW'])
    for (let i = 0; i < 90; i++) car.free.advance(car, keys, t, world, 1 / 60)
    assert.ok(car.speed > 10 && car.free.ready)
    if (elevated) {
      assert.ok(car.p.y > 45)
      assert.ok(!rejoin(car, t))
    } else assert.ok(car.p.y < 0.1)
  }
})
test('drive from an avenue through two merges and leave on a different surface link', () => {
  const g = new Game(0),
    street = g.street,
    t = street.traffic
  g.position.set(820, 0, 0)
  t.stream(g.position)
  const lane = t.network.lane(t.network.node(800, 0), 0)
  const car = new Motor(
    987,
    'coupe',
    lane,
    t.express.entries.get(lane.key).streetS - 0.01,
    t.network,
  )
  car.speed = 10
  t.cars = [car]
  street.seat = { car, keys: g.keys, drive: true }
  g.keys.add('KeyW')
  street.key(g, 'KeyM')
  let passing = false,
    returned = false
  const visited = new Set()
  for (let i = 0; i < 60 * 160; i++) {
    const pos = car.p.clone()
    street.advance(g, 1 / 60)
    const e = car.journey?.edge
    assert.ok(car.p.distanceTo(pos) < 0.75)
    if (!e) break
    if (e.kind === 'main' && !passing) {
      street.key(g, 'KeyA')
      if (car.journey.offset === 1) passing = true
    } else if (passing && !returned) {
      street.key(g, 'KeyD')
      if (car.journey.offset === 0) returned = true
    }
    if (e.from === '1856/0/0' && !visited.has(e)) street.key(g, 'KeyM')
    visited.add(e)
  }
  assert.ok(passing && returned)
  assert.equal(car.journey, undefined)
  assert.equal(car.lane.key, '2496,0/0')
  assert.ok(t.cars.includes(car))
  assert.ok([...visited].some((e) => e.kind === 'exit'))
})
test('background traffic uses both types of connector and keeps moving at the stack', () => {
  const t = new MotorTraffic(),
    p = new V(1600, 0, 0),
    routed = new Set()
  for (let i = 0; i < 1800; i++) {
    t.tick(1 / 30, p)
    for (const v of t.express.cars) {
      const kind = v.journey.edge.kind
      if (v.distanceAlong < v.step + 1e-5) routed.add(kind)
      assert.ok(Number.isFinite(v.p.x + v.p.y + v.p.z + v.yaw + v.pitch))
    }
  }
  assert.ok(routed.has('loop') && routed.has('right'))
  assert.ok(t.express.cars.filter((v) => v.speed > 1).length > 10)
})
test('surface slips leave through lanes clear and keep shuttle stops off the ramp', () => {
  const traffic = new MotorTraffic()
  for (const e of junction().edges.filter((e) => e.street)) {
    const p = e.street.point(e.streetS)
    traffic.stream(p)
    assert.ok(!traffic.transit.pads.has(e.street.key))
    const points = e.kind === 'entry' ? e.points : [...e.points].reverse()
    assert.ok(points[0].p.distanceTo(p) < 0.06)
    assert.ok(Math.abs(points[1].p.y - points[0].p.y) < 0.06)
    for (const [i, { p }] of points.entries()) {
      if (i === 0) continue
      const previous = points[i - 1].p
      assert.ok(p.y >= previous.y - 1e-6)
      assert.ok((p.y - previous.y) / p.distanceTo(previous) < 0.21)
    }
  }
})
test('merge shields start where the ramp separates from the main deck', () => {
  const r = junction()
  const chords = new Set([...r.cells.values()].flat())
  for (const e of r.edges.filter((e) => e.street)) {
    const slope = e.kind === 'entry' ? -1 : 1
    const parts = [...chords].filter((q) => q.edge === e).sort((a, b) => slope * (a.k - b.k))
    const closed = parts.find((q) => !(q.open & 2))
    assert.ok(closed)
    const point = slope === 1 ? closed.a : closed.b
    const inner = point.p.clone().addScaledVector(point.normal, -point.half)
    assert.ok(Math.abs(Math.abs(inner.z) - worldgen.motorway.width_m[1] / 2) < 1)
    assert.ok(Math.abs(point.p.y - worldgen.motorway.height_m) < 0.05)
  }
})
test('the turn stays at grade until the entire ramp is beyond the avenue kerb', () => {
  const r = junction()
  for (const e of r.edges.filter((e) => e.street)) {
    const lane = e.street
    const parts = [...new Set([...r.cells.values()].flat())].filter((q) => q.edge === e)
    const byStreet = parts.filter(
      (q) => Math.min(q.a.p.y, q.b.p.y) < worldgen.motorway.network.mouth_rise_m,
    )
    assert.ok(byStreet.length > 0)
    for (const { a, b } of byStreet)
      for (const q of [a, b]) {
        assert.ok(Math.abs(q.p.z - lane.a.z) - Math.abs(q.normal.z) * q.half >= lane.width)
      }
    for (const q of e.points) {
      const d = e.kind === 'entry' ? q.s : e.length - q.s
      if (d < e.flatLength) assert.ok(Math.abs(q.p.y - worldgen.roads.road_height) < 1e-6)
    }
  }
})
test('surface traffic, motorway paths and lane dividers use the same lane width', () => {
  const net = new MotorTraffic().network
  assert.equal(2 * laneWidth, laneHalf)
  assert.equal(outsideCenter - passingCenter, laneWidth)
  assert.ok(laneWidth > Math.max(...Object.values(roadTraffic.fleet).map((size) => size[1])))
  const origin = net.node(0, 0)
  for (const d of [0, 1, 2, 3]) {
    const l = net.lane(origin, d)
    const p = l.point(l.length / 2)
    assert.equal(Math.abs(l.X ? p.z : p.x), l.X ? outsideCenter : passingCenter)
  }
  for (const e of junction().edges.filter((e) => e.kind === 'main')) {
    const a = sample(e, e.length / 2, 0),
      b = sample(e, e.length / 2, 1)
    assert.ok(Math.abs(a.distanceTo(b) - laneWidth) < 0.01)
  }
})

test('platforms, columns and the path behind them stay clear of street furniture', () => {
  const r = worldgen.roads
  const path = r.major_width / 2 + r.sidewalk_width - pierOffset - pierBase
  assert.ok(path >= 2)
  const area = footways(generate(0, 0, true))
  assert.ok(!clear(area, 26.75, 11.65, 0.6, 0.6))
  assert.ok(!portalFits(24))
  assert.ok(clear(area, 13.88, 22.095, 0.45, 0.73))
  assert.ok(!clear(area, 8.5, 26.75, 0.5, 0.5))
  for (let i = -12; i <= 12; i++)
    for (const x of supports(i)) {
      assert.ok(portalFits(x))
      const spaces = footways(generate(i, 0, true))
      assert.ok(!clear(spaces, x, pierOffset + 1.5, 0.5, 0.5))
    }
  const g = new Game(0)
  g.keys.add('KeyW')
  for (const side of [-1, 1]) {
    const x = supports(0)[0]
    g.position.set(x - 4, 0.5, side * (pierOffset + pierBase + path / 2))
    g.world.update(g.position)
    g.velocity.setScalar(0)
    g.yaw = -Math.PI / 2
    for (let i = 0; i < 120; i++) g.tick(1 / 60)
    assert.ok(g.position.x > x + 4)
  }
})
test('the exit yields to avenue traffic without spawning an upstream queue', () => {
  const traffic = new MotorTraffic(),
    eye = new V(2525, 0, 0)
  const returned = new Set()
  let peak = 0
  for (let i = 0; i < 5400; i++) {
    traffic.tick(1 / 30, eye)
    const waiting = traffic.express.cars.filter(
      (v) => v.journey.edge.kind === 'exit' && v.speed < 1,
    )
    peak = Math.max(peak, waiting.length)
    for (const v of traffic.cars) if (v.id < 0 && v.lane.key === '2496,0/0') returned.add(v.id)
  }
  assert.ok(returned.size > 3)
  assert.ok(peak < 10, 'peak stopped cars: ' + peak)
})
