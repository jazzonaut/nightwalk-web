import assert from 'node:assert/strict'
import { writeFile, mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'

await mkdir('artifacts', { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.route('**/fixture.html', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<body></body>' }),
  )
  await page.goto('http://localhost:5181/fixture.html')
  await page.evaluate(async () => {
    const { Game } = await import('/src/core/game.ts')
    const { View } = await import('/src/render/view.ts')
    const view = new View()
    view.resize(1)
    await view.pedestriansReady
    window.visit = (venue) => {
      const g = new Game(1)
      g.tick(1 / 60)
      const entry = g.street.traffic.foot.entrances.find(
        (p) => p.venue === venue && Math.hypot(p.x, p.z) < 32,
      )
      const { door, face } = entry
      g.p.set(door.x - 3.2 * Math.sin(face), 0, door.z - 3.2 * Math.cos(face))
      g.yaw = face + Math.PI
      g.pitch = -0.14
      function frame(n) {
        for (let i = 0; i < n; i++) g.tick(1 / 60)
        view.draw(g, 1 / 60, 4, 'game', true)
        if (view.renderer.getContext().getError()) throw Error('Interior WebGL error')
        return view.renderer.domElement.toDataURL('image/jpeg', 0.94).split(',')[1]
      }
      const street = frame(40)
      g.keys.add('KeyW')
      const inside = frame(55)
      if (!g.room?.inside || !g.room.matches(door) || g.room.inward(g.p) < 1)
        throw Error('Failed to enter ' + venue)
      g.keys.clear()
      g.yaw += Math.PI
      const outside = frame(15)
      g.keys.add('KeyW')
      frame(96)
      if (g.room?.inside || Math.hypot(g.p.x - door.x, g.p.z - door.z) < 1)
        throw Error('Failed to leave ' + venue)
      return { street, inside, outside }
    }
  })
  for (const venue of ['shop', 'work', 'home']) {
    const frames = await page.evaluate((venue) => window.visit(venue), venue)
    for (const [name, jpg] of Object.entries(frames))
      await writeFile('artifacts/room-' + venue + '-' + name + '.jpg', Buffer.from(jpg, 'base64'))
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
