import wordmark from './nightwalk.svg'
import {
  type Preferences,
  type Setting,
  sections,
  dependencies,
  performanceLevels,
} from './preferences.ts'
import { core, difficulties, settingsMenu } from '../core/config.ts'
import { controls, expandHint } from './controls.ts'

const levels = difficulties.map(({ cost, reward, damage, lines }) => {
  if (!reward) return 'Free tools, no player damage or score. Vehicles can still take damage.'
  if (cost === 1) return 'Standard costs and damage. Full scoring.'
  return `${cost}× costs, ${Math.round(reward * 100)}% rewards, ${damage}× damage. ${lines} ziplines.`
})
const modes = ['Silence', 'Resonance']
const features = [
  'Explore and solve puzzles without pursuit.',
  'Collecting pickups attracts Seekers.',
]
const tabs = ['Audio', 'Graphics', 'Gameplay', 'Controls']
type Screen = 'title' | 'new' | 'pause' | 'settings' | 'tour'
type Actions = {
  samples: number[]
  apply: () => void
  resume: () => void
  start: (level: number) => void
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

function choices(
  panel: HTMLElement,
  label: string,
  names: string[],
  descriptions: string[],
  selected: number,
  choose: (index: number) => void,
  compare = false,
) {
  const group = document.createElement('fieldset')
  const legend = document.createElement('legend')
  legend.textContent = label
  const row = document.createElement('div')
  const hint = document.createElement('p')
  hint.setAttribute('aria-live', 'polite')
  group.append(legend, row, hint)
  panel.append(group)
  function select(index: number) {
    Array.from(row.children).forEach((b, i) => b.setAttribute('aria-pressed', String(i === index)))
    hint.textContent = compare
      ? names.map((name, i) => name + ' — ' + descriptions[i]).join('\n')
      : descriptions[index]
  }
  names.forEach((name, i) =>
    button(row, name, () => {
      select(i)
      choose(i)
    }),
  )
  select(selected)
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
      panel.innerHTML = '<h1><img alt="Nightwalk" src="' + wordmark + '"></h1>'
      button(panel, 'New game', () => show('new'))
      button(panel, 'City tour', actions.tour)
      button(panel, 'Settings', () => show('settings'))
    } else if (screen === 'pause') {
      panel.innerHTML = '<h2>Paused</h2>'
      const guide = document.createElement('div')
      guide.className = 'walking-keys'
      for (const line of [
        '{grounded} Walking only',
        '{lift} Find / call lift',
        '{floor} Choose floor',
        '{rest} Sit / stand',
        '{stride} Camera bob',
        '{immersive} Hide HUD',
      ]) {
        const row = document.createElement('span')
        const key = document.createElement('kbd')
        const split = line.indexOf(' ')
        key.textContent = expandHint(line.slice(0, split))
        row.append(key, line.slice(split))
        guide.append(row)
      }
      button(panel, 'Resume', actions.resume)
      button(panel, 'Controls & help', () => {
        show('settings', 'Controls')
        panel.querySelector<HTMLDetailsElement>('.driving-help')!.open = true
      })
      button(panel, 'Settings', () => show('settings'))
      button(panel, 'Scenery', actions.editScenery)
      button(panel, 'Main menu', () => {
        actions.quit()
        show('title')
      })
      panel.append(guide)
    } else if (screen === 'new') {
      panel.innerHTML = '<h2>New game</h2>'
      let level = core.ui.default_difficulty
      choices(
        panel,
        'Mode',
        modes,
        features,
        prefs.mode,
        (i) => {
          prefs.mode = i
          actions.apply()
        },
        prefs.showModes,
      )
      choices(
        panel,
        'Difficulty',
        difficulties.map((d) => d.name),
        levels,
        level,
        (i) => {
          level = i
        },
      )
      const row = document.createElement('div')
      row.className = 'launch'
      panel.append(row)
      button(row, 'Start game', () => actions.start(level))
      button(row, 'Back', back)
    } else {
      panel.innerHTML =
        '<h2>Settings</h2><nav aria-label="Settings"></nav><article></article><div class="actions"></div>'
      const nav = panel.querySelector('nav')!
      for (const name of tabs) {
        const b = button(nav, name, () => {
          show('settings', name)
          panel
            .querySelector<HTMLButtonElement>('nav [aria-pressed=true]')!
            .focus({ preventScroll: true })
        })
        b.setAttribute('aria-pressed', String(tab === name))
      }
      settings(panel.querySelector('article')!, tab, prefs, actions.apply, actions.samples)
      const row = panel.querySelector<HTMLElement>('.actions')!
      button(row, 'Back', back)
      if (tab === 'Audio') {
        button(row, 'Reset audio', () => {
          for (const section of sections)
            if (section.tab === tab)
              for (const { key } of section.items) Object.assign(prefs, { [key]: defaults[key] })
          actions.apply()
          show('settings', tab)
        }).className = 'reset-audio'
      }
      button(row, 'Reset all', () => {
        const bindings = prefs.bindings
        Object.assign(bindings, defaults.bindings)
        Object.assign(prefs, defaults, { bindings })
        actions.apply()
        show('settings', tab)
      })
    }
    if (screen === 'title' || screen === 'pause' || screen === 'new') {
      for (const b of panel.querySelectorAll(':scope > button, .launch button:first-child')) {
        b.insertAdjacentHTML('beforeend', '<span aria-hidden="true">→</span>')
      }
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
  const syncControls: (() => void)[] = []
  if (tab === 'Graphics') {
    const levels = performanceLevels(samples)
    const { title, hint } = settingsMenu.performance
    const row = document.createElement('label')
    row.className = 'setting'
    row.textContent = title
    const select = document.createElement('select')
    select.setAttribute('aria-label', title)
    const custom = new Option('Custom', '')
    custom.disabled = true
    select.add(custom)
    for (const level of levels) select.add(new Option(level.name, level.name))
    const description = document.createElement('small')
    description.textContent = hint
    row.append(select, description)
    root.append(row)
    function matchLevel() {
      select.value =
        levels.find(({ values }) =>
          Object.entries(values).every(
            ([key, value]) => prefs[key as keyof typeof values] === value,
          ),
        )?.name ?? ''
    }
    select.onchange = () => {
      const level = levels.find((l) => l.name === select.value)
      if (!level) return
      Object.assign(prefs, level.values)
      save()
      for (const sync of syncControls) sync()
      refresh()
    }
    root.oninput = (event) => {
      if (event.target instanceof HTMLInputElement) matchLevel()
    }
    root.onchange = matchLevel
    matchLevel()
  }
  const inputs = new Map<Setting, HTMLInputElement>()
  function refresh() {
    for (const [item, input] of inputs)
      input.disabled = dependencies(item).some((key) => !prefs[key])
  }
  function setting(item: Setting) {
    const { key: k, title, hint: description } = item
    const [min, max, step] = item.range ?? settingsMenu.slider_range
    const row = document.createElement('label'),
      input = document.createElement('input')
    if (item.requires) inputs.set(item, input)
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
      syncControls.push(() => {
        select.value = String(prefs.msaa)
      })
      select.onchange = () => {
        prefs.msaa = Number(select.value)
        save()
      }
      input.replaceWith(select)
    } else if (typeof value === 'boolean') {
      input.type = 'checkbox'
      input.checked = value
      syncControls.push(() => {
        input.checked = Boolean(prefs[k])
      })
      input.onchange = () => {
        Object.assign(prefs, { [k]: input.checked })
        refresh()
        save()
      }
    } else {
      const output = document.createElement('output')
      row.append(output)
      input.type = 'range'
      input.min = String(min)
      input.max = String(max)
      input.step = String(step)
      const display = () => {
        input.value = String(prefs[k])
        const v = +input.value
        input.style.setProperty('--fill', (100 * (v - min)) / (max - min) + '%')
        output.value =
          k === 'sensitivity'
            ? v.toFixed(4)
            : item.unit === 'metres'
              ? v + ' m'
              : Math.round(item.unit === 'percent' ? v : v * 100) + '%'
        input.setAttribute('aria-valuetext', output.value)
      }
      display()
      syncControls.push(display)
      input.oninput = () => {
        Object.assign(prefs, { [k]: +input.value })
        display()
      }
      input.onchange = save
    }
    const hint = document.createElement('small')
    hint.textContent = description
    row.append(hint)
    root.append(row)
  }
  const jump = document.createElement('select')
  jump.setAttribute('aria-label', 'Jump to section')
  jump.className = 'section-jump'
  jump.add(new Option('Jump to section', ''))
  const headings: HTMLElement[] = []
  for (const section of sections) {
    if (section.tab !== tab) continue
    const heading = document.createElement('h3')
    heading.textContent = section.heading
    heading.tabIndex = -1
    jump.add(new Option(section.heading, String(headings.length)))
    headings.push(heading)
    root.append(heading)
    section.items.forEach(setting)
  }
  if (headings.length > 1) {
    jump.onchange = () => {
      if (!jump.value) return
      const heading = headings[Number(jump.value)]
      heading.focus({ preventScroll: true })
      root.scrollTop +=
        heading.getBoundingClientRect().top -
        root.getBoundingClientRect().top -
        parseFloat(getComputedStyle(root).paddingTop)
      jump.value = ''
    }
    root.before(jump)
  }
  refresh()
  if (tab === 'Controls') {
    controls(root, save)
    root.insertAdjacentHTML(
      'beforeend',
      '<small>Select a binding and press a key. Escape cancels. Keys 1–9 and 0 switch visual presets. Press 0 for Long Walk Home.</small><p>Wheel　 Equip tool or zoom in prism view<br>Left click　 Place a prism or anchor, drag a prism to rotate, or hold to charge a decoy<br>Right click　 Cancel or remove<br>Escape　 Pause or resume</p>',
    )
  }
}
