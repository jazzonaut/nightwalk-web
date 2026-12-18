import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const url = process.env.GAME_URL ?? 'http://localhost:5181'
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({
    viewport: { width: 960, height: 540 },
    reducedMotion: 'reduce',
  })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const moduleRequest = /\/(?:src\/main\.ts|assets\/index-[\w-]+\.js)(?:\?.*)?$/
  await page.route(moduleRequest, (route) => route.abort(), { times: 1 })
  await page.goto(url, { waitUntil: 'commit' })
  await page.getByRole('link', { name: 'Try again' }).waitFor()
  assert.equal(await page.locator('#boot .track').isVisible(), false)
  const entry = Promise.withResolvers(),
    texture = Promise.withResolvers(),
    props = Promise.withResolvers()
  await page.route(
    moduleRequest,
    async (route) => {
      await entry.promise
      await route.continue()
    },
    { times: 1 },
  )
  await page.route('**/puddle.png', async (route) => {
    await texture.promise
    await route.continue()
  })
  await page.route('**/*.glb', async (route) => {
    await props.promise
    await route.continue()
  })
  await page.getByRole('link', { name: 'Try again' }).click({ noWaitAfter: true })
  await page.getByText('Starting Nightwalk…').waitFor()
  assert.equal(
    await page.locator('#boot i').evaluate((el) => getComputedStyle(el).animationName),
    'none',
  )
  entry.resolve()
  await page.getByRole('button', { name: 'New game', exact: true }).click()
  await page.getByText(/Loading city textures ·/).waitFor()
  assert.equal(await page.locator('#scenery').count(), 0)
  await page.getByRole('button', { name: 'Start game', exact: true }).click()
  assert.ok(await page.locator('#boot b').isVisible())
  assert.equal(await page.locator('#fps').textContent(), '')
  texture.resolve()
  await page.locator('#boot').waitFor({ state: 'detached' })
  await page.locator('#hud').waitFor()
  await page.locator('#power .lit').first().waitFor({ state: 'attached' })
  assert.ok(await page.locator('#points').isHidden())
  // Dev mode loads hundreds of modules, which overflows the 250-entry resource timing buffer,
  // so wait for the model response itself.
  const model = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith('.glb'),
  )
  props.resolve()
  await model
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
