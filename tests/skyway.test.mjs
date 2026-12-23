// End-to-end footbridge regression and vehicle sweeps on seeded upper streets.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Box3, Triangle, Vector3 } from 'three'
import { courtShell } from '../src/render/models/sky-courts.ts'
import { generate } from '../src/core/buildings.ts'
import { planBuildings } from '../src/core/building-plan.ts'
import { balconyReach } from '../src/core/massing.ts'
import { galleryReach } from '../src/core/skyway.ts'
import { Game } from '../src/core/game.ts'
import { roadTraffic, worldgen } from '../src/core/config.ts'
import { fanElevation } from '../src/render/models/fan-vault.ts'
import {
  courtsNear,
  courtKit,
  validateCourts,
  fanLayout,
  fanProfile,
  fanExtent,
  fanKit,
  vaultHeight,
} from '../src/core/sky-courts.ts'
import { MotorTraffic } from '../src/core/motor.ts'
import { Motor } from '../src/core/motor-vehicle.ts'
import { sample } from '../src/core/express-traffic.ts'
import { World } from '../src/core/world.ts'
import { waysNear, wayHeight } from '../src/core/skyway-network.ts'
import { motorwayCell, motorwayHeight } from '../src/core/motorways.ts'
import { Metalwork } from '../src/render/metalwork.ts'
import { streetElevation, galleryBridges } from '../src/render/models/gallery-exterior.ts'
import { axis, frontage, verge, wayKit, gallerySpan } from '../src/core/skyway.ts'

test('gallery trim and neighbouring balconies leave a clear alley across signed chunk seams', () => {
  const size = worldgen.chunks.size
  const gap = worldgen.planner.alley_m
  const faces = new Set()
  let shortened = 0
  for (const c of courtsNear(0, 0, 700)) {
    const m = new Metalwork()
    streetElevation(m, c.way)
    const shell = m.build()
    shell.computeBoundingBox()
    const { min, max } = shell.boundingBox
    assert.ok(Math.abs(max.x - galleryReach) < 1e-5)
    const i = Math.floor((c.x + galleryReach) / size)
    const start = Math.floor((c.z + min.z) / size) - 1
    const end = Math.floor((c.z + max.z) / size) + 1
    for (let j = start; j <= end; j++) {
      const before = planBuildings(i, j)
      const cell = generate(i, j, true)
      assert.deepEqual(
        cell.sites.map((s) => s.id),
        before.sites.map((s) => s.id),
      )
      const lots = (blocks) =>
        blocks
          .filter((b) => b.box.min.y === 0)
          .map(({ box: b }) => [b.min.x, b.min.z, b.max.x, b.max.z])
      assert.deepEqual(lots(cell.blocks), lots(before.blocks))
      for (const [index, site] of cell.sites.entries())
        if (site.p.y < before.sites[index].p.y) shortened++
      for (const { box, id } of cell.blocks) {
        if (box.min.x < c.x || box.max.y <= min.y || box.min.y >= max.y) continue
        const dx = box.min.x - c.x - max.x
        const dz = Math.max(c.z + min.z - box.max.z, box.min.z - c.z - max.z)
        const clear = Math.max(dx, dz) - balconyReach
        assert.ok(clear >= gap - 1e-5, id + ' leaves ' + clear + ' metres')
        if (Math.abs(clear - gap) < 1e-5 && dx > dz) faces.add(Math.sign(c.x))
      }
    }
    shell.dispose()
  }
  assert.ok(faces.has(-1) && faces.has(1))
  assert.ok(shortened > 0)
})

test('Fan Vault returns fit beneath graded approaches and leave the boulevard open', () => {
  const floors = new Set()
  for (const c of courtsNear(0, 0, 3200)) {
    const top = fanProfile(c, true, 1)
    floors.add(top.floors)
    for (const s of [-1, 1]) {
      for (let v = c.reach + fanKit.face; v < fanExtent(c); v += 0.5) {
        const road = wayHeight(c.x, c.z + s * v, Infinity)
        if (Number.isFinite(road)) assert.ok(road - top.cap > 1.5)
      }
    }
  }
  assert.equal(floors.size, 2)
  for (const [x, z] of [
    [0, 402.5],
    [-640, 80],
    [640, -402.5],
  ]) {
    const c = courtsNear(x, z, 1)[0]
    const m = new Metalwork()
    for (const s of [-1, 1]) fanElevation(m, c, s)
    const g = m.build()
    g.computeBoundingBox()
    const { min, max } = g.boundingBox
    assert.ok(Math.max(max.z, -min.z) <= fanExtent(c))
    assert.ok(
      Math.max(max.x, -min.x) < worldgen.roads.major_width / 2 + worldgen.roads.sidewalk_width,
    )
    assert.ok(g.attributes.normal.array.every(Number.isFinite))
    const open = new Box3(
      new Vector3(x - 8, 0, z - fanExtent(c)),
      new Vector3(x + 8, c.market - 12, z + fanExtent(c)),
    )
    for (const p of c.contacts.filter((p) => p.role === 'fanVault'))
      assert.ok(!open.intersectsBox(p.box))
    g.dispose()
  }
})

