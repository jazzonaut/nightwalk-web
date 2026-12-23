// Seed stability, traversal and optical clearance for the river districts.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Box3, Vector3 } from 'three'
import { Game } from '../src/core/game.ts'
import { World } from '../src/core/world.ts'
import { worldgen } from '../src/core/config.ts'
import { nearestPort, portsNear, validateMoonport } from '../src/core/moonport.ts'
import { cabin, carProgress, portHint } from '../src/core/port-transit.ts'
import { Rng } from '../src/core/seed.ts'
import { orchard, PortGarden } from '../src/render/models/port-garden.ts'
import { PortShell } from '../src/render/models/moonport-fixtures.ts'
import { portCar, portModel } from '../src/render/models/moonport.ts'

const cfg = worldgen.moonport
const near = () => portsNear(0, 0, 290)[0]
test('moonport validates geometry and service intervals', () => {
  for (const invalid of [
    { radius_m: [] },
    { radius_m: [0, 80] },
    { ride_s: 0 },
    { dwell_s: Infinity },
    { tram_offset_m: 0 },
    { depth_m: -4 },
    { car_length_m: NaN },
    { channel_height_m: 23 },
  ])
    assert.throws(() => validateMoonport({ ...cfg, ...invalid }), RangeError)
})
test('recessed quay bays stay behind both channel edges and stop at the projecting wing', () => {
  const port = near()
  const mesh = portModel(port)
  const { position, paint, pivot } = mesh.attributes
  const faces = new Set()
  for (let i = 0; i < position.count; i++) {
    if (paint.getW(i) !== 58) continue
    const x = position.getX(i)
    assert.ok(Math.abs(x) > cfg.channel_half_width_m)
    assert.ok(pivot.getY(i) > 0)
    const side = Math.sign(x)
    const channel = pivot.getX(i) < 0
    if (!channel && position.getZ(i) < 0) {
      const wing = port.modules.find(
        (b) => b.kind === 'tower' && b.z < 0 && Math.sign(b.x) === side,
      )
      assert.ok(Math.abs(x) < Math.abs(wing.x) - wing.w / 2)
    }
    faces.add([side, channel ? 0 : Math.sign(position.getZ(i))].join())
  }
  assert.equal(faces.size, 6)
  mesh.dispose()
})

test('river districts regenerate across signed cells, hybrids preserve the shipping lane', () => {
  const original = near()
  assert.equal(original.name, 'Moon Gate')
  const kinds = new Set()
  const ports = portsNear(0, 0, 4200)
  for (const p of ports) {
    kinds.add(p.variant)
    for (const { box } of p.contacts) {
      assert.ok(!box.isEmpty())
      assert.ok(!box.containsPoint(new Vector3(p.x, 4, p.z)))
    }
    for (const make of [portModel, portCar]) {
      const mesh = make(p)
      assert.ok(Number.isFinite(mesh.boundingSphere.radius))
      assert.ok(mesh.index.count > 0)
      mesh.dispose()
    }
  }
  assert.equal(kinds.size, 6)
  for (let i = 1; i <= 110; i++)
    portsNear(i * worldgen.roads.major_spacing * worldgen.places.spans_per_region, 0, 180)
  assert.notEqual(near(), original)
  assert.deepEqual(near(), original)
})
test('rays through a moon, its promenade and a ferry opening agree after eviction', () => {
  const world = new World(),
    p = near()
  const eye = new Vector3(p.x, p.centres[0], p.z + 25)
  world.update(eye)
  for (let i = 0; i < 2; i++) {
    for (const y of [p.centres[0], 4]) {
      const start = eye.clone().setY(y)
      assert.equal(world.hit(start, new Vector3(0, 0, -1), 48).z, start.z - 48)
    }
    const hit = world.hit(eye.clone().setZ(p.z), new Vector3(0, -1, 0), 50)
    assert.ok(Math.abs(hit.y - p.bridge) < 1e-6)
    world.update(new Vector3(3000, 70, -4000))
  }
})
test('walk from the quay, ride through a chunk crossing, disembark and cross the gallery', () => {
  const game = new Game(0),
    p = near(),
    dt = 1 / 60
  game.position.set(p.x + cfg.tram_offset_m, 0, p.dock + 9)
  game.yaw = 0
  game.ground = true
  function run(seconds, condition = () => false) {
    for (let i = 0; i < Math.round(seconds / dt); i++) {
      if (condition()) game.keys.add('KeyW')
      else game.keys.clear()
      game.tick(dt)
      assert.ok(game.ground, 'lost floor at ' + game.time)
    }
  }
  run(cfg.dwell_s, () => game.position.z > p.dock + 0.3)
  assert.ok(Math.abs(game.position.z - p.dock) < 1)
  run(cfg.ride_s)
  assert.equal(carProgress(cfg.dwell_s + cfg.ride_s), 1)
  assert.ok(Math.abs(game.position.y - p.bridge) < 0.001)
  assert.match(portHint(game), /arch/)
  run(2, () => game.position.z > p.stop - 6)
  game.yaw = -Math.PI / 2
  run(4, () => game.position.x < p.x - 0.5)
  game.yaw = 0
  run(3, () => game.position.z > p.z + 0.4)
  assert.ok(Math.abs(game.position.z - p.z) < 1)
  assert.ok(Math.abs(game.position.y - p.bridge) < 0.001)
})
test('a standing rider returns to the quay without drift', () => {
  const g = new Game(0),
    p = near()
  g.position.set(p.x + cfg.tram_offset_m, 0, p.dock)
  g.ground = true
  for (let i = 0; i < 120 * (cfg.dwell_s + cfg.ride_s); i++) g.tick(1 / 60)
  assert.ok(g.position.distanceTo(new Vector3(p.x + cfg.tram_offset_m, 0, p.dock)) < 1e-6)
})

