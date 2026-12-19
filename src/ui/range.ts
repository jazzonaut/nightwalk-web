// Range sights and session readout. The optical axis stays at viewport centre.
import { briefing, createDebrief } from './debrief.ts'
import { createAwareness } from './awareness.ts'
import { createHealthDisplay, damageLabel } from './health.ts'
import { createEquipment } from './equipment.ts'
import { toolRegistry } from '../core/tool-registry.ts'
import { blueHour, duel as settings } from '../core/config.ts'
import type { Blacklist } from '../core/blacklist.ts'
import type { Duel } from '../core/duel.ts'
import type { BlueHour } from '../core/blue-hour.ts'
import type { Game } from '../core/game.ts'
import type { Deployment } from '../core/deployment.ts'
import type { Camera } from 'three'
import { drivingHint, expandHint } from './controls.ts'
import { createRecon } from './recon.ts'
import { createBearings } from './bearings.ts'
import { createMissionDisplay } from './mission-display.ts'
import { createRivalIntent } from './rival-intent.ts'

/** Range overlay, hidden during menus and ordinary city play. */
export const rangeHud = document.createElement('div')
rangeHud.id = 'range-hud'
rangeHud.hidden = true
rangeHud.innerHTML = `
<svg class="sight" viewBox="-500 -500 1000 1000" fill="none" stroke="currentColor">
<circle r="491" stroke-width="2"/><circle r="477" stroke-dasharray="1 14"/>
<path d="M-470 0H-12M12 0H470M0 -470V-12M0 12V470"/>
<path stroke-width="5" d="M-470 0H-274M274 0H470M0 274V470"/>
<path stroke-width="2" d="M-150 -10v20m50 -16v12m50 -16v20M150 -10v20m-50 -16v12m-50 -16v20M-10 50h20M-6 100h12M-10 150h20M-6 200h12"/>
</svg>
<header>BLACKLIST <span></span></header>
<aside><b></b><b></b></aside>
<div class="field-notes" hidden><div></div><div></div><div></div><div></div></div>

<div class="turn"><i></i><small></small></div>
<section class="inspector"><div></div><svg viewBox="0 0 220 92" aria-label="Rival sightline and last observation">
<path d="M10 12H210M10 80H210" stroke="#5f8392" />
<path class="cone" fill="#75fff125" />
<line stroke="#ff835e" stroke-dasharray="4 3" y1="12" y2="80"/>
<circle cy="12" r="4" fill="#ffb679"/>
<circle cy="80" r="4" fill="#8affe3"/>
</svg></section>
<div class="vehicle-damage" hidden><span></span><i></i></div>
<output></output><strong></strong><footer></footer>`
document.body.append(rangeHud)
const vehicleDamage = rangeHud.querySelector<HTMLElement>('.vehicle-damage')!
const damageText = vehicleDamage.querySelector('span')!
const damageBar = vehicleDamage.querySelector('i')!

function updateVehicleDamage(range: Blacklist, game: Game) {
  const car = range.aimedVehicle(game)
  vehicleDamage.hidden = !car
  if (!car) return
  const label = (car.burning ? 'On fire' : 'Damage') + ' ' + car.damagePercent + '%'
  if (damageText.textContent === label) return
  damageText.textContent = label
  damageBar.style.transform = 'scaleX(' + car.damagePercent / 100 + ')'
  vehicleDamage.classList.toggle('critical', car.burning)
}

const updateEquipment = createEquipment(rangeHud)
const updateDebrief = createDebrief(rangeHud)
const updateAwareness = createAwareness(rangeHud)
const updateHealth = createHealthDisplay(rangeHud)
const modeLabel = rangeHud.querySelector('header')!.firstChild!
const roof = rangeHud.querySelector('span')!
const readout = rangeHud.querySelector('output')!
const result = rangeHud.querySelector('strong')!
const help = rangeHud.querySelector('footer')!

const focus = rangeHud.querySelector('b')!
const thread = rangeHud.querySelector('b:last-of-type')!
const meter = rangeHud.querySelector('i')!
const capacity = rangeHud.querySelector('small')!

