// Title, new game, pause and settings screens, built from plain browser
// controls inside the menu panel. Settings edit the shared preferences object.

import { appOptions } from './app-options.ts'
import { standings } from './records.ts'
import wordmark from './nightwalk.svg'
import { loadouts, toolSlots } from '../core/tool-registry.ts'
import { core, difficulties, settingsMenu, tools, presets } from '../core/config.ts'
import { teaEntrance } from '../core/sky-courts.ts'
import { gameModes, modeIds, sessions, type SessionId } from '../core/game-modes.ts'
import { buildControlsPanel } from './controls.ts'
import {
  type Preferences,
  type Setting,
  sections,
  dependencies,
  performanceLevels,
} from './preferences.ts'

/** Description of each difficulty, in `difficulties` order. */
const difficultyDescriptions = difficulties.map(({ cost, reward, damage, lines }) => {
  if (!reward) return 'Free tools, no player damage or score. Vehicles can still take damage.'
  if (cost === 1) return 'Standard costs and damage. Full scoring.'
  return `${cost}× costs, ${Math.round(reward * 100)}% rewards, ${damage}× damage. ${lines} ziplines.`
})

const contractDescriptions = difficulties.map(({ blacklist, lines, range }) => {
  const cables = Number.isFinite(lines) ? lines + ' cables' : 'Unlimited cables'
  const speed =
    blacklist.detection_time_scale === 1
      ? 'Most time to hide'
      : Math.round((1 - blacklist.detection_time_scale) * 100) + '% less time to hide'
  return (
    speed +
    ' · ' +
    cables +
    ' at ' +
    tools.zipline.max_distance * range +
    ' m · ' +
    blacklist.score_scale +
    '× score'
  )
})
const trainingDescriptions = difficulties.map(
  ({ blacklist }) =>
    'Patrol speed ' +
    blacklist.patrol_speed_scale +
    '× · Sniper aim time ' +
    blacklist.aim_time_scale +
    '× · Watch unchanged',
)

const tabs = ['Audio', 'Graphics', 'Gameplay', 'Controls']

/** MSAA sample counts offered in the graphics menu. */
const msaaOptions = [0, 2, 4, 8]

function slotHelp(options: typeof loadouts.city | typeof loadouts.deployment) {
  return toolSlots(options)
    .slice(1)
    .map((tool, i) => i + 1 + ' ' + tool)
    .join(' · ')
}
const controlsFooter =
  '<small>Select a binding and press a key. Escape cancels.</small><p><strong>Number keys</strong><br>City　' +
  slotHelp(loadouts.city) +
  '<br>Deployment　' +
  slotHelp(loadouts.deployment) +
  '<br>0　 Empty hands when available<br>Training　 1 equips the available tool</p><p>Wheel　 Equip tool or zoom through optics<br>Left click　 Place an anchor, use a prism in Silence or throw a distraction in Blacklist<br>Right click　 Cancel or remove<br>Middle click　 Action wheel<br>Escape　 Pause or resume</p>'

type Screen = 'title' | 'new' | 'pause' | 'settings' | 'tour'

/** Callbacks from the menus into the application. */
type Actions = {
  /** MSAA sample counts the device supports. */
  samples: number[]
  /** Apply and save the current preferences. */
  apply: () => void
  selectPreset: (index: number) => void
  shortcuts: () => HTMLElement
  resume: () => void
  /** Load the terrace once for both observation and deployment. */
  prepareTerrace: () => Promise<void>
  start: (level: number, session: SessionId, tea?: boolean) => void
  quit: () => void
  tour: () => void
  editScenery: () => void
  inSession: () => boolean
}

/** Append a button with a click handler and return it. */
function button(root: HTMLElement, text: string, click: () => void) {
  const element = document.createElement('button')
  element.textContent = text
  element.onclick = click
  root.append(element)
  return element
}

/**
 * Append a labelled group of toggle buttons with a live description.
 * With `compare`, every option's description is shown at once.
 */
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
    Array.from(row.children).forEach((option, i) =>
      option.setAttribute('aria-pressed', String(i === index)),
    )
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

/**
 * Create the menu system inside `panel`. Returns `show(screen, tab?)`, which
 * replaces the panel contents and reveals the enclosing `<main>`.
 */
