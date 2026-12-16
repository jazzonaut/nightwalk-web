import { setPreset } from './render/presets.ts'
import styles from './ui/style.css?inline'
import { updateHud } from './ui/hud.ts'
import type { createSceneryPanel } from './ui/scenery.ts'
import { createMenus } from './ui/menus.ts'
import { action, bindings } from './ui/controls.ts'
import { Game } from './core/game.ts'
import { defaults, normalizeSettings, applySettings } from './ui/preferences.ts'
import { presets, core, beacons } from './core/config.ts'
import { View } from './render/view.ts'
import { Sound } from './audio.ts'
// Keep the startup screen independent of the main stylesheet request.
const sheet = document.createElement('style')
sheet.textContent = styles
document.head.append(sheet)
const el = (selector: string) => document.querySelector<HTMLElement>(selector)!
const main = el('main'),
  panel = el('#panel'),
  hud = el('#hud'),
  sound = new Sound()
const view = new View(),
  canvas = view.renderer.domElement
const prefs = { ...defaults, bindings }
try {
  Object.assign(prefs, JSON.parse(localStorage.getItem('nightwalk') ?? '{}'))
} catch {}
normalizeSettings(prefs)
if (!Number.isInteger(prefs.preset) || !presets[prefs.preset]) prefs.preset = 0
for (const code of Object.keys(bindings)) {
  if (prefs.bindings?.[code]) bindings[code] = prefs.bindings[code]
}
prefs.bindings = bindings
function apply() {
  applySettings(prefs)
  prefs.msaa = view.aa.configure(prefs.msaa, prefs.fxaa, prefs.taa)
  view.resize(prefs.scale)
  view.bloom.enabled = prefs.bloom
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
let editor: ReturnType<typeof createSceneryPanel> | undefined
let openingEditor = false
async function openEditor() {
  if (openingEditor) return
  openingEditor = true
  try {
    if (!editor) {
      const { createSceneryPanel } = await import('./ui/scenery.ts')
      editor = createSceneryPanel((group, key) => {
        view.city.refreshScenery(group, key)
        view.aa.reset()
      }, closeEditor)
    }
    game.clearInput()
    editor.show()
    document.exitPointerLock()
    main.hidden = true
    hud.hidden = true
  } catch (error) {
    console.error(error)
    game.say('Scenery editor unavailable')
  } finally {
    openingEditor = false
  }
}
function closeEditor() {
  editor?.hide()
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
  if (!editor?.open && playing && !document.pointerLockElement) pause()
})
window.addEventListener('blur', () => {
  if (playing && !editor?.open) pause()
})
window.addEventListener('keydown', (e) => {
  if (e.code === 'F2' && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault()
    if (!e.repeat) editor?.open ? closeEditor() : openEditor()
    return
  }
  if (e.repeat) return
  const toggle =
    e.code === 'Digit0' &&
    !action(e.code) &&
    (editor?.open ? !(e.target instanceof HTMLInputElement) : playing || tour)
  if (toggle || (!editor?.open && /^Digit[1-9]$/.test(e.code))) {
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
  if (editor?.open) return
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
    if (main.classList.contains('title') && action(e.code) === 'KeyN') menu('tour')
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
  if (editor?.open) return
  if (playing && !tour && (document.pointerLockElement || e.buttons)) {
    const scale =
      game.pov || game.rotating ? beacons.prism.rotation_sensitivity * 0.01 : prefs.sensitivity
    game.look(
      e.movementX * scale,
      e.movementY * scale * (prefs.invertY && !game.pov && !game.rotating ? -1 : 1),
    )
  }
}
canvas.onmousedown = (e) => {
  if (editor?.open) return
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
  if (!editor?.open && playing && !tour) game.wheel(Math.sign(e.deltaY))
}
const boot = el('#boot'),
  status = el('#boot span')
let ready = false
const textures = view.city.texturesReady
status.textContent = 'Loading city textures…'
view.city.textureManager.onProgress = (_, done, total) => {
  status.textContent =
    done === total ? 'Preparing lighting…' : 'Loading city textures · ' + done + ' / ' + total
}
async function prepare() {
  try {
    await Promise.all([textures, view.prepareCity(game, prefs.wet)])
  } catch (error) {
    // Let the ordinary draw path compile synchronously if precompilation is unavailable.
    console.warn('City precompilation unavailable', error)
    await textures
  }

  ready = true
  if (main.hidden) status.textContent = 'Entering the city…'
}
function titleFrame(now: number) {
  if (ready) {
    boot.remove()
    frame(now)
    return
  }
  time += Math.min(0.1, (now - last) / 1000)
  last = now
  view.draw(game, 0, time, 'title', prefs.wet)
  requestAnimationFrame(titleFrame)
}
function frame(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000)
  last = now
  if (editor?.open) {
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
requestAnimationFrame((now) => {
  titleFrame(now)
  boot.classList.add('live')
  requestAnimationFrame(prepare)
})
