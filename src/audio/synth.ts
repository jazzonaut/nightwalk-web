// Port of the Godot SfxSynth one-shot cues. Phase accumulators round through
// Math.fround to match Godot's single-precision oscillators, so the output
// stays comparable with the reference PCM in tests/fixtures/audio.json.

/** Output sample rate of every cue in Hz. */
export const sampleRate = 44100

const tau = Math.fround(2 * Math.PI)
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))
const lerp = (a: number, b: number, t: number) => a + (b - a) * t

/** Smooth 0 to 1 ease for an input already clamped to [0, 1]. */
const smoothstep = (x: number) => x * x * (3 - 2 * x)

/** Exponential decay that halves every `halfLife` seconds (0.693 ≈ ln 2). */
const decay = (t: number, halfLife: number) => Math.exp((-0.693 * t) / halfLife)

/** Advance a single-precision phase accumulator by one sample at `hz`. */
const advance = (phase: number, hz: number) =>
  Math.fround(phase + Math.fround((tau * hz) / sampleRate))

const voices = {
  Collectible: (random: () => number) => pulse('Collectible', random),
  BeaconActivated: (random: () => number) => pulse('BeaconActivated', random),
  BeaconSync: (random: () => number) => pulse('BeaconSync', random),
  AnchorPlace,
  PrismPlace,
  CableCreated,
  FallPenalty,
  DistantRifle: (random: () => number) =>
    rangeSound(random, 1.15, 57, true).map((sample) => sample * 0.48),
  Down: (random: () => number) => rangeSound(random, 0.65, 63),
  Whiz: (random: () => number) => rangeSound(random, 0.31, 1850),
  Rifle: (random: () => number) => rangeSound(random, 1.35, 88, true),
  Confirm: (random: () => number) => rangeSound(random, 0.26, 1260),
  Clatter: (random: () => number) => rangeSound(random, 0.32, 840),
  Crash: (random: () => number) => {
    // Low chassis thump followed by buckling metal and staggered glass impacts.
    const pcm = new Float32Array(sampleRate)
    let low = 0,
      previous = 0
    for (let i = 0; i < pcm.length; i++) {
      const t = i / sampleRate,
        n = random() * 2 - 1
      low += (n - low) * 0.16
      const glass = (n - previous) * Math.max(0, Math.sin(163 * t) * Math.cos(91 * t)) ** 2
      const thump = Math.sin(tau * (47 * t + 1.6 * (1 - Math.exp(-55 * t))))
      const tear = Math.sin(tau * (311 * t + Math.sin(76 * t))) * low
      pcm[i] = Math.tanh(
        (thump * 0.8 + low) * decay(t, 0.055) +
          tear * decay(t, 0.13) +
          glass * 0.53 * decay(t, 0.17),
      )
      previous = n
    }
    return pcm
  },
  Explosion: (random: () => number) => {
    const pcm = rangeSound(random, 1.8, 52, true)
    let rumble = 0
    for (let i = 0; i < pcm.length; i++) {
      const t = i / sampleRate
      rumble += (2 * random() - 1 - rumble) * 0.04
      const bass = Math.sin(2 * Math.PI * (33 * t + 3 * (1 - Math.exp(-t * 28))))
      pcm[i] = pcm[i] * 0.58 + 0.48 * bass * decay(t, 0.14) + rumble * decay(t, 0.32)
    }
    return pcm
  },
  Deflect: (random: () => number) => rangeSound(random, 0.18, 540),
}

// A descending pressure pulse, filtered noise and two quieter facade echoes.
function rangeSound(random: () => number, duration: number, hz: number, report = false) {
  const pcm = new Float32Array(Math.round(sampleRate * duration))
  let low = 0
  for (let i = 0; i < pcm.length; i++) {
    const t = i / sampleRate
    const noise = random() * 2 - 1
    low += (noise - low) * 0.12
    const pulse = Math.sin(2 * Math.PI * hz * (t + 0.009 * (1 - Math.exp(-t * 100))))
    pcm[i] = report
      ? noise * 0.76 * decay(t, 0.012) +
        pulse * 0.62 * decay(t, 0.044) +
        low * 0.9 * decay(t, 0.155)
      : (0.17 * pulse + 0.22 * noise) * decay(t, duration * 0.13)
  }
  if (report)
    for (const delay of [0.095, 0.236]) {
      const offset = Math.round(sampleRate * delay)
      for (let i = pcm.length - 1; i >= offset; i--) pcm[i] += pcm[i - offset] * 0.22
    }
  return pcm
}

