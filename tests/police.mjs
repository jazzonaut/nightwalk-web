// Chrome check for a live pursuit, aircraft, marked patrols and the end of dispatch.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { openLiveGame } from './live-game.mjs'

const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await openLiveGame(page)
  for (const name of ['New game', 'Blacklist', 'Deploy'])
    await page.getByRole('button', { name, exact: true }).click()
  await page.locator('#range-hud').waitFor()
  await page.evaluate(async () => {
    const { opening } = await import('/src/core/contracts.ts')
    const game = window.liveGame
    game.startDeployment({ ...opening(), drone: false, posts: [] })
    const run = game.range.deployment
    window.facePoint = (point, y = 0) => {
      const d = point.clone().sub(game.eye)
      d.y += y
      game.yaw = Math.atan2(-d.x, -d.z)
      game.pitch = Math.asin(d.y / d.length())
    }
    window.facePoint(run.watch.principal.position, 1.2)
    game.click(true)
    game.click()
    for (let i = 0; i < 600 && run.police.level < 3; i++) game.tick(1 / 60)
    if (!run.escaping || !run.police.helicopter) throw Error('No air response')
    window.facePoint(run.police.helicopter.position)
  })
  const response = page.locator('.mission-display .response')
  await response.waitFor({ timeout: 5000 })
  assert.match(await response.innerText(), /★★★/)
  await page.waitForTimeout(450)
  await page.screenshot({ path: 'artifacts/police-air.jpg' })
  await page.evaluate(() => {
    const g = window.liveGame
    const run = g.range.deployment
    // Isolate the street response from the two rooftop rifles during the longer drive.
    for (const observer of run.security.observers) {
      observer.standDown()
      observer.person.sheltered = true
    }
    for (let i = 0; i < 900; i++) {
      g.tick(1 / 60)
      const unit = run.police.units[3]
      if (unit?.route.cable && unit.person.position.y < g.position.y + 13) {
        window.facePoint(unit.person.position, 0)
        return
      }
    }
    throw Error('No helicopter insertion')
  })
  await page.waitForTimeout(150)
  await page.screenshot({ path: 'artifacts/police-rappel.jpg' })
  await page.evaluate(() => {
    const g = window.liveGame
    const unit = g.range.deployment.police.units[3]
    for (let i = 0; i < 600 && !unit.watching; i++) g.tick(1 / 60)
    if (!unit.watching || Math.abs(unit.person.position.y - g.position.y) > 0.1)
      throw Error('No rooftop pursuit')
    window.facePoint(unit.person.position, 1)
  })
  await page.waitForTimeout(200)
  await page.screenshot({ path: 'artifacts/police-roof.jpg' })
  await page.evaluate(() => {
    const g = window.liveGame
    g.startDeployment(g.assignment)
    const run = g.range.deployment
    for (const observer of run.security.observers) {
      observer.standDown()
      observer.person.sheltered = true
    }
    run.fired(g.position)
    run.candidate = run.watch.principal
    run.confirm()
    run.police.focus.copy(g.eye)
    run.police.escalate()
    for (let i = 0; i < 2100 && !run.police.units.some((u) => u.person.present && u.car); i++)
      g.tick(1 / 60)
    const unit = run.police.units.find((u) => u.person.present && u.car)
    if (!unit?.car)
      throw Error(
        'No officer deployed ' +
          JSON.stringify([
            run.phase,
            run.police.focus,
            run.police.units.map((u) => [u.car?.p, u.car?.speed, u.car?.waiting]),
          ]),
      )
    const car = unit.car
    g.position.copy(car.p)
    g.position.x += Math.sin(car.yaw - 0.7) * 9
    g.position.z += Math.cos(car.yaw - 0.7) * 9
    g.position.y = 0
    g.velocity.setScalar(0)
    run.fired(g.position)
    window.facePoint(car.p, 1)
  })
  await page.waitForTimeout(420)
  await page.screenshot({ path: 'artifacts/police-street.jpg' })
  await page.evaluate(() => {
    const g = window.liveGame
    g.startDeployment(g.assignment)
    if (g.street.traffic.cars.some((car) => car.response)) throw Error('Stale police priority')
  })
  await response.waitFor({ state: 'hidden', timeout: 5000 })
  await page.evaluate(async () => {
    const g = window.liveGame
    const { updateRoom } = await import('/src/core/interior.ts')
    g.startDeployment(g.assignment)
    const run = g.range.deployment
    run.watch.escort.fall(0)
    g.position.set(11.1, 0, 17.59349)
    g.world.update(g.position)
    g.street.traffic.stream(g.position)
    updateRoom(g, 1)
    const room = g.room
    if (!room?.passable) throw Error('No open shop')
    room.world(0, 0, 5, g.position)
    g.velocity.setScalar(0)
    run.fired(g.position)
    run.candidate = run.watch.principal
    run.confirm()
    for (let i = 0; i < 180 && !run.police.units.length; i++) g.tick(1 / 60)
    const unit = run.police.units[0]
    unit.release()
    unit.person.sheltered = false
    room.world(2, 0, -4, unit.person.position)
    run.police.focus.copy(room.world(0, 1, -1))
    for (let i = 0; i < 360 && room.inward(unit.person.position) < 1.2; i++) g.tick(1 / 60)
    if (room.inward(unit.person.position) < 1 || !unit.watching) throw Error('No shop pursuit')
    window.facePoint(unit.person.position, 1)
  })
  await page.waitForTimeout(200)
  await page.screenshot({ path: 'artifacts/police-interior.jpg' })
  // Sample the actual skinned patrol in metres, including the transition back to standing.
  const poses = await page.evaluate(async () => {
    const { Terrace } = await import('/src/render/models/terrace.ts')
    const { Subject } = await import('/src/core/blue-hour.ts')
    const { police } = await import('/src/core/config.ts')
    const actor = (await Terrace.load()).police.officers[0]
    const person = new Subject(4, 'Police', 0, 0, [0, 0, 0], 1, 2)
    const point = (name) =>
      actor.root.getObjectByName('mixamorig' + name).getWorldPosition(person.position.clone())
    let forward = false,
      back = false,
      minHeight = Infinity,
      maxGripError = 0
    for (let frame = 0; frame < 180; frame++) {
      person.speed = frame < 60 ? police.run_mps : 0
      person.travel += person.speed / 60
      const suspended = frame >= 60 && frame < 120
      actor.update(person, frame / 60, undefined, suspended)
      const left = point('LeftToeBase'),
        right = point('RightToeBase')
      if (frame < 60) {
        forward ||= left.z - right.z > 0.3
        back ||= right.z - left.z > 0.3
      }
      if (suspended)
        for (const hand of [point('LeftHand'), point('RightHand')])
          maxGripError = Math.max(maxGripError, Math.hypot(hand.x, hand.z))
      if (frame >= 120) minHeight = Math.min(minHeight, left.y, right.y)
    }
    return { forward, back, maxGripError, minHeight }
  })
  assert.ok(poses.forward && poses.back)
  assert.ok(poses.maxGripError < 0.08, JSON.stringify(poses))
  assert.ok(poses.minHeight > -0.03 && poses.minHeight < 0.1, JSON.stringify(poses))
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
