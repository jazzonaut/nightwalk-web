import { scenery } from '../core/config.ts'

// Split a stable sample into phone users and jacket wearers. The latter
// keep their build, cap and coat when they put their umbrella away.
export function walkingModel(variant: number, rain: number) {
  const { phone_fraction, umbrella_fraction } = scenery.street
  const choice = (variant * 31) % 1
  if (choice < phone_fraction) return 'commuter'
  return choice - phone_fraction < umbrella_fraction * Math.min(1, rain) ? 'walker' : 'stroller'
}

export const regulars = ['busker', 'photographer', 'backpacker', 'headphones'] as const
export type Regular = (typeof regulars)[number]
// Draw from the always uncovered walkers, so gear never appears or
// disappears with the weather. Reserve headphones for phone users.
export function regular(variant: number): Regular | undefined {
  const { phone_fraction, umbrella_fraction, regular_fraction } = scenery.street
  const choice = (variant * 31) % 1
  if (choice < phone_fraction)
    return (variant * 71) % 1 < regular_fraction ? 'headphones' : undefined
  const dry = 1 - phone_fraction - umbrella_fraction
  const share = Math.min(dry, (1 - phone_fraction) * regular_fraction)
  if (choice >= 1 - share && share > 0) return regulars[Math.floor(((variant * 43) % 1) * 3)]
}
