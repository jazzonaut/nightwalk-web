// One report per resolved attempt. Choosing the next briefing never changes the bank.
import type { Game } from '../core/game.ts'
import type { Deployment } from '../core/deployment.ts'
import { blueHour, contracts } from '../core/config.ts'
import type { Contract } from '../core/contracts.ts'
import { bank, standings, rememberOpening } from './records.ts'

/** Concise condition shared by the offer, active HUD and extraction report. */
export function condition(job: Contract) {
  switch (job.bonus) {
    case 'identify':
      return job.objective === 'impostor' ? 'Log both clues' : 'Log target'
    case 'relocate':
      return 'Shift ' + blueHour.deployment.escape_radius_m + ' m'
    case 'unhurt':
      return 'No damage'
  }
}

/** Offer summary for the street and the cinematic report. */
export function briefing(job: Contract) {
  const guards = job.guards + ' guard' + (job.guards === 1 ? '' : 's')
  const snipers = job.posts.length + ' sniper' + (job.posts.length === 1 ? '' : 's')
  return (
    (job.objective === 'impostor'
      ? 'The Impostor / Find the guest who talks, then calls. Spare both doubles. / '
      : '') +
    job.profile.name +
    ' · ' +
    job.profile.role +
    '  /  ' +
    guards +
    ' · ' +
    snipers +
    (job.drone ? ' · Drone' : '') +
    (job.escape === 'shadow'
      ? ' · Cover ' + contracts.shadow_m
      : ' · Cordon ' + contracts.cordon_m) +
    ' m · ' +
    condition(job)
  )
}

/** Build the letterbox and offer selector once. Scores use the original difficulty. */
export function createDebrief(root: HTMLElement) {
  const panel = document.createElement('section')
  panel.className = 'debrief'
  panel.innerHTML =
    '<div class="recap"></div><div class="offer"><small></small><h2></h2><p></p></div>'
  root.append(panel)
  const recap = panel.querySelector('.recap')!
  const title = panel.querySelector('h2')!
  const label = panel.querySelector('small')!
  const info = panel.querySelector('p')!
  let opener: number | undefined
  let last: Deployment | undefined
  let selected: Contract | undefined
  return (game: Game) => {
    const run = game.range?.deployment
    const finished = !!run && run.phase !== 'active'
    if (game.session === 'deployment' && game.contract === 1 && game.runSeed !== opener) {
      opener = game.runSeed
      rememberOpening(game.assignment.site.name)
    }
    panel.hidden = !finished
    root.classList.toggle('debriefing', finished)
    if (!finished) return
    const job = run.watch.contract
    if (last !== run) {
      last = run
      selected = undefined
      const level = game.difficulty.name
      const result = run.next
        ? bank(level, { seed: game.runSeed, score: game.score, jobs: game.cleared })
        : { best: standings(level)[0]?.score ?? 0, record: false }
      const shot = run.replay
      const stats = shot.distance
        ? Math.round(shot.distance) + ' m  ·  ' + Math.round(shot.duration * 1000) + ' ms'
        : ''
      recap.textContent = [
        job.site.name + '  /  ' + run.watch.surname,
        stats,
        run.visited.size +
          (run.visited.size === 1 ? ' roof  ·  ' : ' roofs  ·  ') +
          game.range!.health.hp +
          ' HP',
        ...(run.phase === 'success'
          ? [condition(job) + '  +' + (run.bonusEarned ? run.awards.bonus : 0)]
          : run.next
            ? [
                (run.wrongSuspect ? 'Wrong suspect' : 'Target escaped') +
                  (run.penalty ? '  −' + run.penalty : ''),
              ]
            : []),
        'Streak  ×' + job.streak.toFixed(2),
        (result.record ? 'New best  ' : 'Best  ') + result.best,
      ]
        .filter(Boolean)
        .join('\n')
      if (!run.next || game.range!.health.dead) {
        label.textContent = level + '  /  Run ended'
        title.textContent = game.cleared + ' contracts cleared'
        info.textContent = 'Banked ' + game.score + ' pts  ·  Best ' + result.best
      }
    }
    if (!game.range!.health.dead && run.next && run.next !== selected) {
      selected = run.next
      label.textContent =
        'Next contract   ' +
        (run.choices.indexOf(selected) + 1) +
        ' / ' +
        run.choices.length +
        '   ·   ' +
        selected.site.type
      title.textContent = selected.site.name
      info.textContent = briefing(selected)
    }
  }
}