const inspector = rangeHud.querySelector('section')!

const report = inspector.querySelector('div')!
const beam = inspector.querySelector('line')!
const cone = inspector.querySelector('.cone')!
const [observer, memory] = inspector.querySelectorAll('circle')
const updateRecon = createRecon(rangeHud)
const updateMission = createMissionDisplay(rangeHud)
const updateIntent = createRivalIntent(rangeHud)
const notes = rangeHud.querySelector<HTMLElement>('.field-notes')!

const updateBearings = createBearings(rangeHud)

function distractionHint(game: Game, run: Deployment) {
  if (run.thrown) return 'IN FLIGHT'
  if (run.watch.contract.guards === 1) return 'NO PATROL'
  if (!run.watch.patrol.present) return 'PATROL DOWN'
  if (run.security.patrol.lead?.cause === 'decoy' && run.decoys.length)
    return 'PATROL INVESTIGATING'
  if (!run.arc.trace(game).last) return 'AIM LOWER'
  return run.audible ? 'PATROL IN EARSHOT' : 'OUT OF EARSHOT'
}

function deploymentHud(game: Game, range: Blacklist, run: Deployment) {
  roof.textContent =
    ' / ' +
    game.contract +
    '  ·  ' +
    (run.escaping
      ? 'ESCAPE'
      : game.assignment.site.name.toUpperCase() + ' · ' + run.watch.surname.toUpperCase()) +
    (game.contract > 1 ? '  ·  ' + game.contractLevel.name.toUpperCase() : '')
  readout.textContent =
    (range.aiming ? range.zoom.toFixed(1) + '×   ·   ZERO ' : 'SITE   ') +
    Math.round(range.distance) +
    ' m'
  const person = run.watch.focused
  if (run.phase !== 'active') {
    roof.textContent = ' / ' + game.contract + '  ·  ' + (range.replay ? 'SHOT REPLAY' : 'DEBRIEF')
    result.textContent =
      (range.health.dead
        ? fatalHit(range)
        : run.phase === 'success'
          ? 'CONTRACT COMPLETE'
          : (run.wrongSuspect ? 'WRONG SUSPECT' : run.watch.surname.toUpperCase() + ' ESCAPED') +
            (run.penalty ? '  −' + run.penalty + ' PTS' : '')) +
      '  /  ' +
      run.shots +
      (run.shots === 1 ? ' SHOT' : ' SHOTS')
    readout.textContent = 'RUN  ' + game.score + ' PTS'
    help.textContent = expandHint(
      run.next && !range.health.dead
        ? 'Wheel Choose  ·  {interact} Accept  ·  Job ' + (game.contract + 1)
        : '{restart} New run  ·  Middle click Actions',
    )
    return
  }
  if (run.watch.impostor && !run.escaping && !range.aiming)
    roof.textContent += '  /  THE IMPOSTOR · Talks + calls'
  if (run.escaping && range.aiming && game.tool === 'Binoculars') {
    readout.textContent = range.zoom.toFixed(1) + '×'
    result.textContent = ''
    help.textContent = 'Wheel Zoom  ·  Right click Lower binoculars  ·  Middle click Actions'
    return
  }
  if (run.escaping && !range.aiming) readout.textContent = 'RUN  ' + game.score + ' PTS'
  if (toolRegistry[game.tool].wheel === 'cycle') {
    result.textContent =
      game.messageUntil > game.time
        ? game.message
        : game.tool === 'Decoy'
          ? distractionHint(game, run)
          : ''
    return
  }
  result.textContent =
    range.state === 'flight'
      ? 'IN FLIGHT'
      : range.state === 'complete' && range.impactTime > 0 && !range.streetHit
        ? range.hit
          ? run.victim === 'rival' || run.victim === 'second'
            ? 'OVERWATCH DOWN'
            : 'GUARD DOWN'
          : 'MISS'
        : range.aiming && person?.identified
          ? run.watch.label(person).toUpperCase() + '  /  ' + actions[person.gesture]
          : ''
}

