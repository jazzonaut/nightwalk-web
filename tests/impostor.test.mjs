// Seeded lookalikes, optical evidence and live contract outcomes.
import assert from 'node:assert/strict'
import test from 'node:test'
import { Game, timestep } from '../src/core/game.ts'
import { offers, opening } from '../src/core/contracts.ts'
import { blueHour, contracts, validateBlueHour } from '../src/core/config.ts'
import { BlueHour } from '../src/core/blue-hour.ts'

function deploy(guards = 2, seed = 12345) {
  const game = new Game(0)
  game.startDeployment({
    ...opening(),
    objective: 'impostor',
    guards,
    seed,
    posts: [],
    drone: false,
    arrival_s: 4,
  })
  return game
}

function aim(game, person) {
  const axis = person.position.clone().sub(game.eye)
  axis.y += person.height / 2
  game.yaw = Math.atan2(-axis.x, -axis.z)
  game.pitch = Math.asin(axis.y / axis.length())
}

function until(game, gesture) {
  const watch = game.range.watch
  for (let i = 0; i < 40 / timestep; i++) {
    if (watch.principal.gesture === gesture) return
    watch.tick(game, timestep)
  }
  assert.fail('Missing gesture ' + gesture)
}

test('the second follow-up offers a reproducible puzzle with three possible aliases and positions', () => {
  const game = new Game(0)
  const [first] = offers(game, undefined, 1, 42)
  assert.equal(first.objective, 'standard')
  const jobs = offers(game, first, 2, 42)
  assert.deepEqual(
    jobs.map((job) => job.objective),
    ['standard', 'impostor'],
  )
  const labels = new Set(),
    positions = new Set()
  for (let seed = 1; seed <= 32; seed++) {
    const job = { ...jobs[1], seed, arrival_s: 0 }
    const watch = new BlueHour(job)
    const label = watch.label(watch.principal)
    labels.add(label)
    positions.add(watch.principal.x)
    const retry = new BlueHour(job)
    assert.equal(retry.label(retry.principal), label)
    assert.deepEqual(retry.principal.position, watch.principal.position)
  }
  assert.equal(labels.size, 3)
  assert.equal(positions.size, 3)
  assert.throws(() => validateBlueHour({ ...blueHour, window_m: blueHour.meeting_m }), RangeError)
  assert.throws(
    () => validateBlueHour({ ...blueHour, escort_gap_m: blueHour.identify_radius_m }),
    RangeError,
  )
})

test('only binocular evidence on the same person resolves the identity, in either order', () => {
  for (const reverse of [false, true]) {
    const game = deploy(3)
    const run = game.range.deployment
    const { watch } = run
    const { principal, impostor } = watch
    const [partner, caller] = impostor.doubles
    game.tool = 'Binoculars'
    game.range.equipOptics(true)
    aim(game, principal)
    game.click()
    assert.equal(principal.identified, false)
    game.click(true)
    if (reverse) until(game, 'phone')
    for (const person of [principal, partner, caller]) {
      aim(game, person)
      game.click()
      assert.equal(person.identified, true)
      assert.match(watch.label(person), /^Suspect [ABC]$/)
    }
    assert.equal(run.bonusEarned, false)
    until(game, reverse ? 'speak' : 'phone')
    for (const person of [partner, caller]) {
      aim(game, person)
      game.click()
    }
    assert.equal(watch.confirmed, false)
    assert.match(impostor.notes(partner), /Talk$/)
    assert.match(impostor.notes(caller), /Call$/)
    aim(game, principal)
    game.click()
    assert.equal(watch.label(principal), principal.name)
    assert.equal(run.bonusEarned, true)
    assert.match(impostor.notes(principal), /Talk .*Call/)
  }
})

