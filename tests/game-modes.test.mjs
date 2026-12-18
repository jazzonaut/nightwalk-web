// Mode selection, session setup and legacy preference migration.
import { opening } from '../src/core/contracts.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { Game } from '../src/core/game.ts'
import { gameModes, modeIds, sessions } from '../src/core/game-modes.ts'
import {
  blacklist,
  blueHour,
  difficulties,
  tools,
  validateDecoy,
  validateBlacklist,
} from '../src/core/config.ts'
import { defaults, normalizeSettings } from '../src/ui/preferences.ts'

test('Silence is the default and old numeric mode choices cannot select a new mode', () => {
  assert.deepEqual(modeIds, ['silence', 'blacklist'])
  assert.equal(defaults.mode, 'silence')
  assert.equal(new Game().mode, 'silence')
  for (const mode of [0, 1, null, 'missing', 'toString', ['blacklist'], ...modeIds]) {
    const prefs = { ...defaults, mode }
    normalizeSettings(prefs)
    assert.equal(prefs.mode, mode === 'blacklist' ? 'blacklist' : 'silence')
  }
})

test('each registered session has exactly one parent mode and starts with its own equipment', () => {
  const registered = []
  for (const mode of modeIds) {
    const { primary, training } = gameModes[mode]
    for (const session of [primary, ...training]) {
      registered.push(session)
      const g = new Game(2, session)
      assert.equal(g.mode, mode)
      assert.equal(g.session, session)
      assert.equal(g.canFly, mode === 'silence')
      assert.equal(g.walkingOnly, mode === 'blacklist' && session !== 'deployment')
      assert.equal(g.difficulty, difficulties[2])
      assert.equal(g.availableTools, sessions[session].tools)
      assert.equal(g.tool, g.availableTools[0])
      assert.equal(!!g.range, mode === 'blacklist')
      assert.equal(!!g.range?.roaming, session === 'deployment')
      assert.equal(!!g.range?.surveillance, session === 'surveillance')
      assert.equal(!!g.range?.duel, session === 'duel')
    }
  }
  assert.deepEqual(registered.sort(), Object.keys(sessions).sort())
})

test('Blacklist ends active flight and blocks flight controls in every session', () => {
  for (const start of [
    (g) => g.startDeployment(),
    (g) => g.startRange(),
    (g) => g.startRange(true),
    (g) => g.startSurveillance(),
  ]) {
    const g = new Game()
    g.key('Tab')
    assert.ok(g.flight)
    g.velocity.y = 10
    start(g)
    assert.equal(g.flight, false)
    assert.equal(g.velocity.y, 0)
    g.key('KeyV')
    g.key('Tab')
    assert.ok(!g.canFly)
    assert.equal(g.flight, false)
    g.flight = true
    assert.equal(g.flight, false)
  }
})

test('deployment owns decoy capacity and lifetime and resets both on restart', () => {
  const g = new Game(0, 'deployment')
  g.key('KeyE')
  const run = g.range.deployment
  for (let i = 0; i <= tools.decoy.max_active; i++) run.lure(g.position.clone().setX(i), g.time)
  assert.equal(g.decoys.length, tools.decoy.max_active)
  assert.equal(g.decoys.at(-1).p.x, 1)
  run.tick(g, tools.decoy.duration_s)
  assert.deepEqual(g.decoys, [])
  run.lure(g.position, g.time)
  g.startDeployment()
  assert.deepEqual(g.decoys, [])
  for (const change of [
    { max_active: 0 },
    { max_active: 1.5 },
    { duration_s: 0 },
    { duration_s: Infinity },
    { speed_mps: 0 },
    { loft: 1 },
    { release_drop_m: -1 },
    { pulse_s: 0 },
    { ripple_m: Infinity },
  ])
    assert.throws(() => validateDecoy({ ...tools.decoy, ...change }), RangeError)
})

test('each higher Blacklist level reduces actual warning windows and increases contract awards', () => {
  let lastNotice = Infinity,
    lastLock = Infinity,
    lastDrone = 0,
    lastPoints = 0,
    lastSpeed = 0
  for (const [index, level] of difficulties.entries()) {
    const game = new Game(index, 'deployment', { fixed: opening() })
    const run = game.range.deployment
    const dt = 1 / 60
    const guard = run.watch.patrol
    const axis = guard.position.clone().sub(game.eye)
    axis.y += 1
    game.yaw = Math.atan2(-axis.x, -axis.z)
    game.pitch = Math.asin(axis.y / axis.length())
    guard.yaw = Math.atan2(-axis.x, -axis.z)
    game.click(true)
    let notice, tracking, locked
    for (let frame = 0; frame < 300; frame++) {
      game.tick(dt)
      if (run.security.patrol.outgoing) notice ??= frame
      if (run.overwatch.mind.action === 'tracking') tracking ??= frame
      if (run.overwatch.mind.action === 'committed') {
        locked = frame
        break
      }
    }
    assert.ok(notice > 0 && notice < lastNotice)
    assert.ok(locked > tracking && locked - tracking < lastLock)
    lastNotice = notice
    lastLock = locked - tracking

    game.key('KeyR')
    assert.equal(game.difficulty, level)
    const fresh = game.range.deployment
    fresh.drone.direction.subVectors(game.eye, fresh.drone.origin).normalize()
    fresh.drone.tick(game, [], dt)
    assert.ok(fresh.drone.progress > lastDrone)
    lastDrone = fresh.drone.progress
    const start = fresh.watch.principal.position.clone()
    start.y += 1
    start.z += 2
    assert.ok(fresh.contact(start, start.clone().set(0, 0, -3), 1) <= 1)
    fresh.confirm()
    game.position.set(-301, 0, 305)
    for (let i = 0; i < 420; i++) game.tick(dt)
    assert.ok(fresh.points > lastPoints)
    const { target, unseen, clean } = blueHour.points
    assert.equal(fresh.points, (target + unseen + clean) * level.blacklist.score_scale)
    lastPoints = fresh.points
    game.startRange()
    assert.ok(game.range.patrolSpeed > lastSpeed)
    lastSpeed = game.range.patrolSpeed
  }
})

test('Blacklist has free anchors with the selected reach and cable limit', () => {
  for (const [index, level] of difficulties.entries()) {
    const game = new Game(index, 'deployment', { fixed: opening() })
    game.tool = 'Zipline'
    game.pitch = -1
    assert.equal(game.preview().range, tools.zipline.max_distance * level.range)
    game.click()
    assert.ok(game.anchor)
    assert.equal(game.cost(tools.zipline.placement_cost), 0)
    if (Number.isFinite(level.lines)) {
      for (let i = 0; i < level.lines; i++) game.cables.push([game.position.clone(), game.eye])
      assert.equal(game.preview().reason, 'Cable limit')
    }
  }
})

test('invalid Blacklist level multipliers cannot skip warnings or stall movement', () => {
  const levels = blacklist.levels
  for (const change of [
    { aim_time_scale: 0 },
    { detection_time_scale: 0.001 },
    { patrol_speed_scale: Infinity },
    { score_scale: -1 },
  ]) {
    assert.throws(
      () =>
        validateBlacklist({
          ...blacklist,
          levels: { ...levels, architect: { ...levels.architect, ...change } },
        }),
      RangeError,
    )
  }
})
