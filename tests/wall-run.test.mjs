// Parkour contacts, launch momentum and camera response on live and controlled city walls.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Box3, Vector3 } from 'three'
import { Game, timestep } from '../src/core/game.ts'
import { actions } from '../src/core/actions.ts'
import { core, physics, validateWallRun } from '../src/core/config.ts'
import { action, bindings, drivingHint, restoreBindings } from '../src/ui/controls.ts'
import { sessionChoices } from '../src/ui/session-actions.ts'

function tick(g, n = 1) {
  for (let i = 0; i < n; i++) g.tick(timestep)
}

function runner(x = 15, y = 10, z = -13.45, yaw = -1.7) {
  const g = new Game(0)
  g.position.set(x, y, z)
  g.yaw = yaw
  g.pitch = -0.1
  g.keys.add(actions.forward)
  g.keys.add(actions.run)
  g.key(actions.wall_run)
  return g
}

test('Parkour has its own remappable toggle, leaving race and respawn alone', () => {
  const saved = { ...bindings }
  try {
    assert.equal(action('KeyP'), actions.wall_run)
    assert.equal(action('KeyR'), actions.race)
    restoreBindings({ KeyP: 'KeyJ' })
    assert.equal(drivingHint('wall_run'), 'J Parkour')
    const g = runner()
    const toggle = sessionChoices(g).items.find((a) => a.command === 'wall_run')
    assert.equal(toggle.shortcut, 'J')
    toggle.run()
    assert.ok(!g.wallRun.enabled)
    tick(g)
    assert.ok(!g.wallRun.active)
  } finally {
    Object.assign(bindings, saved)
  }
})

test('sprint catches either side, banks into the wall and jumps clear with forward momentum', () => {
  for (const sign of [-1, 1]) {
    const g = runner(sign < 0 ? 15 : 38, 0, -13.45, sign * 1.72)
    g.ground = true
    const start = g.position.clone()
    tick(g, 24)
    assert.ok(g.wallRun.active && !g.wallRun.climbing)
    assert.equal(g.wallRun.roll * sign, Math.PI / 2)
    assert.ok(Math.abs(g.yaw - (sign * Math.PI) / 2) < 0.02)
    assert.ok((start.x - g.position.x) * sign > 6 && g.position.y > start.y)
    assert.equal(g.thrustTime, 0)
    g.key(actions.jump)
    tick(g)
    assert.ok(!g.wallRun.active && g.wallRun.kick)
    assert.equal(g.velocity.z, physics.wall_run.kick_mps)
    assert.equal(g.velocity.y, physics.wall_run.jump_mps)
    assert.equal(g.velocity.x, -sign * physics.wall_run.speed_mps)
    tick(g, 18)
    assert.ok(g.wallRun.roll * sign < 0 && !g.wallRun.active)
    assert.ok(g.position.z > start.z + 4)
    assert.ok(g.dir.z > 0.3)
  }
})

test('wall runs ease onto the facade, steer in screen space and unwind on release', () => {
  for (const sign of [-1, 1]) {
    const g = runner(sign < 0 ? 15 : 38, 18, -13.45, sign * 1.72)
    let previous = 0
    for (let i = 0; i < 24; i++) {
      tick(g)
      const angle = sign * g.wallRun.roll
      assert.ok(angle >= previous && angle - previous < 0.14)
      previous = angle
    }
    const yaw = g.yaw,
      pitch = g.pitch
    g.look(0.14, 0)
    assert.ok(Math.abs(g.pitch - pitch - sign * 0.14) < 1e-8)
    assert.equal(g.yaw, yaw)
    g.look(0, 0.1)
    assert.ok(Math.abs(g.yaw - yaw + sign * 0.1) < 1e-8)
    g.keys.clear()
    tick(g)
    assert.ok(g.wallRun.roll * sign > 1.55)
    tick(g, 26)
    assert.equal(g.wallRun.roll, 0)
  }
})

