// End-to-end walk-on transfers, clearance and repeatable signed district planning.
import test from 'node:test'
import assert from 'node:assert/strict'
import { teaVisitorCount, TeaVisitor } from '../src/render/tea-visitors.ts'
import { teaBotany } from '../src/render/models/tea-botany.ts'
import { teaHats, regularProp } from '../src/render/outfits.ts'
import { teaGarden, teaFixtures } from '../src/render/models/tea-crescent.ts'
import { courtShell } from '../src/render/models/sky-courts.ts'
import { courtDetail } from '../src/render/models/court-detail.ts'
import { PortGarden } from '../src/render/models/port-garden.ts'
import { PortShell } from '../src/render/models/moonport-fixtures.ts'
import { Box3, Triangle, Vector3 } from 'three'
import { skyLinksNear } from '../src/core/sky-links.ts'
import { World } from '../src/core/world.ts'
import { AirTraffic } from '../src/core/traffic.ts'
import { landing } from '../src/core/flight-height.ts'
import { Game } from '../src/core/game.ts'
import { generate } from '../src/core/buildings.ts'
import { scenery, validateAmbience, worldgen } from '../src/core/config.ts'
import {
  courtCover,
  winterGarden,
  teaEntrance,
  teaBays,
  courtAt,
  terraceLevels,
  courtKit,
  courtsNear,
  validateCourts,
  nearestCourt,
} from '../src/core/sky-courts.ts'
import { boxContact } from '../src/core/viaduct.ts'
import { floorX, carX, carY, carProgress, portRide, portHint } from '../src/core/port-transit.ts'
const origin = () => courtsNear(0, 80, 2)[0]
test('garden glazing shelters the orchard and leaves both approaches and the through lane clear', () => {
  const { x, spring, rise } = winterGarden
  for (const [u, v] of [
    [0, 80],
    [640, 80],
    [960, 400],
  ]) {
    const c = courtsNear(u, v, 2)[0]
    const cover = courtCover([c], new Vector3(u + x, c.upper + 2, v), 0)
    assert.ok(Math.abs(cover[4] - c.upper - spring - rise) < 0.2)
    for (const dz of [-4.6, 4.6]) {
      const path = new Box3(
        new Vector3(u - 5, c.upper + 0.05, v + dz - 0.38),
        new Vector3(u + courtKit.walk, c.upper + 2.25, v + dz + 0.38),
      )
      for (const p of c.contacts.filter((p) =>
        ['winterPost', 'teaTable', 'winterRoof'].includes(p.role),
      ))
        assert.ok(!path.intersectsBox(p.box))
    }
  }
})

