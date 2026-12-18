// Seeded lightning strokes for the sky dome, ported from SkyDomeManager. Uses its own random
// stream so storms never disturb seeded generation.

import { core, worldgen } from './config.ts'
import { hash, Rng } from './seed.ts'

const sky = core.sky_effects

/** Hash tag separating the storm stream from other uses of the world seed. */
const STORM_SEED_TAG = 1101

/** Piecewise-linear [progress, brightness] envelopes for the classic and flickering strokes. */
const curves = [
  [
    [0, 0],
    [0.1, 1],
    [0.2, 0.3],
    [0.35, 0.7],
    [1, 0],
  ],
  [
    [0, 0],
    [0.08, 1],
    [0.15, 0.2],
    [0.22, 0.8],
    [0.3, 0.15],
    [0.4, 0.5],
    [1, 0],
  ],
]

/**
 * Brightness of a stroke at `progress` in [0, 1]. Patterns follow SkyDomeManager: 0 classic,
 * 1 sharp, 2 flickering and 3 rolling.
 */
export function flashEnvelope(pattern: number, progress: number) {
  if (progress <= 0 || progress >= 1) return 0
  if (pattern === 1) return progress < 0.05 ? progress / 0.05 : ((1 - progress) / 0.95) ** 2
  if (pattern === 3)
    return progress < 0.25
      ? 3.6 * progress
      : progress < 0.5
        ? 0.8 + 0.15 * Math.sin((progress - 0.25) * 25)
        : 1.7 * (1 - progress)
  const points = curves[pattern === 0 ? 0 : 1]
  for (let i = 1; i < points.length; i++) {
    const [end, endValue] = points[i]
    if (progress <= end) {
      const [start, startValue] = points[i - 1]
      return startValue + ((endValue - startValue) * (progress - start)) / (end - start)
    }
  }
  return 0
}

/**
 * A deterministic storm. Isolate storm randomness from generation. Absolute times avoid
 * frame-rate dependent delays and let the capture tools seek to a particular stroke.
 */
export class Lightning {
  private rng: Rng

  /** Current stroke start and duration in seconds. */
  private start = 0
  private duration = 0

  /** Follow-up strokes left in the current flash. */
  private remaining = 0

  private pattern = 0

  private peak = 0

  /** Flash position on the sky dome, as screen-like fractions in [0, 1]. */
  x = 0.5
  y = 0.6

  private seed: number

  /** Time of the previous sample; seeking backwards restarts the stream. */
  private last = 0

  constructor(seed = hash(worldgen.seed, STORM_SEED_TAG)) {
    this.seed = seed
    this.rng = new Rng(seed)
    this.next()
  }

  /** Schedules the next stroke: a new flash after a pause, or a follow-up in the same flash. */
  private next() {
    const rng = this.rng
    this.start += this.duration
    const followUp = this.remaining > 0
    if (!followUp) {
      this.start += Math.max(
        0.1,
        sky.lightning_frequency *
          Math.max(0.1, 1 + (rng.double() - 0.5) * sky.lightning_interval_variation),
      )
      this.remaining =
        sky.lightning_max_strokes > 1 && rng.double() < sky.lightning_multi_stroke_chance
          ? 1 + rng.int(sky.lightning_max_strokes - 1)
          : 0
      this.x = rng.range(0.2, 0.8)
      this.y = rng.range(0.55, 0.9)
    } else {
      this.remaining--
      this.start += rng.range(sky.lightning_stroke_gap_min, sky.lightning_stroke_gap_max)
    }
    this.duration =
      sky.lightning_duration *
      rng.range(sky.lightning_stroke_duration_min, sky.lightning_stroke_duration_max)
    if (followUp) {
      this.peak = rng.range(
        sky.lightning_follow_up_intensity_min,
        sky.lightning_follow_up_intensity_max,
      )
      const drift = sky.lightning_position_drift
      this.x = Math.max(0.1, Math.min(0.9, this.x + (rng.double() - 0.5) * drift))
      this.y = Math.max(0.5, Math.min(0.95, this.y + (rng.double() - 0.5) * drift * 0.5))
    } else
      this.peak = rng.range(
        sky.lightning_first_stroke_intensity_min,
        sky.lightning_first_stroke_intensity_max,
      )
    this.pattern = rng.int(4)
  }

  /** Flash brightness at absolute `time` in seconds, or 0 when lightning is disabled. */
  sample(time: number) {
    if (!sky.lightning_enabled || sky.lightning_duration <= 0) return 0
    if (time < this.last) {
      this.rng = new Rng(this.seed)
      this.start = this.duration = this.remaining = 0
      this.next()
    }
    this.last = time
    while (time >= this.start + this.duration) this.next()
    return this.peak * flashEnvelope(this.pattern, (time - this.start) / this.duration)
  }
}