test('head-on climb pitches up, then vaults over a low roof through swept movement', () => {
  const g = runner(13.45, 15, 58.6, -Math.PI / 2)
  tick(g, 23)
  assert.ok(g.wallRun.active && g.wallRun.climbing && g.pitch > 0.95)
  tick(g, 18)
  assert.ok(!g.wallRun.active && g.position.y > 23.75)
  // Release forward on the terrace to land instead of catching its next wall.
  g.keys.clear()
  tick(g, 32)
  assert.ok(!g.wallRun.active && g.ground && g.position.y > 23 && g.position.x > 14.5)
  assert.ok(Math.abs(g.pitch + 0.1) < 0.06)
})

test('a jump can start a wall run without sprinting, and opposite walls chain', () => {
  const g = runner(20, 35, -12, -Math.PI / 2)
  g.world.update(g.position)
  g.world.near = [-15, -4].map((z) => ({
    id: 'alley' + z,
    box: new Box3(new Vector3(1, 0, z), new Vector3(62, 100, z + 1)),
  }))
  g.keys.delete(actions.run)
  g.ground = true
  g.key(actions.jump)
  tick(g, 10)
  assert.ok(g.wallRun.active && g.wallRun.side === -1)
  g.key(actions.jump)
  tick(g, 23)
  assert.ok(g.wallRun.active && g.wallRun.side === 1)
  g.keys.clear()
  tick(g)
  assert.ok(!g.wallRun.active)
})

test('camera respects look input and speed effects, flight and rewind release the wall', () => {
  const g = runner()
  tick(g, 9)
  g.look(0.34, 0.08)
  const yaw = g.yaw
  tick(g, 6)
  assert.equal(g.yaw, yaw)
  g.tool = 'Kinesis'
  g.click(true, true)
  tick(g)
  assert.ok(!g.wallRun.active && !g.wallRun.roll)
  const previous = core.graphics.speed_effects
  try {
    core.graphics.speed_effects = false
    const level = runner()
    const heading = level.yaw
    tick(level, 20)
    assert.ok(level.wallRun.active && level.wallRun.roll === 0 && level.yaw === heading)
    level.key(actions.flight)
    tick(level)
    assert.ok(!level.wallRun.active && !level.wallRun.strength)
  } finally {
    core.graphics.speed_effects = previous
  }
})

test('a vertical run times out without immediately reattaching, and walking only stays grounded', () => {
  const g = runner(13.45, 10, -20, -Math.PI / 2)
  tick(g, Math.ceil(physics.wall_run.duration_s / timestep) + 8)
  assert.ok(!g.wallRun.active && g.position.y < 60)
  tick(g, 40)
  assert.ok(!g.wallRun.active && g.velocity.y < 0)
  const walk = runner(15, 0)
  walk.ground = true
  walk.key(actions.grounded)
  tick(walk, 5)
  assert.ok(walk.walkingOnly && !walk.wallRun.active)
})

test('swept wall alignment cannot fling a runner on release, blink or rewind', () => {
  const g = runner(15, 35, -14.08)
  const initial = g.position.z
  tick(g)
  const aligned = g.position.z
  assert.ok(aligned > initial && aligned - initial <= physics.wall_run.speed_mps * timestep + 1e-10)
  assert.equal(g.velocity.z, 0)
  g.keys.clear()
  tick(g, 14)
  assert.ok(!g.wallRun.active)
  assert.equal(g.position.z, aligned)
  assert.equal(g.velocity.x, physics.wall_run.speed_mps)

  const blink = runner(17, 45, -14)
  blink.tool = 'Kinesis'
  tick(blink, 6)
  const before = blink.position.clone()
  blink.click(true)
  assert.ok(before.distanceTo(blink.position) > 2)
  assert.equal(blink.velocity.z, 0)
  assert.ok(!blink.wallRun.active)
  blink.click(true, true)
  tick(blink)
  assert.equal(blink.velocity.z, 0)
  assert.equal(blink.wallRun.roll, 0)
})

