import {
  regularProp,
  teaHats,
  walkingOutfit,
  commuterKit,
  freeHands,
  isStreetLook,
} from '../src/render/outfits.ts'
import { jacketLooks, commuterLooks } from '../src/render/models/street-tailoring.ts'
import { walkingModel, regular, regulars } from '../src/core/wardrobe.ts'
import { Game } from '../src/core/game.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector3 } from 'three'
import {
  Walker,
  FootTraffic,
  footways,
  safeToCross,
  validateCrowd,
} from '../src/core/foot-traffic.ts'
import { cycleLinks, seedRiders } from '../src/core/cycles.ts'
import { sidewalkTop } from '../src/core/crosswalks.ts'
import { scenery, roadTraffic, worldgen } from '../src/core/config.ts'
import { signalAspect, Node } from '../src/core/lanes.ts'
import {
  banksAt,
  bridgeDistance,
  junctionOffset,
  shoreDistance,
  touchesChannel,
} from '../src/core/waterways.ts'
import { Obstacles } from '../src/core/obstacles.ts'
import { passingSide } from '../src/core/foot-traffic-walker.ts'

test('a short segment crossing signed tile boundaries finds the first footprint in travel order', () => {
  const field = new Obstacles()
  field.add(1, -7, 0.1, 0.1)
  field.add(-1, -9, 0.1, 0.1)
  const a = { x: -2, z: -10 },
    b = { x: 2, z: -6 }
  assert.equal(field.hit(a, b, 0.35)?.x, -1)
  assert.equal(field.hit(b, a, 0.35)?.x, 1)
  assert.equal(field.hit(a, { x: 2, z: -10 }, 0.35), undefined)
  assert.equal(field.hit(a, a, 0.35), undefined)
  const p = { x: -1, z: -9 }
  assert.equal(field.hit(p, p, 0.35)?.x, -1)
})

test('indexed cyclist positions match arc length interpolation through the seam', () => {
  for (const link of cycleLinks(-128, 64, 85)) {
    for (const t of [-100, -0.001, 0, 172.5, 500]) {
      for (const rider of seedRiders(link, t)) {
        const s = ((rider.travel % link.length) + link.length) % link.length
        const i = link.points.findLastIndex((p) => p.s <= s)
        const a = link.points[i],
          b = link.points[i + 1] ?? link.points[0]
        const u = (s - a.s) / ((link.points[i + 1]?.s ?? link.length) - a.s)
        for (const axis of ['x', 'z'])
          assert.ok(Math.abs(rider[axis] - (a[axis] + (b[axis] - a[axis]) * u)) < 1e-10)
      }
    }
  }
})

test('cyclist slots are repeatable, separated, face along their travel and honour density', () => {
  const links = [...cycleLinks(0, 0, 140)]
  const riders = () =>
    links.flatMap((l) => [...seedRiders(l, 0)]).filter((p) => !p.robot && Math.hypot(p.x, p.z) < 90)
  const count = riders().length
  assert.ok(count >= 10)
  assert.ok(
    links.some((l) => !l.avenue && [...seedRiders(l, 0)].filter((p) => !p.robot).length >= 2),
  )
  for (const link of links)
    for (let t = 0; t < roadTraffic.cycle_seconds; t += 0.37) {
      const a = [...seedRiders(link, t)],
        b = [...seedRiders(link, t + 0.001)]
      for (const [i, p] of a.entries()) {
        const q = b[i]
        assert.ok((q.x - p.x) * Math.sin(p.yaw) + (q.z - p.z) * Math.cos(p.yaw) > 0)
        for (const r of a.slice(i + 1)) assert.ok(Math.hypot(r.x - p.x, r.z - p.z) > 1.2)
      }
    }
  const original = scenery.street.cyclist_density
  try {
    scenery.street.cyclist_density = 0
    assert.equal(riders().length, 0)
    scenery.street.cyclist_density = 2
    assert.ok(riders().length > count)
  } finally {
    scenery.street.cyclist_density = original
  }
  for (const edit of [
    { walking_speed: 0 },
    { pace_variation: 1 },
    { regular_fraction: 1.1 },
    { height_variation: 1 },
    { build_variation: -1 },
    { umbrella_fraction: 0.8, phone_fraction: 0.5 },
    { pedestrian_coats: [] },
    { curb_wait_seconds: -1 },
    { cycle_spacing_m: 0 },
    { pavement_spacing_m: -1 },
    { cyclist_density: Infinity },
  ]) {
    assert.throws(() => validateCrowd({ ...scenery.street, ...edit }), RangeError)
  }
})

