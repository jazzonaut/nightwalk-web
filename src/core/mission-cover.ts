// Shared hard surfaces for sight, laser and projectile queries.
import { Box3, Ray, Vector3 } from 'three'
import { blueHour } from './config.ts'
import type { Game } from './game.ts'

/** Club boxes in local metres. Centre XYZ followed by width, height and depth. */
export const clubStructure = {
  deck: [0, -0.31, 0, 15, 0.59, 8.6],
  rail: [0, 0.99, 4.18, 14.7, 0.045, 0.058],
  base: [0, 0.11, 4.18, 14.7, 0.08, 0.058],
  doors: [0, 1.9, -4.9, 14.8, 3.8, 3],
  canopy: [0, 3.86, -4.4, 15, 0.24, 4],
} as const

/** Solid terrace surfaces in city metres. */
export function venueCover(deck: readonly number[], island = false) {
  const boxes = Object.values(clubStructure).map(([x, y, z, w, h, d]) =>
    new Box3().setFromCenterAndSize(
      new Vector3(x, y, z).add(new Vector3().fromArray(deck)),
      new Vector3(w, h, d),
    ),
  )
  if (island) {
    const pier = boxes[0].clone()
    pier.max.y = pier.min.y
    pier.min.y = 0
    boxes.push(pier)
  }
  return boxes
}

/** Fixed observation post uses the opening venue. */
export const clubCover = venueCover(blueHour.terrace_m)

/** Shared sight and shot geometry. Training has only the club architecture. */
export function terraceCover(game: Game) {
  return game.range?.deployment?.solids ?? clubCover
}

const ray = new Ray()
const point = new Vector3()

/** Nearest solid along a unit direction, capped at reach in metres. */
export function solidDistance(
  game: Game,
  origin: Vector3,
  unit: Vector3,
  reach: number,
  cover?: readonly Box3[],
) {
  let distance = game.world.hit(origin, unit, reach).distanceTo(origin)
  if (!cover) return distance
  ray.set(origin, unit)
  for (const box of cover) {
    if (box.containsPoint(origin)) return 0
    if (ray.intersectBox(box, point)) distance = Math.min(distance, point.distanceTo(origin))
  }
  return distance
}
