// Live duel readout. Only the player's own roof is mapped here.
import { duel as settings } from '../core/config.ts'
import type { Deployment } from '../core/deployment.ts'
import type { Duel } from '../core/duel.ts'

const labels = {
  moving: 'In cover',
  scanning: 'Scanning',
  baiting: 'Baiting',
  tracking: 'Tracking you',
  holding: 'Holding angle',
  committed: 'Aim locked',
  ducking: 'Ducking',
}

function explanation(duel: Duel) {
  const mind = duel.mind
  if (duel.incomingThreat) return mind.predictedShot ? 'Predicted your peek' : 'Round in flight'
  if (mind.timingPeek) return 'Learned your rhythm'
  if (mind.action === 'tracking') {
    if (mind.evidence === 'flash') return 'Saw your muzzle flash'
    if (mind.repeats) return 'Same opening again'
    if (mind.evidence === 'lens') return 'Spotted your scope'
    return mind.reason
  }
  if (mind.action === 'committed') return 'Committed to this angle'
  if (mind.action === 'holding')
    return mind.evidence === 'report' ? 'Heard your shot' : 'Last known position'
  if (mind.action === 'scanning' && mind.evidence === 'report') return 'Heard your shot'
  return mind.reason
}

/** Attach a live threat indicator and return its per-frame update function. */
export function createRivalIntent(root: HTMLElement) {
  const panel = document.createElement('section')
  panel.className = 'rival-intent'
  panel.hidden = true
  panel.innerHTML = `
    <div class="signal"><svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2">
      <circle cx="16" cy="16" r="11"/><path d="M16 0v9m0 14v9M0 16h9m14 0h9"/>
      <circle cx="16" cy="16" r="3" fill="currentColor"/>
    </svg>RIVAL</div>
    <div class="intent"></div><div class="cause"></div>
    <div class="rail">
      <div class="watch"></div><div class="player"></div>
    </div>
    <div class="legend">▼ Watching <span>◆ You</span></div>`
  const warning = document.createElement('div')
  warning.className = 'lock-warning'
  warning.hidden = true
  warning.innerHTML = '<div></div><div class="threat-label"></div>'
  root.append(panel, warning)
  const title = panel.querySelector('.intent')!
  const cause = panel.querySelector('.cause')!
  const watch = panel.querySelector<HTMLElement>('.watch')!
  const player = panel.querySelector<HTMLElement>('.player')!
  const meter = warning.firstElementChild as HTMLElement
  const caption = warning.lastElementChild!
  const position = (metres: number) =>
    50 + 50 * Math.max(-1, Math.min(1, metres / settings.lane_m)) + '%'

  function cue(label: string, amount: number, icon: string) {
    warning.hidden = false
    warning.dataset.state = 'alert'
    warning.dataset.source = icon
    meter.style.transform = 'scaleX(' + amount + ')'
    if (caption.textContent !== label) caption.textContent = label
  }

  return (duel?: Duel, run?: Deployment) => {
    const overwatch = run?.overwatch
    panel.hidden = !duel
    const rival = duel ?? overwatch
    if (!rival && !run) {
      warning.hidden = true
      return
    }
    const mind = rival?.mind
    const incomingThreat = rival?.incomingThreat
    if (
      run &&
      !incomingThreat &&
      (!mind || run.rivalHit || (!mind.aimProgress && mind.action !== 'committed'))
    ) {
      const guard = run.guardThreat
      if (guard)
        return cue(
          guard.name.toUpperCase() + (guard.incomingThreat ? '  /  INCOMING' : ' AIMING  /  MOVE'),
          guard.progress,
          'rifle',
        )
      const { drone, security } = run
      const observer =
        security.observers.find((o) => o.seesGlint) ??
        security.observers.find((o) => o.watching) ??
        security.escort
      if (observer.seesGlint && !security.alarm)
        return cue('SCOPE GLINT  /  LOWER RIFLE', observer.progress, 'eye')
      const air = run.police.helicopter
      if (air?.lit)
        return cue(
          air.progress < 1 ? 'AIR SEARCH / LEAVE BEAM' : 'AIR UNIT / BREAK SIGHT',
          air.progress,
          'eye',
        )
      if (drone?.lit)
        return cue(
          drone.progress < 1 ? 'SEARCHLIGHT  /  LEAVE BEAM' : 'DRONE SAW YOU  /  RELOCATE',
          drone.progress,
          'eye',
        )
      if (observer.watching && !security.alarm) {
        const label =
          observer.sighting === 'light'
            ? 'LIGHT SEEN  /  SWITCH TOOL'
            : observer.sighting === 'cable'
              ? 'CROSSING SEEN'
              : run.escaping
                ? 'GUARD WATCHING  /  FIND COVER'
                : 'MOVEMENT SEEN  /  HOLD STILL'
        return cue(label, observer.progress, 'eye')
      }
      warning.hidden = true
      return
    }
    if (!mind) return
    warning.dataset.source = run ? 'rifle' : 'duel'
    const locked = incomingThreat || mind.action === 'committed'
    const progress = locked ? 1 : mind.aimProgress
    const state = locked ? 'danger' : progress ? 'alert' : 'quiet'
    if (panel.dataset.state !== state || warning.dataset.state !== state)
      panel.dataset.state = warning.dataset.state = state
    warning.hidden = !progress
    meter.style.transform = 'scaleX(' + progress + ')'
    if (overwatch) {
      if (!progress) return
      const alert = incomingThreat
        ? 'INCOMING'
        : locked
          ? run.escaping
            ? 'LOCKED  /  MOVE NOW'
            : 'LOCKED  /  LOWER + MOVE'
          : mind.repeats
            ? 'REPEAT PEEK  /  MOVE'
            : mind.evidence === 'lens'
              ? 'SNIPER SEES GLINT  /  LOWER'
              : mind.evidence === 'flash'
                ? 'MUZZLE FLASH  /  MOVE'
                : run.escaping
                  ? 'SNIPER  /  MOVE TO COVER'
                  : 'SNIPER  /  LOWER RIFLE'
      if (caption.textContent !== alert) caption.textContent = alert
      return
    }
    if (!duel) return
    const alert = incomingThreat ? 'INCOMING' : locked ? 'LOCKED' : 'RIVAL AIM'
    if (caption.textContent !== alert) caption.textContent = alert
    const intent = incomingThreat
      ? 'Shot fired'
      : mind.timingPeek && !locked
        ? 'Timing peek'
        : labels[mind.action]
    const reason = explanation(duel)
    if (title.textContent !== intent) title.textContent = intent
    if (cause.textContent !== reason) cause.textContent = reason
    watch.hidden = !locked && (mind.action === 'moving' || mind.action === 'ducking')
    watch.style.left = position(locked ? mind.aim : mind.watch)
    player.style.left = position(duel.playerOffset)
  }
}
