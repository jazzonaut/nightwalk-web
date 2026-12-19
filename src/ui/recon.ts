// Optical tracks for observed subjects. No markers survive loss of line of sight.
import { Vector3, type Camera } from 'three'
import type { Blacklist } from '../core/blacklist.ts'

const projected = new Vector3()

/** Reuse one overlay per subject. Only logged identities carry into the rifle. */
export function createRecon(hud: HTMLElement) {
  const layer = document.createElement('div')
  layer.className = 'recon'
  layer.innerHTML = '<div class="finder"></div>'
  hud.prepend(layer)
  function createTrack() {
    const node = document.createElement('div')
    node.className = 'track'
    node.innerHTML = '<div></div><i></i>'
    layer.append(node)
    return { node, label: node.querySelector('div')!, trail: node.querySelector('i')! }
  }
  const tracks: ReturnType<typeof createTrack>[] = []

  return (range: Blacklist, camera: Camera, scanning: boolean) => {
    const watch = range.watch
    layer.hidden = !watch || !range.aiming || range.resolved
    if (!watch || layer.hidden) return
    const width = window.innerWidth,
      height = window.innerHeight
    while (tracks.length < watch.subjects.length) tracks.push(createTrack())
    for (const track of tracks) track.node.hidden = true
    for (const person of watch.subjects) {
      const { node, label, trail } = tracks[person.index]
      node.hidden = true
      if (!person.visible || !person.identified) continue
      const p = projected.copy(person.position)
      p.y += person.height
      p.project(camera)
      if (p.z < -1 || p.z > 1 || Math.abs(p.x) > 1 || Math.abs(p.y) > 1) continue
      const x = (p.x * width) / 2,
        y = (-p.y * height) / 2
      if (!scanning && Math.hypot(x, y) > Math.min(width, height) * 0.42) continue
      node.hidden = false
      node.style.transform = 'translate(' + x + 'px,' + y + 'px)'
      node.classList.toggle('risk', scanning ? person.facingObserver : person.seesGlint)
      const role = !watch.isGuard(person)
        ? (person === watch.principal && watch.confirmed
            ? watch.surname
            : watch.label(person)
          ).toUpperCase()
        : person === watch.escort
          ? 'ESCORT'
          : person === watch.patrol
            ? 'PATROL'
            : 'SENTRY'
      const security = range.deployment?.security
      const retreat =
        person === watch.principal && watch.confirmed && security?.alarm ? security : undefined
      node.classList.toggle('escape', !!retreat?.lastChance)
      const text = retreat
        ? retreat.lastChance
          ? role + ' / ESCAPING'
          : role + ' / COVER'
        : role + (scanning && person.facingObserver ? ' · FACING YOU' : '')
      if (label.textContent !== text) label.textContent = text

      trail.hidden = !retreat && (!scanning || !person.speed)
      if (trail.hidden) continue
      p.copy(retreat?.doorway ?? person.forecast)
      p.y += person.height
      p.project(camera)
      const dx = (p.x * width) / 2 - x,
        dy = (-p.y * height) / 2 - y
      trail.style.width = Math.hypot(dx, dy) + 'px'
      trail.style.transform = 'rotate(' + Math.atan2(dy, dx) + 'rad)'
    }
  }
}