/** Name of a synthesised sound-effect cue. */
export type Cue = keyof typeof voices

/** Every cue, in a stable order. */
export const cues = Object.keys(voices) as Cue[]

/**
 * Render a cue as mono PCM at `sampleRate`, quantised to 16-bit steps.
 * `random` supplies the pitch and noise variation (0 to 1).
 */
export function synthesize(cue: Cue, random = Math.random) {
  const samples = voices[cue](random)
  for (let i = 0; i < samples.length; i++)
    samples[i] = Math.trunc(clamp(samples[i], -1, 1) * 32767) / 32768
  return samples
}

// Tap rows give start, duration, frequency and amplitude. Phase continues between taps.
const taps = {
  Collectible: [
    [0.14, 0.05, 185, 0.08],
    [0.28, 0.05, 170, 0.065],
  ],
  BeaconActivated: [
    [0.22, 0.06, 175, 0.075],
    [0.46, 0.06, 160, 0.06],
  ],
  BeaconSync: [
    [0.22, 0.06, 175, 0.075],
    [0.34, 0.05, 178, 0.065],
    [0.46, 0.06, 160, 0.06],
    [0.58, 0.05, 168, 0.055],
    [0.86, 0.05, 158, 0.045],
    [1.14, 0.05, 150, 0.03],
  ],
}

/**
 * Pickup and beacon cues: a soft sub-bass pulse with a breath of noise,
 * pitched taps from `taps`, and a short high glow.
 */
function pulse(kind: keyof typeof taps, random: () => number) {
  const pickup = kind === 'Collectible',
    sync = kind === 'BeaconSync'
  const duration = pickup
    ? 0.75 + random() * 0.08
    : sync
      ? 1.6 + random() * 0.15
      : 0.95 + random() * 0.1
  const samples = new Float32Array(Math.floor(sampleRate * duration))
  const frequency = (pickup ? 52 : 48) + random() * 10
  const sequence = taps[kind]
  const glowStart = pickup ? 0.28 : 0.46
  const glowLength = pickup ? 0.12 : sync ? 0.35 : 0.16

  let subPhase = 0,
    tapPhase = 0,
    glowPhase = 0,
    noise = 0,
    index = 0

  for (let i = 0; i < samples.length; i++) {
    const t = i / sampleRate

    subPhase = advance(subPhase, frequency)
    const sub =
      Math.sin(subPhase) * (pickup ? 0.35 : 0.38) * decay(t, pickup ? 0.32 : sync ? 0.75 : 0.45)
    noise = noise * 0.9 + (random() * 2 - 1) * 0.1
    const puff = noise * (pickup ? 0.08 : 0.06) * decay(t, pickup ? 0.18 : sync ? 0.45 : 0.25)

    // Each tap bends slightly downward in pitch over its first 50-60 ms.
    if (index + 1 < sequence.length && t > sequence[index + 1][0]) index++
    const [tapStart, tapDuration, tapHz, tapAmplitude] = sequence[index]
    const age = t - tapStart
    let tap = 0,
      glow = 0
    if (age > 0 && t < tapStart + tapDuration) {
      const bend = pickup ? 0.04 : 0.03
      const hz = lerp(tapHz * (1 + bend), tapHz * (1 - bend), age / (pickup ? 0.05 : 0.06))
      tapPhase = advance(tapPhase, hz)
      tap =
        Math.sin(tapPhase) * tapAmplitude * decay(age, pickup ? 0.028 : 0.035) +
        (random() * 2 - 1) * (pickup ? 0.012 : 0.01) * decay(age, pickup ? 0.01 : 0.012)
    }

    if (t > glowStart && t < glowStart + glowLength) {
      glowPhase = advance(glowPhase, pickup ? 420 : 360)
      glow =
        Math.sin(glowPhase) *
        (pickup ? 0.035 : 0.03) *
        decay(t - glowStart, pickup ? 0.08 : sync ? 0.22 : 0.12)
    }

    const attack = smoothstep(Math.min(1, t / (pickup ? 0.08 : sync ? 0.25 : 0.1)))
    const tail = t > glowStart ? decay(t - glowStart, pickup ? 0.38 : sync ? 0.95 : 0.5) : 1
    samples[i] = ((sub + puff) * attack * tail + tap + glow) * 3.5
  }
  return samples
}

