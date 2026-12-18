// Play through the observation log in Chrome using the active game's optical axis.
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
  await click('Training')
  await page.getByRole('button', { name: 'Begin watch' }).waitFor()
  await capture('brief')
  await click('Begin watch')
  const hud = page.locator('#range-hud.observing')
  await hud.waitFor()
  assert.equal(await hud.locator('.equipment').textContent(), 'Binoculars')
  const aim = (index) =>
    page.evaluate((index) => {
      const game = window.liveGame
      const offset = game.range.surveillance.subjects[index].position.clone().sub(game.eye)
      offset.y += 1.18
      const yaw = Math.atan2(-offset.x, -offset.z)
      const pitch = Math.asin(offset.y / offset.length())
      game.look((game.yaw - yaw) * game.range.zoom, (game.pitch - pitch) * game.range.zoom)
    }, index)
  const log = async (index) => {
    await aim(index)
    await page.mouse.down()
    await page.mouse.up()
  }
  await page.waitForTimeout(700)
  await capture('meet')
  await log(1)
  await log(0)
  for (let i = 0; i < 3; i++) await page.mouse.wheel(0, -100)
  await page.waitForTimeout(600)
  await capture('near')
  await page.mouse.down({ button: 'right' })
  await page.mouse.up({ button: 'right' })
  await page.waitForTimeout(470)
  await capture('wide')
  await log(2)
  await hud.locator('.logged').nth(2).waitFor()
  await page.mouse.down({ button: 'right' })
  await page.mouse.up({ button: 'right' })
  await page.waitForTimeout(500)
  await capture('patrol')
  await page.waitForFunction(() => window.liveGame.range.surveillance.stop === 'call')
  await page.waitForTimeout(900)
  await log(0)
  await hud.getByText('WATCH COMPLETE').waitFor()
  assert.match(await hud.locator('.mission-display').innerText(), /4 \/ 4/)
  await capture('call')
  assert.equal(await page.evaluate(() => window.liveGame.range.state), 'ready')
  await page.keyboard.press('Escape')
  await click('Restart watch')
  await hud.waitFor()
  assert.equal(await hud.locator('.logged').count(), 0)
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
