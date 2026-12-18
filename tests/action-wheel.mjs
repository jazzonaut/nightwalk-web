// Exercise the live pointer-lock transitions, city interactions and parked vehicle actions.
import { openLiveGame } from './live-game.mjs'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } })
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await openLiveGame(page)
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  const capture = (name) =>
    page.screenshot({ path: 'artifacts/wheel-' + name + '.jpg', animations: 'disabled' })
  const wheel = page.locator('.action-wheel')
  const locked = () => page.waitForFunction(() => !!document.pointerLockElement)
  const middle = () => page.mouse.click(480, 270, { button: 'middle' })
  const open = async () => {
    await locked()
    await middle()
    await wheel.waitFor()
    await page.waitForFunction(() => !document.pointerLockElement)
    assert.equal(await page.locator('main').isVisible(), false)
  }
  await click('New game')
  await click('Explorer')
  await click('Start game')
  await page.locator('#boot').waitFor({ state: 'detached', timeout: 30000 })
  await page.waitForFunction(() => window.liveGame.ground)
  await open()
  await wheel.getByRole('button', { name: 'Find lift' }).hover()
  assert.equal(await wheel.locator('kbd').textContent(), 'L')
  await capture('street')
  assert.equal(await wheel.getByText('Camera bob').count(), 0)
  await click('Equip Zipline')
  await locked()
  const badge = page.locator('#hud .equipment')
  await badge.waitFor()
  assert.equal(await badge.textContent(), 'Zipline')
  await capture('zipline')
  await open()
  await click('Stow tool')
  await locked()
  await badge.waitFor({ state: 'hidden' })
  // A nearby beacon must fit on the same dial as the tools.
  await page.evaluate(() => {
    const game = window.liveGame
    game.position.copy(game.world.sites.find((site) => site.id === '0/-1/1').p)
    game.tick(1 / 60)
  })
  await open()
  const paused = await page.evaluate(() => window.liveGame.time)
  const buttons = wheel.locator('.choices button')
  assert.ok((await buttons.count()) <= 8)
  assert.equal(
    await buttons.filter({ hasText: /More|Back|Show HUD|Hide HUD|Walking only/ }).count(),
    0,
  )
  await wheel.getByText('Activate beacon').waitFor()
  await wheel.getByText('Equip Zipline').waitFor()
  await capture('beacon')
  assert.equal(await page.evaluate(() => window.liveGame.time), paused)
  await middle()
  await open()
  await page.mouse.click(480, 270, { button: 'right' })
  await open()
  await page.keyboard.press('Escape')
  await wheel.waitFor({ state: 'hidden' })
  await page.locator('main.pause').waitFor()
  await click('Resume')
  await locked()
  await page.evaluate(() => {
    const g = window.liveGame
    const parked = g.street.traffic.parked.find((v) => v.kind === 'coupe')
    g.position.copy(parked.p).add({ x: 0, y: 0, z: parked.lane.X * 2 })
    const d = parked.p
      .clone()
      .setY(parked.p.y + parked.height / 2)
      .sub(g.eye)
    g.yaw = Math.atan2(-d.x, -d.z)
    g.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z))
    g.click()
  })
  await open()
  await capture('car')
  await click('Drive')
  await locked()
  assert.equal(await page.evaluate(() => window.liveGame.street.seat.drive), true)
  await open()
  await click('Exit to roof')
  await locked()
  assert.equal(await page.evaluate(() => !!window.liveGame.street.seat), false)
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