test('edge warning follows the facade, late jumps work once and expire', () => {
  const late = runner(38, 40, -12, -Math.PI / 2)
  tick(late)
  assert.ok(late.wallRun.warning > 0.9 && late.wallRun.grip < 1)
  tick(late, 7)
  assert.ok(!late.wallRun.active)
  late.key(actions.jump)
  tick(late)
  assert.equal(late.velocity.z, physics.wall_run.kick_mps)
  late.key(actions.jump)
  tick(late)
  assert.ok(late.velocity.y < physics.wall_run.jump_mps)
  const missed = runner(38, 40, -12, -Math.PI / 2)
  tick(missed, 5 + Math.ceil(physics.wall_run.jump_window_s / timestep))
  missed.keys.clear()
  missed.key(actions.jump)
  tick(missed)
  assert.ok(!missed.wallRun.kick && missed.velocity.z === 0)
})

test('a jump pressed just before contact is buffered unless input is cleared', () => {
  for (const cancel of [false, true]) {
    const g = runner(15, 35, -10.65, -Math.PI / 2)
    g.velocity.set(15, 0, -12)
    g.key(actions.jump)
    tick(g)
    assert.ok(!g.wallRun.active && !g.wallRun.kick)
    if (cancel) {
      g.clearInput()
      g.keys.add(actions.forward)
      g.keys.add(actions.run)
    }
    tick(g, 5)
    assert.equal(g.wallRun.kick, !cancel)
    assert.equal(g.wallRun.active, cancel)
  }
})

test('a climbing kick turns smoothly, then follows a ballistic arc under normal gravity', () => {
  const g = runner(13.45, 12, -21, -Math.PI / 2)
  tick(g, 31)
  const start = g.position.clone()
  const yaw = g.yaw
  g.key(actions.jump)
  tick(g)
  assert.ok(Math.abs(g.yaw - yaw) < 0.04)
  const steps = Math.floor(physics.wall_run.coast_s / timestep)
  tick(g, steps - 1)
  const seconds = steps * timestep
  const height =
    physics.wall_run.jump_mps * seconds -
    (physics.movement.gravity * seconds * (seconds - timestep)) / 2
  assert.ok(Math.abs(g.position.y - start.y - height) < 1e-8)
  assert.ok(Math.abs(g.position.x - start.x + physics.wall_run.kick_mps * seconds) < 1e-8)
  assert.ok(g.dir.x < -0.98 && Math.abs(g.pitch + 0.1) < 0.01)
})

test('wall traversal and kick agree at 30, 60 and 120 frame presentations per second', () => {
  function route(fps) {
    const g = runner(15, 0, -13.45)
    g.ground = true
    for (let frame = 0; frame < fps; frame++) {
      if (frame === fps / 2) g.key(actions.jump)
      g.advance(1 / fps)
    }
    assert.ok(g.wallRun.kick && g.position.x > 30)
    return [...g.position, ...g.velocity, g.yaw, g.wallRun.roll]
  }
  const expected = route(60)
  assert.deepEqual(route(30), expected)
  assert.deepEqual(route(120), expected)
})

test('a street run tucks inside the pier and clears the projecting booth sign', () => {
  const g = runner(15, 0)
  g.ground = true
  tick(g, 10)
  assert.ok(g.position.z < -12.7 && g.wallRun.active)
  tick(g, 17)
  assert.ok(g.position.z > -11.4 && g.wallRun.active)
  const time = 27 * timestep
  const height =
    physics.wall_run.rise_mps * time -
    (physics.movement.gravity * physics.wall_run.gravity_fraction * time ** 2) / 2
  assert.ok(Math.abs(g.position.y - height) < 1e-8)
})

test('reject unsafe parkour ranges and angles', () => {
  for (const patch of [
    { offset_m: physics.body.radius },
    { reach_m: 1 },
    { climb_cone_deg: 90 },
    { look_up_deg: 89 },
    { bank_deg: 90.01 },
    { gravity_fraction: 2 },
    { coast_s: 10 },
    { jump_window_s: physics.wall_run.coast_s },
    { pulse_s: 0 },
    { ease_s: NaN },
  ]) {
    assert.throws(() => validateWallRun({ ...physics.wall_run, ...patch }), RangeError)
  }
})
