import { actions } from '../src/core/actions.ts'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { scenery, defaultPreset, presetAtmospheres } from '../src/core/config.ts'

const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 1024, height: 660 } })
  page.setDefaultTimeout(7000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5181')
  const panel = page.locator('#scenery')
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  const press = (key) => page.keyboard.press(key)
  const fill = (key, v) => panel.locator('#sc-' + key).fill(String(v))
  async function exported() {
    const [file] = await Promise.all([page.waitForEvent('download'), click('Export JSON')])
    assert.equal(file.suggestedFilename(), 'scenery.json')
    return JSON.parse(await readFile(await file.path(), 'utf8'))
  }
  await press('F2')
  await panel.waitFor()
  await click('Atmosphere')
  await click('Freeze time')
  const startup = { ...scenery, atmosphere: presetAtmospheres[defaultPreset] }
  assert.deepEqual(await exported(), startup)
  await click('Amber stencil')
  const amber = (await exported()).atmosphere
  assert.equal(amber.skyline_softness, 2)
  assert.deepEqual(amber, startup.atmosphere)
  assert.equal(amber.volume_gain, 1.5)
  await click('Dusky stencil')
  const dusk = (await exported()).atmosphere
  assert.ok(dusk.skyline_softness > 0)
  await fill('skyline_softness', 0)
  assert.deepEqual((await exported()).atmosphere, { ...dusk, skyline_softness: 0 })
  await click('Sodium fog')
  await panel.locator('#sc-medium').selectOption({ label: 'Pencil' })
  await fill('fog_gain', 2.5)
  await click('Show original')
  const atmosphere = (await exported()).atmosphere
  assert.equal(atmosphere.medium, 3)
  assert.equal(atmosphere.fog_gain, 2.5)
  assert.ok(atmosphere.warmth > 0)
  await click('Show edits')
  await click('Run clock')
  await click('Reset group')
  assert.deepEqual((await exported()).atmosphere, startup.atmosphere)
  await click('Range')
  await panel.getByText('City of Landmarks', { exact: true }).click()
  for (const name of ['Tidewheel', 'Cascade fountain', 'Helix']) {
    await click(name)
    assert.equal(await panel.locator('select').inputValue(), name)
    assert.equal(
      await panel.getByRole('button', { name, exact: true }).getAttribute('aria-pressed'),
      'true',
    )
  }
  await click('Return to current camera')
  assert.equal(await panel.locator('select').inputValue(), '')
  await panel.getByText('City of Landmarks', { exact: true }).click()
  for (const name of ['Indigo gardens', 'Indigo lantern']) {
    await panel.locator('select').selectOption(name)
    assert.equal(await panel.locator('select').inputValue(), name)
  }
  await panel.locator('select').selectOption('Holographic kiosk')
  for (const [group, label] of Object.entries({
    visibility: 'Range',
    after_dark: 'After dark',
    islands: 'Islands',
    facades: 'Facades',
    indigo_tower: 'Indigo Tower',
    fleet: 'Fleet',
    motorway: 'Motorway',
    blocks: 'City',
    interiors: 'Life',
    shops: 'Shops',
    street: 'Street',
    model_scale: 'Models',
    hologram: 'Globe',
  })) {
    await click(label)
    const actual = await panel
      .locator('.sc-fields input:not([type=range])')
      .evaluateAll((inputs) =>
        inputs.map((i) =>
          i.checkValidity() ? (i.type === 'number' ? i.valueAsNumber : i.value) : null,
        ),
      )
    assert.deepEqual(actual, Object.values(scenery[group]).flat())
  }
  await fill('radius', 1.1)
  await fill('fade_start', 100)
  await press('Enter')
  assert.equal(
    await panel.locator('#sc-fade_start').inputValue(),
    String(scenery.hologram.fade_start),
  )
  await click('Islands')
  await panel.locator('select').selectOption('Island lights')
  await fill('grass_patches_per_m2', 0.5)
  await fill('trail_width_m', 2)
  await fill('shore_rock_spacing_m', 1.5)
  await fill('lake_plank_width_m', 0.3)
  await fill('lake_groves', 8)
  await click('Facades')
  await fill('steel', '#cc2233')
  await fill('accent_colors-1', '#00ff00')
  await click('Shops')
  await fill('bay_width', 8)
  await click('Street')
  await fill('litter_spacing', 14)
  await fill('wind_debris_chance', 0.25)
  await fill('wind_debris_travel_m', 9)
  await fill('wind_debris_lift_m', 1.5)
  await fill('ripple_strength', 0.25)
  await click('Fleet')
  await fill('paint-7', '#cc9900')
  await fill('window_glow', 0.3)
  await click('City')
  await fill('train_interval', 45)
  await fill('district_colors-2', '#cafeff')
  await click('Life')
  await fill('room_depth', 2.5)
  await fill('pendants_per_bay', 4)
  await fill('retreat_strength', 0.35)
  await fill('resident_cycle_seconds', 22)
  await click('Range')
  await panel.locator('input[type=range]').first().press('ArrowLeft')
  await click('Models')
  await fill('kiosk', 2.25)
  const edited = await exported()
  assert.deepEqual(edited.islands, {
    grass_patches_per_m2: 0.5,
    trail_width_m: 2,
    shore_rock_spacing_m: 1.5,
    lake_plank_width_m: 0.3,
    lake_groves: 8,
  })
  assert.equal(edited.model_scale.kiosk, 2.25)
  assert.equal(edited.facades.steel, '#cc2233')
  assert.equal(edited.facades.accent_colors[1], '#00ff00')
  assert.equal(edited.shops.bay_width, 8)
  assert.equal(edited.street.litter_spacing, 14)
  assert.equal(edited.street.wind_debris_chance, 0.25)
  assert.equal(edited.street.wind_debris_travel_m, 9)
  assert.equal(edited.street.wind_debris_lift_m, 1.5)
  assert.equal(edited.street.ripple_strength, 0.25)
  assert.equal(edited.fleet.paint[7], '#cc9900')
  assert.equal(edited.fleet.window_glow, 0.3)
  assert.equal(edited.blocks.train_interval, 45)
  assert.equal(edited.blocks.district_colors[2], '#cafeff')
  assert.equal(edited.interiors.room_depth, 2.5)
  assert.equal(edited.interiors.pendants_per_bay, 4)
  assert.equal(edited.interiors.retreat_strength, 0.35)
  assert.equal(edited.interiors.resident_cycle_seconds, 22)
  assert.equal(edited.hologram.radius, 1.1)
  assert.ok(edited.visibility.fade_start_fraction < scenery.visibility.fade_start_fraction)
  await click('Reset group')
  edited.model_scale = scenery.model_scale
  assert.deepEqual(await exported(), edited)
  await click('Reset all')
  assert.deepEqual(await exported(), startup)
  await press('Escape')
  await click('New game')
  await click('Start game')
  await page.locator('#hud').waitFor()
  await press('F2')
  for (const name of [
    'Confluence',
    'Island lights',
    'Canal headland',
    'Island ridge',
    'High bridge',
    'River crossing',
    'Canal walk',
    'River aerial',
  ]) {
    await panel.locator('select').selectOption(name)
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    )
  }
  await panel.locator('select').selectOption('Balconies')
  await press('F2')
  await page.locator('#hud').waitFor()
  await press(actions.immersive)
  await page.locator('#hud').waitFor({ state: 'hidden' })
  await press('F2')
  await panel.waitFor()
  await press('Escape')
  assert.ok(await page.locator('#hud').isHidden())
  await press(actions.immersive)
  await page.locator('#hud').waitFor()
  await press('Escape')
  const sceneryButton = page.getByRole('button', { name: 'Scenery', exact: true })
  for (const [width, height] of [
    [640, 240],
    [375, 667],
    [1280, 720],
  ]) {
    await page.setViewportSize({ width, height })
    const box = await sceneryButton.boundingBox()
    const resume = await page.getByRole('button', { name: 'Resume' }).boundingBox()
    assert.equal(box.x, resume.x, 'Pause actions must stay in one column')
    assert.ok(
      box && box.y >= 0 && box.y + box.height <= height,
      'Scenery must be visible on pause at ' + width + ' × ' + height,
    )
  }
  await click('Scenery')
  await click('Fleet')
  await click('Full view')
  assert.ok(await panel.locator('article').isHidden())
  await click('Show controls')
  assert.equal(await panel.locator('h3').textContent(), 'Fleet')
  for (const [width, height] of [
    [375, 667],
    [640, 360],
    [960, 540],
    [1280, 720],
  ]) {
    await page.setViewportSize({ width, height })
    assert.ok(
      await panel.evaluate(
        (dialog) =>
          [dialog, ...dialog.querySelectorAll('article,nav')].every(
            (el) => el.scrollWidth <= el.clientWidth,
          ) && dialog.scrollHeight <= dialog.clientHeight,
      ),
      'Scenery layout ' + width + ' × ' + height,
    )
  }
  await click('Back from scenery')
  await sceneryButton.waitFor()
  await click('Resume')
  await page.locator('#hud').waitFor()
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
