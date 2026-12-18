// Keyboard bindings: maps physical key codes to stable action IDs, restores
// saved bindings, formats key hints and builds the Controls settings tab.

import { controlSettings as settings, canBind } from '../core/config.ts'

/** Name of an action in data/controls.json. */
type Action = keyof typeof settings.bindings

/**
 * Stable action IDs per action. Game input and older saves use these IDs.
 * The physical keys are independent, including when two defaults exchange places.
 */
const actions: Record<Action, string> = {
  rest: 'KeyX',
  immersive: 'KeyH',
  stride: 'KeyJ',
  forward: 'KeyW',
  back: 'KeyS',
  left: 'KeyA',
  right: 'KeyD',
  jump: 'Space',
  run: 'ShiftLeft',
  flight: 'Tab',
  overhead: 'KeyQ',
  city_tour: 'KeyN',
  interact: 'KeyE',
  transit: 'KeyT',
  board: 'KeyF',
  drive: 'KeyG',
  motorway: 'KeyM',
  courier: 'KeyC',
  lift: 'KeyL',
  floor: 'KeyK',
  grounded: 'KeyV',
  race: 'KeyR',
}

const entries = Object.entries(settings.bindings) as [Action, { key: string; label: string }][]

/** Current physical key code for each action ID. Mutated in place on rebinding. */
export const bindings: Record<string, string> = Object.fromEntries(
  entries.map(([id, binding]) => [actions[id], binding.key]),
)

/** Assign `code` to action `id`, giving its previous owner the key `id` held. */
function bind(id: string, code: string) {
  const prior = action(code)
  if (prior) bindings[prior] = bindings[id]
  bindings[id] = code
}

/**
 * Apply saved keys by swapping them, as the controls panel does. An older
 * save may already use a physical key now assigned to a new action.
 * Unknown actions and reserved keys are ignored.
 */
export function restoreBindings(saved: Record<string, string>) {
  for (const [id, key] of Object.entries(saved ?? {})) {
    if (!Object.hasOwn(bindings, id) || !canBind(key)) continue
    bind(id, key)
  }
}

/** Action ID bound to a physical key `code`, or '' when unbound. */
export function action(code: string) {
  return Object.keys(bindings).find((id) => bindings[id] === code) ?? ''
}

/** Short display name of the key bound to an action ID, e.g. 'W' or 'Shift'. */
function keyName(action: string) {
  return bindings[action].replace(/^Key/, '').replace(/^(Shift|Control|Alt)Left$/, '$1')
}

/**
 * A hint from data/controls.json with `{name}` values filled in. Action
 * placeholders stay intact until the HUD builds its keycaps.
 */
export function hintTemplate(id: keyof typeof settings.hints, values: Record<string, string> = {}) {
  return settings.hints[id].replace(/\{(\w+)\}/g, (match, token) => values[token] ?? match)
}

/** Key label for a hint placeholder such as `board`. `pause` is always Esc. */
export function hintKey(token: string) {
  return token === 'pause' ? 'Esc' : keyName(actions[token as Action])
}

/** Replace every action placeholder in `template` with its key label. */
export function expandHint(template: string) {
  return template.replace(/\{(\w+)\}/g, (_, token) => hintKey(token))
}

/** A hint with values filled in and key placeholders expanded to plain text. */
export function drivingHint(id: keyof typeof settings.hints, values: Record<string, string> = {}) {
  return expandHint(hintTemplate(id, values))
}

/** Collapsible driving help with empty keycaps tagged by action ID. */
function drivingHelp() {
  const help = document.createElement('details')
  help.className = 'driving-help'
  const summary = document.createElement('summary')
  summary.textContent = settings.help_title
  help.append(summary)

  for (const { title, text } of settings.help) {
    const paragraph = document.createElement('p')
    const name = document.createElement('strong')
    name.textContent = title
    paragraph.append(name)
    // Odd parts of the split are the `{action}` placeholder names.
    for (const [i, part] of text.split(/\{(\w+)\}/).entries()) {
      if (i % 2 === 0) {
        paragraph.append(part)
        continue
      }
      const key = document.createElement('kbd')
      key.dataset.action = actions[part as Action]
      paragraph.append(key)
    }
    help.append(paragraph)
  }
  return help
}

/**
 * Build the driving help and the key binding grid at the top of `root`.
 * Clicking a binding waits for the next key; `save` runs after each change
 * and the grid rebuilds so swapped keys update too.
 */
export function buildControlsPanel(root: HTMLElement, save: () => void) {
  const grid = document.createElement('div')
  grid.className = 'bindings'
  const help = root.querySelector('.driving-help') ?? drivingHelp()
  root.prepend(help, grid)
  for (const key of help.querySelectorAll<HTMLElement>('kbd'))
    key.textContent = keyName(key.dataset.action!)

  for (const [id, { label }] of entries) {
    const code = actions[id]
    const row = document.createElement('label'),
      button = document.createElement('button')
    row.textContent = label
    row.append(button)
    grid.append(row)

    const reset = () => {
      button.textContent = keyName(code)
      button.onkeydown = null
    }
    reset()
    button.onblur = reset
    button.onclick = () => {
      button.textContent = '…'
      button.onkeydown = (event) => {
        event.preventDefault()
        event.stopPropagation()
        if (!event.repeat && canBind(event.code)) {
          bind(code, event.code)
          save()
          grid.remove()
          buildControlsPanel(root, save)
        }
        reset()
      }
    }
  }
}
