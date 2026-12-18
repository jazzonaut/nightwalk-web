// Blue Hour equipment handoffs, movement, reconnaissance and distraction.
import { opening } from '../src/core/contracts.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector3 } from 'three'
import { Game } from '../src/core/game.ts'
import { blueHour, blacklist, contracts, validateBlueHour, tools } from '../src/core/config.ts'
import { blocked, cable } from '../src/core/routing.ts'
import { sessionChoices } from '../src/ui/session-actions.ts'

function deploy() {
  const g = new Game(0)
  g.startDeployment(opening())
  return g
}

function aim(g, point) {
  const axis = point.clone().sub(g.eye).normalize()
  g.yaw = Math.atan2(-axis.x, -axis.z)
  g.pitch = Math.asin(axis.y)
}

test('every field tool is on the first wheel page and raised optics hand off to utilities', () => {
  const g = deploy()
  assert.deepEqual(g.availableTools, ['Rifle', 'Binoculars', 'Spotlight', 'Zipline', '', 'Decoy'])
  for (const item of g.availableTools) {
    assert.equal(g.tool, item)
    assert.equal(
      sessionChoices(g)
        .items.slice(0, 7)
        .filter((item) => item.command === 'equip').length,
      g.availableTools.length - 1,
    )
    assert.equal(g.light, item === 'Spotlight')
    g.wheel(1)
  }
  g.click(true)
  g.key('KeyQ')
  g.tick(1 / 60)
  sessionChoices(g)
    .items.find((item) => item.label === 'Equip Zipline')
    .run()
  assert.equal(g.range.zoom, 1)
  assert.equal(g.range.scoped, false)
  assert.equal(g.range.overclock, false)
  g.key('KeyF')
  assert.equal(g.range.armed, false)
})

test('two manual anchors, aimed attachment, powered travel, jump and restart use the city cable', () => {
  const g = deploy()
  g.tool = 'Zipline'
  const start = new Vector3(-301, 98.75, 201.001)
  aim(g, start)
  g.click()
  assert.deepEqual(g.anchor.point, start)
  assert.equal(g.cables.length, 0)
  aim(g, new Vector3(-301, 101, 179))
  const dest = g.preview()
  assert.ok(dest.valid && dest.path.length > 2)
  g.click()
  assert.deepEqual(g.cables[0], dest.path)
  assert.equal(g.riddenCable, undefined)
  aim(g, start)
  const action = sessionChoices(g).items.find((item) => item.label === 'Attach to cable')
  assert.ok(action)
  action.run()
  assert.equal(g.riddenCable, g.cables[0])
  g.keys.add('KeyW')
  for (let i = 0; i < 100; i++) g.tick(1 / 60)
  assert.ok(g.position.z < 200)
  assert.ok(g.rideSpeed > 0)
  g.key('Space')
  g.tick(1 / 60)
  assert.equal(g.riddenCable, undefined)
  assert.ok(g.velocity.y > 0)
  g.key('KeyR')
  assert.equal(g.cables.length, 0)
  assert.equal(g.lastCable, undefined)
})

test('deployment cables respect the same rooftop cabinet as the player', () => {
  const g = deploy()
  const site = contracts.sites.find((site) => site.cabinet_m)
  g.assignment = { ...g.assignment, site, posts: [] }
  g.startDeployment(g.assignment)
  g.tool = 'Zipline'
  const run = g.range.deployment
  const centre = run.cabinet.getCenter(new Vector3())
  g.position.copy(centre)
  g.position.z += 3
  g.position.y = site.start_m[1]
  aim(g, centre)
  const hit = g.preview()
  assert.ok(Math.abs(hit.point.z - run.cabinet.max.z) < 1e-6)
  assert.deepEqual(hit.normal.toArray(), [0, 0, 1])

  const across = cable(
    centre.clone().add(new Vector3(0, 0, 3)),
    centre.clone().sub(new Vector3(0, 0, 3)),
  )
  assert.ok(blocked(g.world, across, undefined, undefined, run.solids))
  const behind = centre.clone().sub(new Vector3(0, 0, 1))
  behind.y = g.eye.y
  g.cables.push(
    cable(behind.clone().add(new Vector3(-3, 0, 0)), behind.clone().add(new Vector3(3, 0, 0))),
  )
  aim(g, g.cables[0][Math.floor(g.cables[0].length / 2)])
  assert.equal(g.hoveredCable, undefined)

  const start = g.position.clone()
  g.riddenCable = across
  g.rideIndex = (across.length - 1) / 2
  g.attachTime = tools.zipline.attach_transition_duration
  g.tick(1 / 60)
  assert.equal(g.riddenCable, undefined)
  assert.deepEqual(g.position, start)
})

