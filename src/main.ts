// Application entry point. Creates the persistent renderer and sound system,
// owns menu transitions, pointer lock, input routing, the animation clock and
// the active Game, and drives the loading screen and WebGL context recovery.
//
// Statement order below is significant: settings are applied before the
// first Game is built, and listeners are registered in a fixed order.
// tests/benchmark.mjs injects timing hooks by matching the simulation step
// and the gameplay sound update in drawFrame as text; keep both intact.

import { createTouchControls } from './ui/touch.ts'
import { actions } from './core/actions.ts'
import { setPreset } from './render/presets.ts'
import styles from './ui/style.css?inline'
import { rangeHud, updateRange } from './ui/range.ts'
import { updateHud } from './ui/hud.ts'
import type { createSceneryPanel } from './ui/scenery.ts'
import { createActionWheel } from './ui/action-wheel.ts'
import { sessionActions } from './ui/session-actions.ts'
import { createMenus } from './ui/menus.ts'
import { action } from './ui/controls.ts'
import { Game } from './core/game.ts'
import { defaults, applySettings, performanceLevels } from './ui/preferences.ts'
import { loadPreferences, savePreferences } from './ui/saved-preferences.ts'
import { presets, presetAtmospheres, scenery } from './core/config.ts'
import { View } from './render/view.ts'
import { Sound } from './audio/sound.ts'

// ---------------------------------------------------------------------------
// Persistent page objects

// Keep the startup screen independent of the main stylesheet request.
const sheet = document.createElement('style')
sheet.textContent = styles
document.head.append(sheet)

const element = (selector: string) => document.querySelector<HTMLElement>(selector)!
const main = element('main'),
  panel = element('#panel'),
  hud = element('#hud'),
  sound = new Sound()
const view = new View(),
  canvas = view.renderer.domElement
const recovery = document.querySelector<HTMLDialogElement>('#graphics-recovery')!

/** Duration of the on-screen preset name, in milliseconds. */
const presetLabelMs = 2000

// ---------------------------------------------------------------------------
// Preferences

let touchMode = matchMedia('(pointer: coarse)').matches
// Start touch devices on the lightest preset. Saved values still take priority.
const initial = touchMode
  ? { ...defaults, ...performanceLevels(view.antiAlias.supported)[0].values }
  : defaults
const prefs = loadPreferences(initial)
let activePreset = -1

// Restore a look on selection, preserving live F2 edits across resizes.
function refreshLook(bypass = false) {
  if (activePreset !== prefs.preset) {
    activePreset = prefs.preset
    Object.assign(scenery.atmosphere, presetAtmospheres[activePreset])
  }
  setPreset(view, activePreset, bypass, scenery.atmosphere)
}

/** Push preferences into the config, renderer and post effects, then save. */
function apply() {
  applySettings(prefs)
  prefs.msaa = view.antiAlias.configure(prefs.msaa, prefs.fxaa, prefs.taa)
  view.resize(prefs.scale)
  view.bloom.enabled = prefs.bloom
  view.effects.rain.visible = prefs.rain
  refreshLook()
  save()
}

function save() {
  savePreferences(prefs)
}

apply()
window.addEventListener('resize', () => {
  if (!recovery.open) apply()
})

// Browsers require a gesture before the title music can start.
window.addEventListener('pointerdown', () => sound.start(prefs), { once: true })
window.addEventListener('keydown', () => sound.start(prefs), { once: true })

// ---------------------------------------------------------------------------
// Session state

/** The active game. Before New Game it is a placeholder for the title scene. */
let game = new Game(),
  /** Simulation is running and input goes to the game. */
  playing = false,
  /** The city tour camera is active. */
  tour = false,
  /** A started game exists, even while paused. */
  session = false,
  /** Shader animation clock in seconds. */
  time = 0,
  /** Timestamp of the previous animation frame in milliseconds. */
  last = performance.now(),
  /** Pending requestAnimationFrame handle. */
  animation = 0

// ---------------------------------------------------------------------------
// Scenery editor (F2), loaded on first use

let editor: ReturnType<typeof createSceneryPanel> | undefined
let openingEditor = false

async function openEditor() {
  if (openingEditor) return
  openingEditor = true
  try {
    if (!editor) {
      const { createSceneryPanel } = await import('./ui/scenery.ts')
      editor = createSceneryPanel(
        (group, key) => {
          if (!group || group === 'atmosphere') refreshLook()
          if (group !== 'atmosphere') view.city.refreshScenery(group, key)
          view.antiAlias.reset()
        },
        closeEditor,
        refreshLook,
      )
    }
    game.clearInput()
    editor.show(view.traffic, view.camera.position, prefs.preset)
    touch.show(false)
    document.exitPointerLock?.()
    main.hidden = true
    hud.hidden = true
  } catch (error) {
    console.error(error)
    game.say('Scenery editor unavailable')
  } finally {
    openingEditor = false
  }
}

/** Return to wherever the editor was opened from: tour, gameplay or a menu. */
function closeEditor() {
  editor?.hide()
  if (tour) {
    if (touchMode) touch.show(true, true)
    else if (playing) captureMouse()
    return
  }
  if (playing) resume()
  else main.hidden = false
}

