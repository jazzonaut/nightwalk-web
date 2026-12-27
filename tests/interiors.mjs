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
    const { checkBoxEnds } = await import('/tests/boxEnds.mjs')
    const view = new View()
    view.resize(1)
    await view.pedestriansReady
    // These entrances rise more than three metres across the room. Walk through
    // the real door and compare the floor with and without the outdoor slabs.
    window.checkSlope = (tenant, x, z, face) => {
      const g = new Game(1)
      g.position.set(x - 2 * Math.sin(face), 0.3, z - 2 * Math.cos(face))
      g.ground = true
      g.yaw = face + Math.PI
      g.pitch = -0.37
      g.world.update(g.position)
      g.street.traffic.world = g.world
      g.street.traffic.stream(g.position)
      for (let i = 0; i < 40; i++) g.tick(1 / 60)
      if (g.room?.door.tenant !== tenant || !g.room.passable)
        throw Error('Missing hillside ' + tenant)
      g.keys.add('KeyW')
      for (let i = 0; i < 45; i++) g.tick(1 / 60)
      if (!g.room?.inside) throw Error('Failed to enter hillside ' + tenant)
      const canvas = view.renderer.domElement
      const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
      function sample() {
        view.antiAlias.reset()
        view.draw(g, 0, 4, 'game', false)
        ctx.drawImage(canvas, 0, 0, canvas.width, canvas.height, 0, 0, 300, 150)
        return ctx.getImageData(45, 76, 210, 65).data
      }
      const normal = sample()
      const photo = canvas.toDataURL('image/jpeg', 0.94).split(',')[1]
      const { ground, pavement } = view.city
      ground.visible = pavement.tiles.visible = false
      const isolated = sample()
      ground.visible = pavement.tiles.visible = true
      let difference = 0
      for (let i = 0; i < normal.length; i++) difference += Math.abs(normal[i] - isolated[i])
      if (difference / normal.length > 1)
        throw Error(
          'Street geometry visible inside hillside ' + tenant + ' ' + difference / normal.length,
        )
      return photo
    }
    window.visit = (venue) => {
      const g = new Game(1)
      g.tick(1 / 60)
      const entry = g.street.traffic.foot.entrances
        .filter((p) => (p.door.tenant ?? p.venue) === venue)
        .sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))[0]
      const { door, face } = entry
      // The hotel faces a bus shelter. Start between the shelter and the door.
      const approach = venue === 'hotel' ? 2 : 3.2
      g.position.set(door.x - approach * Math.sin(face), 0, door.z - approach * Math.cos(face))
      g.yaw = face + Math.PI
      g.pitch = -0.14
      function frame(n) {
        for (let i = 0; i < n; i++) g.tick(1 / 60)
        view.draw(g, 1 / 60, 4, 'game', true)
        if (view.renderer.getContext().getError()) throw Error('Interior WebGL error')
        return view.renderer.domElement.toDataURL('image/jpeg', 0.94).split(',')[1]
      }
      const extra = {}
      if (venue === 'pharmacy') {
        // Observe the room from beyond the door sensor. The aperture must show
        // the real geometry even when the sliding doors are still shut.
        const start = g.position.clone()
        g.position.set(door.x - 6 * Math.sin(face), 0, door.z - 6 * Math.cos(face))
        extra.window = frame(1)
        if (g.room || !view.previewRoom?.matches(door) || view.previewRoom.opening)
          throw Error('Preview opened the door')
        const room = view.scene.getObjectByName('Walk-in interior')
        const sample = () => {
          const canvas = view.renderer.domElement
          const ctx = document.createElement('canvas').getContext('2d')
          ctx.drawImage(canvas, canvas.width * 0.24, canvas.height * 0.4, 96, 90, 0, 0, 96, 90)
          return ctx.getImageData(0, 0, 96, 90).data
        }
        const visible = sample()
        room.visible = false
        frame(0)
        const hidden = sample()
        room.visible = true
        let delta = 0
        for (let i = 0; i < visible.length; i += 4)
          delta += Math.abs(visible[i + 1] - hidden[i + 1])
        if (delta < 96 * 90 * 8) throw Error('Window obscures the real room')
        g.position.copy(start)
      }
      const street = frame(40)
      if ((g.room?.door.tenant ?? g.room?.venue) !== venue)
        throw Error('Wrong interior at ' + venue)
      // Walking through a doorway can succeed even when the depth pass
      // occludes everything behind it. Sample well inside the open frame.
      const canvas = view.renderer.domElement
      const sample = document.createElement('canvas')
      sample.width = sample.height = 48
      const ctx = sample.getContext('2d')
      ctx.drawImage(canvas, canvas.width / 2 - 24, canvas.height / 2 - 24, 48, 48, 0, 0, 48, 48)
      const pixels = ctx.getImageData(0, 0, 48, 48).data
      let lit = 0
      for (let i = 0; i < pixels.length; i += 4)
        if (Math.max(pixels[i], pixels[i + 1], pixels[i + 2]) > 25) lit++
      if (lit < (sample.width * sample.height) / 4) throw Error('Black doorway at ' + venue)
      g.keys.add('KeyW')
      const inside = frame(55)
      // Only faces between the front and rear walls can be seen from inside.
      checkBoxEnds(view.scene.getObjectByName('Walk-in interior'), 2, 0.14, g.room.depth)
      if (!g.room?.inside || !g.room.matches(door) || g.room.inward(g.position) < 1)
        throw Error('Failed to enter ' + venue)
      g.keys.clear()
      g.yaw += Math.PI
      const outside = frame(15)
      g.keys.add('KeyW')
      frame(96)
      if (g.room?.inside || Math.hypot(g.position.x - door.x, g.position.z - door.z) < 1)
        throw Error('Failed to leave ' + venue)
      return { ...extra, street, inside, outside }
    }
  })
  for (const venue of ['pharmacy', 'records', 'repair', 'ramen', 'hotel', 'work', 'home']) {
    const frames = await page.evaluate((venue) => window.visit(venue), venue)
    for (const [name, jpg] of Object.entries(frames))
      await writeFile('artifacts/room-' + venue + '-' + name + '.jpg', Buffer.from(jpg, 'base64'))
  }
  for (const [tenant, x, z, face] of [
    ['hotel', 231, 463.9333334071636, -Math.PI / 2],
    ['pharmacy', 495.91558895039554, 201, 0],
  ]) {
    const image = await page.evaluate((args) => window.checkSlope(...args), [tenant, x, z, face])
    await writeFile('artifacts/room-hill-' + tenant + '.jpg', Buffer.from(image, 'base64'))
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