test('S30 rejects unbuildable streets', () => {
  for (const patch of [
    { tea_bays: 0 },
    { tea_bays: 13 },
    { tea_bays: 2.5 },
    { tea_address: [NaN, 2] },
    { tea_address: [3] },
    { comet_bend_m: 1.5 },
    { comet_climb_m: NaN },
    { liner_spans: Infinity },
    { liner_speed_mps: 0 },
    { liner_climb_mps: NaN },
    { market_floor: 1 },
    { upper_floors: [9] },
    { minimum_run_m: NaN },
    { upper_floors: [] },
  ])
    assert.throws(() => validateCourts({ ...worldgen.sky_courts, ...patch }), RangeError)
})
test('paired anchor lots, clear swept paths, stable after eviction', () => {
  const first = origin(),
    families = new Set()
  for (const p of courtsNear(0, 0, 2400)) {
    families.add(p.name)
    const blocks = []
    const size = worldgen.chunks.size
    for (let i = Math.floor((p.x - 15) / size); i <= Math.floor((p.x + 15) / size); i++)
      for (
        let j = Math.floor((p.z - p.reach - 11) / size);
        j <= Math.floor((p.z + p.reach + 11) / size);
        j++
      )
        blocks.push(...generate(i, j).blocks)
    assert.equal(new Set(p.anchors).size, 4)
    for (const id of p.anchors) assert.ok(blocks.some((b) => b.id === id))
    for (const l of p.lines) {
      const swept = boxContact(
        l.x,
        l.y + l.rise / 2 + 1.8,
        l.z + l.run / 2,
        (l.width ?? worldgen.moonport.car_width_m) - 0.01,
        l.rise + 3.8,
        Math.abs(l.run) + l.length - 0.01,
      ).box
      for (const b of [...blocks, ...p.contacts])
        assert.ok(!swept.intersectsBox(b.box), JSON.stringify({ x: p.x, z: p.z, l, b }))
    }
    for (const b of p.contacts) {
      assert.ok(!b.box.isEmpty())
      for (const a of blocks)
        assert.ok(!a.box.intersectsBox(b.box), JSON.stringify([p.x, p.z, b, a]))
    }
  }
  assert.equal(families.size, 3)
  assert.notEqual(first, origin())
  assert.deepEqual(first, origin())
})
test('Tea Crescent launches on the Comet promenade and the shop apron is open on foot', () => {
  const c = courtAt(...worldgen.sky_courts.tea_address)
  assert.equal(c.lines[0].kind, 'Comet')
  const count = teaBays(c)
  assert.ok(count > 0)
  assert.equal(c.contacts.filter((p) => p.role === 'teaBar').length, count)
  assert.equal(teaBays({ ...c, reach: 19 }), 0)
  const game = new Game(0, 'city', { tea: true }),
    p = game.position
  assert.deepEqual({ x: p.x, y: p.y, z: p.z }, teaEntrance())
  assert.ok(courtCover([c], p.clone().setY(p.y + game.eyeHeight), 0))
  game.yaw = Math.PI / 2
  game.keys.add('KeyW')
  for (let i = 0; i < 120; i++) {
    game.tick(1 / 60)
    assert.equal(p.y, c.market)
  }
  const counter = c.contacts.find(
    (part) => part.role === 'teaBar' && part.box.min.z < p.z && part.box.max.z > p.z,
  )
  assert.ok(p.x > counter.box.max.x && p.x < counter.box.max.x + 1)
  assert.equal(game.session, 'city')
})
test('Tea Crescent streams reproducible beds using all eight baked cultivars', () => {
  const c = courtAt(...worldgen.sky_courts.tea_address)
  const a = teaGarden(c),
    b = teaGarden(c)
  assert.deepEqual(a.attributes.rootTile.array, b.attributes.rootTile.array)
  assert.equal(
    new Set(Array.from({ length: a.instanceCount }, (_, i) => a.attributes.rootTile.getW(i))).size,
    8,
  )
  assert.ok(a.boundingSphere.radius > 0 && Number.isFinite(a.boundingSphere.radius))
  a.dispose()
  b.dispose()
})
test('Tea Crescent visitors turn continuously, stop to browse and keep clear of the furniture', () => {
  for (const spacing of [0, 5, 37, Infinity, NaN])
    assert.throws(
      () => validateAmbience({ ...scenery.street, tea_walker_spacing_m: spacing }),
      RangeError,
    )
  const c = courtAt(...worldgen.sky_courts.tea_address)
  const count = teaVisitorCount(c)
  assert.ok(count > teaBays(c))
  const obstacles = c.contacts.filter(
    (part) =>
      ['teaPost', 'teaPot', 'teaBar', 'rail'].includes(part.role) &&
      part.box.min.y < c.market + 1 &&
      part.box.max.y > c.market,
  )
  const visitor = new TeaVisitor(),
    foot = new Vector3()
  for (let id = 0; id < count; id++) {
    let moving = false,
      stopped = false,
      gesture = false
    const first = { ...visitor.sample(c, id, 0) }
    for (let frame = 1; frame <= 800; frame++) {
      const { x, z } = visitor
      visitor.sample(c, id, frame / 10)
      const distance = Math.hypot(visitor.x - x, visitor.z - z)
      assert.ok(distance < 0.22)
      moving ||= distance > 0.08
      stopped ||= distance < 0.001
      gesture ||= visitor.gesture > 0.5
      foot.set(c.x + visitor.x, c.market + 0.2, c.z + visitor.z)
      for (const part of obstacles) assert.ok(part.box.distanceToPoint(foot) > 0.28, part.role)
    }
    assert.ok(moving)
    if (id < teaBays(c)) assert.ok(stopped && gesture)
    assert.deepEqual({ ...visitor.sample(c, id, 0) }, first)
  }
})