// ---------------------------------------------------------------------------
// Menus and session transitions
const wheel = createActionWheel(resume)
const touch = createTouchControls(() => game, look, handleGameKey, pause, openWheel, leaveTour)
document.body.classList.toggle('touch-mode', touchMode)
window.addEventListener(
  'pointerdown',
  (event) => {
    if (event.pointerType !== 'mouse' && !touchMode) {
      touchMode = true
      if (document.pointerLockElement) document.exitPointerLock?.()
      document.body.classList.add('touch-mode')
      if ((playing || tour) && !editor?.open) touch.show(true, tour)
    } else if (event.pointerType === 'mouse' && touchMode && !main.hidden) {
      touchMode = false
      document.body.classList.remove('touch-mode')
    }
  },
  true,
)
window.addEventListener('resize', () => {
  if (touchMode) touch.clear()
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden && (playing || wheel.dialog.open) && !editor?.open) pause()
})
const menu = createMenus(panel, prefs, initial, {
  editScenery: openEditor,
  samples: view.antiAlias.supported,
  apply,
  selectPreset,
  shortcuts: () => sessionActions(game, resume),
  resume,
  start(level) {
    game = new Game(level)
    session = true
    resume()
  },
  quit() {
    session = false
    game = new Game()
  },
  tour() {
    tour = true
    if (touchMode) touch.show(true, true)
    main.hidden = true
    sound.start(prefs)
  },
  inSession: () => session,
})

function resume() {
  playing = true
  tour = false
  main.hidden = true
  // updateHud reveals the current session on its first frame.
  sound.start(prefs)
  if (touchMode) touch.show(true)
  else captureMouse()
}

function captureMouse() {
  canvas.requestPointerLock?.()?.catch(() => game.say('Click to capture mouse'))
}

function pause() {
  wheel.dialog.close()
  playing = false
  tour = false
  game.clearInput()
  touch.show(false)
  document.exitPointerLock?.()
  menu('pause')
}

function leaveTour() {
  tour = false
  touch.show(touchMode && playing)
  game.world.update(game.position)
  if (!session) menu('title')
}

// ---------------------------------------------------------------------------
// Input

document.addEventListener('pointerlockchange', () => {
  if (!recovery.open && !editor?.open && playing && !touchMode && !document.pointerLockElement)
    pause()
})

window.addEventListener('blur', () => {
  if ((playing || wheel.dialog.open) && !editor?.open) pause()
})

/** Select visual preset `index`, save it and briefly show its name. */
function selectPreset(index: number) {
  prefs.preset = index
  refreshLook()
  save()
  const label = element('#preset')
  label.textContent = 'Preset: ' + presets[prefs.preset].name
  label.getAnimations().forEach((animation) => animation.cancel())
  label.classList.add('showing')
  label.animate(
    [{ opacity: 1 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }],
    presetLabelMs,
  ).onfinish = () => label.classList.remove('showing')
}

/** Escape pauses, resumes or returns to the previous menu. */
function handleEscape() {
  if (playing) pause()
  else if (main.classList.contains('pause')) resume()
  else menu(session ? 'pause' : 'title')
}

/** Route a bound action during play. The tour key hands the camera to the tour. */
function handleGameKey(code: string) {
  if (code === actions.city_tour) {
    tour = true
    if (touchMode) touch.show(true, true)
    hud.hidden = true
    game.clearInput()
    return
  }
  game.keys.add(code)
  // Previewing the HUD shouldn't interrupt a seat or a vehicle interaction.
  if (code !== actions.ability_labels && code !== 'AltRight') game.key(code)
}

// Keep both Alt keys independent. Explicit bindings take priority over the alias.
function playAction(code: string) {
  const key = action(code)
  if (!key && code === 'AltRight' && action('AltLeft') === actions.ability_labels) return code
  return key
}

window.addEventListener('keydown', (event) => {
  if (recovery.open) return
  if (wheel.dialog.open) {
    if (event.code === 'Escape') {
      event.preventDefault()
      pause()
    }
    return
  }
  const modified = event.altKey || event.ctrlKey || event.metaKey

  if (event.code === 'F2' && !modified) {
    event.preventDefault()
    if (!event.repeat) {
      if (editor?.open) closeEditor()
      else void openEditor()
    }
    return
  }
  if (event.repeat) return

  if (editor?.open) return
  const key = playAction(event.code)
  if ((playing || tour) && (key === actions.previous_preset || key === actions.next_preset)) {
    if (modified) return
    event.preventDefault()
    const step = key === actions.previous_preset ? -1 : 1
    selectPreset((prefs.preset + step + presets.length) % presets.length)
    return
  }
  if (playing && !tour && /^Digit[0-9]$/.test(event.code)) {
    if (modified) return
    event.preventDefault()
    game.selectToolSlot(Number(event.code.slice(-1)))
    return
  }
  if (tour) {
    leaveTour()
    return
  }
  if (event.code === 'Escape') {
    handleEscape()
    return
  }
  if (!playing) {
    if (main.classList.contains('title') && action(event.code) === actions.city_tour) menu('tour')
    return
  }
  event.preventDefault()
  handleGameKey(key)
})

