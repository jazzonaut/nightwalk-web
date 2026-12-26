// Shared sight and selected tool label for both gameplay overlays.
import type { Game } from '../core/game.ts'
import { toolRegistry } from '../core/tool-registry.ts'

/** Controls for an equipped utility, with the active binding placeholders intact. */
export function utilityHint(game: Game) {
  const hint = toolRegistry[game.tool].hint?.(game)
  if (game.tool === 'Kinesis') return hint
  return hint ? hint + '  ·  Wheel Switch tool  ·  Middle click Actions' : ''
}

/** Mount once per HUD. Empty hands can still show a focus dot for interactions. */
export function createEquipment(parent: HTMLElement) {
  parent.insertAdjacentHTML(
    'beforeend',
    `<div class="aim">
  <svg class="crosshair" aria-hidden="true" viewBox="-16 -16 32 32">
    <path d="M-14 0H-6M6 0H14M0 -14V-6M0 6V14"/>
  </svg>
</div>
<div class="equipment"></div>
`,
  )
  const equipment = parent.querySelector<HTMLElement>('.equipment')!
  const aim = parent.querySelector<HTMLElement>('.aim')!

  return (game: Game, focus = false) => {
    const tool = game.tool
    const hidden =
      !!game.street.aboard || game.overheadView || !!game.vertical.riding || !!game.resting
    if (equipment.textContent !== tool) equipment.textContent = tool
    const hideLabel = hidden || !tool || !!game.range?.tracking
    const hideAim = hidden || (!tool && !focus)
    if (equipment.hidden !== hideLabel) equipment.hidden = hideLabel
    if (aim.hidden !== hideAim) aim.hidden = hideAim
    aim.classList.toggle('focus-only', !tool)
  }
}
