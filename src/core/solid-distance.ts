// Shared hard surfaces for sight and projectile queries.
import { Vector3 } from 'three'
import type { Game } from './game.ts'

/** Nearest solid along a unit direction, capped at reach in metres. */
export function solidDistance(game: Game, origin: Vector3, unit: Vector3, reach: number) {
  return game.world.hit(origin, unit, reach, undefined, game.room).distanceTo(origin)
}
