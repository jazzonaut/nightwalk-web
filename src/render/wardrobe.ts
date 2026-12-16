import { scenery } from '../core/config.ts'

// Split a stable sample into phone users and jacket wearers. The latter
// keep their build, cap and coat when they put their umbrella away.
export function walkingModel(variant: number, rain: number) {
  const { phone_fraction, umbrella_fraction } = scenery.street
  const choice = (variant * 31) % 1
  if (choice < phone_fraction) return 'commuter'
  return choice - phone_fraction < umbrella_fraction * Math.min(1, rain) ? 'walker' : 'stroller'
}
