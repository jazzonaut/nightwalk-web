import { controlSettings as settings, canBind } from '../core/config.ts'

// Game input and older saves use these stable action IDs. The physical
// keys are independent, including when two defaults exchange places.
const actions: Record<keyof typeof settings.bindings, string> = {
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
type Action = keyof typeof actions
const entries = Object.entries(settings.bindings) as [Action, { key: string; label: string }][]
export const bindings: Record<string, string> = Object.fromEntries(
  entries.map(([id, binding]) => [actions[id], binding.key]),
)
// Apply saved keys by swapping them, as the controls panel does. An older
// save may already use a physical key now assigned to a new action.
export function restoreBindings(saved: Record<string, string>) {
  for (const [id, key] of Object.entries(saved ?? {})) {
    if (!Object.hasOwn(bindings, id) || !canBind(key)) continue
    const prior = action(key)
    if (prior) bindings[prior] = bindings[id]
    bindings[id] = key
  }
}
export function action(code: string) {
  return Object.keys(bindings).find((k) => bindings[k] === code) ?? ''
}
export function keyName(action: string) {
  return bindings[action].replace(/^Key/, '').replace(/^(Shift|Control|Alt)Left$/, '$1')
}
// Keep action placeholders intact until the HUD builds its keycaps.
export function hintTemplate(id: keyof typeof settings.hints, values: Record<string, string> = {}) {
  return settings.hints[id].replace(/\{(\w+)\}/g, (match, token) => values[token] ?? match)
}
export function hintKey(token: string) {
  return token === 'pause' ? 'Esc' : keyName(actions[token as Action])
}
export function expandHint(template: string) {
  return template.replace(/\{(\w+)\}/g, (_, token) => hintKey(token))
}
export function drivingHint(id: keyof typeof settings.hints, values: Record<string, string> = {}) {
  return expandHint(hintTemplate(id, values))
}
function drivingHelp() {
  const help = document.createElement('details')
  help.className = 'driving-help'
  const summary = document.createElement('summary')
  summary.textContent = settings.help_title
  help.append(summary)
  for (const { title, text } of settings.help) {
    const p = document.createElement('p')
    const name = document.createElement('strong')
    name.textContent = title
    p.append(name)
    for (const [i, part] of text.split(/\{(\w+)\}/).entries()) {
      if (i % 2 === 0) {
        p.append(part)
        continue
      }
      const key = document.createElement('kbd')
      key.dataset.action = actions[part as Action]
      p.append(key)
    }
    help.append(p)
  }
  return help
}
export function controls(root: HTMLElement, save: () => void) {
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
      button.onkeydown = (e) => {
        e.preventDefault()
        e.stopPropagation()
        if (!e.repeat && canBind(e.code)) {
          const prior = action(e.code)
          if (prior) bindings[prior] = bindings[code]
          bindings[code] = e.code
          save()
          grid.remove()
          controls(root, save)
        }
        reset()
      }
    }
  }
}