test('Fan Vault windows stay on vertical walls below the station vault and above the soffit', () => {
  for (const [x, z] of [
    [0, 402.5],
    [-640, 80],
  ]) {
    const c = courtsNear(x, z, 1)[0]
    for (const end of [-1, 1]) {
      const m = new Metalwork()
      fanElevation(m, c, end)
      const g = m.build()
      const { position, paint, normal } = g.attributes
      let panes = 0
      for (let i = 0; i < position.count; i++) {
        const kind = paint.getW(i)
        assert.notEqual(kind, 30, 'apartment material wraps the structural box')
        if (kind !== 53 && kind !== 54) continue
        assert.ok(Math.abs(normal.getY(i)) < 0.001)
        const depth = end * position.getZ(i) - c.reach
        if (depth > courtKit.half) continue
        assert.ok(end * normal.getZ(i) < -0.99)
        assert.ok(position.getY(i) > c.market - 3.5)
        assert.ok(position.getY(i) < vaultHeight(c, position.getX(i)) - 0.23)
        panes++
      }
      assert.ok(panes > 0)
      g.dispose()
    }
  }
})

test('Fan Vault glazing and enamel turn behind each drum without crossing the adjoining window jamb', () => {
  const c = courtsNear(0, 402.5, 1)[0]
  const face = c.reach + fanKit.face
  for (const end of [-1, 1]) {
    const m = new Metalwork()
    fanElevation(m, c, end)
    const g = m.build()
    const { position, paint } = g.attributes
    const layout = fanLayout(c, end).map((b) => ({
      ...b,
      r: b.scale * fanProfile(c, b.central, 1).r,
    }))
    const returns = layout.map(() => new Set())
    const sill = fanProfile(c, false, 1).eave + 0.5
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i),
        depth = end * position.getZ(i) - face
      const kind = paint.getW(i)
      // The lower station windows share the reading-room finish.
      if (depth < -0.05 && (kind === 52 || (kind === 53 && position.getY(i) > c.market))) {
        const index = layout.findIndex((b) => Math.abs(x - b.x) < b.r)
        assert.ok(
          index >= 0 &&
            depth >= -layout[index].r * fanKit.returnRatio - (kind === 52 ? 0.033 : 0.001),
        )
        returns[index].add(kind)
      }
    }
    // Each stone triangle at a window joint belongs to just one drum.
    const indices = g.index.array
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i]
      if (
        paint.getW(a) !== 35 ||
        position.getY(a) <= sill ||
        Math.abs(end * position.getZ(a) - face) > 0.16
      )
        continue
      const xs = [position.getX(a), position.getX(indices[i + 1]), position.getX(indices[i + 2])]
      assert.ok(
        layout.some((b) => xs.every((x) => Math.abs(x - b.x) < b.r + 0.07)),
        'stone jamb crosses the joint',
      )
    }
    for (const finishes of returns) assert.deepEqual(finishes, new Set([52, 53]))
    g.dispose()
  }
})

test('gallery masonry stays inside the lot and the station arches stay open to flight', () => {
  const seen = new Set()
  const lot = worldgen.roads.major_width / 2 + worldgen.roads.sidewalk_width
  for (const c of courtsNear(0, 0, 2400)) {
    const w = c.way
    const { long, centre, base, deck, run } = gallerySpan(w)
    const links = c.contacts.filter((p) => p.role === 'galleryLink')
    for (const sign of [-1, 1]) {
      const inside = (y, z = centre) =>
        links.some((p) => p.box.containsPoint(new Vector3(c.x + wayKit.linkX, y, c.z + sign * z)))
      assert.ok(inside(base, w.extent) && inside(deck, w.gap))
      assert.equal(inside(w.floor + 1), long)
      assert.equal(inside((base + deck) / 2), false)
      if (long) assert.ok(inside((base + deck) / 2, centre + run / 2 - 0.2))
    }
    if (seen.has(long)) continue
    seen.add(long)
    const m = new Metalwork()
    streetElevation(m, w)
    galleryBridges(m, w)
    const geometry = m.build()
    geometry.computeBoundingBox()
    assert.ok(geometry.boundingBox.max.x < lot)
    geometry.dispose()
  }
  assert.equal(seen.size, 2)
})

test('both market bridge approaches at The Underpass are open', () => {
  const c = courtsNear(-640, 80, 2)[0]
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
test('both motor hall entrances cover the slab ends and clear the through lanes', () => {
  const c = courtsNear(0, 402.5, 1)[0]
  const mesh = courtShell(c)
  const pos = mesh.attributes.position
  const indices = mesh.index.array
  const triangle = new Triangle()
  const { floor, hall } = c.way
  for (const s of [-1, 1]) {
    const face = s * (hall + courtKit.half)
    // Keep the kerbs and overhead fixtures outside the four-metre vehicle envelope.
    const lane = new Box3().setFromCenterAndSize(
      new Vector3(0, floor + 2.02, s * hall),
      new Vector3(2 * (wayKit.edge - wayKit.lip - 0.01), 4, 2 * courtKit.half),
    )
    const panels = [-1, 1].map((a) =>
      new Box3().setFromCenterAndSize(
        new Vector3(
          (a * (wayKit.apron + wayKit.portalHalfWidth)) / 2,
          floor - wayKit.slab / 2,
          face,
        ),
        new Vector3(0.1, 0.1, 0.3),
      ),
    )
    for (let i = 0; i < indices.length; i += 3) {
      triangle.a.fromBufferAttribute(pos, indices[i])
      triangle.b.fromBufferAttribute(pos, indices[i + 1])
      triangle.c.fromBufferAttribute(pos, indices[i + 2])
      if (lane.intersectsTriangle(triangle)) assert.fail(JSON.stringify({ s, triangle }))
      for (let j = panels.length - 1; j >= 0; j--)
        if (panels[j].intersectsTriangle(triangle)) panels.splice(j, 1)
    }
    assert.equal(panels.length, 0)
  }
  mesh.dispose()
})

test('the rendered arch clears the market path right through each portal', () => {
  const triangle = new Triangle()
  for (const [x, z] of [
    [0, 402.5],
    [-640, 80],
    [640, -402.5],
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
