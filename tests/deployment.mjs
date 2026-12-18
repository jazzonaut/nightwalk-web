// Play through manual cable placement and live attempt in Chrome using the active game's optical axis.
import { openLiveGame } from './live-game.mjs'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 800 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  const capture = (name) =>
    page.screenshot({
      path: 'artifacts/blue-' + name + '.jpg',
      quality: 95,
      animations: 'disabled',
    })
  await openLiveGame(page)
  await click('New game')
  await click('Blacklist')
  await click('Deploy')
  await page.waitForFunction(() => window.liveGame.range?.roaming && window.liveGame.time > 0.5)
  await page.keyboard.down('w')
  await page.waitForFunction(() => window.liveGame.position.length() > 2)
  await page.keyboard.up('w')
  await page.waitForFunction(() => !window.liveGame.velocity.lengthSq())
  const street = await page.evaluate(() => window.liveGame.position.toArray())
  await page.keyboard.press('e')
  await page.waitForFunction(() => window.liveGame.range.deployment)
  assert.deepEqual(await page.evaluate(() => window.liveGame.position.toArray()), street)
  const exchange = () =>
    page.evaluate(async () => {
      const { opening } = await import('/src/core/contracts.ts')
      window.liveGame.startDeployment(opening())
    })
  await exchange()
  const hud = page.locator('#range-hud')
  await hud.waitFor()
  await page.waitForTimeout(500)
  const display = hud.locator('.mission-display')
  assert.match(await display.innerText(), /ROOFS 1/i)
  const club = hud.locator('.club-pin svg')
  const pad = hud.locator('.pad-pin svg')
  await club.waitFor()
  assert.equal(await pad.count(), 0)
  assert.equal(await hud.locator('.equipment').textContent(), 'Rifle')
  await hud.locator('.crosshair').waitFor()
  await capture('exchange')
  await page.keyboard.press('Escape')
  const shortcuts = page.locator('.session-actions')
  await shortcuts.waitFor()
  assert.equal(await shortcuts.locator('kbd:empty').count(), 0)
  const equipment = shortcuts.getByRole('button', { name: /^Equip / })
  assert.equal(await equipment.count(), 4)
  assert.equal(await shortcuts.getByText(/prism/i).count(), 0)
  const icons = await equipment
    .locator('svg path')
    .evaluateAll((paths) => paths.map((path) => path.getAttribute('d')))
  assert.equal(new Set(icons).size, 4)
  await shortcuts.screenshot({ path: 'artifacts/blue-tools.png' })
  await click('Resume')
  await page.waitForFunction(() => !!document.pointerLockElement)
  await page.mouse.wheel(0, 100)
  await hud.getByText('Binoculars').waitFor()
  await page.mouse.wheel(0, -100)
  await hud.getByText('Rifle', { exact: true }).waitFor()
  const turn = async (radians) =>
    page.evaluate((radians) => {
      window.liveGame.yaw += radians
    }, radians)
  await turn(2)
  await page.waitForFunction(() => document.querySelector('.club-pin').classList.contains('edge'))
  assert.ok((await club.boundingBox()).x > 1300)
  await capture('edge')
  await turn(-4)
  await page.waitForFunction(
    () => document.querySelector('.club-pin svg').getBoundingClientRect().left < 60,
  )
  await turn(2)
  await page.waitForFunction(() => !document.querySelector('.club-pin').classList.contains('edge'))
  await page.keyboard.press('v')
  await page.keyboard.press('Tab')
  assert.ok(await page.evaluate(() => !window.liveGame.canFly && !window.liveGame.flight))
  await page.keyboard.down('Space')
  await page.waitForFunction(() => window.liveGame.thrustTime > 0.2)
  await page.keyboard.up('Space')
  assert.match(await hud.locator('.vitals').innerText(), /fuel \d+%/i)
  await capture('jetpack')
  await page.waitForFunction(() => window.liveGame.ground)
  await page.keyboard.down('w')
  await page.waitForFunction(() => window.liveGame.position.y < 98)
  await page.keyboard.up('w')
  await capture('fall')
  await page.waitForFunction(() => window.liveGame.ground)
  const hp = hud.locator('.vitals')
  assert.match(await hp.innerText(), /Fall|FALL/)
  assert.ok(await page.evaluate(() => window.liveGame.range.health.hp > 0))
  await capture('fall-damage')
  // Reuse the west camera for the optics checks, independent of cable placement.
  await page.evaluate(() => {
    const g = window.liveGame
    g.startDeployment()
    g.position.set(-339.4, 98.9444580078125, 208)
    g.tick(1 / 60)
  })
  await page.mouse.click(700, 400, { button: 'right' })
  await page.waitForFunction(() => window.liveGame.range.zoom > 8.9)
  const aim = () =>
    page.evaluate(() => {
      const g = window.liveGame
      const offset = g.range.deployment.watch.principal.position.clone().sub(g.eye)
      offset.y += 1.2
      g.yaw = Math.atan2(-offset.x, -offset.z)
      g.pitch = Math.asin(offset.y / offset.length())
    })
  await aim()
  await page.waitForTimeout(200)
  assert.match(await display.innerText(), /Est. flight/)
  assert.equal(await club.isVisible(), false)
  await capture('west')
  await page.mouse.click(700, 400, { button: 'middle' })
  const binoculars = page.getByRole('button', { name: 'Equip Binoculars' })
  assert.equal(await binoculars.locator('svg path').getAttribute('d'), icons[0])
  await click('Equip Binoculars')
  await hud.locator('.field-notes').waitFor()
  await page.waitForFunction(() => !!document.pointerLockElement)
  await aim()
  await page.mouse.down()
  await page.mouse.up()
  await hud.locator('.logged').first().waitFor()
  assert.equal(await page.evaluate(() => window.liveGame.range.deployment.shots), 0)
  await hud.locator('.track').getByText('MERCER', { exact: true }).waitFor()
  await capture('optics')
  await page.mouse.click(700, 400, { button: 'middle' })
  await click('Equip Rifle')
  await hud.getByText('Rifle', { exact: true }).waitFor()
  await page.waitForFunction(() => !!document.pointerLockElement)
  await turn(0.8)
  await club.waitFor()
  await capture('rim')
  await aim()
  await club.waitFor({ state: 'hidden' })
  await page.setViewportSize({ width: 800, height: 450 })
  await page.waitForTimeout(200)
  await capture('compact')
  const bounds = await display.boundingBox()
  assert.ok(bounds.x > 400 + 450 * 0.465 && bounds.height < 450 / 3)
  await page.setViewportSize({ width: 1400, height: 800 })
  await aim()
  await page.mouse.down()
  await page.mouse.up()
  await page.waitForFunction(() => window.liveGame.range.hit)
  await display.getByText('Down', { exact: true }).waitFor()
  assert.equal(await club.isVisible(), false)
  await capture('pursuit')
  await page.keyboard.down('Shift')
  await page.keyboard.down('w')
  await page.waitForFunction(() => !window.liveGame.range.deployment.remainingMetres)
  await page.keyboard.up('w')
  await page.keyboard.up('Shift')
  await display.getByText('Losing them').waitFor({ timeout: 10000 })
  await capture('evading')
  await hud.locator('strong').filter({ hasText: 'CONTRACT COMPLETE' }).waitFor({ timeout: 12000 })
  assert.match(await display.innerText(), /pts/i)
  assert.equal(await club.isVisible(), false)
  await capture('summary')
  const offer = hud.locator('.offer h2')
  const original = await offer.innerText()
  await page.mouse.wheel(0, 100)
  await page.waitForFunction(
    (name) => document.querySelector('.offer h2').innerText !== name,
    original,
  )
  const chosen = await offer.textContent()
  assert.ok(
    await page.evaluate(() =>
      Object.keys(localStorage).some((key) => key.startsWith('nightwalk.blacklist.')),
    ),
  )
  const bank = await page.evaluate(() => window.liveGame.score)
  assert.ok(bank > 0)
  await page.keyboard.press('e')
  await page.waitForFunction(() => window.liveGame.contract === 2)
  assert.equal(await page.evaluate(() => window.liveGame.score), bank)
  assert.equal(await page.evaluate(() => window.liveGame.assignment.site.name), chosen)
  await capture('next')
  // The remaining scenarios rely on the opening Exchange sightline.
  await page.evaluate(() => {
    const game = window.liveGame
    game.range.health.land(game, 100)
    game.tick(1 / 60)
  })
  await exchange()
  await page.waitForFunction(() => window.liveGame.range.deployment.shots === 0)
  await display.getByText('Roofs 1').waitFor()
  await page.keyboard.press('f')
  await page.mouse.click(700, 400, { button: 'right' })
  await aim()
  await page.mouse.down()
  await page.mouse.up()
  await display.getByText('To zero').waitFor()
  assert.equal(await club.isVisible(), false)
  await capture('flight')
  await page.keyboard.press('r')
  await display.getByText('Roofs 1').waitFor()
  for (const name of ['Binoculars', 'Spotlight', 'Zipline']) {
    await page.mouse.wheel(0, 100)
    await hud.locator('.equipment').filter({ hasText: name }).waitFor()
  }
  const sight = (target) =>
    page.evaluate((target) => {
      const g = window.liveGame
      const axis = g.eye.fromArray(target).sub(g.eye).normalize()
      g.yaw = Math.atan2(-axis.x, -axis.z)
      g.pitch = Math.asin(axis.y)
    }, target)
  const first = [-301, 98.75, 201.001]
  await sight(first)
  await page.mouse.click(700, 400)
  await page.waitForFunction(() => !!window.liveGame.anchor)
  await sight([-301, 101, 179])
  await capture('second-anchor')
  await page.mouse.click(700, 400)
  await page.waitForFunction(() => window.liveGame.cables.length === 1)
  await sight(first)
  await page.keyboard.press('e')
  await page.waitForFunction(() => !!window.liveGame.riddenCable)
  await page.keyboard.down('w')
  await page.waitForFunction(() => window.liveGame.position.z < 196)
  await page.keyboard.up('w')
  await capture('ride')
  await page.keyboard.press('Space')
  await page.waitForFunction(() => !window.liveGame.riddenCable)
  // Keep a reflection in the patrol's sight long enough to confirm the shooter.
  await page.evaluate(() => {
    const game = window.liveGame
    game.startDeployment()
    const guard = game.range.watch.patrol
    const axis = guard.position.clone().sub(game.eye)
    axis.y += 1.2
    game.yaw = Math.atan2(-axis.x, -axis.z)
    game.pitch = Math.asin(axis.y / axis.length())
    guard.yaw = Math.atan2(-axis.x, -axis.z)
    game.click(true)
  })
  await hud.locator('strong').filter({ hasText: 'Reflection' }).waitFor({ timeout: 8000 })
  await capture('reflection')
  await hud.locator('strong').filter({ hasText: 'doors' }).waitFor({ timeout: 8000 })
  await aim()
  // Drop the rifle before Overwatch commits. Mercer must still evacuate.
  await page.mouse.click(700, 400, { button: 'right' })
  await capture('withdrawal')
  // Wait for the simulation to reach the doorway even during shader warmup.
  await page.waitForFunction(() => window.liveGame.range.watch.principal.sheltered)
  await display.getByText('Taking cover').waitFor()
  assert.match(await display.innerText(), /Inside/i)
  await capture('sheltered')
  await hud.locator('strong').filter({ hasText: 'Back on the terrace' }).waitFor({ timeout: 14000 })
  await page.keyboard.press('r')
  await display.getByText('Roofs 1').waitFor()
  // Exchange is the first roof swept. Hold the rifle up to draw a shot.
  await page.mouse.click(700, 400, { button: 'right' })
  const warning = hud.locator('.lock-warning')
  await warning.waitFor({ timeout: 10000 })
  await hud.locator('.awareness[data-kind=aim]').waitFor()
  await capture('overwatch')
  await page.evaluate(() => {
    const game = window.liveGame
    const axis = game.range.deployment.overwatch.muzzle.clone().sub(game.eye)
    game.yaw = Math.atan2(-axis.x, -axis.z)
    game.pitch = Math.asin(axis.y / axis.length())
  })
  await page.waitForTimeout(250)
  await capture('sniper')
  await hp.getByText(/Overwatch/i).waitFor({ timeout: 8000 })
  assert.ok(await page.evaluate(() => window.liveGame.range.health.hp > 0))
  await hud.locator('.awareness[data-kind=hit]').first().waitFor({ timeout: 2000 })
  await capture('wounded')
  await hud
    .locator('strong')
    .filter({ hasText: /HIT YOU/ })
    .waitFor({ timeout: 18000 })
  assert.match(await display.innerText(), /Overwatch|Patrol|Escort/i)
  assert.equal(await hp.locator('b').innerText(), '0 HP')
  assert.equal(await warning.isVisible(), false)
  await capture('down')
  // A defeat draws a new venue. Verify the fresh run, then restore the drone fixture.
  await page.keyboard.press('r')
  await page.waitForFunction(() => window.liveGame.assignment.site.name !== 'Blue Hour')
  await exchange()
  await display.getByText('Roofs 1').waitFor()
  // Hold still on Exchange until the regular sweep returns. See both the scan and the delayed call.
  await page.evaluate(() => {
    const game = window.liveGame
    const drone = game.range.deployment.drone
    for (let i = 0; i < 1500 && drone.progress < 0.2; i++) game.tick(1 / 60)
    if (!drone.lit) throw Error('No drone pass')
  })
  await display.getByText('Searchlight', { exact: true }).waitFor({ timeout: 3000 })
  await hud.locator('.awareness[data-kind=light]').waitFor({ timeout: 2000 })
  await capture('searchlight')
  await hud
    .locator('strong')
    .filter({ hasText: 'DRONE / Rooftop contact' })
    .waitFor({ timeout: 6000 })
  await capture('drone-contact')
  await page.keyboard.press('r')
  await page.evaluate(() => {
    const game = window.liveGame
    const offset = game.range.deployment.drone.origin.clone().sub(game.eye)
    game.yaw = Math.atan2(-offset.x, -offset.z)
    game.pitch = Math.asin(offset.y / offset.length())
    game.click(true)
    game.click()
  })
  await hud.getByText('DRONE DOWN  /  SEARCHLIGHT OFFLINE').waitFor({ timeout: 4000 })
  await page.waitForFunction(() => window.liveGame.range.deployment.drone.fallSeconds > 0.35)
  await capture('drone-down')
  assert.equal(await page.evaluate(() => window.liveGame.range.deployment.phase), 'active')
  await page.keyboard.press('r')
  await display.getByText('Roofs 1').waitFor()
  await page.mouse.wheel(0, -100)
  await hud.getByText('PATROL IN EARSHOT').waitFor()
  await capture('throw')
  await page.mouse.click(700, 400)
  await page.waitForFunction(() => window.liveGame.decoys.length === 1)
  await page.keyboard.press('r')
  await page.evaluate(() => {
    const game = window.liveGame
    const run = game.range.deployment
    const miss = () =>
      game.range.events.publish({
        kind: 'near-pass',
        source: 'player',
        time: game.time,
        shot: 1,
        actor: 0,
        position: run.watch.principal.position,
      })
    miss()
    for (let i = 0; i < 1200 && !run.security.lastChance; i++) game.tick(1 / 60)
    // Give Mercer time to walk away from the doorway before the second alarm.
    for (let i = 0; i < 120; i++) game.tick(1 / 60)
    miss()
  })
  await display.getByText('Escaping', { exact: true }).waitFor({ timeout: 3000 })
  await capture('escape-route')
  await hud.locator('strong').filter({ hasText: 'MERCER ESCAPED' }).waitFor({ timeout: 10000 })
  await capture('escaped')
  const escapedAt = await page.evaluate(() => window.liveGame.position.toArray())
  await page.waitForFunction(() => window.liveGame.range.roaming)
  await page.keyboard.press('r')
  await page.keyboard.press('e')
  await page.waitForFunction(() => window.liveGame.contract === 2)
  assert.deepEqual(await page.evaluate(() => window.liveGame.position.toArray()), escapedAt)
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