const actions = {
  brace: 'Taking cover',
  shield: 'Shielding target',
  search: 'Searching',
  speak: 'Speaking',
  listen: 'Listening',
  walk: 'Moving',
  radio: 'On comms',
  phone: 'On a call',
  check: 'Checking phone',
  scan: 'Scanning',
  view: 'Watching the city',
}

function surveillance(range: Blacklist, watch: BlueHour) {
  roof.textContent = ' / ' + watch.contract.site.name.toUpperCase()
  const puzzle = watch.impostor
  const subjects = puzzle?.suspects ?? watch.subjects
  while (notes.children.length > subjects.length + 1) notes.firstElementChild!.remove()
  while (notes.children.length < subjects.length + 1) notes.prepend(document.createElement('div'))
  readout.textContent =
    (range.aiming ? 'NV  /  ' : '') +
    range.zoom.toFixed(1) +
    '×  ·  ' +
    Math.round(range.distance) +
    ' m'
  for (let i = 0; i < subjects.length; i++) {
    const person = subjects[i]
    const line = notes.children[i]
    line.classList.toggle('logged', person.identified)
    const label = puzzle ? puzzle.notes(person) : (person.identified ? '✓ ' : '○ ') + person.name
    if (line.textContent !== label) line.textContent = label
  }
  const call = notes.lastElementChild!
  call.classList.toggle('logged', puzzle ? watch.confirmed : watch.callLogged)
  const status = puzzle
    ? watch.confirmed
      ? puzzle.alias(watch.principal) + ' = ' + watch.surname
      : 'Log talk + call on one suspect'
    : watch.complete
      ? 'WATCH COMPLETE'
      : watch.callLogged
        ? '✓ Call logged'
        : '○ Witness a call'
  if (call.textContent !== status) call.textContent = status
  const person = watch.focused
  result.textContent = person
    ? watch.label(person).toUpperCase() + '  /  ' + actions[person.gesture]
    : ''
  help.textContent =
    'Click Log sighting  ·  Wheel Zoom  ·  Right click ' +
    (range.scoped ? (range.deployment ? 'Lower binoculars' : 'Wide view') : 'Raise optics') +
    '  ·  Middle click Actions'
}

function inspect(duel: Duel) {
  const mind = duel.mind
  const offset = (x?: number) => (x === undefined ? '—' : x.toFixed(1) + ' m')
  const age = mind.lastSeen === undefined ? '' : '  /  ' + mind.age.toFixed(1) + ' s ago'
  // Only plot the rival's remembered player position, even when the player moves.
  const project = (x: number) => 110 + (x * 96) / settings.lane_m
  const from = project(mind.x)
  const watch = mind.action === 'committed' ? mind.aim : mind.watch
  observer.setAttribute('cx', String(from))
  beam.setAttribute('x1', String(from))
  beam.setAttribute('x2', String(project(watch)))
  beam.style.opacity = mind.stance === 1 ? '1' : '0'
  cone.setAttribute(
    'd',
    mind.stance === 1
      ? 'M' +
          from +
          ' 12 L' +
          Math.max(10, project(watch - settings.peripheral_m)) +
          ' 80 H' +
          Math.min(210, project(watch + settings.peripheral_m)) +
          ' Z'
      : '',
  )
  memory.style.opacity = mind.lastSeen === undefined ? '0' : '1'
  memory.setAttribute('cx', String(project(mind.lastSeen ?? 0)))
  report.textContent = [
    'RIVAL  ·  ' + mind.action.toUpperCase(),
    mind.reason,
    '',
    'Contact    ' + (duel.visible ? 'visible' : 'lost'),
    'Evidence   ' + mind.evidence,
    'Last seen  ' + offset(mind.lastSeen) + age,
    'Last heard ' + offset(mind.lastHeard),
    'Watching   ' + offset(watch),
    'Forecast   ' + offset(mind.lastSeen === undefined ? undefined : mind.estimate),
    'Repeats    ' + mind.repeats + '    Shots  ' + mind.shots,
  ].join('\n')
}