window.addEventListener('keyup', (event) => game.keys.delete(playAction(event.code)))

canvas.onmousemove = (event) => {
  if (recovery.open || editor?.open) return
  if (playing && !tour && (document.pointerLockElement || event.buttons)) {
    look(event.movementX, event.movementY)
  }
}

function look(dx: number, dy: number) {
  game.look(dx * prefs.sensitivity, dy * prefs.sensitivity * (prefs.invertY ? -1 : 1))
}

canvas.onmousedown = (event) => {
  if (recovery.open || editor?.open) return
  if (tour) {
    leaveTour()
    return
  }
  if (!playing) return
  if (!document.pointerLockElement) {
    canvas.requestPointerLock?.()?.catch(() => {})
    return
  }
  if (event.button === 1) {
    event.preventDefault()
    openWheel()
  } else if (event.button === 0 || event.button === 2) game.click(event.button === 2, event.ctrlKey)
}

window.addEventListener('mouseup', (event) => {
  if (event.button === 2) game.kinesis.rewinding = false
})

function openWheel() {
  playing = false
  game.clearInput()
  hud.hidden = true
  rangeHud.hidden = true
  touch.show(false)
  document.exitPointerLock?.()
  wheel.open(game)
}

canvas.oncontextmenu = (event) => event.preventDefault()
canvas.onwheel = (event) => {
  if (!recovery.open && !editor?.open && playing && !tour) game.wheel(Math.sign(event.deltaY))
}

// ---------------------------------------------------------------------------
// Loading screen
//
// starting: first frame reveals the interactive title over the boot screen.
// title:    second frame starts city preparation in the background.
// preparing: textures load and shaders compile; the title stays usable.
// ready:    the boot screen is removed and the city draws.

const boot = element('#boot'),
  status = element('#boot span')
let loading: 'starting' | 'title' | 'preparing' | 'ready' = 'starting'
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

  loading = 'ready'
  if (main.hidden) status.textContent = 'Entering the city…'
}

// ---------------------------------------------------------------------------
// Frame loop

/** Largest frame step in seconds, so a stalled tab does not jump the simulation. */
const maxFrameSeconds = 0.1

function frame(now: number) {
  if (recovery.open || view.renderer.getContext().isContextLost()) return
  const dt = Math.max(0, Math.min(maxFrameSeconds, (now - last) / 1000))
  last = now
  if (loading !== 'ready') {
    time += dt
    if (loading === 'starting') {
      boot.classList.add('live')
      loading = 'title'
    } else if (loading === 'title') {
      loading = 'preparing'
      void prepare()
    }
  } else {
    if (boot.isConnected) boot.remove()
    drawFrame(now, dt)
  }
  animation = requestAnimationFrame(frame)
}

/** Advance and draw one frame once the city is ready. */
function drawFrame(now: number, dt: number) {
  if (!playing || tour || editor?.open) rangeHud.hidden = true
  if (editor?.open) {
    // Freeze gameplay and the tour camera while shaders keep animating.
    if (!editor.frozen) time += dt
    const preview = editor.preview
    view.draw(preview ?? game, 0, time, tour && !preview ? 'tour' : 'game', prefs.wet)
    sound.update(game, false, prefs, view)
    return
  }
  let worldSeconds = dt
  if (playing && !tour) {
    const before = game.time
    game.advance(dt)
    touch.update()
    // Consume the same simulated seconds across cuts, including a flight ending mid-frame.
    if (game.range) worldSeconds = game.time - before
    const overlay =
      !!game.range && (game.tool === 'Rifle' || game.range.health.dead) && !game.overheadView
    rangeHud.hidden = !overlay || game.immersive
    if (!game.range?.tracking && !game.range?.health.dead)
      updateHud(game, prefs.showFps, now, overlay)
    else hud.hidden = true
  }
  // The clock pauses with a paused session but keeps running on the title.
  if (playing || !session || tour) time += worldSeconds
  if (session || tour)
    view.draw(game, session && !playing ? 0 : worldSeconds, time, tour ? 'tour' : 'game', prefs.wet)
  if (!rangeHud.hidden && game.range) updateRange(game.range, game)
  sound.update(game, playing && !tour, prefs, playing || tour ? view : undefined)
}

// ---------------------------------------------------------------------------
// WebGL context loss
//
// Three.js registers its listeners first and recreates the renderer state on restore.

recovery.oncancel = (event) => event.preventDefault()

canvas.addEventListener('webglcontextlost', (event) => {
  event.preventDefault()
  cancelAnimationFrame(animation)
  game.clearInput()
  touch.clear()
  recovery.showModal()
  sound.update(game, false, prefs)
})

canvas.addEventListener('webglcontextrestored', () => {
  view.restoreGraphics(prefs.scale)
  last = performance.now()
  recovery.close()
  animation = requestAnimationFrame(frame)
})

// ---------------------------------------------------------------------------
// Start

menu('title')
animation = requestAnimationFrame(frame)
