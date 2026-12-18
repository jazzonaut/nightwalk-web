// Modal action wheel. A click chooses one command from the paused session snapshot.
import type { Game } from '../core/game.ts'
import { toolIcon } from './tool-icons.ts'
import { sessionChoices } from './session-actions.ts'

type Choice = ReturnType<typeof sessionChoices>['items'][number]
const svgNS = 'http://www.w3.org/2000/svg'
// Eight labels fit around the dial. Context and equipment precede navigation shortcuts.
const slots = 8
const icons: Partial<Record<Choice['command'], string>> = {
  equip: 'M3 7h17m-4-4 4 4-4 4M21 17H4m4-4-4 4 4 4',
  race: 'M5 21V3l14 4-14 5',
  flight: 'M2 13L21 3l-7 18-3-8zM11 13 21 3',
  grounded: 'M3 19h18M12 3v12m-5-5 5 5 5-5',
  lift: 'M4 3h16v18H4zM8 9l4-4 4 4m-8 6 4 4 4-4',
  transit: 'M3 17l5-10 8 10 5-10M2 20h3M19 4h3',
  immersive: 'M3 9V4h5m8 0h5v5m0 6v5h-5m-8 0H3v-5M8 12h8',
  overhead: 'M12 3a9 9 0 1 0 .01 0M12 7v5l4 2',
  board: 'M3 12h14m-6-6 6 6-6 6M20 4v16',
  drive: 'M12 3a9 9 0 1 0 .01 0M3 10h18M12 10v11',
  rest: 'M4 4v12h16v-5H9M6 16v5m12-5v5',
  interact: 'M12 4a8 8 0 1 0 .01 0M12 1v6m0 10v6M1 12h6m10 0h6',
  jump: 'M3 12l9-8 9 8M6 10v10h12V10',
  floor: 'M3 8l9-5 9 5-9 5zM3 12l9 5 9-5M3 16l9 5 9-5',
}
const rifleIcons: typeof icons = {
  race: 'M4 10a8 8 0 1 1 1 7M4 4v6h6',
  board: 'M2 9h12l5 3-5 3H2M6 9v6m5-6v6',
  grounded: 'M3 20V9h6v11m2 0V4h6v16m2 0v-7h2v7',
}

// Annular sectors in a 500-unit square, with the first choice at twelve o'clock.
function sector(angle: number, step: number) {
  const point = (radius: number, a: number) =>
    [Math.sin(a) * radius, -Math.cos(a) * radius].join(' ')
  const start = angle - step / 2,
    end = angle + step / 2
  return (
    'M' +
    point(239, start) +
    ' A239 239 0 0 1 ' +
    point(239, end) +
    ' L' +
    point(100, end) +
    ' A100 100 0 0 0 ' +
    point(100, start) +
    'Z'
  )
}

/** Reuse a native modal for focus containment. Escape is routed to the full pause screen. */
export function createActionWheel(resume: () => void) {
  const dialog = document.createElement('dialog')
  dialog.className = 'action-wheel'
  dialog.setAttribute('aria-label', 'Quick actions')
  dialog.innerHTML = `<div class="dial">
    <svg viewBox="-250 -250 500 500" aria-hidden="true">
      <circle r="245" fill="none" stroke="currentColor" stroke-dasharray="1 7" opacity=".55"/>
      <g></g>
    </svg>
    <button class="hub" aria-label="Resume"><small></small><b>Resume</b><kbd></kbd></button>
    <div class="choices"></div>
  </div><div class="wheel-help">Click to choose　 ·　 Right click to close　 ·　 Esc for pause</div>`
  document.body.append(dialog)
  const arcs = dialog.querySelector('g')!
  const choices = dialog.querySelector<HTMLElement>('.choices')!
  const hub = dialog.querySelector('button')!
  const title = hub.querySelector('small')!
  const key = hub.querySelector('kbd')!
  const cancel = () => {
    dialog.close()
    resume()
  }
  hub.onclick = cancel
  dialog.oncancel = (event) => event.preventDefault()
  dialog.onclick = (event) => {
    if (event.target === dialog) cancel()
  }
  dialog.oncontextmenu = (event) => event.preventDefault()
  dialog.onmousedown = (event) => {
    if (event.button !== 0) event.preventDefault()
  }
  dialog.onauxclick = (event) => {
    event.preventDefault()
    if (event.button === 1 || event.button === 2) cancel()
  }

  function open(game: Game) {
    const snapshot = sessionChoices(game, 'wheel')
    title.textContent = snapshot.title
    key.textContent = ''
    arcs.replaceChildren()
    choices.replaceChildren()
    const count = Math.min(snapshot.items.length, slots)
    dialog.classList.toggle('compact', count <= 3)
    const step = (2 * Math.PI) / (count === 1 ? 3 : Math.max(2, count))
    for (let i = 0; i < count; i++) {
      const choice = snapshot.items[i]
      const { command, label } = choice
      const angle = i * step
      const arc = document.createElementNS(svgNS, 'path')
      arc.setAttribute('d', sector(angle, step))
      arcs.append(arc)
      const button = document.createElement('button')
      button.style.left = 50 + 34 * Math.sin(angle) + '%'
      button.style.top = 50 - 34 * Math.cos(angle) + '%'
      const icon =
        (game.tool === 'Rifle' &&
          !game.street.aboard &&
          !(command === 'board' && game.boardingPriority) &&
          rifleIcons[command]) ||
        icons[command] ||
        icons.interact
      button.innerHTML = choice.tool
        ? toolIcon(choice.tool)
        : '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="' + icon + '"/></svg>'
      button.append(label)
      choices.append(button)

      function highlight(on: boolean) {
        arc.classList.toggle('lit', on)
        button.classList.toggle('lit', on)
        key.textContent = on ? choice.shortcut : ''
      }
      for (const part of [button, arc]) {
        part.onpointerenter = () => highlight(true)
        part.onpointerleave = () => highlight(false)
      }
      button.onfocus = () => highlight(true)
      button.onblur = () => highlight(false)
      arc.onclick = () => button.click()
      button.onclick = () => {
        dialog.close()
        choice.run()
        resume()
      }
    }
    dialog.showModal()
  }

  return { dialog, open }
}
