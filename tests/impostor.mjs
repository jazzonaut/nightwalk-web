// Impostor field notes and recon labels in the live Chrome renderer.
import { openLiveGame } from './live-game.mjs'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await openLiveGame(page)
  for (const name of ['New game', 'Blacklist', 'Deploy'])
    await page.getByRole('button', { name, exact: true }).click()
  await page.locator('#range-hud').waitFor()
  await page.evaluate(async () => {
    const { opening } = await import('/src/core/contracts.ts')
    const game = window.liveGame
    game.startDeployment({
      ...opening(),
      objective: 'impostor',
      guards: 3,
      posts: [],
      drone: false,
      arrival_s: 4,
    })
    game.tool = 'Binoculars'
    game.range.equipOptics(true)
    game.click(true)
    game.range.power = game.range.zoom = 9
    window.logSuspects = () => {
      const watch = game.range.watch
      for (const person of watch.impostor.suspects) {
        const d = person.position.clone().sub(game.eye)
        d.y += person.height / 2
        game.yaw = Math.atan2(-d.x, -d.z)
        game.pitch = Math.asin(d.y / d.length())
        game.click()
      }
      const axis = game.range.deployment.terrace.clone().sub(game.eye)
      game.yaw = Math.atan2(-axis.x, -axis.z)
      game.pitch = Math.asin(axis.y / axis.length())
    }
    window.logSuspects()
  })
  const notes = page.locator('.field-notes')
  await notes.waitFor({ timeout: 5000 })
  assert.equal((await notes.innerText()).match(/Talk/g)?.length, 2)
  assert.doesNotMatch(await notes.innerText(), /Mercer/)
  await page.screenshot({ path: 'artifacts/impostor-talk.jpg' })
  await page.evaluate(() => {
    const g = window.liveGame
    const watch = g.range.watch
    for (let i = 0; i < 1200 && watch.principal.gesture !== 'phone'; i++) watch.tick(g, 1 / 60)
    window.logSuspects()
  })
  await notes.getByText(/= Mercer/).waitFor({ timeout: 5000 })
  await page.waitForTimeout(400)
  await page.screenshot({ path: 'artifacts/impostor-call.jpg' })
  assert.equal(await page.locator('.track > div:visible').count(), 3)
  await page.evaluate(() => {
    const game = window.liveGame
    game.tool = 'Rifle'
    game.range.equipOptics(false)
    const run = game.range.deployment
    const partner = run.watch.impostor.doubles[0]
    const d = partner.position.clone().sub(game.eye)
    d.y += partner.height / 2
    game.yaw = Math.atan2(-d.x, -d.z)
    game.pitch = Math.asin(d.y / d.length())
    game.click()
    for (let i = 0; i < 120 && run.phase === 'active'; i++) game.tick(1 / 60)
    run.select(1)
  })
  await page
    .locator('.recap')
    .filter({ hasText: /Wrong suspect/ })
    .waitFor({ timeout: 5000 })
  assert.doesNotMatch(await page.locator('.recap').textContent(), /−0/)
  assert.match(await page.locator('.offer p').textContent(), /The Impostor/)
  await page.waitForTimeout(600)
  await page.screenshot({ path: 'artifacts/impostor-report.jpg' })
  await page.keyboard.press('e')
  await page.waitForFunction(
    () => window.liveGame.contract === 2 && window.liveGame.range.watch?.impostor,
  )
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