const escapeHints = {
  seen: 'BREAK SIGHT  /  GET BEHIND COVER',
  beam: 'LEAVE THE BEAM TO RESUME ESCAPE',
  move: 'MOVE AWAY FROM YOUR LAST SHOT',
  cover: 'BLOCK THE VIEW FROM THE TARGET SITE',
  vehicle: 'EXIT VEHICLE TO DISAPPEAR',
  cable: 'DETACH AND LAND TO LOSE THE SEARCH',
  air: 'LAND TO LOSE THE SEARCH',
  shot: 'SHOT IN FLIGHT',
  clear: 'STAY OUT OF SIGHT',
}

function escapeMessage(run: Deployment) {
  if (run.watch.principal.fallTime(run.watch.elapsed) < blueHour.reply_delay_s)
    return (
      run.watch.surname.toUpperCase() +
      ' DOWN  /  MOVE ' +
      run.escapeRadius +
      ' M' +
      (run.watch.contract.escape === 'shadow' ? ' AND FIND COVER' : '')
    )
  const step = run.escapeStep
  if (
    step === 'beam' ||
    step === 'clear' ||
    step === 'cover' ||
    step === 'vehicle' ||
    step === 'cable'
  )
    return escapeHints[step]
  return run.police.radio || run.security.radio || escapeHints[step]
}

function fatalHit(range: Blacklist) {
  if (range.health.source === 'fall') return 'FATAL FALL'
  if (range.health.source === 'explosion') return 'VEHICLE EXPLOSION'
  return damageLabel(range).toUpperCase() + ' HIT YOU'
}

