// One report per resolved attempt. Choosing the next briefing never changes the bank.
import type { Game } from '../core/game.ts'
import type { Deployment } from '../core/deployment.ts'
import type { Contract } from '../core/contracts.ts'
import { bank, standings } from './records.ts'

function briefing(job: Contract) {
  const guards = job.guards + ' guard' + (job.guards === 1 ? '' : 's')
  const snipers = job.posts.length + ' sniper' + (job.posts.length === 1 ? '' : 's')
  return (
    job.profile.name +
    ' · ' +
    job.profile.role +
    '  /  ' +
    guards +
    ' · ' +
    snipers +
    (job.drone ? ' · Drone' : '')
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
  let last: Deployment | undefined
  let selected: Contract | undefined
  return (game: Game) => {
    const run = game.range?.deployment
    const finished = !!run && run.phase !== 'active'
    panel.hidden = !finished
    root.classList.toggle('debriefing', finished)
    if (!finished) return
    const job = run.watch.contract
    if (last !== run) {
      last = run
      selected = undefined
      const level = game.difficulty.name
      const result =
        run.phase === 'success'
          ? bank(level, { seed: game.runSeed, score: game.score, jobs: game.contract })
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
        'Streak  ×' + job.streak.toFixed(2),
        (result.record ? 'New best  ' : 'Best  ') + result.best,
      ]
        .filter(Boolean)
        .join('\n')
      if (run.phase === 'failure') {
        label.textContent = level + '  /  Run ended'
        title.textContent = game.contract - 1 + ' contracts cleared'
        info.textContent = 'Banked ' + game.score + ' pts  ·  Best ' + result.best
      }
    }
    if (run.next && run.next !== selected) {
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
