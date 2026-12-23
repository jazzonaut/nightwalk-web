// Check the generated planning map in Chrome over Vite and as a self-contained file.
import { chromium } from 'playwright'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { worldgen } from '../src/core/config.ts'

const path =
  'artifacts/city-audit/' +
  [worldgen.seed, 0, 0, worldgen.audit.radius_chunks].join('_') +
  '_regional' +
  '/index.html'
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 1250, height: 940 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  for (const url of ['http://localhost:5181/' + path, pathToFileURL(path).href]) {
    await page.goto(url)
    await page.waitForSelector('output:not(:empty)')
    const centre = await page.locator('output').innerText()
    await page.screenshot({
      path: 'artifacts/city-audit/regional.png',
    })
    {
      const position = await page.evaluate(() => {
        const c = data.centres.find((c) => c.id === '-160,-48')
        return { x: W / 2 + (c.x - x) * scale, y: H / 2 + (c.z - z) * scale }
      })
      await page.locator('canvas').click({ position })
      assert.match(await page.locator('#detail').innerText(), /Compass plaza/)
      assert.match(await page.locator('#detail').innerText(), /m from corner/)
      await page.getByLabel(/Coach stops/).check()
      await page.selectOption('#theme', 'streets')
      await page.screenshot({ path: 'artifacts/city-audit/streets.png' })
    }
    await page.click('#next')
    assert.match(await page.locator('#detail').innerText(), /No findings/)
    await page.selectOption('#rule', 'chunk-gap')
    {
      assert.match(await page.locator('#detail').innerText(), /No findings/)
      await page.getByLabel(/Planned parcels/).check()
      await page.getByLabel(/Regions/).uncheck()
      await page.selectOption('#rule', 'missing-landing')
    }
    const first = await page.locator('#detail').innerText()
    await page.click('#prev')
    assert.match(first, /No findings/)
    await page.click('#fit')
    assert.equal(await page.locator('output').innerText(), centre)
    await page.click('#in')
    assert.notEqual(await page.locator('output').innerText(), centre)
    await page.getByLabel(/Chunk grid/).check()
    const before = await page.locator('output').innerText()
    await page.mouse.move(600, 300)
    await page.mouse.down()
    await page.mouse.move(700, 300)
    await page.mouse.up()
    assert.notEqual(await page.locator('output').innerText(), before)
    assert.deepEqual(errors, [])
  }
} finally {
  await browser.close()
}
