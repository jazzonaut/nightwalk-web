// Shared schedule for apartment lights, curtains and sounds.
import { MathUtils } from 'three'

/** Sound and animation rows in the portrait atlas, in key order. */
export const routines = ['practice', 'waltz', 'supper', 'television'] as const

/** A facade opening in world metres with the stable visitWindows key. */
export type Home = { x: number; y: number; z: number; key: number }

/** Fractions of the local night. Curtains move before the lamp goes out. */
export const bedtime = [0.68, 0.7, 0.72, 0.94, 0.96, 0.98] as const

/** One quarter of resident slots host a foreground scene. Matches the wall shader. */
export const homeSlots = 64

/** Audible fraction at a given city time in seconds. Same phase as the window light. */
export function homeGain(key: number, seconds: number, cycleSeconds: number) {
  const phase = (seconds / cycleSeconds + (key >>> 16) / 65536) % 1
  return (
    1 -
    MathUtils.smoothstep(phase, bedtime[0], bedtime[2]) +
    MathUtils.smoothstep(phase, bedtime[3], bedtime[5])
  )
}
