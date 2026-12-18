// Chrome smoke test for entering, aiming, resetting and pausing the separate range session.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 650 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5181')
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  await click('New game')
  await click('Blacklist')
  await click('Training')
  await click('Shooting range')
  const hud = page.locator('#range-hud')
  await hud.waitFor()
  assert.equal(await page.locator('#hud').isVisible(), false)
  const equipment = hud.locator('.equipment')
  const crosshair = hud.locator('.crosshair')
  assert.equal(await equipment.textContent(), 'Rifle')
  await crosshair.waitFor()
  const box = await crosshair.boundingBox()
  assert.equal(box.x + box.width / 2, page.viewportSize().width / 2)
  assert.equal(box.y + box.height / 2, page.viewportSize().height / 2)
  await page.screenshot({ path: 'artifacts/range-open.jpg' })

  await page.mouse.down({ button: 'right' })
  await page.mouse.up({ button: 'right' })
  await page.locator('#range-hud.scoped').waitFor()
  assert.equal(await crosshair.isVisible(), false)
  assert.ok(await equipment.isVisible())
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -100)
  for (const [index, distance] of [117, 239, 491].entries()) {
    if (index) await page.keyboard.press('v')
    if (index === 2) for (let i = 0; i < 5; i++) await page.mouse.wheel(0, -100)
    await hud.getByText('ROOF ' + distance + ' m', { exact: false }).waitFor()
    await page.keyboard.press('r')
    await page.waitForTimeout(900)
    await page.screenshot({ path: 'artifacts/range-' + distance + '.jpg' })
  }

  await page.keyboard.press('v')
  // Sample and fire within one frame, before the patrol moves out of the reticle.
  await page.evaluate(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR' }))
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE' }))
    document.querySelector('canvas').dispatchEvent(new MouseEvent('mousedown', { button: 0 }))
  })
  await hud.getByText(/HIT/).waitFor()
  assert.match(await hud.innerText(), /LASER 117 m/)
  await page.keyboard.press('r')
  await hud.getByText(/ROOF 117 m/).waitFor()
  // The scoped camera and the moving camera share a single live shot.
  await page.keyboard.press('q')
  const actions = page.locator('.action-wheel')
  await page.mouse.click(500, 300, { button: 'middle' })
  await actions.waitFor()
  assert.equal(await actions.getByText(/More|Back|rain FX|bullet FX|flight FX/i).count(), 0)
  assert.equal(await page.locator('main').isVisible(), false)
  await page.screenshot({ path: 'artifacts/range-actions.jpg', animations: 'disabled' })
  await click('Guide shots')
  await page.waitForFunction(() => !!document.pointerLockElement)
  await page.waitForSelector('#range-hud aside b.active + b.active')
  await page.waitForTimeout(550)
  await page.screenshot({ path: 'artifacts/range-overclock.jpg' })
  await page.evaluate(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR' }))
    document.querySelector('canvas').dispatchEvent(new MouseEvent('mousedown', { button: 0 }))
  })
  const flight = page.locator('#range-hud.tracking')
  await flight.waitFor()
  assert.equal(await equipment.isVisible(), false)
  assert.equal(await crosshair.isVisible(), false)
  await page.screenshot({ path: 'artifacts/range-launch.jpg' })
  await page.waitForTimeout(920)
  await page.screenshot({ path: 'artifacts/range-thread.jpg' })
  await flight.waitFor({ state: 'hidden' })
  assert.match(await hud.innerText(), /HIT/)
  await page.locator('#range-hud.scoped').waitFor()

  await page.keyboard.press('v')
  await page.keyboard.press('v')
  await page.mouse.down()
  await page.mouse.up()
  await flight.waitFor()
  // A fixed relative delta avoids crossing the screen from the last menu button.
  await page.evaluate(() => {
    document
      .querySelector('canvas')
      .dispatchEvent(new MouseEvent('mousemove', { movementX: 12, movementY: 4 }))
  })
  await page.waitForFunction(() =>
    /BEND +[1-9]/.test(document.querySelector('#range-hud small').textContent),
  )
  await page.keyboard.press('t')
  await hud.getByText('PASSIVE', { exact: true }).waitFor()
  await page.waitForTimeout(1800)
  await page.screenshot({ path: 'artifacts/range-thread-far.jpg' })
  await page.mouse.click(500, 300, { button: 'middle' })
  await actions.waitFor()
  await click('Return to roof')
  await flight.waitFor({ state: 'hidden' })
  await page.keyboard.press('r')
  await page.keyboard.press('Escape')
  await hud.waitFor({ state: 'hidden' })
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
