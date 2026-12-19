// Play both Night Market exits from street spawn through the next accepted offer in Chrome.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { openLiveGame } from './live-game.mjs'

const browser = await chromium.launch({ channel: 'chrome' })
try {
  for (const quiet of [true, false]) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text())
    })
    const route = quiet ? 'shadow' : 'cordon'
    const capture = async (name) => {
      await page.waitForTimeout(180)
      await page.screenshot({ path: 'artifacts/escape-' + route + '-' + name + '.jpg' })
    }
    await openLiveGame(page)
    for (const name of ['New game', 'Blacklist', 'Deploy'])
      await page.getByRole('button', { name, exact: true }).click()
    await page.waitForFunction(() => window.liveGame.range?.roaming)
    await page.evaluate(
      async (seed) => {
        const { offers } = await import('/src/core/contracts.ts')
        const g = window.liveGame
        g.runSeed = seed
        g.range.inbox = offers(g, undefined, 1, seed)
        // Advance normal movement in fixed steps, keeping traffic, damage and witnesses live.
        window.runTo = (x, z) => {
          g.keys.add('KeyW')
          g.keys.add('ShiftLeft')
          for (let frame = 0; frame < 1800; frame++) {
            const dx = x - g.position.x,
              dz = z - g.position.z
            if (Math.hypot(dx, dz) < 2) break
            g.yaw = Math.atan2(-dx, -dz)
            g.tick(1 / 60)
          }
          g.keys.clear()
          for (let i = 0; i < 40; i++) g.tick(1 / 60)
          if (Math.hypot(x - g.position.x, z - g.position.z) > 2)
            throw Error('Blocked at ' + g.position.toArray())
        }
      },
      quiet ? 10 : 2,
    )
    await page.keyboard.press('e')
    const hit = await page.evaluate((quiet) => {
      const g = window.liveGame,
        r = g.range.deployment
      window.runTo(0, 160)
      window.runTo(240, 160)
      if (quiet) window.runTo(240, 224)
      const d = r.watch.principal.position.clone().sub(g.eye)
      d.y += 1.2
      g.yaw = Math.atan2(-d.x, -d.z)
      g.pitch = Math.asin(d.y / d.length())
      g.click(true)
      g.click()
      for (let i = 0; i < 90 && !r.escaping; i++) g.tick(1 / 60)
      return [
        g.assignment.site.name,
        g.assignment.escape,
        r.escaping,
        r.shots,
        g.score,
        g.cleared,
        r.police.level,
      ]
    }, quiet)
    assert.deepEqual(hit, ['Night Market', route, true, 1, 0, 0, 1])
    const display = page.locator('.mission-display')
    await display.getByText('Down', { exact: true }).waitFor()
    assert.match(
      await page.locator('#range-hud strong').innerText(),
      quiet ? /DOWN.*34 M AND FIND COVER/ : /DOWN.*58 M/,
    )
    await capture('hit')
    if (!quiet) {
      await page.evaluate(() => {
        const g = window.liveGame,
          r = g.range.deployment
        for (let i = 0; i < 720 && r.police.level < 3; i++) g.tick(1 / 60)
        if (r.police.level !== 3 || !r.police.helicopter || r.escapeProgress || g.score)
          throw Error('Pursuit did not escalate')
      })
      await capture('lockdown')
    }
    const escape = await page.evaluate((quiet) => {
      const g = window.liveGame,
        r = g.range.deployment
      if (quiet) {
        window.runTo(240, 240)
        window.runTo(198, 240)
      } else window.runTo(160, 160)
      return [
        r.phase,
        r.remainingMetres,
        r.compromise,
        r.escapeProgress,
        g.score,
        g.range.health.hp,
        r.contactReason,
        r.needsCover,
      ]
    }, quiet)
    console.log(route, escape)
    assert.equal(escape[0], 'active')
    assert.equal(escape[1], 0)
    assert.equal(!escape[2], quiet)
    assert.equal(escape[4], 0)
    await display.getByText('Losing them', { exact: true }).waitFor({ timeout: 8000 })
    const clock = display.locator('time')
    const seconds = await clock.textContent()
    assert.match(seconds, /^[0-9]+[.][0-9] s$/)
    await capture('clear')
    assert.ok(parseFloat(await clock.textContent()) < parseFloat(seconds))
    await page
      .locator('#range-hud strong')
      .filter({ hasText: 'CONTRACT COMPLETE' })
      .waitFor({ timeout: 12000 })
    assert.ok(await display.locator('.response').isHidden())
    await capture('bank')
    const result = await page.evaluate(() => {
      const g = window.liveGame,
        r = g.range.deployment
      if (
        r.phase !== 'success' ||
        !r.next ||
        r.points !== g.score ||
        g.cleared !== 1 ||
        g.streak !== 1 ||
        r.police.level ||
        g.street.traffic.cars.some((c) => c.response)
      )
        throw Error('Incomplete extraction')
      return [g.score, g.range.health.hp, g.position.toArray(), r.next.site.name]
    })
    assert.ok(result[0] > 0)
    assert.equal(result[1], escape[5])
    if (quiet) await page.waitForFunction(() => window.liveGame.range.roaming)
    await page.keyboard.press('e')
    await page.waitForFunction(() => window.liveGame.contract === 2)
    assert.deepEqual(
      await page.evaluate(() => {
        const g = window.liveGame,
          r = g.range.deployment
        if (r.shots || r.police.level || r.escaping || r.phase !== 'active' || g.cleared !== 1)
          throw Error('Stale pursuit')
        return [g.score, g.range.health.hp, g.position.toArray(), g.assignment.site.name]
      }),
      result,
    )
    assert.deepEqual(errors, [])
    console.log(route, result)
    await page.close()
  }
} finally {
  await browser.close()
}
