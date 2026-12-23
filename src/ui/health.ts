// Player health meter and recent blast damage.
import { cityCombat, gameplay } from '../core/config.ts'
import type { CityRifle } from '../core/city-rifle.ts'
import type { DamageSource } from '../core/health.ts'

const labels: Record<DamageSource, string> = {
  explosion: 'Vehicle explosion',
}

/** Label the most recent damage source. */
export function damageLabel(range: CityRifle) {
  return range.health.source ? labels[range.health.source] : ''
}

/** Keep the HP display visible during guided flight, when the player is still vulnerable. */
export function createHealthDisplay(root: HTMLElement) {
  const panel = document.createElement('div')
  panel.className = 'vitals'
  panel.innerHTML = '<b></b><span></span><i></i><div></div>'
  panel.hidden = true
  root.append(panel)
  const hp = panel.querySelector('b')!
  const fuel = panel.querySelector('span')!
  const bar = panel.querySelector('i')!
  const notice = panel.querySelector('div')!

  return (range: CityRifle | undefined, time: number, energy?: number) => {
    if (!range) {
      if (panel.hidden) return
      panel.hidden = true
      root.classList.remove('wounded', 'down')
      return
    }
    const health = range.health
    const recent = time < health.noticeUntil
    root.classList.toggle('wounded', recent)
    root.classList.toggle('down', health.dead)
    panel.hidden = false
    if (panel.hidden) return
    const value = health.hp + ' HP'
    if (hp.textContent !== value) {
      hp.textContent = value
      bar.style.transform = 'scaleX(' + health.hp / cityCombat.max_hp + ')'
    }
    const power =
      energy !== undefined && energy < gameplay.energy.max_energy
        ? '  Fuel ' + Math.floor((100 * energy) / gameplay.energy.max_energy) + '%'
        : ''
    if (fuel.textContent !== power) fuel.textContent = power
    const label = recent ? damageLabel(range) + '  −' + health.loss : ''
    if (notice.textContent !== label) notice.textContent = label
  }
}
