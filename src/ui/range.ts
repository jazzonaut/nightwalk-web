// Range sights and session readout. The optical axis stays at viewport centre.
import { createHealthDisplay, damageLabel } from './health.ts'
import { createEquipment } from './equipment.ts'
import type { CityRifle } from '../core/city-rifle.ts'
import type { Game } from '../core/game.ts'
import { drivingHint, expandHint } from './controls.ts'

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
<header>RIFLE <span></span></header>
<aside><b></b><b></b></aside>

<div class="turn"><i></i><small></small></div>
<div class="vehicle-damage" hidden><span></span><i></i></div>
<output></output><strong></strong><footer></footer>`
document.body.append(rangeHud)
const vehicleDamage = rangeHud.querySelector<HTMLElement>('.vehicle-damage')!
const damageText = vehicleDamage.querySelector('span')!
const damageBar = vehicleDamage.querySelector('i')!

function updateVehicleDamage(range: CityRifle, game: Game) {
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
const updateHealth = createHealthDisplay(rangeHud)
const roof = rangeHud.querySelector('span')!
const readout = rangeHud.querySelector('output')!
const result = rangeHud.querySelector('strong')!
const help = rangeHud.querySelector('footer')!

const focus = rangeHud.querySelector('b')!
const thread = rangeHud.querySelector('b:last-of-type')!
const meter = rangeHud.querySelector('i')!
const capacity = rangeHud.querySelector('small')!

/** Update the rifle overlay. */
export function updateRange(range: CityRifle, game: Game) {
  const item = game.tool
  updateVehicleDamage(range, game)
  updateEquipment(game)
  rangeHud.classList.add('city')
  rangeHud.classList.toggle('aboard', !!game.street.aboard)
  help.hidden = !range.tracking && !range.health.dead
  rangeHud.classList.toggle('utility', item !== 'Rifle' || range.health.dead)
  rangeHud.classList.toggle('scoped', range.aiming)
  rangeHud.classList.toggle('tracking', range.tracking)
  updateHealth(range, game.time, game.energy)
  focus.textContent = drivingHint('range_focus')
  thread.textContent = drivingHint('range_thread') + (range.guidance ? '' : ' / PASSIVE')
  focus.classList.toggle('active', range.overclock)
  thread.classList.toggle('active', range.armed)
  if (!range.tracking) {
    roof.textContent = ''
    readout.textContent = range.aiming ? range.zoom.toFixed(1) + '×' : ''
    result.textContent = range.health.dead ? damageLabel(range).toUpperCase() : ''
    help.textContent = range.health.dead ? expandHint('{restart} Respawn') : ''
    return
  }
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
}