/** Display current magnification and surveyed distance to the centre of the patrol. */
export function updateRange(range: Blacklist, game: Game, camera: Camera) {
  const item = game.tool
  updateVehicleDamage(range, game)
  updateEquipment(game)
  const mode = game.session === 'city' ? 'SILENCE ' : 'BLACKLIST '
  if (modeLabel.textContent !== mode) modeLabel.textContent = mode
  rangeHud.classList.toggle('city', game.session === 'city')
  rangeHud.classList.toggle('aboard', !!game.street.aboard)
  help.hidden = game.fieldPlay && !range.tracking && !range.resolved && !range.health.dead

  updateRecon(range, camera, item === 'Binoculars')
  rangeHud.classList.toggle('utility', item !== 'Rifle' || range.health.dead)
  updateMission(range, game)
  updateBearings(range, camera)
  updateAwareness(range, game)
  updateDebrief(game)
  rangeHud.classList.toggle('scoped', range.aiming)
  rangeHud.classList.toggle('tracking', range.tracking)
  const duel = range.duel

  updateIntent(
    duel && !duel.defeated && (!range.hit || duel.incomingThreat) ? duel : undefined,
    range.deployment?.phase === 'active' ? range.deployment : undefined,
  )
  updateHealth(range, game.time, game.energy)
  inspector.hidden = !duel?.inspecting
  const observing = item === 'Binoculars'
  const notesOpen =
    !range.roaming &&
    !range.deployment?.escaping &&
    observing &&
    !range.resolved &&
    (range.aiming || !!range.surveillance)
  notes.hidden = !notesOpen
  rangeHud.classList.toggle('observing', observing)
  focus.textContent =
    drivingHint('range_focus') + (duel ? '  ' + Math.ceil(duel.charge * 100) + '%' : '')
  thread.textContent = drivingHint('range_thread') + (range.guidance ? '' : ' / PASSIVE')
  focus.classList.toggle('active', range.overclock)
  thread.classList.toggle('active', range.armed)
  if (range.roaming && !range.tracking) {
    if (game.session === 'city') {
      roof.textContent = ''
      readout.textContent = range.aiming ? range.zoom.toFixed(1) + '×' : ''
      result.textContent = range.health.dead ? fatalHit(range) : ''
      help.textContent = range.health.dead ? expandHint('{restart} Respawn') : ''
      return
    }
    const job = range.inbox[0]
    const [x, y, z] = job.site.deck_m
    const distance = Math.round(
      Math.hypot(x - game.position.x, y - game.position.y, z - game.position.z),
    )

    roof.textContent = range.health.dead
      ? ' / RUN ENDED'
      : ' / OFFER  ·  ' + job.site.name.toUpperCase() + '  ·  ' + distance + ' m'
    readout.textContent = 'RUN  ' + game.score + ' PTS'
    result.textContent = range.health.dead
      ? fatalHit(range) + '  /  ' + game.cleared + ' CLEARED'
      : briefing(job)
    help.textContent = range.health.dead ? expandHint('{restart} New run') : ''
    if (!range.health.dead && (range.scoped || game.street.aboard || game.tool === 'Zipline'))
      result.textContent = ''
    if (range.aiming) readout.textContent = range.zoom.toFixed(1) + '×'
    return
  }
  if (notesOpen && range.watch) {
    surveillance(range, range.watch)
    if (range.deployment?.security.radio) result.textContent = range.deployment.security.radio
    return
  }
  if (duel?.inspecting) inspect(duel)
  if (range.tracking) {
    roof.textContent = range.guidance ? ' / THREAD' : ' / OBSERVE'
    readout.textContent =
      Math.round(range.flight * 1000) + ' ms   ·   ' + Math.round(range.travelled) + ' m'
    meter.style.transform = 'scaleX(' + range.deflection + ')'
    capacity.textContent = range.guidance
      ? Math.round(100 * range.deflection) === 100
        ? 'LIMIT · STEER BACK'
        : 'BEND   ' + Math.round(100 * range.deflection) + '%'
      : 'PASSIVE'
    result.textContent = ''
    help.textContent = drivingHint(range.guidance ? 'range_ride' : 'range_passive')
    return
  }
  if (range.deployment) {
    deploymentHud(game, range, range.deployment)
    const run = range.deployment
    if (
      run.phase === 'active' &&
      range.hit &&
      run.victim === 'drone' &&
      run.drone &&
      run.drone.fallSeconds < blueHour.check_s &&
      game.tool === 'Rifle'
    ) {
      result.textContent = 'DRONE DOWN  /  SEARCHLIGHT OFFLINE'
      return
    }
    if (run.escaping) {
      if (game.tool === 'Rifle' || !result.textContent) result.textContent = escapeMessage(run)
      return
    }
    if (run.phase === 'active' && game.tool !== 'Decoy' && game.tool !== 'Zipline') {
      const mind = run.overwatch?.mind
      if (run.security.radio) result.textContent = run.security.radio
      else if (!mind || run.rivalHit) return
      else if (mind.action === 'holding')
        result.textContent = mind.timingPeek
          ? 'OVERWATCH / Timing your return'
          : 'OVERWATCH / Holding your last angle'
      else if (mind.action === 'scanning' && mind.evidence === 'report')
        result.textContent = 'OVERWATCH / ' + run.overwatch.reason
    }
    return
  }
  roof.textContent = ' /  ROOF 0' + (range.station + 1)
  const distance =
    range.reading === undefined
      ? 'ROOF ' + Math.round(range.distance) + ' m'
      : Number.isFinite(range.reading)
        ? 'LASER ' + Math.round(range.reading) + ' m'
        : 'NO RETURN'
  const zero = !range.aiming
    ? ''
    : range.reading === undefined
      ? '   ·   ZEROED'
      : '   ·   ZERO ' + Math.round(range.distance) + ' m'
  readout.textContent = range.zoom.toFixed(1) + '×   ·   ' + distance + zero
  result.textContent =
    range.state === 'ready'
      ? ''
      : range.state === 'flight'
        ? 'IN FLIGHT'
        : (range.hit ? 'HIT' : 'MISS') + '  /  ' + Math.round(range.flight * 1000) + ' ms'
  if (duel) {
    roof.textContent = ' / DUEL 0' + (range.station + 1)
    if (duel.defeated) result.textContent = range.hit ? 'TRADE  /  BOTH DOWN' : 'YOU WERE HIT'
    else if (range.hit) result.textContent = duel.shotTime > 0 ? 'RETURN FIRE' : 'DUEL WON'
    else if (duel.drop > 0) result.textContent = 'DUCKING'
  }
  help.textContent = drivingHint(range.resolved ? 'range_end' : duel ? 'duel' : 'range')
}