test('Tea Crescent foreground plants reuse both leaf meshes across streams', () => {
  const c = courtAt(...worldgen.sky_courts.tea_address)
  const first = teaBotany(c),
    second = teaBotany(c)
  assert.equal(first[0].count, c.contacts.filter((p) => p.role === 'teaPot').length)
  for (const [i, mesh] of first.entries()) {
    assert.equal(mesh.geometry, second[i].geometry)
    assert.deepEqual(mesh.instanceMatrix.array, second[i].instanceMatrix.array)
    mesh.computeBoundingSphere()
    assert.ok(Number.isFinite(mesh.boundingSphere.radius))
    mesh.dispose()
    second[i].dispose()
  }
})
test('Tea Crescent fixtures share geometry and line up with every column', () => {
  const c = courtAt(...worldgen.sky_courts.tea_address)
  const first = teaFixtures(c),
    second = teaFixtures(c)
  const posts = c.contacts.filter((part) => part.role === 'teaPost')
  assert.equal(first.geometry, second.geometry)
  assert.equal(first.count, posts.length)
  for (const [i, post] of posts.entries()) {
    const centre = post.box.getCenter(new Vector3())
    const xyz = first.instanceMatrix.array.subarray(i * 16 + 12, i * 16 + 15)
    assert.deepEqual([...xyz], [0, c.market, centre.z - c.z])
  }
  first.dispose()
  second.dispose()
})
test('Tea Crescent headwear and collars follow separate joints on the stroller rig', () => {
  for (const style of teaHats) {
    const model = regularProp(style)
    const { position, _rig } = model.attributes
    const head = new Box3(),
      torso = new Box3(),
      v = new Vector3()
    for (let i = 0; i < position.count; i++) {
      const joint = _rig.getX(i)
      assert.ok(joint === 8 || joint === 9)
      ;(joint === 9 ? head : torso).expandByPoint(v.fromBufferAttribute(position, i))
    }
    assert.ok(head.min.y > 1.6 && head.max.y < 1.92)
    assert.ok(torso.min.y > 1.4 && torso.max.y < 1.6)
    model.dispose()
  }
})
function journey() {
  const g = new Game(0),
    c = origin(),
    p = g.position
  p.copy(nearestCourt(new Vector3()).p)
  g.ground = true
  function until(end, axis = 'z', goal = 0) {
    const sign = Math.sign(goal - p[axis])
    g.yaw = axis === 'x' ? (-sign * Math.PI) / 2 : sign > 0 ? Math.PI : 0
    while (g.time < end - 0.001) {
      if (sign * (goal - p[axis]) > 0.42) g.keys.add('KeyW')
      else g.keys.clear()
      g.tick(1 / 60)
      assert.ok(g.ground, 'lost floor at ' + g.time + ' ' + p.toArray())
    }
    assert.ok(Math.abs(p[axis] - goal) < 0.9, JSON.stringify({ end, axis, goal, p, t: g.time }))
  }
  assert.match(portHint(g), /Walk aboard/)
  until(20, 'z', c.lines[1].z)
  assert.equal(p.y, c.market)
  until(22, 'z', c.z - c.reach)
  return { c, g, p, until }
}
test('walk from the street up to the market, transfer north to south and leave on foot', () => {
  const { c, p, until } = journey()
  until(27, 'x', c.x)
  until(35, 'z', c.lines[0].z + c.lines[0].run)
  until(49, 'x', c.x)
  until(54, 'z', c.z + c.reach)
  assert.equal(p.y, c.market)
})
test('ride to the 30th floor, walk the high street and cross into the common', () => {
  const { c, p, until } = journey()
  until(29, 'x', c.x + courtKit.lift)
  until(46, 'z', c.lines[2].z)
  assert.equal(p.y, c.upper)
  until(49, 'z', c.z - c.reach)
  until(53, 'x', c.x + courtKit.walk)
  until(70, 'z', c.z - 5)
  until(76, 'x', c.x - 5)
  assert.equal(p.y, c.upper)
})

test('take the inclined car to Lantern Row, ride the local lift and rest in the garden', () => {
  const { c, g, p, until } = journey()
  until(27, 'x', c.x + courtKit.walk)
  until(35, 'z', c.lines[5].z)
  assert.match(portHint(g), /Lantern Row|North arcade/)
  assert.ok(courtCover([c], p.clone().setY(p.y + 1.9), g.time))
  until(49, 'x', c.x + courtKit.walk)
  assert.equal(p.y, c.middle)
  until(52, 'z', c.z + c.reach)
  until(58, 'x', c.x - courtKit.lift)
  until(68, 'z', c.lines[7].z)
  until(86, 'x', c.x - courtKit.lift)
  assert.equal(p.y, c.upper)
  until(89, 'z', c.z + c.reach)
  until(92, 'x', c.x - 6.7)
  until(94, 'z', c.z + c.reach + 3)
  g.keys.clear()
  g.key('KeyX')
  assert.ok(g.resting)
  g.key('KeyX')
  assert.ok(!g.resting)
})

