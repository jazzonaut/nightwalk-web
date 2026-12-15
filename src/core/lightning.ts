import { core, worldgen } from './config.ts'
import { hash, Rng } from './seed.ts'

const c = core.sky_effects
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
/** SkyDomeManager's classic, sharp, flickering and rolling strokes. */
export function flashEnvelope(pattern: number, p: number) {
  if (p <= 0 || p >= 1) return 0
  if (pattern === 1) return p < 0.05 ? p / 0.05 : ((1 - p) / 0.95) ** 2
  if (pattern === 3)
    return p < 0.25 ? 3.6 * p : p < 0.5 ? 0.8 + 0.15 * Math.sin((p - 0.25) * 25) : 1.7 * (1 - p)
  const points = curves[pattern === 0 ? 0 : 1]
  for (let i = 1; i < points.length; i++) {
    const [end, b] = points[i]
    if (p <= end) {
      const [start, a] = points[i - 1]
      return a + ((b - a) * (p - start)) / (end - start)
    }
  }
  return 0
}

/** Isolate storm randomness from generation. Absolute times avoid frame-rate
 * dependent delays and let the capture tools seek to a particular stroke. */
export class Lightning {
  private rng: Rng
  private start = 0
  private duration = 0
  private remaining = 0
  private pattern = 0
  private peak = 0
  x = 0.5
  y = 0.6
  private seed: number
  constructor(seed = hash(worldgen.seed, 1101)) {
    this.seed = seed
    this.rng = new Rng(seed)
    this.next()
  }
  private next() {
    const r = this.rng
    this.start += this.duration
    const followUp = this.remaining > 0
    if (!followUp) {
      this.start += Math.max(
        0.1,
        c.lightning_frequency *
          Math.max(0.1, 1 + (r.double() - 0.5) * c.lightning_interval_variation),
      )
      this.remaining =
        c.lightning_max_strokes > 1 && r.double() < c.lightning_multi_stroke_chance
          ? 1 + r.int(c.lightning_max_strokes - 1)
          : 0
      this.x = r.range(0.2, 0.8)
      this.y = r.range(0.55, 0.9)
    } else {
      this.remaining--
      this.start += r.range(c.lightning_stroke_gap_min, c.lightning_stroke_gap_max)
    }
    this.duration =
      c.lightning_duration *
      r.range(c.lightning_stroke_duration_min, c.lightning_stroke_duration_max)
    if (followUp) {
      this.peak = r.range(c.lightning_follow_up_intensity_min, c.lightning_follow_up_intensity_max)
      const drift = c.lightning_position_drift
      this.x = Math.max(0.1, Math.min(0.9, this.x + (r.double() - 0.5) * drift))
      this.y = Math.max(0.5, Math.min(0.95, this.y + (r.double() - 0.5) * drift * 0.5))
    } else
      this.peak = r.range(
        c.lightning_first_stroke_intensity_min,
        c.lightning_first_stroke_intensity_max,
      )
    this.pattern = r.int(4)
  }
  private last = 0
  sample(time: number) {
    if (!c.lightning_enabled || c.lightning_duration <= 0) return 0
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
