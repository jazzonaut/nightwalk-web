// Blue Hour landmarks.
import { Vector2, Vector3, type Camera } from 'three'
import type { Blacklist } from '../core/blacklist.ts'
import { blueHour } from '../core/config.ts'
import { clubStructure } from '../core/mission-cover.ts'

const local = new Vector3()
const terrace = new Vector3().fromArray(blueHour.terrace_m)
// Keep the scope rim quiet while any part of the club could still be in view.
const clubRadius = Math.hypot(
  clubStructure.deck[3] / 2,
  clubStructure.deck[5] / 2,
  clubStructure.doors[4],
)

function marker(hud: HTMLElement, name: string, icon: string) {
  const node = document.createElement('div')
  node.className = 'bearing ' + name
  node.hidden = true
  node.setAttribute('aria-hidden', 'true')
  node.innerHTML = `<svg viewBox="-20 -20 40 40" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round">
    <g class="pointer"><path d="M-6 11L0 15L6 11"/><path d="M-11 15Q0 22 11 15" opacity=".45" stroke-width="1"/></g>
    <g class="symbol">${icon}</g></svg>`
  hud.append(node)
  return { node, location: new Vector2() }
}

// Pixel offsets from screen centre. Use the camera's actual zoom and interpolated eye.
// Behind the eye, indicate the shorter horizontal turn instead of mirroring the projection.
function place(
  { node, location }: ReturnType<typeof marker>,
  point: Vector3,
  camera: Camera,
  scope: boolean,
) {
  const w = window.innerWidth / 2,
    h = window.innerHeight / 2
  const unit = Math.min(w, h)
  local.copy(point).applyMatrix4(camera.matrixWorldInverse)
  const focal = h * camera.projectionMatrix.elements[5]
  const depth = -local.z
  const behind = depth <= 0
  const dx = behind ? (local.x < 0 ? -w : w) : (local.x * focal) / depth
  const dy = behind ? 0 : (-local.y * focal) / depth
  const distance = Math.hypot(dx, dy)
  // The circular sight is 93vmin across. Leave its outer tick marks clear.
  const rim = unit * 0.93
  if (scope && !behind && distance <= rim + (clubRadius * focal) / depth) return false

  const inset = Math.max(20, unit * 0.066)
  // Reserve the footer for controls. Lift visible symbols above their landmarks.
  const vertical = h - (dy > 0 ? Math.max(52, unit * 0.14) : inset)
  const edge = scope || behind || Math.abs(dx) > w - inset || Math.abs(dy) > vertical
  const scale = scope
    ? (rim - inset) / distance
    : Math.min(1, (w - inset) / Math.abs(dx), vertical / Math.abs(dy))
  const x = dx * scale,
    y = Math.max(inset - h, dy * scale - (edge ? 0 : unit * 0.12))
  location.set(x, y)
  node.classList.toggle('edge', edge)
  node.style.transform = 'translate(' + x + 'px,' + y + 'px)'
  node.style.setProperty('--bearing', (edge ? Math.atan2(dy, dx) - Math.PI / 2 : 0) + 'rad')
  return true
}

/** Reuse the objective marker across frames. */
export function createBearings(hud: HTMLElement) {
  const club = marker(hud, 'club-pin', '<path d="M-7 1a7 7 0 0 1 14 0M-9 1H9M-5 5H5"/>')
  return (range: Blacklist, camera: Camera) => {
    const run = range.deployment
    const active = !!(run || range.surveillance) && !range.tracking && !range.resolved
    club.node.hidden =
      !active || !!run?.escaping || !place(club, run?.terrace ?? terrace, camera, range.aiming)
    if (range.surveillance && !range.aiming && !club.node.classList.contains('edge'))
      club.node.hidden = true
  }
}