test('air taxis clear the new vaults, station lifts, piers and parked cars', () => {
  const world = new World()
  for (const x of [0, 640, 960]) {
    const eye = new Vector3(x, 0, x === 960 ? 400 : 80),
      fleet = new AirTraffic()
    world.update(eye)
    const c = courtsNear(eye.x, eye.z, 1)[0]
    const carBoxes = c.lines.map((l) => boxContact(0, 0, 0, l.width ?? 5, 4, l.length).box)
    for (let i = 0; i < 1800; i++) {
      fleet.update(eye, 0.1, world)
      for (const craft of fleet.pool) {
        const p = craft.p
        if (Math.abs(p.x - c.x) > 22 || Math.abs(p.z - c.z) > c.reach + 18) continue
        const extent = craft.profile === 'express' ? 4.5 : craft.profile === 'commuter' ? 3 : 2.58
        const si = Math.abs(Math.sin(craft.yaw)),
          co = Math.abs(Math.cos(craft.yaw))
        const body = boxContact(
          p.x,
          p.y - landing(craft).drop,
          p.z,
          2 * (si * extent + co * 1.19) * craft.scale,
          2 * craft.scale,
          2 * (co * extent + si * 1.19) * craft.scale,
        ).box
        for (const part of c.contacts)
          if (body.intersectsBox(part.box))
            assert.fail(JSON.stringify({ profile: craft.profile, phase: craft.phase, body, part }))
        c.lines.forEach((l, j) => {
          const t = carProgress(i * 0.1 + l.phase)
          const box = carBoxes[j]
          box.setFromCenterAndSize(
            new Vector3(l.x, l.y + t * l.rise + 1.7, l.z + t * l.run),
            new Vector3(l.width ?? 5, 4, l.length),
          )
          assert.ok(!body.intersectsBox(box), l.kind)
        })
      }
    }
  }
})

test('cross Lantern Row on foot, enter a shop and check shelter at the physical eye', () => {
  const c = origin(),
    g = new Game(0)
  g.position.set(-5, c.middle, c.z - c.reach)
  g.yaw = Math.PI
  g.ground = true
  g.keys.add('KeyW')
  for (let i = 0; i < 1800 && g.position.z < c.z + 2.7; i++) {
    g.tick(1 / 60)
    assert.ok(g.ground)
  }
  assert.ok(Math.abs(g.position.z - (c.z + 3)) < 1)
  g.yaw = Math.PI / 2
  for (let i = 0; i < 120; i++) g.tick(1 / 60)
  assert.ok(g.position.x < -10 && g.position.x > -11.1)
  assert.ok(courtCover([c], g.position.clone().setY(c.middle + 1.95), 0))
  assert.equal(g.position.y, c.middle)
})

test('walk onto a sky liner and step off six chunks away, then ride back', () => {
  const c = origin()
  const route = skyLinksNear(c.x, c.z).find((l) => l.south.z === c.z),
    l = route.lines[0]
  const g = new Game(0)
  const leg = l.ride + worldgen.moonport.dwell_s
  g.time = leg - l.phase
  g.position.set(l.x, l.y + l.rise, l.z + l.run + l.length / 2 + 2)
  g.world.update(g.position)
  g.ground = true
  const chunks = new Set()
  function run(seconds, aim) {
    for (let i = 0; i < seconds * 60; i++) {
      g.keys.clear()
      if (aim !== undefined && Math.abs(g.position.z - aim) > 0.52) {
        g.yaw = g.position.z > aim ? 0 : Math.PI
        g.keys.add('KeyW')
      }
      g.tick(1 / 60)
      chunks.add(g.world.center.z)
      assert.ok(g.ground, JSON.stringify([g.time, g.position]))
    }
  }
  assert.match(portHint(g), /Sky liner.*Walk aboard/)
  run(6, l.z + l.run)
  run(l.ride)
  assert.ok(Math.abs(g.position.z - l.z) < 1)
  assert.ok(chunks.size >= 6)
  run(2, l.z - l.length / 2 - 2)
  assert.ok(g.position.z < l.z - l.length / 2)
  run(4, l.z)
  run(l.ride)
  run(3, l.z + l.run + l.length / 2 + 2)
  assert.ok(g.position.z > l.z + l.run + l.length / 2)
  assert.equal(g.position.y, c.upper)
})