test('walk from the upper gondola stop to the lift, ride and step onto the roof', () => {
  const g = new Game(0),
    p = near(),
    lift = p.lines[1]
  g.position.set(p.lines[0].x, p.bridge, p.stop)
  g.time = cfg.ride_s + cfg.dwell_s
  g.ground = true
  function walk(seconds, yaw, move) {
    g.yaw = yaw
    for (let i = 0; i < seconds * 60; i++) {
      if (move()) g.keys.add('KeyW')
      else g.keys.clear()
      g.tick(1 / 60)
      assert.ok(g.ground, 'lost floor at ' + g.time + ' ' + g.position.toArray())
    }
  }
  walk(2, 0, () => g.position.z > p.stop - 5)
  walk(10, -Math.PI / 2, () => g.position.x < lift.x - 0.8)
  assert.match(portHint(g), /Lift to Roof garden/)
  walk(2, Math.PI, () => g.position.z < p.stop - 0.6)
  walk(19, 0, () => false)
  assert.equal(g.position.y, p.top)
  walk(2, 0, () => g.position.z > p.z + cfg.depth_m / 2 + 3)
  assert.equal(g.position.y, p.top)
  assert.ok(g.position.z < p.stop - 4)
})

test('the extended transit guide finds the P04 quay and clears on arrival', () => {
  const g = new Game(0)
  g.keys.add('ShiftLeft')
  for (let i = 0; i < 6 && !g.street.portGuide; i++) g.key('KeyT')
  const goal = g.street.portGuide
  assert.ok(goal)
  assert.equal(goal.name, near().name)
  g.position.copy(goal.p)
  g.tick(1 / 60)
  assert.equal(g.street.portGuide, undefined)
  assert.match(portHint(g), /Walk aboard/)
})
test('the high viaduct leaves the central span open below its promenade and Halo has an open centre', () => {
  const sites = portsNear(0, 0, 3500)
  const viaduct = sites.find((p) => p.viaduct),
    halo = sites.find((p) => p.halo)
  assert.ok(viaduct && halo)
  const world = new World()
  for (const p of [viaduct, halo]) {
    const eye = new Vector3(p.x, p.top + 40, p.z)
    world.update(eye)
    const down = new Vector3(0, -1, 0)
    if (p.halo) {
      assert.ok(world.hit(eye, down, 30).y < p.top + 25)
      eye.x += p.halo - 5
      assert.equal(world.hit(eye, down, 30).y, p.top + 32)
    } else {
      eye.set(p.x, 14, p.z + 24)
      assert.equal(world.hit(eye, new Vector3(0, 0, -1), 48).z, p.z - 24)
    }
  }
})

test('hanging gardens alternate sides and keep the flight corridor and landing thresholds clear', () => {
  const sites = portsNear(0, 0, 4200).filter((p) => p.gardens)
  assert.ok(sites.length)
  for (const p of sites) {
    const glasshouses = p.modules.filter((m) => m.kind === 'garden')
    assert.ok(glasshouses.length >= 3)
    for (const [i, bay] of glasshouses.entries()) {
      assert.equal(Math.sign(bay.x), i % 2 ? -1 : 1)
      assert.ok(Math.abs(bay.x) - bay.w / 2 > 3)
      assert.ok(bay.y - bay.h / 2 > p.bridge + cabin.roof)
    }
    for (const line of p.lines) {
      for (const t of [0, 1]) {
        const point = new Vector3(line.x, line.y + line.rise * t + 1, line.z + line.run * t)
        assert.ok(!p.contacts.some((c) => c.box.containsPoint(point)))
      }
    }
  }
})