test('riverwalks hug the paved banks, turn off at openings and stop at bridges and canal mouths', () => {
  const junction = junctionOffset(0)
  const { quay_width: width } = worldgen.waterways
  for (const eye of [
    new Vector3(45, 0, -70),
    new Vector3(junction, 0, banksAt(0, junction).high),
  ]) {
    const { points } = footways(eye, 150)
    let stops = 0,
      access = 0
    for (const p of points.values()) {
      if (p.visit === 'riverwalk') {
        stops++
        assert.ok(shoreDistance(p.x, p.z + Math.cos(p.face)) < shoreDistance(p.x, p.z))
      }
      if (p.edges.some((e) => e.quay) && p.edges.some((e) => !e.quay)) access++
      for (const { to, quay } of p.edges) {
        if (!quay) continue
        for (let i = 0; i <= 8; i++) {
          const x = p.x + ((to.x - p.x) * i) / 8,
            z = p.z + ((to.z - p.z) * i) / 8
          assert.ok(bridgeDistance(x) >= -1e-6)
          const dry = shoreDistance(x, z)
          assert.ok(dry > 1 && dry <= width + 1)
        }
      }
    }
    assert.ok(stops > 0 && access > 0)
  }
})

test('riverwalk pedestrians move and retain their identity as the camera crosses a chunk', () => {
  const g = new Game()
  const traffic = g.street.traffic
  g.position.set(45, 1, -70)
  g.world.update(g.position)
  traffic.tick(1 / 60, g.position)
  const walkers = traffic.foot.walkers.filter(
    (w) => w.edge?.quay && w.p.distanceTo(g.position) < 40,
  )
  assert.ok(walkers.length > 0)
  const start = walkers.map((w) => w.p.clone())
  for (let i = 0; i < 120; i++) traffic.tick(1 / 60, g.position)
  assert.ok(walkers.some((w, i) => w.p.distanceTo(start[i]) > 1))
  g.position.x += 35
  g.world.update(g.position)
  traffic.tick(1 / 60, g.position)
  for (const w of walkers) {
    assert.ok(traffic.foot.walkers.includes(w))
    assert.ok(shoreDistance(w.p.x, w.p.z) > 1)
    assert.equal(w.p.y, sidewalkTop)
  }
})

test('frontage routes turn corners, cross on stripes and retain their state across a chunk step', () => {
  const origin = new Vector3()
  const { points } = footways(origin, 150)
  let crossings = 0
  for (const p of points.values())
    for (const { to, cross, length, quay } of p.edges) {
      assert.ok(length > 0)
      assert.ok(to.edges.some((e) => e.to === p))
      if (quay) {
        assert.ok(!cross)
        assert.ok(to.edges.some((e) => e.to === p && e.quay))
        continue
      }
      assert.equal(
        touchesChannel(
          Math.min(p.x, to.x),
          Math.min(p.z, to.z),
          Math.max(p.x, to.x),
          Math.max(p.z, to.z),
        ),
        false,
      )
      if (cross) {
        crossings++
        assert.equal((p.x + to.x) / 2, cross.walk.x)
        assert.equal((p.z + to.z) / 2, cross.walk.z)
      }
    }
  assert.ok(crossings > 0)
  const sim = new FootTraffic()
  sim.stream(origin)
  const population = sim.walkers.map((w) => w.id)
  assert.equal(new Set(population).size, population.length)
  let turns = 0,
    steps = 0,
    paused = 0
  for (let i = 0; i < 900; i++) {
    sim.tick(0.1, i * 0.1, [])
    for (const w of sim.walkers) {
      assert.ok(Number.isFinite(w.yaw + w.p.x + w.p.z + w.lift + w.reach))
      if (w.edge?.cross && w.p.y === worldgen.roads.road_height) steps++
      else if (!w.edge?.cross) assert.equal(w.p.y, sidewalkTop)
      if (!w.next && w.rest > 0) paused++
      if (w.previous && w.next && w.previous.x !== w.next.x && w.previous.z !== w.next.z) turns++
    }
  }
  assert.ok(turns && steps && paused)
  const near = sim.walkers.filter((w) => w.p.length() < 50).map((w) => [w, w.p.clone(), w.next?.id])
  assert.ok(near.length)
  sim.stream(new Vector3(33, 0, 0))
  for (const [w, p, to] of near) {
    assert.ok(sim.walkers.includes(w))
    assert.ok(w.p.equals(p))
    assert.equal(w.next?.id, to)
  }
})
test('walkers wait for green and a gap in approaching traffic', () => {
  const signal = new Node(0, 0)
  const gate = { walk: { x: 0, z: 13.45, alongX: true, half: 7.5 }, signal }
  const times = Array.from({ length: 60 }, (_, i) => i)
  const green = times.find((t) => signalAspect(signal, 0, t) === 'green')
  const red = times.find((t) => signalAspect(signal, 0, t) === 'red')
  assert.ok(signal.signal)
  assert.equal(safeToCross(gate, red, []), false)
  assert.equal(safeToCross(gate, green, []), true)
  const car = { p: new Vector3(2, 0, 3), yaw: 0, width: 2, length: 4, speed: 10 }
  assert.equal(safeToCross(gate, green, [car]), false)
  car.yaw = Math.PI
  assert.equal(safeToCross(gate, green, [car]), true)
})