export function createMenus(
  panel: HTMLElement,
  prefs: Preferences,
  defaults: Preferences,
  actions: Actions,
) {
  const optionsRow = appOptions()
  const main = panel.closest('main')!
  const back = () => show(actions.inSession() ? 'pause' : 'title')

  function showTitle() {
    panel.innerHTML = '<h1><img alt="Nightwalk" src="' + wordmark + '"></h1>'
    button(panel, 'New game', () => show('new'))
    button(panel, 'City tour', actions.tour)
    button(panel, 'Settings', () => show('settings'))
  }

  function showPause() {
    panel.innerHTML = '<h2>Paused</h2>'
    button(panel, 'Resume', actions.resume)
    const label = document.createElement('label')
    label.className = 'setting visual-preset'
    label.textContent = 'Visual preset'
    const look = document.createElement('select')
    look.setAttribute('aria-label', 'Visual preset')
    presets.forEach((preset, index) => look.add(new Option(preset.name, String(index))))
    look.selectedIndex = prefs.preset
    look.onchange = () => actions.selectPreset(look.selectedIndex)
    label.append(look)
    panel.append(label)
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
    panel.append(actions.shortcuts())
  }

  function showNewGame() {
    panel.innerHTML = '<h2>New game</h2>'
    let level = core.ui.default_difficulty
    const options = document.createElement('div')
    choices(
      panel,
      'Mode',
      modeIds.map((id) => gameModes[id].name),
      modeIds.map((id) => gameModes[id].description),
      modeIds.indexOf(prefs.mode),
      (index) => {
        prefs.mode = modeIds[index]
        actions.apply()
        showOptions()
      },
      prefs.showModes,
    )
    panel.append(options)
    showOptions()

    function showOptions(training = false) {
      const mode = gameModes[prefs.mode]
      options.replaceChildren()
      function scores() {
        const rows = standings(difficulties[level].name)
        return rows.length
          ? 'Local bests  ·  ' + rows.map((row) => row.score + ' (' + row.jobs + ')').join('  /  ')
          : 'First run  ·  Extract to bank points'
      }
      const contract = prefs.mode === 'blacklist'
      choices(
        options,
        'Difficulty',
        difficulties.map((item) => item.name),
        training ? trainingDescriptions : contract ? contractDescriptions : difficultyDescriptions,
        level,
        (index) => {
          level = index
          const board = options.querySelector('.standings')
          if (board) board.textContent = scores()
        },
      )
      if (training) {
        options.insertAdjacentHTML(
          'beforeend',
          '<article class="briefing"><small>BLACKLIST &nbsp; / &nbsp; TRAINING</small><h2>Training</h2><p>Practise guided shots, duel a rival or study Mercer’s routine from a fixed observation post.</p></article>',
        )
      } else if (contract) {
        options.insertAdjacentHTML(
          'beforeend',
          `<article class="briefing">
          <small>BLACKLIST &nbsp; / &nbsp; NEW RUN</small>
          <h2>Open contract</h2>
          <p>Accept a job on the street. Follow the marker and find a firing position. Use the radial menu to find a lift.</p>
          <p>Break contact and escape on foot. An escaped target costs points. Only death ends your run.</p>
          <small>${document.body.classList.contains('touch-mode') ? 'Tap + or − for gear · Actions for the wheel · Scope for optics' : 'Scroll for gear · Middle click for actions · Right click for optics'}</small>
          <p class="standings">${scores()}</p>
        </article>`,
        )
      }

      const row = document.createElement('div')
      row.className = 'launch'
      options.append(row)
      for (const id of training ? mode.training : [mode.primary]) {
        const session = sessions[id]
        const start = button(row, session.label, () => actions.start(level, id))
        if (session.terrace) prepare(start, id, () => showOptions(training))
      }
      if (mode.primary === 'city' && teaEntrance())
        button(row, 'Tea Crescent', () => actions.start(level, 'city', true))
      if (!training && mode.training.length) button(row, 'Training', () => showOptions(true))
      button(row, 'Back', training ? () => showOptions() : back)
      row.firstElementChild?.insertAdjacentHTML('beforeend', '<span aria-hidden="true">→</span>')
    }
  }

  function prepare(start: HTMLButtonElement, id: SessionId, retry: () => void) {
    start.disabled = true
    const caption = start.firstChild!
    caption.textContent = 'Preparing…'
    actions
      .prepareTerrace()
      .then(() => {
        caption.textContent = sessions[id].label
        start.disabled = false
      })
      .catch(() => {
        caption.textContent = 'Retry loading'
        start.onclick = retry
        start.disabled = false
      })
  }

  function showSettings(tab: string) {
    panel.innerHTML =
      '<h2>Settings</h2><nav aria-label="Settings"></nav><article></article><div class="actions"></div>'
    const nav = panel.querySelector('nav')!
    for (const name of tabs) {
      const tabButton = button(nav, name, () => {
        show('settings', name)
        panel
          .querySelector<HTMLButtonElement>('nav [aria-pressed=true]')!
          .focus({ preventScroll: true })
      })
      tabButton.setAttribute('aria-pressed', String(tab === name))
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
      // Keep the shared bindings object, which the controls module mutates.
      const bindings = prefs.bindings
      Object.assign(bindings, defaults.bindings)
      Object.assign(prefs, defaults, { bindings })
      actions.apply()
      show('settings', tab)
    })
  }

  function show(screen: Screen, tab = 'Audio') {
    if (screen === 'tour') return actions.tour()
    main.hidden = false
    main.className = screen + (actions.inSession() ? ' overlay' : '')
    document.querySelector<HTMLElement>('#hud')!.hidden = true
    panel.replaceChildren()

    if (screen === 'title') showTitle()
    else if (screen === 'pause') showPause()
    else if (screen === 'new') showNewGame()
    else showSettings(tab)

    // Primary actions get a decorative arrow.
    if (screen === 'title' || screen === 'pause') {
      for (const primary of panel.querySelectorAll(':scope > button')) {
        primary.insertAdjacentHTML('beforeend', '<span aria-hidden="true">→</span>')
      }
    }
    if (screen === 'title' || screen === 'pause') panel.append(optionsRow)
    main.scrollTop = 0
  }

  return show
}

