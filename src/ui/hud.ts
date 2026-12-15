import type { Game } from '../core/game.ts'
import { keyName } from './controls.ts'
import { gameplay } from '../core/config.ts'

const el = (id: string) => document.getElementById(id)!
const hud = el('hud'),
  score = el('score'),
  popups = el('popups'),
  fps = el('fps'),
  mode = el('mode')
function text(node: HTMLElement, value: string) {
  if (node.textContent !== value) node.textContent = value
}
function indicator(id: string) {
  const bar = el(id)
  bar.className = 'segments'
  bar.setAttribute('role', 'meter')
  bar.setAttribute('aria-valuemin', '0')
  bar.setAttribute('aria-valuemax', '8')
  const blocks = Array.from({ length: 8 }, () => bar.appendChild(document.createElement('i')))
  return (value: number, pulse: boolean) => {
    const count = Math.round(value * 8)
    if (bar.getAttribute('aria-valuenow') !== String(count)) {
      bar.setAttribute('aria-valuenow', String(count))
      blocks.forEach((block, i) => block.classList.toggle('lit', i < count))
    }
    bar.classList.toggle('pulse', pulse)
  }
}
const fuel = indicator('power'),
  alert = indicator('danger'),
  exposure = indicator('exposure')
const format = new Intl.NumberFormat('en-US')
function popup(delta: number) {
  const label = document.createElement('b')
  label.textContent = (delta > 0 ? '+' : '') + format.format(delta)
  label.className = delta < 0 ? 'loss' : ''
  label.style.left = 124 + Math.random() * 24 + 'px'
  label.style.top = 52 + Math.random() * 16 + 'px'
  popups.append(label)
  if (popups.childElementCount > 12) popups.firstElementChild!.remove()
  label.onanimationend = (event) => {
    if (event.animationName === 'float') label.remove()
  }
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) setTimeout(() => label.remove(), 3000)
}
let lastGame: Game | undefined,
  displayed = 0,
  target = 0,
  loss = 0,
  until = 0,
  previous = 'Walk',
  modeUntil = 0
let frames = 0,
  start = 0,
  lastTime = 0
export function updateHud(g: Game, showFps: boolean, now: number) {
  if (g !== lastGame) {
    lastGame = g
    popups.replaceChildren()
    displayed = target = loss = modeUntil = frames = lastTime = 0
    start = now
    previous = 'Walk'
    mode.textContent = ''
    fps.textContent = 'FPS: --'
  }
  hud.hidden = !!g.flyby
  fps.hidden = !showFps
  // Ignore the menu interval and the first GPU upload when starting or resuming.
  if (frames === 0 || now - start > 1500) {
    start = now
    frames = 0
  }
  frames++
  if (now - start >= 1000) {
    text(fps, 'FPS: ' + Math.round((frames * 1000) / (now - start)))
    start = now
    frames = 0
  }
  const scored = !!g.difficulty.reward
  el('points').hidden = !scored
  if (scored) {
    const delta = g.score - target
    target = g.score
    if (delta > 0) popup(delta)
    if (delta < 0) {
      loss += delta
      until = g.time + 0.25
    }
    if (loss && g.time >= until) {
      popup(loss)
      loss = 0
    }
    // Apply Godot's tenth-of-the-gap count at the simulation rate.
    for (let n = Math.round((g.time - lastTime) * 60); n > 0 && displayed !== target; n--) {
      const diff = target - displayed
      displayed +=
        Math.sign(diff) * Math.min(Math.abs(diff), Math.max(1, Math.floor(Math.abs(diff) / 10)))
    }
    text(score, 'Score: ' + format.format(displayed))
    text(el('combo'), g.combo > 1 ? 'x' + g.combo.toFixed(1) : '')
  } else text(score, '')
  lastTime = g.time
  const power = g.energy / gameplay.energy.max_energy
  fuel(power, power > 0 && power <= 0.33)
  const r = g.mode
  el('alert').hidden = !r || (r.alert <= 0.01 && r.exposure <= 0.01)
  if (r) {
    alert(r.alert, r.alert >= 0.7)
    exposure(r.exposure, r.exposure > 0)
  }
  const view = g.bird
    ? "Bird's Eye"
    : g.pov
      ? 'Prism POV'
      : g.ride
        ? 'Riding'
        : g.flight
          ? 'Flight'
          : 'Walk'
  if (previous !== view) {
    previous = view
    modeUntil = g.time + 4
    text(mode, 'Mode: ' + view)
  }
  mode.style.opacity = String(Math.max(0, Math.min(1, modeUntil - g.time)))
  text(el('gear'), g.tool)
  el('reticle').hidden = g.bird || (!g.tool && !g.pov)
  text(el('notice'), g.time < g.until && !/^[+-]\d/.test(g.message) ? g.message : '')
  const interact = keyName('KeyE')
  text(
    el('hint'),
    g.bird
      ? ''
      : g.charge
        ? 'Charging ' + g.charge.toFixed(1)
        : g.pov
          ? interact + '   Exit view     •     Wheel   Zoom'
          : g.hovered
            ? interact +
              '   Aim prism' +
              (g.tool === 'Prism' ? '     •     Drag   Rotate     •     Right click   Remove' : '')
            : g.nearby
              ? interact +
                '   ' +
                (g.source?.id === g.nearby.id ? 'Cancel sync' : 'Activate beacon')
              : g.anchor
                ? 'Click   Set second anchor'
                : r?.vulnerable
                  ? 'CORE OPEN   ' + r.contact.toFixed(1) + 's'
                  : '',
  )
}