/** Zipline anchor placed: a magnetic lock impact and a delayed confirmation beep. */
function AnchorPlace(random: () => number) {
  const duration = 0.25 + random() * 0.04
  const sampleCount = Math.floor(sampleRate * duration)
  const samples = new Float32Array(sampleCount)

  const impactFreq = 65 + random() * 15

  for (let i = 0; i < sampleCount; i++) {
    const t = i / sampleRate
    const progress = i / sampleCount

    // Chunky magnetic lock impact
    const dropFreq = impactFreq * (1.3 - progress * 0.4)
    let impact = Math.sin(tau * dropFreq * t) * 0.55 * decay(t, 0.045)
    // Sub harmonic for weight
    impact += Math.sin(tau * dropFreq * 0.5 * t) * 0.3 * decay(t, 0.05)
    // Upper harmonic for definition
    impact += Math.sin(tau * dropFreq * 2 * t) * 0.15 * decay(t, 0.03)

    // Electronic confirmation tone (delayed)
    let beep = 0
    const beepStart = 0.06
    if (progress > beepStart && progress < beepStart + 0.12) {
      const beepT = (progress - beepStart) / 0.12
      const beepFreq = 320
      beep = Math.sin(tau * beepFreq * t) * 0.3
      beep += Math.sin(tau * beepFreq * 2 * t) * 0.12 // Octave
      const beepEnv = beepT < 0.08 ? beepT / 0.08 : decay(beepT - 0.08, 0.04)
      beep *= beepEnv
    }

    // Short click transient at start
    let click = 0
    if (progress < 0.01) {
      click = Math.sin(tau * 1500 * t) * 0.25 * (1 - progress / 0.01)
    }

    samples[i] = impact + beep + click
  }

  return samples
}

/** Prism placed: a soft thump, a gently falling confirm tone and a late shimmer. */
function PrismPlace(random: () => number) {
  const duration = 0.68 + random() * 0.08
  const sampleCount = Math.floor(sampleRate * duration)
  const samples = new Float32Array(sampleCount)

  const thumpFreq = 54 + random() * 10
  const toneStart = 280 + random() * 25
  const toneEnd = 220 + random() * 20
  let thumpPhase = 0
  let tonePhase = 0
  let shimmerPhase = 0
  let prevNoise = 0

  for (let i = 0; i < sampleCount; i++) {
    const t = i / sampleRate
    const progress = i / sampleCount

    // Soft low thump (short, not punchy)
    thumpPhase = advance(thumpPhase, thumpFreq)
    const thump = Math.sin(thumpPhase) * 0.2 * decay(t, 0.16)

    // Smooth confirm tone (gentle downward sweep)
    const toneFreq = lerp(toneStart, toneEnd, Math.sqrt(progress))
    tonePhase = advance(tonePhase, toneFreq)
    const tone = Math.sin(tonePhase) * 0.12 * decay(t, 0.28)

    // Light shimmer bed (subtle, late)
    let shimmer = 0
    if (t > 0.06) {
      const shimmerAge = t - 0.06
      shimmerPhase = advance(shimmerPhase, 420)
      const toneShimmer = Math.sin(shimmerPhase) * 0.01
      const noise = random() * 2 - 1
      const smoothNoise = prevNoise * 0.92 + noise * 0.08
      prevNoise = smoothNoise
      const noiseShimmer = smoothNoise * 0.01
      shimmer = (toneShimmer + noiseShimmer) * decay(shimmerAge, 0.18)
    }

    // Slow envelope for softer start/end
    const attack = smoothstep(clamp(progress / 0.2, 0, 1))
    const tail = smoothstep(clamp((1 - progress) / 0.55, 0, 1))

    samples[i] = (thump + tone + shimmer) * attack * tail * 1.45
  }

  return samples
}

