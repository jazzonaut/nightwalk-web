import { setPreset } from './render/presets.ts'
import './ui/style.css'
import { updateHud } from './ui/hud.ts'
import { createSceneryPanel } from './ui/scenery.ts'
import { createMenus } from './ui/menus.ts'
import { action, bindings } from './ui/controls.ts'
import { Game } from './core/game.ts'
import { presets, skycraft, core, audio, physics, beacons } from './core/config.ts'
import { View } from './render/view.ts'
import { Sound } from './audio.ts'
const el = (selector: string) => document.querySelector<HTMLElement>(selector)!
const main = el('main'),
  panel = el('#panel'),
  hud = el('#hud'),
  sound = new Sound()
const view = new View(),
  canvas = view.renderer.domElement
const defaults = {
  bindings: { ...bindings },
  showFps: core.ui.show_fps,
  showModes: core.ui.show_mode_cards,
  musicEnabled: audio.music.enabled,
  sfxEnabled: audio.sfx.enabled,
  density: skycraft.density,
  scale: core.graphics.render_scale,
  msaa: core.graphics.msaa,
  fxaa: core.graphics.fxaa,
  taa: core.graphics.taa,
  wet: true,
  shadows: core.graphics.city_shadows.enabled,
  bloom: core.graphics.bloom_enabled,
  grading: core.graphics.color_grading_enabled,
  mutedNeon: core.graphics.muted_neon_enabled,
  chromatic: core.graphics.chromatic_aberration_enabled,
  vignette: core.graphics.vignette_enabled,
  grain: core.graphics.film_grain_enabled,
  rain: core.weather.rain_enabled,
  dynamicWeather: core.weather.dynamic_weather,
  sensitivity: physics.movement.mouse_sensitivity,
  music: audio.music.master_volume,
  sfx: audio.sfx.master_volume,
  ambience: audio.sfx.extra_ambience,
  spatial: audio.sfx.spatial_ambience,
  loop: audio.music.loop_enabled,
  level: 1,
  mode: 0,
  preset: 0,
}
export type Preferences = typeof defaults
const prefs = { ...defaults, bindings }
try {
  Object.assign(prefs, JSON.parse(localStorage.getItem('nightwalk') ?? '{}'))
} catch {}
if (!Number.isInteger(prefs.preset) || !presets[prefs.preset]) prefs.preset = 0
for (const code of Object.keys(bindings)) {
  if (prefs.bindings?.[code]) bindings[code] = prefs.bindings[code]
}
prefs.bindings = bindings
function apply() {
  skycraft.density = prefs.density
  prefs.msaa = view.aa.configure(prefs.msaa, prefs.fxaa, prefs.taa)
  view.resize(prefs.scale)
  core.graphics.city_shadows.enabled = prefs.shadows
  view.bloom.enabled = prefs.bloom
  core.graphics.color_grading_enabled = prefs.grading
  core.graphics.muted_neon_enabled = prefs.mutedNeon
  core.graphics.chromatic_aberration_enabled = prefs.chromatic
  core.graphics.vignette_enabled = prefs.vignette
  core.graphics.film_grain_enabled = prefs.grain
  core.weather.rain_enabled = prefs.rain
  core.weather.dynamic_weather = prefs.dynamicWeather
  view.effects.rain.visible = prefs.rain
  setPreset(view, prefs.preset)
  save()
}
function save() {
  try {
    localStorage.setItem('nightwalk', JSON.stringify(prefs))
  } catch {}
}
apply()
window.addEventListener('resize', apply)
// Browsers require a gesture before the title music can start.
window.addEventListener('pointerdown', () => sound.start(prefs), { once: true })
window.addEventListener('keydown', () => sound.start(prefs), { once: true })
let game = new Game(),
  playing = false,
  tour = false,
  session = false,
  time = 0,
  last = performance.now()
const editor = createSceneryPanel((group, key) => {
  view.city.refreshScenery(group, key)
  view.aa.reset()
}, closeEditor)

function openEditor() {
  game.clearInput()
  editor.show()
  document.exitPointerLock()
  main.hidden = true
  hud.hidden = true
}
function closeEditor() {
  editor.hide()
  if (tour) {
    if (playing) captureMouse()
    return
  }
  if (playing) resume()
  else main.hidden = false
}

