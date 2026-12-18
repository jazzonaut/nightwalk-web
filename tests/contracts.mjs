// Chrome checks for simultaneous peripheral warnings, generated venues and persistent scores.
import { openLiveGame } from './live-game.mjs'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 720 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await openLiveGame(page)
  for (const name of ['New game', 'Blacklist', 'Deploy'])
    await page.getByRole('button', { name, exact: true }).click()
  await page.locator('#range-hud').waitFor()
  // Exercise five simultaneous directions independently of the current roster.
  const check = await page.evaluate(async () => {
    const { createAwareness } = await import('/src/ui/awareness.ts')
    const root = document.createElement('div')
    const draw = createAwareness(root)
    const p = { x: 0, z: 0 },
      muzzle = { x: 0, y: 0, z: -10 }
    const a = {
      muzzle,
      hitAt: -Infinity,
      missedAt: -Infinity,
      traceStart: muzzle,
      mind: { aimProgress: 0.75 },
    }
    const b = { ...a, traceStart: { x: 10, y: 0, z: 0 }, missedAt: 0 }
    const c = { ...a, traceStart: { x: -10, y: 0, z: 0 }, incomingThreat: true }
    const d = { ...a, watching: true, mind: { aimProgress: 0 } }
    const range = {
      deployment: {
        snipers: [a, b, c, d],
        guards: [],
        drone: { proximity: 0.9, origin: { x: 0, y: 10, z: 10 } },
      },
    }
    const g = { range, time: 0, yaw: 0, position: p }
    draw(range, g)
    const kinds = Array.from(root.children, (n) => n.dataset.kind)
    const before = root.children[0].style.transform
    g.yaw = Math.PI / 2
    draw(range, g)
    const after = root.children[0].style.transform
    range.deployment.snipers = []
    range.deployment.drone = null
    g.time = 3
    draw(range, g)
    return { kinds, before, after, hidden: Array.from(root.children, (n) => n.hidden) }
  })

  assert.deepEqual(check.kinds, ['aim', 'miss', 'fire', 'watch', 'light'])
  assert.notEqual(check.before, check.after)
  assert.ok(check.hidden.every(Boolean))
  for (const [i, name] of [
    [6, 'island'],
    [2, 'street'],
    [4, 'towers'],
    [0, 'solo'],
    [1, 'drone'],
  ]) {
    await page.evaluate(
      async ({ i, name }) => {
        const { contracts } = await import('/src/core/config.ts')
        const game = window.liveGame
        const site = contracts.sites[i]
        game.contract = 8
        game.assignment = {
          ...game.assignment,
          arrival_s: 0,
          site,
          posts: site.posts_m.slice(0, 2),
          guards: name === 'solo' ? 1 : 3,
          drone: name !== 'solo',
          profile: contracts.profiles[2],
        }
        game.startDeployment(game.assignment)
        game.contract = 8
        game.cleared = 7
        game.click(true)
        const run = game.range.deployment
        if (name === 'drone') {
          const axis = run.drone.origin.clone().sub(game.eye)
          game.yaw = Math.atan2(-axis.x, -axis.z)
          game.pitch = Math.asin(axis.y / axis.length())
          game.range.power = game.range.zoom = 10
        } else game.range.power = game.range.zoom = 13
      },
      { i, name },
    )
    await page.waitForTimeout(name === 'drone' ? 110 : 500)
    await page.screenshot({ path: 'artifacts/qa-' + name + '.jpg', quality: 90 })
  }
  await page.evaluate(() => {
    const game = window.liveGame
    const run = game.range.deployment
    const drone = run.drone
    drone.destroy()
    for (const sniper of run.snipers) sniper.down = true
    game.range.scoped = false
    game.range.zoom = 1
    const point = run.watch.principal.position.clone()
    point.y += 1
    const delta = point.clone().sub(game.eye)
    game.yaw = Math.atan2(-delta.x, -delta.z)
    game.pitch = Math.asin(delta.y / delta.length())
    game.click(true)
    game.click()
    for (let i = 0; i < 240 && !run.escaping; i++) game.tick(1 / 60)
    if (!run.escaping) throw Error('No principal contact')
    game.position.set(-301, 0, 305)
    for (let i = 0; i < 600 && run.phase === 'active'; i++) game.tick(1 / 60)
    if (run.phase !== 'success') throw Error('Unable to extract')
  })
  await page.locator('.offer h2').waitFor()
  await page.screenshot({ path: 'artifacts/qa-replay.jpg', quality: 90 })
  await page.waitForFunction(() => !window.liveGame.range.replay)
  await page.setViewportSize({ width: 800, height: 450 })
  await page.screenshot({ path: 'artifacts/qa-debrief.jpg', quality: 90 })
  const title = await page.locator('.offer h2').boundingBox()
  assert.ok(Math.abs(title.x + title.width / 2 - 400) < 1)
  await page.keyboard.press('e')
  await page.waitForFunction(() => window.liveGame.contract === 9)
  const level = await page.evaluate(() => window.liveGame.difficulty.name)
  await page.reload()
  assert.ok(
    await page.evaluate(
      (level) => JSON.parse(localStorage.getItem('nightwalk.blacklist.' + level))[0].jobs === 8,
      level,
    ),
  )
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