test('prisms stay in Silence and cannot carry into a Blacklist session', () => {
  for (const session of ['deployment', 'surveillance', 'practice', 'duel']) {
    const game = new Game(0, session)
    const initial = game.tool
    game.tool = 'Prism'
    assert.equal(game.tool, initial)
    assert.ok(!game.availableTools.includes('Prism'))
    assert.ok(!sessionChoices(game).items.some((item) => /prism/i.test(item.label)))
  }

  const g = new Game(0)
  g.tool = 'Prism'
  assert.equal(g.tool, 'Prism')
  g.pitch = -1
  g.click()
  assert.equal(g.prisms.length, 1)
  aim(g, g.prisms[0].p)
  g.key('KeyE')
  assert.ok(g.viewPrism)
  g.startDeployment()
  assert.equal(g.viewPrism, undefined)
  assert.equal(g.prisms.length, 0)
  assert.equal(g.tool, 'Rifle')
})

test('a thrown distraction attracts the patrol on impact and expires', () => {
  const g = deploy(),
    run = g.range.deployment
  g.position.fromArray(blueHour.observer_m)
  g.tick(1 / 60)
  g.tool = 'Decoy'
  const log = []
  g.range.events.subscribe((e) => log.push(e))
  // Aim beyond the lip at a lower facade across the street.
  g.yaw = -0.3
  g.pitch = -0.3
  g.click()
  for (let i = 0; i < 600 && !g.decoys.length; i++) g.tick(1 / 60)
  assert.equal(log.at(-1)?.kind, 'decoy')
  assert.equal(run.watch.patrol.gesture, 'listen')
  assert.equal(run.watch.patrol.speed, 0)
  assert.equal(g.mode, 'blacklist')
  for (let i = 0; i <= tools.decoy.duration_s * 60; i++) g.tick(1 / 60)
  assert.equal(g.decoys.length, 0)
  g.tick(1 / 60)
  assert.notEqual(run.watch.patrol.gesture, 'listen')
})

test('optics respect separate zoom limits, blocked tracks and guard facing', () => {
  const g = deploy(),
    watch = g.range.watch
  const guard = watch.patrol
  g.tool = 'Binoculars'
  g.click(true)
  for (let i = 0; i < 20; i++) g.wheel(1)
  assert.equal(g.range.power, blueHour.recon_zoom_min)
  aim(g, guard.position.clone().add(new Vector3(0, 1.2, 0)))
  guard.yaw = Math.atan2(g.position.x - guard.position.x, g.position.z - guard.position.z)
  g.click()
  watch.aim(g)
  assert.ok(guard.identified && guard.visible && guard.facingObserver)
  assert.equal(guard.seesGlint, false)
  g.tool = 'Rifle'
  assert.equal(g.range.power, blacklist.zoom_min)
  watch.aim(g)
  assert.equal(guard.seesGlint, true)
  g.world.hit = (origin, dir) => origin.clone().addScaledVector(dir, 1)
  watch.aim(g)
  assert.equal(guard.visible, false)
  assert.equal(guard.seesGlint, false)
  assert.ok(guard.identified)
  for (const change of [
    { recon_zoom_min: 0 },
    { recon_zoom_max: 1 },
    { forecast_s: 0 },
    { guard_half_angle_rad: Math.PI },
  ])
    assert.throws(() => validateBlueHour({ ...blueHour, ...change }), RangeError)
})
