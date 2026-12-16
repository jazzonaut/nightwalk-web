import type { Preferences } from '../main.ts'
import { difficulties } from '../core/config.ts'
import { controls } from './controls.ts'

const levels = [
  ['No pressure.', 'Free placements', 'No damage', 'Score disabled', 'Unlimited tools'],
  ['Standard.', 'Standard costs', 'Normal damage', 'Full scoring', 'Baseline'],
  ['Demanding.', 'Costs 1.5x', 'Rewards 75%', 'Damage 1.3x', 'Max 4 ziplines'],
  ['Unforgiving.', 'Costs 2x', 'Rewards 50%', 'Damage 2x', 'Max 2 ziplines'],
]
const modes = ['Silence', 'Resonance']
const features = [
  ['Pure exploration.', 'No watchers', 'No pressure', 'Classic gameplay'],
  ['Tension rises.', 'Alert system', 'Warden + Seekers', 'Stealth mechanics'],
]
const tabs = ['Audio', 'Graphics', 'Gameplay', 'Controls']
type Screen = 'title' | 'new' | 'pause' | 'settings' | 'tour'
type Actions = {
  samples: number[]
  apply: () => void
  resume: () => void
  start: () => void
  quit: () => void
  tour: () => void
  editScenery: () => void
  inSession: () => boolean
}

function button(root: HTMLElement, text: string, click: () => void) {
  const b = document.createElement('button')
  b.textContent = text
  b.onclick = click
  root.append(b)
  return b
}

function card(
  root: HTMLElement,
  title: string,
  [description, ...details]: string[],
  click: () => void,
) {
  const b = button(root, title, click)
  b.className = 'card'
  b.setAttribute('aria-label', title)
  b.innerHTML =
    '<strong>' +
    title +
    '</strong><small>' +
    description +
    '</small>' +
    details.map((line) => '<span>- ' + line + '</span>').join('')
  return b
}

export function createMenus(
  panel: HTMLElement,
  prefs: Preferences,
  defaults: Preferences,
  actions: Actions,
) {
  const main = panel.closest('main')!
  const back = () => show(actions.inSession() ? 'pause' : 'title')
  function show(screen: Screen, tab = 'Audio') {
    if (screen === 'tour') return actions.tour()
    main.hidden = false
    main.className = screen + (actions.inSession() ? ' overlay' : '')
    document.querySelector<HTMLElement>('#hud')!.hidden = true
    panel.replaceChildren()
    if (screen === 'title') {
      panel.innerHTML = '<header><h1>NIGHTWALK</h1><small>explore the neon city</small></header>'
      button(panel, 'Enter', () => show('new'))
      button(panel, 'Settings', () => show('settings'))
      button(panel, 'City tour', actions.tour)
    } else if (screen === 'pause') {
      panel.innerHTML = '<h2>PAUSED</h2>'
      button(panel, 'Resume', actions.resume)
      button(panel, 'Settings', () => show('settings'))
      button(panel, 'Scenery · F2', actions.editScenery)
      button(panel, 'Main menu', () => {
        actions.quit()
        show('title')
      })
      panel.insertAdjacentHTML('beforeend', '<small>Press ESC to resume</small>')
    } else if (screen === 'new') {
      panel.innerHTML = '<h1>NEW GAME</h1>'
      if (prefs.showModes) {
        panel.insertAdjacentHTML('beforeend', '<h3>GAME MODE</h3><div class="modes"></div>')
        const row = panel.querySelector<HTMLElement>('.modes')!
        modes.forEach((name, i) => {
          const b = card(row, name, features[i], () => {
            prefs.mode = i
            actions.apply()
            Array.from(row.children).forEach((child) =>
              child.setAttribute('aria-pressed', String(child === b)),
            )
          })
          b.setAttribute('aria-pressed', String(i === prefs.mode))
        })
      }
      panel.insertAdjacentHTML('beforeend', '<h3>DIFFICULTY</h3><div class="levels"></div>')
      const row = panel.querySelector<HTMLElement>('.levels')!
      difficulties.forEach((d, i) =>
        card(row, d.name, levels[i], () => {
          prefs.level = i
          actions.apply()
          actions.start()
        }),
      )
      button(panel, 'Back', back)
      if (!prefs.showModes) {
        const mode = button(panel, 'Mode · ' + modes[prefs.mode], () => {
          prefs.mode = 1 - prefs.mode
          mode.textContent = 'Mode · ' + modes[prefs.mode]
          actions.apply()
        })
        mode.className = 'mode-switch'
      }
    } else {
      panel.innerHTML =
        '<h2>SETTINGS</h2><div class="tabs"><nav aria-label="Settings"></nav><article></article></div><div class="actions"></div>'
      const nav = panel.querySelector('nav')!
      for (const name of tabs) {
        const b = button(nav, name, () => show('settings', name))
        b.setAttribute('aria-pressed', String(tab === name))
      }
      settings(panel.querySelector('article')!, tab, prefs, actions.apply, actions.samples)
      const row = panel.querySelector<HTMLElement>('.actions')!
      button(row, 'Back', back)
      button(row, 'Reset all', () => {
        const bindings = prefs.bindings
        Object.assign(bindings, defaults.bindings)
        Object.assign(prefs, defaults, { bindings })
        actions.apply()
        show('settings', tab)
      })
    }
    main.scrollTop = 0
  }
  return show
}

