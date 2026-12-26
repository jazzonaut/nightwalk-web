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
  const abilities = page.locator('#abilities b:visible')
  await page.locator('#abilities').waitFor()
  assert.deepEqual(await abilities.allTextContents(), [
    'Q Overclock',
    'Z Gravity Well',
    'C Spectral Vision',
    'I Fold',
    'P Parkour',
  ])
  const parkour = page.locator('#wall-run')
  const collapsed = await parkour.boundingBox()
  assert.equal(collapsed.x, 0)
  const labels = page.locator('#abilities b:visible span:visible')
  assert.equal(await labels.count(), 0)
  await page.keyboard.down('AltLeft')
  await page.locator('#overclock span').waitFor()
  assert.equal(await labels.count(), 5)
  assert.equal(await page.locator('#abilities .active').count(), 0)
  await capture('all-hotkeys')
  await page.keyboard.press('p')
  await page.locator('#wall-run.active span').waitFor()
  await page.keyboard.up('AltLeft')
  await page.locator('#overclock span').waitFor({ state: 'hidden' })
  assert.equal(await labels.count(), 1)
  await capture('parkour-label')
  await parkour.locator('span').waitFor({ state: 'hidden' })
  assert.deepEqual(await parkour.boundingBox(), collapsed)
  assert.ok(await page.locator('#wall-run.active').isVisible())
  await capture('hotkeys')
  await page.keyboard.press('p')
  await page.locator('#wall-run:not(.active) span').waitFor()
  await page.waitForFunction(() => !window.liveGame.wallRun.enabled)
  await page.keyboard.press('1')
  await page.waitForFunction(() => window.liveGame.tool === 'Kinesis')
  await page.evaluate(() => {
    const g = window.liveGame
    g.position.set(0, 0, 0)
    g.yaw = 2
    g.pitch = 0.52
    g.kinesis.reset()
  })
  await page.waitForFunction(() => window.liveGame.kinesis.seconds > 0.45)
  await capture('kinesis')
  // Press at the locked cursor. Moving to a page coordinate also rotates the camera.
  await page.keyboard.down('Control')
  await page.mouse.down()
  await page.mouse.up()
  assert.deepEqual(
    await page.evaluate(() => {
      const g = window.liveGame
      return g.world.ledges.length === 1
        ? 'placed'
        : [g.message, g.yaw, g.pitch, g.position.toArray()]
    }),
    'placed',
  )
  await page.keyboard.up('Control')
  await page.mouse.down({ button: 'right' })
  await page.mouse.up({ button: 'right' })
  await page.waitForFunction(() => window.liveGame.position.y > 10)
  await page.keyboard.down('Control')
  await page.mouse.down({ button: 'right' })
  await page.waitForFunction(() => window.liveGame.position.y < 1)
  await page.mouse.up({ button: 'right' })
  await page.keyboard.up('Control')
  assert.equal(await page.evaluate(() => window.liveGame.kinesis.rewinding), false)
  await page.keyboard.press('0')
  await page.keyboard.press('q')
  await page.locator('#overclock.active').waitFor()
  await page.waitForFunction(() => window.liveGame.range?.overclock)
  await open()
  await click('End Overclock')
  await locked()
  assert.equal(await page.evaluate(() => window.liveGame.range.overclock), false)
  await open()
  const paused = await page.evaluate(() => window.liveGame.time)
  const buttons = wheel.locator('.choices button')
  assert.ok((await buttons.count()) <= 8)
  assert.equal(
    await buttons.filter({ hasText: /More|Back|Show HUD|Hide HUD|Walking only/ }).count(),
    0,
  )
  await wheel.getByText('Equip Zipline').waitFor()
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
  await page.keyboard.press('4')
  await page.mouse.click(480, 270, { button: 'right' })
  await page.locator('#thread').waitFor()
  assert.equal(await page.locator('#thread').textContent(), 'F Thread')
  await page.keyboard.down('AltRight')
  await page.locator('#thread span').waitFor()
  assert.equal(await labels.count(), 6)
  await page.keyboard.up('AltRight')
  await page.locator('#thread span').waitFor({ state: 'hidden' })
  await page.keyboard.press('z')
  await page.keyboard.press('c')
  await page.locator('#gravity-well.active').waitFor()
  await page.locator('#spectral.active').waitFor()
  await page.keyboard.press('i')
  await page.locator('#fold.active').waitFor()
  await page.waitForFunction(() => window.liveGame.powers.fold === 1)
  await capture('abilities')
  await page.keyboard.press('i')
  await page.waitForFunction(() => window.liveGame.powers.fold === 0)
  await page.keyboard.press('h')
  await page.locator('#abilities').waitFor({ state: 'hidden' })
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