test('hitting either double fails once, charges the bank and preserves the next offers', () => {
  for (const guards of [1, 2, 3]) {
    const game = deploy(guards)
    const run = game.range.deployment
    const target = run.watch.impostor.doubles[guards % 2]
    assert.equal(run.guards.length, guards)
    assert.ok(run.guards.every((g) => !run.watch.impostor.suspects.includes(g.observer.person)))
    game.streak = 2
    game.score = contracts.escape_penalty * 2
    const bank = game.score
    aim(game, target)
    game.click(true)
    game.click()
    for (let i = 0; i < 60; i++) game.tick(timestep)
    assert.equal(run.phase, 'failure')
    assert.equal(run.struck, target)
    assert.ok(run.wrongSuspect && target.down && run.clean)
    assert.ok(run.replay.distance > 0)
    assert.ok(run.penalty > 0)
    assert.equal(game.score, bank - run.penalty)
    assert.equal(game.streak, 0)
    assert.equal(game.cleared, 0)
    assert.equal(run.choices.length, 2)
    game.key('KeyE')
    assert.equal(game.range.deployment.phase, 'active')
  }
})

test('a correct deduction without logging starts normal pursuit without the identity award', () => {
  const game = deploy()
  const run = game.range.deployment
  aim(game, run.watch.principal)
  game.click(true)
  game.click()
  for (let i = 0; i < 60; i++) game.tick(timestep)
  assert.ok(run.escaping)
  assert.equal(run.bonusEarned, false)
  assert.equal(run.wrongSuspect, false)
  assert.equal(run.points, 0)
})

test('both formations can be identified and completed from every surveyed venue', () => {
  const game = new Game(0)
  const seeds = []
  const starts = new Set()
  for (let seed = 1; seed <= 32; seed++) {
    const watch = new BlueHour({ ...opening(), objective: 'impostor', seed })
    const side = watch.impostor.doubles[1].x
    if (!starts.has(side)) seeds.push(seed)
    starts.add(side)
  }
  assert.equal(seeds.length, 2)
  for (const site of contracts.sites)
    for (const seed of seeds) {
      game.startDeployment({
        ...opening(),
        site,
        seed,
        objective: 'impostor',
        guards: 3,
        posts: [],
        drone: false,
      })
      const run = game.range.deployment
      const { watch } = run
      game.tool = 'Binoculars'
      game.range.equipOptics(true)
      game.click(true)
      for (const gesture of ['speak', 'phone']) {
        until(game, gesture)
        aim(game, watch.principal)
        game.click()
        assert.equal(watch.focused?.index, 0, site.name + ' ' + gesture + ' ' + seed)
      }
      assert.ok(watch.confirmed)
      game.tool = 'Rifle'
      game.range.equipOptics(false)
      game.click()
      for (let i = 0; i < 120 && !run.escaping; i++) game.tick(timestep)
      assert.ok(run.escaping, site.name)
      game.position.set(-301, 0, 305)
      for (let i = 0; i < 600 && run.phase === 'active'; i++) game.tick(timestep)
      assert.equal(run.phase, 'success', site.name)
      assert.ok(run.bonusEarned)
      assert.equal(game.score, run.points)
    }
})

test('a retreat suspends the exchange and preserves the log through regrouping', () => {
  const game = deploy()
  const run = game.range.deployment
  const { watch } = run
  game.tool = 'Binoculars'
  game.range.equipOptics(true)
  game.click(true)
  aim(game, watch.principal)
  game.click()
  const note = watch.impostor.notes(watch.principal)
  assert.match(note, /Talk/)
  game.range.events.publish({
    kind: 'near-pass',
    source: 'player',
    shot: 1,
    actor: 0,
    time: game.time,
    position: watch.principal.position,
  })
  let inside = false
  for (let i = 0; i < 60 / timestep; i++) {
    game.tick(timestep)
    if (watch.principal.sheltered) {
      inside = true
      assert.ok(watch.impostor.doubles.every((person) => person.gesture === 'brace'))
    }
    if (run.security.lastChance && watch.principal.gesture === 'phone') break
  }
  assert.ok(inside && run.security.lastChance)
  assert.equal(watch.impostor.notes(watch.principal), note)
  aim(game, watch.principal)
  game.click()
  assert.equal(watch.confirmed, true)
})
