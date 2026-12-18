// Stable pedestrian outfit choices derived from each walker's seeded variant, so clothing and
// gear never flicker as weather changes.

import type { Vector3 } from 'three'
import { scenery } from './config.ts'

/** Fractional part of `variant * multiplier`, a cheap decorrelated draw per attribute. */
const draw = (variant: number, multiplier: number) => (variant * multiplier) % 1

/** Body scale for both street collisions and painted meshes. Variant is in [0,1). */
export function pedestrianSize(variant: number, out: Vector3) {
  const height = 1 + scenery.street.height_variation * (2 * draw(variant, 41) - 1)
  const width = 1 + scenery.street.build_variation * (2 * draw(variant, 19) - 1)
  return out.set(width, height, width).multiplyScalar(scenery.street.pedestrian_scale)
}

/**
 * The pedestrian model for a walker `variant` in [0, 1) at `rain` intensity. Splits a stable
 * sample into phone users and jacket wearers; the latter keep their build, cap and coat when
 * they put their umbrella away.
 */
export function walkingModel(variant: number, rain: number) {
  const { phone_fraction, umbrella_fraction } = scenery.street
  const choice = draw(variant, 31)
  if (choice < phone_fraction) return 'commuter'
  return choice - phone_fraction < umbrella_fraction * Math.min(1, rain) ? 'walker' : 'stroller'
}

/** Recognisable regular characters with their own props. */
export const regulars = ['busker', 'photographer', 'backpacker', 'headphones'] as const

export type Regular = (typeof regulars)[number]

/**
 * The regular a walker plays, if any. Draws from the always uncovered walkers, so gear never
 * appears or disappears with the weather. Headphones are reserved for phone users.
 */
export function regular(variant: number): Regular | undefined {
  const { phone_fraction, umbrella_fraction, regular_fraction } = scenery.street
  const choice = draw(variant, 31)
  if (choice < phone_fraction)
    return draw(variant, 71) < regular_fraction ? 'headphones' : undefined
  const dry = 1 - phone_fraction - umbrella_fraction
  const share = Math.min(dry, (1 - phone_fraction) * regular_fraction)
  // The first three regulars; headphones are handled above.
  if (choice >= 1 - share && share > 0) return regulars[Math.floor(draw(variant, 43) * 3)]
}
