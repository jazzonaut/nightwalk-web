// Volume curves shared by the music and effects mixers, the migration of old
// saved levels, and the soft limiter that protects the effects output.

import { audio, settingsMenu } from '../core/config.ts'

const { music, sfx } = audio

/** Curve exponent that solves max_gain * 0.5^exponent = midpoint_gain. */
const exponent = Math.log2(music.max_gain / music.midpoint_gain)

/** Music element volume for a slider value from 0 to 1. */
export const musicGain = (value: number) => music.max_gain * value ** exponent

/** Linear effects gain for a slider value from 0 to 1. */
export const sfxGain = (value: number) => value * sfx.max_gain

/** Old music saves were linear up to this gain, then compressed above it. */
const legacyMusicKnee = 0.02

/** Old music gain at full volume was the knee plus this span. */
const legacyMusicSpan = 0.13

/**
 * Convert levels from saves without `audioVersion`. Old saves used a linear
 * effects fader and a music curve with a knee at 2%. Their gains map to the
 * nearest available slider step once; newer saves return an empty object.
 */
export function restoreLevels(saved: { audioVersion?: number; music?: number; sfx?: number }) {
  const result: { music?: number; sfx?: number } = {}
  if (saved.audioVersion !== undefined) return result

  const step = settingsMenu.slider_range[2]
  const snap = (value: number) => Math.round(value / step) * step
  const isLevel = (value: unknown): value is number =>
    typeof value === 'number' && value >= 0 && value <= 1

  if (isLevel(saved.sfx)) result.sfx = snap(saved.sfx / sfx.max_gain)
  if (isLevel(saved.music)) {
    const value = saved.music
    const gain =
      value <= legacyMusicKnee
        ? value
        : legacyMusicKnee + ((value - legacyMusicKnee) * legacyMusicSpan) / (1 - legacyMusicKnee)
    result.music = snap(Math.min(1, (gain / music.max_gain) ** (1 / exponent)))
  }
  return result
}

/**
 * Insert a soft limiter after `bus` and return its output node.
 *
 * WaveShaper clamps its input to ±1. Scale down first to leave room for two
 * simultaneous full-scale cues at maximum gain, then restore the linear
 * response below the knee and round off only the loudest peaks.
 */
export function protectPeaks(ctx: BaseAudioContext, bus: AudioNode) {
  const headroom = 2 * sfx.max_gain
  const input = ctx.createGain()
  input.gain.value = 1 / headroom

  const shaper = ctx.createWaveShaper()
  const curve = new Float32Array(4097)
  const ceiling = 1 - music.max_gain
  const knee = ceiling * 0.9
  const span = ceiling - knee
  for (let i = 0; i < curve.length; i++) {
    const x = ((2 * i) / (curve.length - 1) - 1) * headroom
    curve[i] =
      Math.abs(x) <= knee
        ? x
        : Math.sign(x) * (knee + span * Math.tanh((Math.abs(x) - knee) / span))
  }
  shaper.curve = curve

  bus.connect(input).connect(shaper)
  return shaper
}
