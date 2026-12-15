const names: Record<string, string> = {
  KeyW: 'Forward',
  KeyS: 'Back',
  KeyA: 'Left',
  KeyD: 'Right',
  Space: 'Jump / jetpack',
  ShiftLeft: 'Run',
  Tab: 'Flight',
  KeyQ: 'Overhead',
  KeyN: 'City tour',
  KeyE: 'Interact',
}
export const bindings: Record<string, string> = Object.fromEntries(
  Object.keys(names).map((code) => [code, code]),
)
export function action(code: string) {
  return Object.keys(bindings).find((k) => bindings[k] === code) ?? ''
}
export function keyName(action: string) {
  return bindings[action].replace(/^Key/, '').replace('Left', '')
}
export function controls(root: HTMLElement, save: () => void) {
  const grid = document.createElement('div')
  grid.className = 'bindings'
  root.prepend(grid)
  for (const [code, label] of Object.entries(names)) {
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
        if (
          e.code !== 'Escape' &&
          e.code !== 'F2' &&
          !e.repeat &&
          e.code &&
          !/^Digit[1-9]$/.test(e.code)
        ) {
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