test('interdistrict services are stable halfway along long runs, clear of towers and stopping at every court', () => {
  let trips = 0
  for (let x = -1280; x <= 1280; x += 320) {
    for (const z of [-1200, 0, 1200])
      for (const link of skyLinksNear(x, z)) {
        const line = link.lines[0]
        assert.ok((1.5 * line.run) / line.ride <= worldgen.sky_courts.liner_speed_mps)
        assert.ok((1.5 * Math.abs(line.rise)) / line.ride <= worldgen.sky_courts.liner_climb_mps)
        const mid = skyLinksNear(x, link.z)
        assert.ok(mid.some((l) => l.seed === link.seed))
        const size = worldgen.chunks.size
        const sweep = boxContact(
          line.x,
          line.y + line.rise / 2 + 1.5,
          link.z,
          line.width + 1.32,
          Math.abs(line.rise) + 5,
          line.run + line.length - 0.01,
        ).box
        for (let j = Math.floor(sweep.min.z / size); j <= Math.floor(sweep.max.z / size); j++) {
          const cell = generate(Math.floor(x / size), j)
          for (const b of cell.blocks) assert.ok(!sweep.intersectsBox(b.box))
        }
        for (const c of courtsNear(line.x, link.z, line.run / 2 + 20)) {
          for (const part of c.contacts)
            assert.ok(!sweep.intersectsBox(part.box), JSON.stringify({ line, part }))
        }
        trips++
      }
  }
  assert.ok(trips > 8)
})

test('static cladding, signs and furnishings clear every moving cabin', () => {
  const triangle = new Triangle()
  for (const [x, z] of [
    [0, 80],
    [640, 80],
    [960, 400],
  ]) {
    const c = courtsNear(x, z, 1)[0]
    for (const mesh of [courtShell(c), courtDetail(c, new PortShell(), new PortGarden())]) {
      const pos = mesh.attributes.position
      for (const l of c.lines) {
        // Interior of the swept shell from skirt to hood. Leave 2 cm for mating faces.
        // Only the incline needs intermediate poses because it moves on both axes.
        const envelope = (t, span) =>
          new Box3().setFromCenterAndSize(
            new Vector3(l.x - c.x, l.y + l.rise * t + 1.635, l.z - c.z + l.run * t),
            new Vector3(
              (l.width ?? worldgen.moonport.car_width_m) - 0.04,
              3.93 + Math.abs(l.rise) * span,
              l.length - 0.04 + Math.abs(l.run) * span,
            ),
          )
        const path = envelope(0.5, 1)
        const poses =
          l.run && l.rise ? Array.from({ length: 101 }, (_, i) => envelope(i / 100, 0)) : null
        for (let i = 0; i < mesh.index.count; i += 3) {
          triangle.a.fromBufferAttribute(pos, mesh.index.array[i])
          triangle.b.fromBufferAttribute(pos, mesh.index.array[i + 1])
          triangle.c.fromBufferAttribute(pos, mesh.index.array[i + 2])
          if (
            path.intersectsTriangle(triangle) &&
            (!poses || poses.some((b) => b.intersectsTriangle(triangle)))
          )
            assert.fail(JSON.stringify({ district: c.name, line: l.kind, triangle }))
        }
      }
      mesh.dispose()
    }
  }
})

test('garden slabs shelter the market and leave all three public promenades clear', () => {
  const c = origin()
  const garden = new PortGarden()
  const shell = new PortShell()
  const meshes = [courtShell(c), courtDetail(c, shell, garden)]
  const triangle = new Triangle()
  for (const [x, y] of [
    [-courtKit.walk, c.market],
    [-5, c.middle],
    [courtKit.walk, c.upper],
  ]) {
    const lane = new Box3().setFromCenterAndSize(
      new Vector3(x, y + 1.23, 0),
      new Vector3(2, 2.24, 2 * (c.reach - courtKit.half)),
    )
    for (const mesh of meshes) {
      const pos = mesh.attributes.position
      for (let i = 0; i < mesh.index.count; i += 3) {
        triangle.a.fromBufferAttribute(pos, mesh.index.array[i])
        triangle.b.fromBufferAttribute(pos, mesh.index.array[i + 1])
        triangle.c.fromBufferAttribute(pos, mesh.index.array[i + 2])
        if (lane.intersectsTriangle(triangle)) assert.fail(JSON.stringify({ y, triangle }))
      }
    }
    for (const lamps of shell.fittings)
      for (const transform of lamps)
        assert.ok(!lane.containsPoint(new Vector3().setFromMatrixPosition(transform)))
  }
  const cover = courtCover([c], new Vector3(c.x - courtKit.walk, c.market + 2, c.z), 0)
  assert.ok(cover && cover[4] > c.market + 4 && cover[4] < c.market + 6)
  const levels = terraceLevels(c)
  assert.ok(levels.some((l) => l.planted))
  assert.ok(!levels.some((l) => l.planted && l.top < c.middle && l.top + 4.5 > c.middle))
  for (const m of meshes) m.dispose()
})