test('walkers visit actual fixtures, settle at their destinations and keep walking through intermediate points', () => {
  const g = new Game()
  g.tick(1 / 60)
  const { foot, obstacles, cycles } = g.street.traffic
  const visits = new Set()
  const goals = foot.walkers.map((w) => w.path[0]).filter((p) => p?.visit)
  assert.equal(new Set(goals).size, goals.length)
  const previous = foot.walkers.map((w) => w.p.clone())
  let continuous = false,
    looking = false
  // Allow a full neighbourhood circuit.
  for (let i = 0; i < 30 * 90; i++) {
    const prior = foot.walkers.map((w) => w.from)
    foot.tick(1 / 30, i / 30, [], undefined, cycles.riders)
    cycles.tick(1 / 30, foot.walkers)
    for (const [j, w] of foot.walkers.entries()) {
      const d = Math.hypot(w.p.x - previous[j].x, w.p.z - previous[j].z)
      assert.ok(d < 0.105, 'motion must not snap around furniture')
      previous[j].copy(w.p)
      assert.ok(obstacles.clear(w.p.x, w.p.z, 0.24))
      if (w.from !== prior[j] && w.next && Math.abs(w.reach) > 0.1) continuous = true
      if (Math.abs(w.look) > 0.35) looking = true
      if (!w.next && w.rest > 0) {
        visits.add(w.from.visit)
        assert.equal(w.speed, 0)
        assert.ok(Math.abs(w.lift) < 0.001)
      }
    }
    for (const r of cycles.riders) assert.ok(obstacles.clear(r.x, r.z, 0.25))
  }
  assert.ok(continuous && looking)
  for (const kind of ['shelter', 'kiosk', 'frontage']) assert.ok(visits.has(kind), kind)
})

test('a rider brakes for a player, resumes, leans around bends and survives streaming', () => {
  const g = new Game()
  g.tick(1 / 60)
  const bikes = g.street.traffic.cycles
  // Pick a nearby eastbound rider on a straight, independent of which blocks have piers.
  const rider = bikes.riders
    .filter((r) => Math.abs(r.yaw - Math.PI / 2) < 0.01)
    .sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))[0]
  assert.ok(rider)
  const player = new Vector3(rider.x + 4, sidewalkTop, rider.z)
  const travel = rider.travel
  for (let i = 0; i < 240; i++) bikes.tick(1 / 60, [], player)
  assert.ok(rider.speed < 0.15)
  assert.ok(rider.travel > travel && rider.travel < travel + 3)
  bikes.stream(new Vector3(35, 0, 0), 4, g.street.traffic.obstacles)
  assert.ok(bikes.riders.includes(rider))
  let lean = 0
  for (let i = 0; i < 540; i++) {
    const old = rider.travel
    bikes.tick(1 / 60, [])
    assert.ok(rider.travel >= old && rider.travel - old < 0.1)
    lean = Math.max(lean, Math.abs(rider.lean))
  }
  assert.ok(lean > 0.05)
  assert.ok(rider.travel > travel + 20)
})

test('a pedestrian passes a stationary player without walking through them', () => {
  const walker = new Walker(921, { x: 0, z: 0, id: 'start', edges: [] })
  const end = { x: 0, z: 10, id: 'end', edges: [], visit: 'frontage', face: 0 }
  walker.from.edges.push({ to: end, length: 10 })
  walker.path = [end]
  const player = new Vector3(0, sidewalkTop, 4)
  let closest = Infinity
  for (let i = 0; i < 300; i++) {
    walker.tick(1 / 30, i / 30, [], [], player)
    closest = Math.min(closest, walker.p.distanceTo(player))
  }
  assert.ok(closest > 0.65)
  assert.ok(walker.p.z > 7)
})

