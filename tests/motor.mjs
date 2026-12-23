import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.route('**/fixture.html', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<body style="margin:0"></body>' }),
  )
  await page.goto('http://localhost:5181/fixture.html')
  const prompts = await page.evaluate(async () => {
    const html = await (await fetch('/')).text()
    document.body.append(new DOMParser().parseFromString(html, 'text/html').querySelector('#hud'))
    const { Game } = await import('/src/core/game.ts')
    const { updateHud } = await import('/src/ui/hud.ts')
    const { defaults, applySettings } = await import('/src/ui/preferences.ts')
    const g = new Game(1)
    g.tick(1 / 60)
    const read = () => {
      updateHud(g, false, performance.now())
      return document.querySelector('#hint').textContent
    }
    const aim = (p) => {
      const d = p.clone().sub(g.eye)
      g.yaw = Math.atan2(-d.x, -d.z)
      g.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z))
    }
    const shuttle = g.street.traffic.transit.shuttles.find((s) => s.id === 'A02/0,0/0')
    aim(shuttle.p)
    const objective = () => document.querySelector('#objective').textContent
    g.street.race = [g.position.clone()]
    g.street.deadline = 75
    g.flight = true
    read()
    const airRace = objective()
    g.flight = false
    read()
    const groundRace = objective()
    g.street.race = []
    const stop = read()
    const parked = g.street.traffic.parked.find((v) => v.kind === 'coupe')
    g.position.copy(parked.p).add({ x: 0, y: 0, z: parked.lane.X * 2 })
    aim(parked.p.clone().setY(parked.p.y + parked.height / 2))
    const parkingHint = read()
    g.click()
    const garage = [read()]
    for (let i = 0; i < 7; i++) {
      g.key('KeyE')
      garage.push(read())
    }
    g.click(true)
    const car = g.street.traffic.cars.find((v) => v.kind === 'coupe')
    g.position.copy(car.p).add({ x: 4, y: 0, z: 0 })
    aim(car.p.clone().setY(car.roof / 2))
    const near = read()
    g.pitch = 1.5
    const away = read()
    aim(car.p.clone().setY(car.roof / 2))
    g.key('KeyF')
    const ride = read()
    g.key('KeyE')
    const movingPreview = read()
    for (let i = 0; i < 6; i++) g.key('KeyE')
    g.click()
    const drive = read()
    car.damage = 1
    g.street.race = [g.position.clone()]
    read()
    const damaged = document.querySelector('#gear').textContent
    const gates = objective()
    car.damage = 0
    g.street.race = []
    const keycaps = [...document.querySelectorAll('#hint kbd')].map((key) => [
      key.dataset.action,
      key.textContent,
    ])
    applySettings({ ...defaults, mph: true, vehicleHints: false })
    const hidden = read(),
      speed = document.querySelector('#gear').textContent
    applySettings(defaults)
    car.free.velocity.setScalar(0)
    g.key('Space')
    g.keys.add('KeyA')
    for (let i = 0; i < 24; i++) g.tick(1 / 60)
    const flying = read()
    for (let i = 0; i < 96; i++) g.tick(1 / 60)
    const inverted = read()
    g.keys.clear()
    g.key('KeyE')
    const recovered = read()
    return {
      airRace,
      groundRace,
      damaged,
      gates,
      parkingHint,
      garage,
      near,
      away,
      ride,
      movingPreview,
      drive,
      stop,
      hidden,
      speed,
      flying,
      inverted,
      recovered,
      keycaps,
    }
  })
  assert.match(prompts.airRace, /Tab Stop flying to count gates/)
  assert.doesNotMatch(prompts.groundRace, /Stop flying/)
  assert.match(prompts.damaged, /km\/h.*ON FIRE.*Get off/)
  assert.match(prompts.gates, /Gates 1/)
  assert.match(prompts.stop, /A02/)
  assert.match(prompts.parkingHint, /Click \/ F +Board coupe.*Actions/)
  assert.deepEqual(
    prompts.garage.map((h) => h.split('E Next vehicle')[0].trim()),
    [
      'coupe',
      'Drift coupe',
      'Superbike',
      'Hydraulic lowrider',
      'Rocket car',
      'Monster truck',
      'Monowheel',
      'coupe',
    ],
  )
  for (const hint of prompts.garage)
    assert.match(hint, /E +Next vehicle.*Click \/ G +Drive.*Right click \/ F +Exit/)
  assert.match(prompts.near, /F +Board coupe/)
  assert.doesNotMatch(prompts.away, /Board/)
  assert.match(prompts.ride, /E +Next vehicle.*Click \/ G +Drive.*Right click \/ F +Exit/)
  assert.match(prompts.movingPreview, /Drift coupe.*E +Next vehicle/)
  assert.match(prompts.drive, /WASD.*Drive.*Mouse +Look.*Shift +Nitro.*Q +Handbrake.*Space +Jump/)
  assert.deepEqual(
    prompts.keycaps.filter(([action]) => ['run', 'overhead', 'jump'].includes(action)),
    [
      ['run', 'Shift'],
      ['overhead', 'Q'],
      ['jump', 'Space'],
    ],
  )
  assert.match(prompts.flying, /Roll in the air/)
  assert.match(prompts.inverted, /Right car/)
  assert.match(prompts.recovered, /Handbrake.*Jump/)
  assert.equal(prompts.hidden, '')
  assert.match(prompts.speed, /mph/)
  await page.evaluate(async () => {
    const { Game } = await import('/src/core/game.ts'),
      { View } = await import('/src/render/view.ts')
    const g = new Game(1),
      v = new View()
    v.resize(1)
    const { defaults, applySettings } = await import('/src/ui/preferences.ts')
    window.cityEffects = () => {
      applySettings({
        ...defaults,
        mist: false,
        haze: false,
        interiors: false,
        shadowStrength: 0.25,
        windDebris: false,
      })
      v.draw(g, 0, g.time, 'game', true)
      const u = v.city.uniforms
      const values = [
        u.mistDensity.value,
        u.streetHaze.value,
        u.interiorStrength.value,
        u.shadowStrength.value,
        v.city.debris.mesh.visible,
      ]
      applySettings(defaults)
      return values
    }
    const render = () => {
      v.draw(g, 1 / 60, g.time, 'game', true)
      return v.renderer.domElement.toDataURL('image/jpeg', 0.93).split(',')[1]
    }
    g.tick(1 / 60)
    const car = g.street.traffic.cars.find((v) => v.kind === 'coupe')
    // Approach from the side and look at the coupe, clear of the bus across the road.
    g.position.copy(car.p).add({ x: -4, y: 0, z: 0 })
    g.yaw = -Math.PI / 2
    g.pitch = Math.atan2(car.roof / 2 - g.eye.y, 4)
    g.key('KeyF')
    if (g.street.aboard !== car) throw new Error('Failed to board the targeted coupe')
    g.key('KeyG')
    g.keys.add('KeyW')
    let tick = 0
    window.travel = (ticks) => {
      // Move into the passing lane to clear the bus at the first stop.
      for (let i = 0; i < ticks; i++, tick++) {
        if (tick === 40) g.keys.add('KeyA')
        if (tick === 60) g.keys.delete('KeyA')
        if (tick === 79) g.keys.add('KeyD')
        if (tick === 101) g.keys.delete('KeyD')
        g.tick(1 / 60)
      }
      return {
        image: render(),
        distance: car.distance,
        driver: g.street.seat?.drive,
        error: v.renderer.getContext().getError(),
        x: g.position.x,
        z: g.position.z,
      }
    }
    window.checkNitro = () => {
      // Start on level ground, away from the final collision on the long route.
      const game = new Game(1)
      game.tick(1 / 60)
      const coupe = game.street.traffic.parked.find((car) => car.kind === 'coupe')
      game.position.copy(coupe.p)
      game.pitch = 1.5
      game.key('KeyF')
      game.key('KeyG')
      game.keys.add('ShiftLeft')
      for (let i = 0; i < 30; i++) game.tick(1 / 60)
      v.draw(game, 0, game.time, 'game', true)
      const jets = v.motors.jets.count
      const speedEffect = v.grade.uniforms.speed.value
      game.keys.delete('ShiftLeft')
      game.tick(1 / 60)
      v.draw(game, 0, game.time, 'game', true)
      return {
        jets,
        speedEffect,
        released: v.motors.jets.visible,
        error: v.renderer.getContext().getError(),
      }
    }
    window.pilot = async () => {
      const { updateHud } = await import('/src/ui/hud.ts')
      const game = new Game(1)
      for (let i = 0; i < 12; i++) game.tick(1 / 60)
      const c = game.aircraft.pool.find((c) => c.profile === 'drifter')
      game.position.copy(c.p).setY(c.roof - c.height / 2 - game.eyeHeight)
      game.position.x -= 4
      game.yaw = -Math.PI / 2
      game.pitch = 0
      const hint = () => {
        updateHud(game, false, performance.now())
        return document.querySelector('#hint').textContent
      }
      const board = hint()
      game.key('KeyF')
      const ride = hint()
      game.key('KeyG')
      // Match the open ascent in the drifter simulation test before crossing S30.
      game.keys.add('Space')
      for (let i = 0; i < 390; i++) game.tick(1 / 60)
      game.keys.add('KeyW')
      game.keys.add('ShiftLeft')
      for (let i = 0; i < 360; i++) game.tick(1 / 60)
      v.draw(game, 1 / 60, game.time, 'game', true)
      return {
        board,
        ride,
        pilot: hint(),
        z: c.p.z,
        y: c.p.y,
        error: v.renderer.getContext().getError(),
        image: v.renderer.domElement.toDataURL('image/jpeg', 0.93).split(',')[1],
      }
    }
    window.rideShuttle = () => {
      g.keys.clear()
      g.flight = false
      g.velocity.setScalar(0)
      g.position.set(0, 0, 0)
      g.tick(1 / 60)
      const stop = g.street.traffic.transit.platforms.find((s) => s.id === 'A02/0,0/0')
      g.position.copy(stop.kerb)
      g.key('KeyF')
      for (let i = 0; i < 60 * 60; i++) {
        g.tick(1 / 60)
        if (g.street.air?.phase === 'cruise' && g.street.air.speed > 10) return render()
      }
    }
    window.finish = () => {
      g.keys.clear()
      g.key('KeyF')
      g.tick(1 / 60)
      const roof = g.street.surf === car
      g.key('Tab')
      g.keys.add('KeyW')
      g.yaw = 0
      g.pitch = 0.32
      for (let i = 0; i < 100; i++) g.advance(0.1)
      g.pitch = -0.94
      const flight = render()
      g.flight = false
      const site = g.world.sites
        .filter((s) => s.p.y > 20 && s.p.y < 60)
        .sort((a, b) => a.p.distanceToSquared(g.position) - b.p.distanceToSquared(g.position))[0]
      g.position.copy(site.p)
      g.position.y += 6
      g.yaw = Math.atan2(g.position.x - car.p.x, g.position.z - car.p.z)
      g.pitch = -0.83
      g.renderOffset.setScalar(0)
      return { flight, roof, rooftop: render() }
    }
    render()
    await v.courierReady
    const { scenery, roadTraffic } = await import('/src/core/config.ts')
    const near = v.motors.pools.get('bike')
    const far = v.motors.pools.get('distant')
    if (!far || !near.geometry.attributes._axle) throw new Error('Missing courier geometry')
    near.geometry.computeBoundingBox()
    const size = near.geometry.boundingBox.getSize(g.position.clone())
    const [length, width, height] = roadTraffic.fleet.bike
    if (
      size.x > width ||
      size.y > height ||
      size.z > length ||
      Math.abs(near.geometry.boundingBox.min.y) > 0.001
    )
      throw new Error('Courier outside vehicle bounds')
    const sample = new Game(1)
    sample.tick(1 / 60)
    const traffic = sample.street.traffic
    const bike = traffic.cars.find((c) => c.kind === 'bike')
    traffic.cars.splice(0, traffic.cars.length, bike)
    traffic.parked.length = 0
    bike.distance = 3.5
    bike.p.set(6.3, 0.05, 16)
    bike.prev.copy(bike.p)
    sample.yaw = -Math.PI / 2
    const { model_end, fade_start_fraction } = scenery.visibility
    for (const [fraction, high, low] of [
      [0.25, 1, 0],
      [(1 + fade_start_fraction) / 2, 1, 1],
      [1.1, 0, 1],
    ]) {
      sample.position.set(bike.p.x - model_end * fraction, 1.25 - sample.eyeHeight, bike.p.z)
      sample.world.update(sample.position)
      v.draw(sample, 0, 4, 'game', true)
      if (near.count !== high || far.count !== low || v.renderer.getContext().getError())
        throw new Error('Courier transition failed at ' + fraction)
      for (const mesh of [near, far]) {
        if (!mesh.count) continue
        const scale = sample.position
          .clone()
          .setFromMatrixScale(v.camera.matrix.clone().fromArray(mesh.instanceMatrix.array))
        const travel = mesh.geometry.attributes.state.getZ(0)
        if (
          scale.distanceTo(sample.position.clone().setScalar(1.1)) > 1e-5 ||
          Math.abs(travel * scale.z - bike.distance) > 1e-5
        )
          throw Error('Courier scale or wheel travel changed between levels of detail')
        mesh.geometry.computeBoundingBox()
        const extent = mesh.geometry.boundingBox.getSize(sample.position.clone()).multiply(scale)
        if (extent.x > width || extent.z > length || extent.y > height)
          throw Error('Scaled rider outside vehicle bounds')
      }
    }
  })
  for (const [name, ticks] of [
    ['board', 1],
    ['drive', 240],
    ['crossing', 1200],
    ['district', 1800],
  ]) {
    const { image, driver, distance, error, x, z } = await page.evaluate((n) => travel(n), ticks)
    assert.equal(error, 0)
    assert.equal(driver, true)
    console.log(name, { distance, x, z })
    if (name === 'drive') assert.ok(x > 0 && x < 4 && z < -30)
    if (name === 'district') assert.ok(distance > 64)
    await writeFile('artifacts/road-' + name + '.jpg', Buffer.from(image, 'base64'))
  }
  const { flight, roof, rooftop } = await page.evaluate(() => finish())
  assert.ok(roof)
  for (const [name, image] of Object.entries({ flight, rooftop }))
    await writeFile('artifacts/road-' + name + '.jpg', Buffer.from(image, 'base64'))
  const shuttle = await page.evaluate(() => rideShuttle())
  assert.ok(shuttle)
  await writeFile('artifacts/road-shuttle.jpg', Buffer.from(shuttle, 'base64'))
  assert.deepEqual(await page.evaluate(() => cityEffects()), [0, 0, 0, 0.25, false])
  const boost = await page.evaluate(() => checkNitro())
  assert.equal(boost.jets, 2)
  assert.ok(boost.speedEffect > 0)
  assert.equal(boost.released, false)
  assert.equal(boost.error, 0)
  const sky = await page.evaluate(() => pilot())
  assert.match(sky.board, /Board drifter skycraft/)
  assert.match(sky.ride, /Pilot/)
  assert.match(sky.pilot, /Climb/)
  assert.ok(sky.z > 64 && sky.y > 60)
  assert.equal(sky.error, 0)
  await writeFile('artifacts/road-skycraft.jpg', Buffer.from(sky.image, 'base64'))
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