/**
 * Fill a settings tab. `save` applies and stores preferences; `samples` lists
 * the MSAA counts the device supports.
 */
function settings(
  root: HTMLElement,
  tab: string,
  prefs: Preferences,
  save: () => void,
  samples: number[],
) {
  /** Refreshers that re-read preferences after a performance level changes them. */
  const syncControls: (() => void)[] = []
  /** Inputs whose enabled state depends on other settings. */
  const dependentInputs = new Map<Setting, HTMLInputElement>()

  function refreshDependencies() {
    for (const [item, input] of dependentInputs)
      input.disabled = dependencies(item).some((key) => !prefs[key])
  }

  if (tab === 'Graphics')
    performanceSelect(root, prefs, save, samples, syncControls, refreshDependencies)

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
    for (const item of section.items) {
      const input = settingRow(root, item, prefs, save, samples, syncControls, refreshDependencies)
      if (item.requires) dependentInputs.set(item, input)
    }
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
  refreshDependencies()

  if (tab === 'Controls') {
    buildControlsPanel(root, save)
    if (document.body.classList.contains('touch-mode'))
      root.insertAdjacentHTML(
        'afterbegin',
        `<section class="touch-help"><strong>Touch controls</strong>
<p>Drag the left stick to move. Pull past the ring to run or boost. Swipe anywhere else to look. Hold Jump for the jetpack.</p>
<p>Use activates your tool or a nearby object. Alt cancels, removes or switches optics. Act interacts with beacons and cables. Drag while holding a button to keep aiming.</p>
<p>Tap + or − to cycle tools or zoom. Open Actions for nearby choices and flight. Pause for the full list.</p></section>`,
      )
    root.insertAdjacentHTML('beforeend', controlsFooter)
  }
}

/**
 * The graphics performance level picker. It shows Custom whenever the
 * current values match no level, and refreshes the other controls on change.
 */
function performanceSelect(
  root: HTMLElement,
  prefs: Preferences,
  save: () => void,
  samples: number[],
  syncControls: (() => void)[],
  refreshDependencies: () => void,
) {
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
        Object.entries(values).every(([key, value]) => prefs[key as keyof typeof values] === value),
      )?.name ?? ''
  }

  select.onchange = () => {
    const level = levels.find((candidate) => candidate.name === select.value)
    if (!level) return
    Object.assign(prefs, level.values)
    save()
    for (const sync of syncControls) sync()
    refreshDependencies()
  }
  root.oninput = (event) => {
    if (event.target instanceof HTMLInputElement) matchLevel()
  }
  root.onchange = matchLevel
  matchLevel()
}

/**
 * Append one setting row: an MSAA select, a checkbox or a range slider with
 * its formatted value. Returns the row's input, which is detached for MSAA.
 */
function settingRow(
  root: HTMLElement,
  item: Setting,
  prefs: Preferences,
  save: () => void,
  samples: number[],
  syncControls: (() => void)[],
  refreshDependencies: () => void,
) {
  const { key, hint: description } = item
  const title =
    key === 'sensitivity' && document.body.classList.contains('touch-mode')
      ? 'Look sensitivity'
      : item.title
  const [min, max, step] = item.range ?? settingsMenu.slider_range
  const row = document.createElement('label'),
    input = document.createElement('input')
  row.className = 'setting'
  row.textContent = title
  input.setAttribute('aria-label', title)
  row.append(input)
  const value = prefs[key]

  if (key === 'msaa') {
    const select = document.createElement('select')
    select.setAttribute('aria-label', title)
    for (const count of msaaOptions) {
      const option = new Option(count ? count + 'x MSAA' : 'Off', String(count))
      option.disabled = !samples.includes(count)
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
      input.checked = Boolean(prefs[key])
    })
    input.onchange = () => {
      Object.assign(prefs, { [key]: input.checked })
      refreshDependencies()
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
      input.value = String(prefs[key])
      const current = +input.value
      input.style.setProperty('--fill', (100 * (current - min)) / (max - min) + '%')
      output.value =
        key === 'sensitivity'
          ? current.toFixed(4)
          : item.unit === 'metres'
            ? current + ' m'
            : Math.round(item.unit === 'percent' ? current : current * 100) + '%'
      input.setAttribute('aria-valuetext', output.value)
    }
    display()
    syncControls.push(display)
    input.oninput = () => {
      Object.assign(prefs, { [key]: +input.value })
      display()
    }
    input.onchange = save
  }

  const hint = document.createElement('small')
  hint.textContent = description
  row.append(hint)
  root.append(row)
  return input
}
