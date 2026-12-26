// Multi-touch play surface. Each drag owns one pointer until release or cancellation.
import { actions } from '../core/actions.ts'
import { core, physics } from '../core/config.ts'
import type { Game } from '../core/game.ts'

/** Route touch gestures to the same game commands as desktop input. Look deltas use CSS pixels. */
export function createTouchControls(
  game: () => Game,
  look: (dx: number, dy: number) => void,
  key: (code: string) => void,
  pause: () => void,
  quick: () => void,
  leaveTour: () => void,
) {
  const root = document.createElement('div')
  root.id = 'touch'
  root.hidden = true
  root.innerHTML = `
<div class="touch-bar">
<button aria-label="Pause">Ⅱ</button>
<button>Actions</button>
<button aria-label="Previous tool or zoom in">+</button>
<button aria-label="Next tool or zoom out">−</button>
</div>
<div class="stick" aria-label="Move"><i></i></div>
<div class="thumb">
<button>Alt</button><button>Use</button>
<button>Jump</button><button>Act</button>
</div>
<button class="leave">End tour</button>
<small>Drag to look · Drag past ring to run</small>`
  document.body.append(root)
  const [stop, menu, plus, minus, alt, use, jump, act, leave] = root.querySelectorAll('button')
  const stick = root.querySelector<HTMLElement>('.stick')!
  const nub = stick.querySelector('i')!
  const tip = root.querySelector('small')!
  stop.onclick = pause
  menu.onclick = quick
  plus.onclick = () => game().wheel(-1)
  minus.onclick = () => game().wheel(1)
  leave.onclick = leaveTour
  root.oncontextmenu = (e) => e.preventDefault()

  const active = new Map<HTMLElement, number>()
  function drag(
    target: HTMLElement,
    start: (e: PointerEvent) => void,
    move: (e: PointerEvent) => void,
    end: () => void,
  ) {
    target.onpointerdown = (e) => {
      if (
        (target === root && root.classList.contains('tour')) ||
        e.target !== target ||
        active.has(target)
      )
        return
      e.preventDefault()
      target.setPointerCapture(e.pointerId)
      active.set(target, e.pointerId)
      target.classList.add('held')
      start(e)
    }
    target.onpointermove = (e) => {
      if (active.get(target) === e.pointerId) move(e)
    }
    target.onpointerup =
      target.onpointercancel =
      target.onlostpointercapture =
        (e) => {
          if (active.get(target) !== e.pointerId) return
          active.delete(target)
          target.classList.remove('held')
          end()
        }
  }
  const gain = core.ui.touch.look_sensitivity / physics.movement.mouse_sensitivity
  let x = 0,
    y = 0
  drag(
    root,
    (e) => {
      x = e.clientX
      y = e.clientY
    },
    (e) => {
      look((e.clientX - x) * gain, (e.clientY - y) * gain)
      x = e.clientX
      y = e.clientY
      if (tip.isConnected) tip.remove()
    },
    () => {},
  )

  let centreX = 0,
    centreY = 0,
    radius = 1
  const held = new Set<string>()
  function hold(code: string, on: boolean) {
    if (on === held.has(code)) return
    if (on) {
      held.add(code)
      key(code)
    } else {
      held.delete(code)
      game().keys.delete(code)
    }
  }
  function steer(dx: number, dy: number) {
    const distance = Math.hypot(dx, dy)
    const scale = radius / Math.max(1, distance)
    nub.style.transform = 'translate(' + dx * scale + 'px,' + dy * scale + 'px)'
    const { dead_zone, sprint } = core.ui.touch
    // Eight directions, with boundaries half way between cardinal and diagonal.
    const threshold = distance < dead_zone ? Infinity : distance * Math.sin(Math.PI / 8)
    hold(actions.left, -dx > threshold)
    hold(actions.right, dx > threshold)
    hold(actions.forward, -dy > threshold)
    hold(actions.back, dy > threshold)
    hold(actions.run, distance >= sprint)
    stick.classList.toggle('running', distance >= sprint)
  }
  function moveStick(e: PointerEvent) {
    steer((e.clientX - centreX) / radius, (e.clientY - centreY) / radius)
  }
  drag(
    stick,
    (e) => {
      const bounds = stick.getBoundingClientRect()
      centreX = bounds.left + bounds.width / 2
      centreY = bounds.top + bounds.height / 2
      radius = (bounds.width - nub.offsetWidth) / 2
      moveStick(e)
    },
    moveStick,
    () => steer(0, 0),
  )

  for (const button of [jump, act, alt, use]) {
    let xAction = 0,
      yAction = 0
    drag(
      button,
      (e) => {
        if (button === jump) hold(actions.jump, true)
        else if (button === act) {
          const g = game()
          if (g.tool !== 'Kinesis' || g.street.aboard)
            hold(g.street.aboard ? actions.overhead : actions.interact, true)
        } else game().click(button === alt, active.has(act))
        xAction = e.clientX
        yAction = e.clientY
      },
      (e) => {
        look((e.clientX - xAction) * gain, (e.clientY - yAction) * gain)
        xAction = e.clientX
        yAction = e.clientY
      },
      () => {
        if (button === alt) game().kinesis.rewinding = false
        if (button === jump) hold(actions.jump, false)
        else if (button === act) {
          hold(actions.overhead, false)
          hold(actions.interact, false)
        }
      },
    )
  }

  function clear() {
    for (const [target, id] of active) {
      if (target.hasPointerCapture(id)) target.releasePointerCapture(id)
      target.classList.remove('held')
    }
    active.clear()
    for (const code of held) game().keys.delete(code)
    held.clear()

    nub.style.transform = ''
    stick.classList.remove('running')
  }
  function show(visible: boolean, tour = false) {
    clear()
    root.hidden = !visible
    root.classList.toggle('tour', tour)
  }
  function label(button: HTMLButtonElement, text: string) {
    if (button.textContent !== text) button.textContent = text
  }
  function update() {
    if (root.hidden) return
    const g = game()
    label(jump, g.street.sky ? 'Up' : g.range?.tracking ? 'Return' : 'Jump')
    if (g.tool === 'Kinesis' && !g.street.aboard && !g.resting) {
      label(act, 'Ctrl')
      label(use, g.kinesis.holding ? 'Throw' : active.has(act) ? 'Ledge' : 'Grab')
      label(alt, active.has(act) ? 'Rewind' : g.kinesis.holding ? 'Drop' : 'Blink')
      return
    }
    label(act, g.street.sky ? 'Down' : g.street.aboard ? 'Brake' : 'Act')
    label(use, g.tool === 'Rifle' ? 'Fire' : 'Use')
    label(alt, g.range?.tracking || g.street.aboard ? 'Exit' : g.tool === 'Rifle' ? 'Scope' : 'Alt')
  }
  return { show, clear, update }
}