const menu = createMenus(panel, prefs, defaults, {
  editScenery: openEditor,
  samples: view.aa.supported,
  apply,
  resume,
  start() {
    game = new Game(prefs.level, !!prefs.mode)
    session = true
    resume()
  },
  quit() {
    session = false
    game = new Game(1, false)
  },
  tour() {
    tour = true
    main.hidden = true
    sound.start(prefs)
  },
  inSession: () => session,
})
function resume() {
  playing = true
  tour = false
  main.hidden = true
  hud.hidden = false
  sound.start(prefs)
  captureMouse()
}
function captureMouse() {
  canvas.requestPointerLock()?.catch(() => game.say('Click to capture mouse'))
}
function pause() {
  playing = false
  tour = false
  game.clearInput()
  document.exitPointerLock()
  menu('pause')
}
function leaveTour() {
  tour = false
  game.world.update(game.p)
  if (session) hud.hidden = false
  else menu('title')
}
document.addEventListener('pointerlockchange', () => {
  if (!editor.open && playing && !document.pointerLockElement) pause()
})
window.addEventListener('blur', () => {
  if (playing && !editor.open) pause()
})
window.addEventListener('keydown', (e) => {
  if (e.code === 'F2' && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault()
    if (!e.repeat) editor.open ? closeEditor() : openEditor()
    return
  }
  if (e.repeat) return
  const toggle =
    e.code === 'Digit0' &&
    !action(e.code) &&
    (editor.open ? !(e.target instanceof HTMLInputElement) : playing || tour)
  if (toggle || (!editor.open && /^Digit[1-9]$/.test(e.code))) {
    if (e.altKey || e.ctrlKey || e.metaKey) return
    e.preventDefault()
    if (toggle) {
      prefs.mutedNeon = !prefs.mutedNeon
      core.graphics.muted_neon_enabled = prefs.mutedNeon
    } else prefs.preset = Number(e.code.slice(-1)) - 1
    setPreset(view, prefs.preset)
    save()
    const label = el('#preset')
    label.textContent = toggle
      ? prefs.mutedNeon
        ? 'Muted Neon on'
        : 'Muted Neon off'
      : 'Preset: ' + presets[prefs.preset].name
    label.getAnimations().forEach((a) => a.cancel())
    label.classList.add('showing')
    label.animate([{ opacity: 1 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }], 2000).onfinish =
      () => label.classList.remove('showing')
    return
  }
  if (editor.open) return
  if (tour) {
    leaveTour()
    return
  }
  if (e.code === 'Escape') {
    if (playing && game.pov) game.key('Escape')
    else if (playing) pause()
    else if (main.classList.contains('pause')) resume()
    else menu(session ? 'pause' : 'title')
    return
  }
  if (!playing) {
    if (main.classList.contains('title') && e.code === 'KeyN') menu('tour')
    return
  }
  e.preventDefault()
  const code = action(e.code)
  if (code === 'KeyN') {
    tour = true
    hud.hidden = true
    game.clearInput()
    return
  }
  game.keys.add(code)
  game.key(code)
})
window.addEventListener('keyup', (e) => game.keys.delete(action(e.code)))
canvas.onmousemove = (e) => {
  if (editor.open) return
  if (playing && !tour && (document.pointerLockElement || e.buttons)) {
    const scale =
      game.pov || game.rotating ? beacons.prism.rotation_sensitivity * 0.01 : prefs.sensitivity
    game.look(e.movementX * scale, e.movementY * scale)
  }
}
canvas.onmousedown = (e) => {
  if (editor.open) return
  if (tour) {
    leaveTour()
    return
  }
  if (!playing) return
  if (!document.pointerLockElement) {
    canvas.requestPointerLock()?.catch(() => {})
    return
  }
  game.click(e.button === 2)
}
window.onmouseup = () => game.release()
canvas.oncontextmenu = (e) => e.preventDefault()
canvas.onwheel = (e) => {
  if (!editor.open && playing && !tour) game.wheel(Math.sign(e.deltaY))
}
function frame(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000)
  last = now
  if (editor.open) {
    // Freeze gameplay and the tour camera while shaders keep animating.
    time += dt
    const preview = editor.preview
    view.draw(preview ?? game, 0, time, tour && !preview ? 'tour' : 'game', prefs.wet)
    sound.update(game, false, prefs, view)
    requestAnimationFrame(frame)
    return
  }
  if (playing && !tour) {
    game.advance(dt)
    updateHud(game, prefs.showFps, now)
  }
  if (playing || !session || tour) time += dt
  view.draw(
    game,
    session && !playing ? 0 : dt,
    time,
    tour ? 'tour' : session ? 'game' : 'title',
    prefs.wet,
  )
  sound.update(game, playing && !tour, prefs, playing || tour ? view : undefined)
  requestAnimationFrame(frame)
}
menu('title')
requestAnimationFrame(frame)
// Let the title assets finish loading before the first city shader compilation.
window.addEventListener(
  'load',
  () =>
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (!editor.open && !session && !tour) {
          view.draw(game, 0, time, 'game', prefs.wet)
          view.draw(game, 0, time, 'title', prefs.wet)
        }
      }),
    ),
  { once: true },
)