/** Zipline created: a rising tone over a sub bass, then a lock hit halfway through. */
function CableCreated(random: () => number) {
  const duration = 0.4
  const sampleCount = Math.floor(sampleRate * duration)
  const samples = new Float32Array(sampleCount)

  const baseFreq = 45 + random() * 10

  // Use phase accumulator for clean frequency changes
  let risePhase = 0
  let subPhase = 0
  let hitPhase = 0

  for (let i = 0; i < sampleCount; i++) {
    const progress = i / sampleCount

    // Master envelope - everything goes through this
    let masterEnv
    if (progress < 0.015) masterEnv = progress / 0.015
    else if (progress < 0.5) masterEnv = 1
    else masterEnv = decay((progress - 0.5) * 2, 0.06)

    // Rising tone using phase accumulator (no clicks)
    const riseFreq = 60 + progress * 100
    risePhase = Math.fround(risePhase + Math.fround((riseFreq / sampleRate) * tau))
    let rise = Math.sin(risePhase) * 0.35
    // Smooth envelope for rise - builds then decays
    const riseEnv = progress < 0.4 ? 0.5 + progress * 1.25 : decay((progress - 0.4) * 3, 0.08)
    rise *= riseEnv

    // Sub bass
    subPhase = Math.fround(subPhase + Math.fround((baseFreq / sampleRate) * tau))
    let sub = Math.sin(subPhase) * 0.45
    sub += Math.sin(subPhase * 2) * 0.2

    // Lock hit at ~50%
    let hit = 0
    if (progress > 0.45) {
      const hitT = progress - 0.45
      hitPhase = Math.fround(hitPhase + Math.fround((75 / sampleRate) * tau))
      hit = Math.sin(hitPhase) * 0.5 * decay(hitT * 5, 0.04)
      hit += Math.sin(hitPhase * 2) * 0.25 * decay(hitT * 5, 0.03)
      hit += Math.sin(hitPhase * 4) * 0.1 * decay(hitT * 6, 0.02)
    }

    samples[i] = (rise + sub + hit) * masterEnv
  }

  return samples
}

/** Fall penalty: a deep thud with a low-mid body and a tiny noise crack. */
function FallPenalty(random: () => number) {
  const duration = 0.32 + random() * 0.05
  const sampleCount = Math.floor(sampleRate * duration)
  const samples = new Float32Array(sampleCount)

  const baseFreq = 80 + random() * 15
  let midPhase = 0
  let detunedPhase = 0
  let subPhase = 0

  for (let i = 0; i < sampleCount; i++) {
    const t = i / sampleRate
    const progress = i / sampleCount

    // Deep impact thud
    const subFreq = 45 + 10 * (1 - progress)
    subPhase = advance(subPhase, subFreq)
    const thud = Math.sin(subPhase) * 0.7 * decay(t, 0.14)

    // Low-mid body (subtle, keeps it from being pure sub)
    const midFreq = baseFreq * (1.2 - progress * 0.4)
    midPhase = advance(midPhase, midFreq)
    detunedPhase = advance(detunedPhase, midFreq * 1.01)
    let mid = Math.sin(midPhase) * 0.22 + Math.sin(detunedPhase) * 0.12
    mid *= decay(t, 0.12)

    // Tiny noise click at start
    let crack = 0
    if (t < 0.015) {
      const crackEnv = decay(t, 0.004)
      crack = (random() * 2 - 1) * 0.06 * crackEnv
    }

    // Fast decay envelope (deep hit)
    const attack = smoothstep(clamp(progress / 0.03, 0, 1))
    const tail = smoothstep(clamp((1 - progress) / 0.75, 0, 1))

    samples[i] = (thud + mid + crack) * attack * tail * 1.2
  }

  return samples
}