test('walk through the express, cross the river, transfer and descend to the north quay', () => {
  const game = new Game(0)
  const port = near()
  const [, , express, lift] = port.lines
  assert.equal(express.kind, 'Express')
  const leg = cfg.ride_s + cfg.dwell_s
  const start = 2 * leg - express.phase
  game.position.set(port.x, port.bridge, port.z)
  game.ground = true
  game.time = start
  function until(time, yaw = 0, moving = () => false) {
    game.yaw = yaw
    while (game.time < time - 1e-5) {
      if (moving()) game.keys.add('KeyW')
      else game.keys.clear()
      game.tick(1 / 60)
      assert.ok(game.ground, 'lost support at ' + game.time + ' ' + game.position.toArray())
    }
  }
  assert.match(portHint(game), /Express.*Walk aboard/)
  until(start + cfg.dwell_s, 0, () => game.position.z > express.z - cfg.car_length_m)
  assert.ok(game.position.z < express.z - cfg.car_length_m / 2)
  until(start + leg)
  assert.match(portHint(game), /North station/)
  const deck = lift.z + cfg.car_length_m / 2 + cfg.gallery_m / 2
  until(start + leg + 2, 0, () => game.position.z > deck + 0.25)
  assert.ok(Math.abs(game.position.z - deck) < 1)
  until(start + leg + 7, Math.PI / 2, () => game.position.x > lift.x + 0.36)
  assert.match(portHint(game), /Bank lift.*Walk aboard/)
  until(start + leg + 10, 0, () => game.position.z > lift.z + 0.22)
  assert.ok(Math.abs(game.position.z - lift.z) < 1)
  until(4 * leg - lift.phase + 0.1)
  assert.ok(Math.abs(game.position.y) < 0.01)
  assert.match(portHint(game), /North quay/)
  assert.ok(nearestPort(game.position).p.z < lift.z)
  until(4 * leg - lift.phase + 3, 0, () => game.position.z > lift.z - 9)
  assert.ok(game.position.z < lift.z - 7)
})

test('entire cabin sweeps stay clear of static solids across long and short reaches', () => {
  const services = new Set()
  const halfWidth = cfg.car_width_m / 2
  // Exclude exact contact at boarding thresholds and the passenger floor.
  const inset = 0.001
  for (const port of portsNear(0, 0, 8500)) {
    services.add(port.lines.length)
    for (const line of port.lines) {
      const north = Math.min(line.z, line.z + line.run)
      const south = Math.max(line.z, line.z + line.run)
      // Conservative for the incline because its path rises monotonically.
      const bounds = new Box3(
        new Vector3(line.x - halfWidth, line.y, north - line.length / 2),
        new Vector3(line.x + halfWidth, line.y + line.rise + cabin.roof, south + line.length / 2),
      ).expandByScalar(-inset)
      assert.ok(
        !port.contacts.some(({ box }) => bounds.intersectsBox(box)),
        line.kind + ' blocked at ' + port.x + ', ' + port.z,
      )
    }
  }
  assert.deepEqual(services, new Set([2, 4]))
})

test('garden cards and instanced fittings regenerate with finite bounds for the same site', () => {
  const p = near()
  function generate() {
    const shell = new PortShell()
    const garden = new PortGarden()
    const mesh = portModel(p, garden, shell)
    const leaves = garden.build()
    assert.ok(leaves.instanceCount > 0)
    assert.ok(leaves.boundingSphere.radius > 0 && Number.isFinite(leaves.boundingSphere.radius))
    for (const name of ['rootTile', 'spanLight', 'axis']) {
      const attr = leaves.getAttribute(name)
      assert.equal(attr.count, leaves.instanceCount)
      assert.ok(attr.array.every(Number.isFinite))
    }
    for (const transforms of shell.fittings) {
      assert.ok(transforms.length > 0)
      assert.ok(transforms.every((transform) => transform.determinant() > 0))
    }
    mesh.dispose()
    leaves.dispose()
    return [leaves.getAttribute('rootTile').array, shell.fittings]
  }
  assert.deepEqual(generate(), generate())
})

test('replanting a terrace leaves subsequent seeded facade details in place', () => {
  const stream = new Rng(12345),
    reference = new Rng(12345)
  orchard(new PortShell(), new PortGarden(), 0, 80, 0, 234, stream)
  // Pass IV used twelve crown heights and three hanging lengths on each tree.
  for (let i = 0; i < 2 * (12 + 3); i++) reference.next()
  assert.equal(stream.state, reference.state)
})