function settings(
  root: HTMLElement,
  tab: string,
  prefs: Preferences,
  save: () => void,
  samples: number[],
) {
  type Key = Exclude<keyof Preferences, 'bindings' | 'mode' | 'level'>
  function setting(k: Key, title: string, description: string, min = 0, max = 1, step = 0.01) {
    const row = document.createElement('label'),
      input = document.createElement('input')
    row.className = 'setting'
    row.textContent = title
    input.setAttribute('aria-label', title)
    row.append(input)
    const value = prefs[k]
    if (k === 'msaa') {
      const select = document.createElement('select')
      select.setAttribute('aria-label', title)
      for (const n of [0, 2, 4, 8]) {
        const option = new Option(n ? n + 'x MSAA' : 'Off', String(n))
        option.disabled = !samples.includes(n)
        select.add(option)
      }
      select.value = String(value)
      select.onchange = () => {
        prefs.msaa = Number(select.value)
        save()
      }
      input.replaceWith(select)
    } else if (typeof value === 'boolean') {
      input.type = 'checkbox'
      input.checked = value
      input.onchange = () => {
        Object.assign(prefs, { [k]: input.checked })
        save()
      }
    } else {
      const output = document.createElement('output')
      row.append(output)
      input.type = 'range'
      input.min = String(min)
      input.max = String(max)
      input.step = String(step)
      input.value = String(value)
      const update = () => {
        const v = +input.value
        Object.assign(prefs, { [k]: v })
        input.style.setProperty('--fill', (100 * (v - min)) / (max - min) + '%')
        output.value =
          k === 'sensitivity' ? v.toFixed(4) : Math.round(k === 'density' ? v : v * 100) + '%'
      }
      update()
      input.oninput = update
      input.onchange = save
    }
    const hint = document.createElement('small')
    hint.textContent = description
    row.append(hint)
    root.append(row)
  }
  if (tab === 'Audio') {
    setting('musicEnabled', 'Music Enabled', 'Enable background music playback')
    setting('music', 'Music Volume', 'Volume level for background music')
    setting('sfxEnabled', 'SFX Enabled', 'Enable sound effects and ambient sounds')
    setting('sfx', 'SFX Volume', 'Volume level for sound effects')
    setting(
      'spatial',
      'Spatial city sounds',
      'Hear trains, vents, rain on roofs, shops and couriers around you',
    )
    setting('loop', 'Loop current song', 'Turn off to crossfade through all three songs')
    setting(
      'ambience',
      'Extra rain, hum and movement',
      'Add city ambience, footsteps and jump sounds',
    )
  } else if (tab === 'Graphics') {
    setting('density', 'Skycraft Density', 'Number of active skycraft', 0, 100, 1)
    setting('scale', 'Resolution Scale', 'Internal render resolution', 0.5, 1.5, 0.05)
    setting(
      'msaa',
      'Anti-Aliasing',
      'Smooth geometry edges. Available sample counts depend on your GPU.',
    )
    setting('fxaa', 'FXAA', 'Smooth high-contrast edges in the final image')
    setting('taa', 'TAA', 'Combine frames to reduce shimmer. Fast motion may leave trails.')
    setting('shadows', 'City Shadows', 'Cast soft shadows from buildings and street furniture')
    setting('bloom', 'Bloom', 'Glow around bright lights')
    setting(
      'mutedNeon',
      'Muted Neon',
      'Subdue background colors and keep bright neon accents. Press 0 in game to compare.',
    )
    setting('grading', 'Color Grading', 'Apply the preset contrast, saturation and color tint')
    setting('chromatic', 'Chromatic Aberration', 'Separate colors near the edges of the screen')
    setting('grain', 'Film Grain', 'Add fine moving noise')
    setting('vignette', 'Vignette', 'Shade the corners of the screen')
    setting('rain', 'Rain', 'Show rain and enable rain ambience when selected')
    setting(
      'dynamicWeather',
      'Changing weather',
      'Let rain, mist and clear spells alternate during the night',
    )
    setting('wet', 'Street Reflections', 'Reflect the city on wet streets')
  } else if (tab === 'Gameplay') {
    setting('showFps', 'Show FPS', 'Display the frame rate in the upper right')
    setting(
      'showModes',
      'Show Game Modes',
      'Show Silence and Resonance cards above the difficulty choices',
    )
    setting(
      'sensitivity',
      'Mouse Sensitivity',
      'Adjust first-person look speed',
      0.0005,
      0.006,
      0.0001,
    )
  } else {
    controls(root, save)
    root.insertAdjacentHTML(
      'beforeend',
      '<small>Select a binding and press a key. Escape cancels. Keys 1–9 switch visual presets. Press 0 to toggle Muted Neon.</small><p>Wheel　 Equip tool or zoom in prism view<br>Left click　 Place a prism or anchor, drag a prism to rotate, or hold to charge a decoy<br>Right click　 Cancel or remove<br>Escape　 Pause or resume</p>',
    )
  }
}