test('Comet follows the rising beam and the bridge bore is open through both faces', () => {
  const court = courtsNear(0, 0, 1200).find((c) => c.name === 'Crescent Junction')
  const l = court.lines[0]
  for (let i = 0; i <= 100; i++) {
    const t = i / 100,
      x = carX(l, t),
      y = carY(l, t),
      z = l.z + l.run * t
    if (i === 0 || i === 100) {
      assert.equal(x, l.x)
      assert.equal(y, l.y)
    }
    if (i === 50) {
      assert.ok(x > l.x && y > l.y)
    }
    const cabin = boxContact(x, y + 1.7, z, 4.99, 4.16, l.length - 0.01).box
    for (const part of court.contacts) assert.ok(!part.box.intersectsBox(cabin), part.role)
    assert.ok(
      court.contacts.some(
        (p) => p.role === 'beam' && p.box.distanceToPoint(new Vector3(x, y + 4.92, z)) < 0.001,
      ),
    )
  }
  const bridge = court.contacts.filter((p) => p.role === 'oculus')
  const centre = bridge[0].box
    .getCenter(new Vector3())
    .lerp(bridge[1].box.getCenter(new Vector3()), 0.5)
  const bore = boxContact(centre.x, centre.y, centre.z, 8, 8, 14).box
  assert.ok(!court.contacts.some((p) => p.box.intersectsBox(bore)))
})

test('a standing Comet rider stays on the level floor through both bends and docks', () => {
  const c = courtsNear(0, 0, 1200).find((c) => c.name === 'Crescent Junction')
  const l = c.lines[0]
  const { ride_s, dwell_s } = worldgen.moonport
  const period = 2 * (ride_s + dwell_s)
  const game = {
    world: { ports: [], courts: [c], skyLinks: [] },
    position: new Vector3(l.x, l.y, l.z),
    ground: true,
    flight: false,
    time: period - l.phase,
  }
  for (let frame = 1; frame <= period * 60; frame++) {
    game.time = period - l.phase + frame / 60
    portRide(game, [], 1 / 60)
    const t = carProgress(game.time + l.phase)
    assert.ok(game.position.distanceTo(new Vector3(carX(l, t), carY(l, t), l.z + t * l.run)) < 1e-6)
  }
})

test('S30 keeps both gangways continuous and carries a rider in each saloon', () => {
  const c = origin(),
    line = c.lines[0]
  assert.equal(line.kind, 'Night tram')
  const d = worldgen.moonport.car_length_m
  const { ride_s, dwell_s } = worldgen.moonport
  const period = 2 * (ride_s + dwell_s)
  for (const offset of [-d, -d / 2, 0, d / 2, d]) {
    const game = {
      world: { ports: [], courts: [c], skyLinks: [] },
      position: new Vector3(line.x, line.y, line.z + offset),
      ground: true,
      flight: false,
    }
    for (let frame = 1; frame <= period * 30; frame++) {
      game.time = period - line.phase + frame / 30
      portRide(game, [], 1 / 30)
      const t = carProgress(game.time + line.phase)
      const x = floorX(line, t, offset)
      assert.ok(Math.abs(game.position.x - x) < 1e-6)
      assert.ok(Math.abs(game.position.z - line.z - line.run * t - offset) < 1e-6)
      if (t === 0 || t === 1) assert.equal(x, line.x)
      if (Math.abs(offset) === d / 2) {
        assert.ok(
          Math.abs(floorX(line, t, offset + 0.0001) - floorX(line, t, offset - 0.0001)) < 0.0001,
        )
        assert.ok(Math.abs(x - carX(line, t + offset / line.run)) < 1e-7)
      }
    }
  }
  const centre = floorX(line, 0.5, 0)
  assert.ok(centre > floorX(line, 0.5, d) && centre > floorX(line, 0.5, -d))
})