test('a seeded street mixes outfits and paces and keeps identities through a dry spell', () => {
  const sim = new FootTraffic()
  sim.stream(new Vector3())
  const cast = sim.walkers.map((w) => w.variant)
  assert.ok(
    new Set(cast.map((v) => Math.floor(v * scenery.street.pedestrian_coats.length))).size >= 8,
  )
  assert.deepEqual(
    new Set(cast.map((v) => walkingModel(v, 1))),
    new Set(['walker', 'stroller', 'commuter']),
  )
  for (const v of cast) {
    const wet = walkingModel(v, 1)
    assert.equal(walkingModel(v, 0), wet === 'walker' ? 'stroller' : wet)
  }
  const repeat = new FootTraffic()
  repeat.stream(new Vector3())
  assert.deepEqual(
    repeat.walkers.map((w) => w.variant),
    cast,
  )
  const speeds = sim.walkers.map((w) => w.tempo)
  assert.ok(Math.min(...speeds) < -0.75 && Math.max(...speeds) > 0.75)
})

test('street walkers share Tea Crescent outfits without replacing regulars or umbrella users', () => {
  const sim = new FootTraffic()
  sim.stream(new Vector3())
  const styles = new Set()
  for (const { variant } of sim.walkers) {
    const outfit = walkingOutfit(variant)
    if (regular(variant)) assert.equal(outfit, regular(variant))
    if (!teaHats.includes(outfit)) continue
    styles.add(outfit)
    assert.equal(walkingOutfit(variant, true), outfit)
    for (const rain of [0, 0.5, 1]) assert.equal(walkingModel(variant, rain), 'stroller')
  }
  assert.deepEqual(styles, new Set(teaHats))
})

test('phone-free commuters retain both styles in the street and at tea counters', () => {
  const styles = new Set()
  let phones = 0
  for (let i = 0; i < 4096; i++) {
    const variant = i / 4096
    const style = walkingOutfit(variant)
    if (!freeHands(style)) {
      if (walkingModel(variant, 0) === 'commuter') phones++
      continue
    }
    styles.add(style)
    assert.equal(walkingOutfit(variant, true), style)
    assert.equal(walkingModel(variant, 1), 'commuter')
    assert.equal(regular(variant), undefined)
  }
  assert.deepEqual(styles, new Set(['chignon', 'pillbox']))
  assert.ok(phones > 0)
})

test('street tailoring matches the walking rig in dry weather and rain', () => {
  const seen = new Set()
  for (let i = 0; i < 4096; i++) {
    const variant = i / 4096
    const look = walkingOutfit(variant)
    if (!look || !isStreetLook(look)) continue
    seen.add(look)
    assert.equal(regular(variant), undefined)
    for (const rain of [0, 0.5, 1]) {
      assert.equal(commuterKit(look), walkingModel(variant, rain) === 'commuter')
    }
  }
  assert.deepEqual(seen, new Set([...jacketLooks, ...commuterLooks]))
  for (const look of seen) {
    const mesh = regularProp(look)
    const { position, normal, color, _rig } = mesh.attributes
    for (const attr of [position, normal, color, _rig]) {
      assert.equal(attr.count, position.count)
      assert.ok(attr.array.every(Number.isFinite))
    }
    assert.ok(_rig.array.every((j) => j === 8 || j === 9))
    assert.ok(_rig.array.includes(9))
    mesh.computeBoundingBox()
    assert.ok(mesh.boundingBox.max.y < 2 && mesh.boundingBox.min.y > 0.7)
    mesh.dispose()
  }
})

test('regulars keep compatible head and torso props when it rains', () => {
  const roles = new Set()
  for (let i = 0; i < 1000; i++) {
    const sample = i / 1000,
      role = regular(sample)
    if (!role) continue
    roles.add(role)
    for (const rain of [0, 0.5, 1])
      assert.equal(walkingModel(sample, rain), role === 'headphones' ? 'commuter' : 'stroller')
  }
  assert.deepEqual(roles, new Set(regulars))
  for (const role of roles) {
    const mesh = regularProp(role)
    mesh.computeBoundingSphere()
    assert.ok(Number.isFinite(mesh.boundingSphere.radius) && mesh.boundingSphere.radius > 0)
    assert.ok(mesh.attributes._rig.array.every((v) => v === 8 || v === 9))
  }
})

test('walkers pass head-on meetings on the right and step away from off-centre obstacles', () => {
  // +1 is the walker's left and -1 its right; the obstacle offset is positive on the left.
  assert.equal(passingSide(0, 0), -1)
  assert.equal(passingSide(0.5, 0), -1)
  assert.equal(passingSide(-0.5, 0), 1)
  // A walker already committed to a side keeps it.
  assert.equal(passingSide(-0.5, -0.6), -1)
  assert.equal(passingSide(0.5, 0.6), 1)
})
