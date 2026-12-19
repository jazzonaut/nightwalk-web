// Contextual Blue Hour instruments. All clocks and distances come from the active attempt.
import { condition } from './debrief.ts'
import { damageLabel } from './health.ts'
import type { Blacklist } from '../core/blacklist.ts'
import type { Game } from '../core/game.ts'
import { blacklist, blueHour } from '../core/config.ts'

const escapeTitles = {
  seen: 'Break sight',
  beam: 'Paused',
  move: 'Move away',
  cover: 'Find cover',
  vehicle: 'Exit vehicle',
  cable: 'Detach cable',
  air: 'Land safely',
  shot: 'Shot in flight',
  clear: 'Losing them',
}

function clock(seconds: number) {
  const whole = Math.floor(seconds)
  return String(Math.floor(whole / 60)).padStart(2, '0') + ':' + String(whole % 60).padStart(2, '0')
}

function write(node: Element, value: string) {
  if (node.textContent !== value) node.textContent = value
}

/** Build one reusable side display. The central reticle remains unobstructed. */
export function createMissionDisplay(hud: HTMLElement) {
  const panel = document.createElement('div')
  panel.className = 'mission-display'
  panel.hidden = true
  panel.innerHTML = `
  <div class="response" hidden><b></b><span></span></div>
  <div class="mission-clock"><div></div><time></time></div>
  <svg viewBox="0 0 180 54" fill="none" aria-label="Elevation profile">
    <path stroke="#8affe32a" stroke-dasharray="2 4" d="M0 13H180M0 27H180M0 41H180M45 0V54M90 0V54M135 0V54"/>
    <path stroke="#8affe36a" d="M0 53H180"/>
    <path class="buildings" fill="#8affe31f" stroke="#8affe39e"/>
    <line x1="14" x2="166" stroke="currentColor"/>
    <circle cx="14" r="2" fill="currentColor"/>
    <circle cx="166" r="3" stroke="#ffc184" fill="#281f27"/>
    <circle r="3" fill="white" class="trolley"/>
  </svg>
  <dl><dt></dt><dd></dd><dt></dt><dd></dd><dt></dt><dd></dd></dl>
  <div class="mission-meter"><div></div></div>`
  hud.append(panel)
  const response = panel.querySelector<HTMLElement>('.response')!
  const stars = response.querySelector('b')!
  const dispatch = response.querySelector('span')!
  const title = panel.querySelector('.mission-clock div')!
  const time = panel.querySelector('time')!
  const bar = panel.querySelector<HTMLElement>('.mission-meter div')!
  const labels = panel.querySelectorAll('dt')
  const values = panel.querySelectorAll('dd')
  const plot = panel.querySelector('svg')!
  const blocks = plot.querySelector('.buildings')!
  const line = plot.querySelector('line')!
  const [start, end, marker] = plot.querySelectorAll('circle')

  function row(index: number, label: string, value: string) {
    write(labels[index], label)
    write(values[index], value)
  }

  // Compress the vertical axis for steep climbs. Preserve direction and level crossings.
  function profile(angle: number, progress?: number) {
    const offset = Math.round(18 * Math.sin(angle))
    const a = 27 + offset,
      b = 27 - offset
    const from = String(a),
      to = String(b)
    if (line.getAttribute('y1') !== from) {
      line.setAttribute('y1', from)
      line.setAttribute('y2', to)
      start.setAttribute('cy', from)
      end.setAttribute('cy', to)
      blocks.setAttribute('d', 'M0 53V' + (a + 4) + 'H26V53 M154 53V' + (b + 4) + 'H180V53')
    }
    marker.style.display = progress === undefined ? 'none' : ''
    if (progress !== undefined) {
      marker.setAttribute('cx', String(14 + 152 * progress))
      marker.setAttribute('cy', String(a + (b - a) * progress))
    }
  }

  function status(label: string, fraction: number) {
    write(title, label)
    bar.style.transform = 'scaleX(' + fraction + ')'
  }

  return (range: Blacklist, game: Game) => {
    const run = range.deployment
    const watch = range.watch
    panel.hidden = !watch
    if (!watch) return
    response.hidden = !run?.escaping
    if (run?.escaping) {
      const police = run.police
      const air = police.helicopter
      response.classList.toggle('hot', !!police.contact || !!air?.lit)
      write(stars, '★'.repeat(police.level) + '☆'.repeat(3 - police.level))
      write(
        dispatch,
        air?.lit
          ? 'Air ' + Math.round(air.progress * 100) + '%'
          : police.contact
            ? 'Pursuit'
            : police.searching
              ? 'Searching'
              : 'Last seen',
      )
    }
    const step = run?.escaping && !range.tracking ? run.escapeStep : undefined
    const counting = step === 'clear' || step === 'beam'
    write(
      time,
      run && counting
        ? (Math.ceil(run.escapeSecondsLeft * 10) / 10).toFixed(1) + ' s'
        : clock(watch.elapsed),
    )
    panel.classList.toggle('failed', run?.phase === 'failure')
    panel.classList.toggle(
      'escaping',
      !!run?.security.lastChance && !!run.security.alarm && run.phase === 'active',
    )
    panel.classList.toggle('finished', !!run && run.phase !== 'active')
    panel.classList.toggle('cycling', !!run && range.canUseTool && range.cycleRemaining > 0)
    const observing = game.tool === 'Binoculars' && range.aiming
    plot.style.display =
      run && !observing && run.phase === 'active' && !range.tracking ? 'block' : 'none'
    if (run && step) {
      plot.style.display = 'none'
      const sight = run.contactReason
      const distance = Math.ceil(run.remainingMetres)
      status(escapeTitles[step], run.escapeProgress)
      row(0, watch.surname, 'Down')
      row(1, 'Distance left', distance ? distance + ' m' : 'Clear')
      row(2, 'Contact', sight || (run.needsCover ? 'Site visible' : 'Clear'))
      return
    }
    if (run?.phase === 'active' && run.security.alarm && !range.tracking) {
      const security = run.security
      const inside = watch.principal.sheltered
      plot.style.display = 'none'
      status(
        inside ? 'Taking cover' : security.lastChance ? 'Escaping' : 'Retreating',
        inside ? security.regroup : security.retreatProgress,
      )
      row(0, watch.surname, inside ? 'Inside' : security.door + ' doors')
      row(1, 'Cause', security.trigger)
      row(
        2,
        inside ? 'Returns' : 'At doors',
        inside ? 'When full' : security.lastChance ? 'Escape' : 'Hides',
      )
      return
    }
    if (!run || (observing && run.phase === 'active')) {
      if (watch.impostor) {
        const puzzle = watch.impostor
        if (run?.drone?.lit) status('Searchlight', run.drone.progress)
        else status('The Impostor', Number(watch.confirmed))
        row(0, 'Clue 1', 'Talks')
        row(1, 'Clue 2', 'Calls')
        row(2, watch.surname, watch.confirmed ? puzzle.alias(watch.principal) : 'Unknown')
        return
      }
      let logged = Number(watch.callLogged)
      for (const person of watch.subjects) if (person.identified) logged++
      const total = watch.subjects.length + 1
      if (run?.drone?.lit)
        status(run.drone.progress === 1 ? 'Drone contact' : 'Searchlight', run.drone.progress)
      else status('Watch', logged / total)
      row(0, 'Logged', logged + ' / ' + total)
      row(1, 'Speed', watch.focused ? watch.focused.speed.toFixed(1) + ' m/s' : '—')
      const subject = watch.focused
      const guard = subject && run?.security.observers[subject.index - 1]
      if (subject?.identified && guard && guard.state !== 'relaxed')
        row(2, 'Behaviour', guard.state)
      else if (subject?.identified && subject.speed > 0)
        row(2, 'Forecast', blueHour.forecast_s + ' s')
      else if (subject?.identified && subject !== watch.principal)
        row(2, 'Facing', subject.facingObserver ? 'Your way' : 'Away')
      else if (watch.callLogged) row(2, 'Call', watch.stop === 'call' ? 'Active' : 'Logged')
      else row(2, '', '')
      return
    }

    const roofs = String(run.visited.size)
    if (run.phase !== 'active') {
      if (run.phase === 'failure') {
        status('Failed', 1)
        if (run.wrongSuspect) {
          row(0, 'Cause', 'Wrong suspect')
          row(1, watch.surname, watch.impostor!.alias(watch.principal))
          row(2, 'Penalty', run.penalty ? '−' + run.penalty : 'None')
          return
        }
        const killed = range.health.dead
        row(0, killed ? 'Cause' : watch.surname, killed ? damageLabel(range) : 'Escaped')
        row(
          1,
          killed ? 'Last hit' : 'Cause',
          !killed
            ? run.security.trigger
            : range.health.source === 'rival'
              ? (run.overwatch?.shotCause ?? 'Shot')
              : '−' + range.health.loss + ' HP',
        )
        row(2, killed ? 'Roofs' : 'Exit', killed ? roofs : run.security.door + ' doors')
        return
      }
      const awards = run.awards
      status(
        run.points + ' pts',
        run.points / (awards.target + awards.clean + awards.unseen + awards.bonus),
      )
      row(0, watch.surname, '+' + awards.target)
      row(1, run.compromise || 'Unseen', run.compromise ? '+0' : '+' + awards.unseen)
      row(2, run.clean ? 'Target only' : 'Security hit', run.clean ? '+' + awards.clean : '+0')
      return
    }
    if (range.tracking) {
      status(range.guidance ? 'Thread' : 'Observe', Math.min(1, range.travelled / range.distance))
      row(0, 'To zero', range.remaining > 0 ? Math.round(range.remaining) + ' m' : 'Passed')
      row(1, 'Time scale', (range.scale * 100).toFixed(1) + '%')
      row(2, '', '')
      return
    }
    if (game.riddenCable) {
      const line = game.riddenCable
      const start = line[0],
        end = line[line.length - 1]
      const fraction = game.rideIndex / (line.length - 1)
      profile(Math.asin((end.y - start.y) / start.distanceTo(end)), fraction)
      status('Zipline', fraction)
      row(0, 'Speed', Math.abs(game.rideSpeed).toFixed(1) + ' m/s')
      row(1, 'Altitude', Math.round(game.position.y) + ' m')
      row(2, 'Cables', String(game.cables.length))
      return
    }

    const elevation = game.position.y + game.eyeHeight - run.terrace.y
    const angle = Math.atan2(
      -elevation,
      Math.hypot(run.terrace.x - game.position.x, run.terrace.z - game.position.z),
    )
    profile(angle)
    if (run.drone?.lit)
      status(run.drone.progress === 1 ? 'Drone contact' : 'Searchlight', run.drone.progress)
    else if (range.cycleRemaining > 0)
      status('Cycling', 1 - range.cycleRemaining / blacklist.cycle_s)
    else if (range.overclock) status('Slow ' + Math.round(range.scale * 100) + '%', range.focus)
    else status('Roofs ' + roofs, 1)
    row(0, 'Site angle', ((angle * 180) / Math.PI).toFixed(1) + '°')
    if (range.aiming) {
      row(1, 'Est. flight', Math.round((1000 * range.distance) / blacklist.speed_mps) + ' ms')
      row(2, 'Exposure', run.exposure || 'Clear')
    } else if (run.security.lastChance) {
      row(1, watch.surname, 'On alert')
      row(2, 'Next alarm', 'Escape')
    } else {
      const bonus = watch.contract.bonus
      const lost = bonus === 'unhurt' && range.health.hp < run.initialHP
      const prepared = bonus === 'identify' && watch.confirmed
      row(
        1,
        condition(watch.contract),
        lost ? 'Lost' : (prepared ? '✓ ' : '') + '+' + run.awards.bonus,
      )
      row(
        2,
        watch.contract.escape === 'shadow' ? 'Reach cover' : 'Clear cordon',
        run.escapeRadius + ' m',
      )
    }
  }
}
