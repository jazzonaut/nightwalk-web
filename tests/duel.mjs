// Live Chrome duel. Watch the rival commit, evade the shot and inspect the next angle.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 700 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5181')
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  await click('New game')
  await click('Blacklist')
  await click('Training')
  await click('Counter-sniper')
  const hud = page.locator('#range-hud')
  const inspector = hud.locator('.inspector')
  await hud.waitFor()
  await page.keyboard.press('h')
  const capture = (name) =>
    page.screenshot({ path: 'artifacts/duel-' + name + '.jpg', quality: 95 })
  const rival = hud.locator('.rival-intent')
  await rival.getByText('Tracking you').waitFor()
  await hud.locator('.lock-warning[data-state=alert]').waitFor()
  await inspector.getByText(/TRACKING/).waitFor()
  // React in the frame that shows commitment, even during a slow screenshot.
  const duck = page.waitForFunction(() => {
    const hud = document.querySelector('#range-hud')
    if (
      !hud.querySelector('.inspector').innerText.includes('COMMITTED') ||
      !hud.querySelector('.rival-intent').innerText.toLowerCase().includes('aim locked')
    )
      return false
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyS' }))
    return true
  })
  await capture('watch')
  await duck
  await inspector.getByText(/Shots\s+1/).waitFor()
  await page.keyboard.down('d')
  await page.waitForFunction(
    () => parseFloat(document.querySelector('.rail .player').style.left) > 95,
  )
  await page.keyboard.up('d')
  await capture('cover')
  assert.match(await inspector.innerText(), /Contact\s+lost/)
  assert.match(await hud.innerText(), /DUCKING/)
  assert.doesNotMatch(await hud.innerText(), /YOU WERE HIT/)
  await page.keyboard.up('s')
  await page.keyboard.press('r')
  await inspector.getByText(/TRACKING/).waitFor()
  await page.keyboard.press('h')
  await rival.getByText('Tracking you').waitFor()
  await hud.getByText(/ZERO/).waitFor()
  await page.waitForTimeout(420)
  await capture('scope')
  await hud.getByText('LOCKED', { exact: true }).waitFor()
  await capture('lock')
  await hud.locator('.vitals').getByText('60 HP').waitFor()
  await capture('wounded')
  await hud.getByText('YOU WERE HIT').waitFor()
  assert.equal(await rival.isVisible(), false)
  await page.keyboard.press('r')
  await page.keyboard.press('v')
  await hud.getByText(/ROOF 491 m/).waitFor()
  assert.equal(await inspector.isVisible(), false)
  await rival.getByText('Tracking you').waitFor()
  await page.keyboard.down('s')
  await rival.getByText('Holding angle').waitFor()
  await page.keyboard.down('d')
  await page.waitForFunction(
    () => parseFloat(document.querySelector('.rail .player').style.left) > 95,
  )
  await page.keyboard.up('d')
  assert.equal(await rival.locator('.watch').evaluate((el) => el.style.left), '50%')
  await capture('lost')
  await page.keyboard.up('s')
  await page.keyboard.press('Escape')
  await hud.waitFor({ state: 'hidden' })
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
