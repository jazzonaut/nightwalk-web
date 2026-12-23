// Short scores heard through apartment glass. All event times are in seconds.
import { Rng } from '../core/seed.ts'
import { routines } from '../core/window-life.ts'

type Routine = (typeof routines)[number]

/** Render a mono phrase once at the supplied sample rate in Hz. */
export function homeLoop(ctx: BaseAudioContext, kind: Routine, rate: number) {
  const buffer = ctx.createBuffer(1, 16 * rate, rate)
  const samples = buffer.getChannelData(0)
  const rng = new Rng(1843)
  const tau = 2 * Math.PI
  function event(at: number, length: number, sample: (t: number) => number) {
    const start = Math.round(at * rate),
      end = Math.min(start + Math.round(length * rate), samples.length)
    for (let i = start; i < end; i++) {
      const t = (i - start) / rate
      samples[i] += sample(t) * Math.min(1, t * 250, ((end - i - 1) * 60) / rate)
    }
  }
  function note(at: number, midi: number, gain: number, decay = 3) {
    const omega = tau * 440 * 2 ** ((midi - 69) / 12)
    event(at, 6 / decay, (t) => {
      const a = omega * t
      return (
        gain *
        Math.exp(-decay * t) *
        (0.68 * Math.sin(a) +
          0.32 * Math.sin(a * 1.003) +
          0.31 * Math.sin(a * 2.002) * Math.exp(-4 * t) +
          0.09 * Math.sin(a * 3.01))
      )
    })
  }
  if (kind === 'practice') {
    // An interrupted right-hand run, then a slower retry with the left hand.
    for (const [i, n] of [60, 64, 67, 71, 68].entries())
      note(0.42 + i * 0.38, n, i === 4 ? 0.09 : 0.18)
    for (const [i, n] of [60, 64, 67, 71, 69, 67, 64, 62, 60].entries()) {
      const start = 4.2 + i * 0.43 + 0.035 * Math.sin(i * 3)
      note(start, n, 0.17, i === 8 ? 1.6 : 2.8)
      if (i % 4 === 0) note(start, [48, 41, 48][i / 4], 0.13, 1.9)
    }
    note(12, 64, 0.1)
    note(12.6, 67, 0.12)
  } else if (kind === 'waltz') {
    // Soft bass on one, close chords on two and three, a wavering lead.
    const chords = [
      [41, 57, 60, 64],
      [40, 55, 59, 64],
      [38, 53, 57, 62],
      [36, 52, 55, 59],
    ]
    for (let bar = 0; bar < 8; bar++) {
      const at = bar * 2,
        [bass, lo, hi, lead] = chords[bar % 4]
      note(at, bass, 0.155, 2)
      for (const beat of [2 / 3, 4 / 3]) {
        note(at + beat, lo, 0.068, 5)
        note(at + beat + 0.023, hi, 0.065, 5)
      }
      const hz = 440 * 2 ** (((bar < 4 ? lead : hi) - 69) / 12)
      event(
        at,
        1.84,
        (t) =>
          0.082 * Math.sin(tau * t * hz + 0.17 * Math.sin(31 * t)) * Math.sin((Math.PI * t) / 1.84),
      )
    }
  } else if (kind === 'supper') {
    // Knife against wood, the double ring of a spoon on porcelain, simmer.
    for (const at of [0.4, 0.68, 0.94, 1.25, 1.83, 2.1, 2.38, 7.6, 7.92, 8.36]) {
      const hz = 185 + rng.double() * 55
      event(
        at,
        0.14,
        (t) => 0.31 * Math.exp(-39 * t) * (Math.sin(tau * t * hz) + rng.double() - 0.5),
      )
    }
    for (const at of [3.7, 3.83, 5.1, 10.3, 10.79, 11.02]) {
      const hz = 760 + 220 * rng.double()
      event(
        at,
        0.48,
        (t) =>
          0.17 *
          Math.exp(-12 * t) *
          (Math.sin(tau * t * hz) + 0.42 * Math.sin(tau * t * hz * 1.64)),
      )
    }
    let steam = 0
    event(1, 12, (t) => {
      steam += 0.29 * (rng.double() - 0.5 - steam)
      return steam * 0.37 * Math.sin((t * Math.PI) / 12)
    })
  } else {
    // Two alternating voices behind a wall, with a brief station ident.
    for (const [start, count, pitch] of [
      [0.25, 9, 119],
      [2.7, 6, 181],
      [4.4, 12, 122],
      [9, 5, 170],
    ]) {
      for (let i = 0; i < count; i++) {
        const hz = pitch * (0.9 + 0.2 * rng.double())
        event(start + i * 0.205, 0.21, (t) => {
          const a = tau * hz * t * (1.07 - 0.37 * t)
          return (
            Math.sin((Math.PI * t) / 0.21) *
            (0.057 * Math.sin(a) +
              0.083 * Math.sin(3 * a) +
              0.043 * Math.sin(5 * a) +
              0.065 * (rng.double() - 0.5))
          )
        })
      }
    }
    for (const [i, n] of [67, 60, 62, 65].entries()) note(11.5 + i * 0.24, n, 0.09, 4)
  }
  return buffer
}
