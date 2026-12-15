/** Nightwalk SfxSynth. Round phase accumulators to match Godot's float oscillators. */
export const sampleRate = 44100
const tau = Math.fround(2 * Math.PI)
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const decay = (t: number, halfLife: number) => Math.exp((-0.693 * t) / halfLife)
const voices = {
  Collectible: (rng: () => number) => pulse('Collectible', rng),
  BeaconActivated: (rng: () => number) => pulse('BeaconActivated', rng),
  BeaconSync: (rng: () => number) => pulse('BeaconSync', rng),
  AnchorPlace,
  PrismPlace,
  CableCreated,
  FallPenalty,
}
export type Cue = keyof typeof voices
export const cues = Object.keys(voices) as Cue[]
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
    subPhase = Math.fround(subPhase + Math.fround((tau * frequency) / sampleRate))
    const sub =
      Math.sin(subPhase) * (pickup ? 0.35 : 0.38) * decay(t, pickup ? 0.32 : sync ? 0.75 : 0.45)
    noise = noise * 0.9 + (random() * 2 - 1) * 0.1
    const puff = noise * (pickup ? 0.08 : 0.06) * decay(t, pickup ? 0.18 : sync ? 0.45 : 0.25)
    if (index + 1 < sequence.length && t > sequence[index + 1][0]) index++
    const row = sequence[index],
      age = t - row[0]
    let tap = 0,
      glow = 0
    if (age > 0 && t < row[0] + row[1]) {
      const bend = pickup ? 0.04 : 0.03
      const freq = lerp(row[2] * (1 + bend), row[2] * (1 - bend), age / (pickup ? 0.05 : 0.06))
      tapPhase = Math.fround(tapPhase + Math.fround((tau * freq) / sampleRate))
      tap =
        Math.sin(tapPhase) * row[3] * decay(age, pickup ? 0.028 : 0.035) +
        (random() * 2 - 1) * (pickup ? 0.012 : 0.01) * decay(age, pickup ? 0.01 : 0.012)
    }
    if (t > glowStart && t < glowStart + glowLength) {
      glowPhase = Math.fround(glowPhase + Math.fround((tau * (pickup ? 420 : 360)) / sampleRate))
      glow =
        Math.sin(glowPhase) *
        (pickup ? 0.035 : 0.03) *
        decay(t - glowStart, pickup ? 0.08 : sync ? 0.22 : 0.12)
    }
    const u = Math.min(1, t / (pickup ? 0.08 : sync ? 0.25 : 0.1))
    const attack = u * u * (3 - 2 * u)
    const tail = t > glowStart ? decay(t - glowStart, pickup ? 0.38 : sync ? 0.95 : 0.5) : 1
    samples[i] = ((sub + puff) * attack * tail + tap + glow) * 3.5
  }
  return samples
}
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
    thumpPhase = Math.fround(thumpPhase + Math.fround((tau * thumpFreq) / sampleRate))
    const thump = Math.sin(thumpPhase) * 0.2 * decay(t, 0.16)

    // Smooth confirm tone (gentle downward sweep)
    const toneFreq = lerp(toneStart, toneEnd, Math.sqrt(progress))
    tonePhase = Math.fround(tonePhase + Math.fround((tau * toneFreq) / sampleRate))
    const tone = Math.sin(tonePhase) * 0.12 * decay(t, 0.28)

    // Light shimmer bed (subtle, late)
    let shimmer = 0
    if (t > 0.06) {
      const st = t - 0.06
      shimmerPhase = Math.fround(shimmerPhase + Math.fround((tau * 420) / sampleRate))
      const toneShimmer = Math.sin(shimmerPhase) * 0.01
      const noise = random() * 2 - 1
      const smoothNoise = prevNoise * 0.92 + noise * 0.08
      prevNoise = smoothNoise
      const noiseShimmer = smoothNoise * 0.01
      shimmer = (toneShimmer + noiseShimmer) * decay(st, 0.18)
    }

    // Slow envelope for softer start/end
    let attack = clamp(progress / 0.2, 0, 1)
    attack = attack * attack * (3 - 2 * attack)
    let tail = clamp((1 - progress) / 0.55, 0, 1)
    tail = tail * tail * (3 - 2 * tail)

    samples[i] = (thump + tone + shimmer) * attack * tail * 1.45
  }

  return samples
}

function CableCreated(random: () => number) {
  const duration = 0.4
  const sampleCount = Math.floor(sampleRate * duration)
  const samples = new Float32Array(sampleCount)

  const baseFreq = 45 + random() * 10

  // Use phase accumulator for clean frequency changes
  let phase1 = 0
  let phase2 = 0
  let phase3 = 0

  for (let i = 0; i < sampleCount; i++) {
    const progress = i / sampleCount

    // Master envelope - everything goes through this
    let masterEnv
    if (progress < 0.015) masterEnv = progress / 0.015
    else if (progress < 0.5) masterEnv = 1
    else masterEnv = decay((progress - 0.5) * 2, 0.06)

    // Rising tone using phase accumulator (no clicks)
    const riseFreq = 60 + progress * 100
    phase1 = Math.fround(phase1 + Math.fround((riseFreq / sampleRate) * tau))
    let rise = Math.sin(phase1) * 0.35
    // Smooth envelope for rise - builds then decays
    const riseEnv = progress < 0.4 ? 0.5 + progress * 1.25 : decay((progress - 0.4) * 3, 0.08)
    rise *= riseEnv

    // Sub bass
    phase2 = Math.fround(phase2 + Math.fround((baseFreq / sampleRate) * tau))
    let sub = Math.sin(phase2) * 0.45
    sub += Math.sin(phase2 * 2) * 0.2

    // Lock hit at ~50%
    let hit = 0
    if (progress > 0.45) {
      const hitT = progress - 0.45
      phase3 = Math.fround(phase3 + Math.fround((75 / sampleRate) * tau))
      hit = Math.sin(phase3) * 0.5 * decay(hitT * 5, 0.04)
      hit += Math.sin(phase3 * 2) * 0.25 * decay(hitT * 5, 0.03)
      hit += Math.sin(phase3 * 4) * 0.1 * decay(hitT * 6, 0.02)
    }

    samples[i] = (rise + sub + hit) * masterEnv
  }

  return samples
}

function FallPenalty(random: () => number) {
  const duration = 0.32 + random() * 0.05
  const sampleCount = Math.floor(sampleRate * duration)
  const samples = new Float32Array(sampleCount)

  const baseFreq = 80 + random() * 15
  let phase = 0
  let phase2 = 0
  let phaseSub = 0

  for (let i = 0; i < sampleCount; i++) {
    const t = i / sampleRate
    const progress = i / sampleCount

    // Deep impact thud
    const subFreq = 45 + 10 * (1 - progress)
    phaseSub = Math.fround(phaseSub + Math.fround((tau * subFreq) / sampleRate))
    const thud = Math.sin(phaseSub) * 0.7 * decay(t, 0.14)

    // Low-mid body (subtle, keeps it from being pure sub)
    const midFreq = baseFreq * (1.2 - progress * 0.4)
    phase = Math.fround(phase + Math.fround((tau * midFreq) / sampleRate))
    phase2 = Math.fround(phase2 + Math.fround((tau * (midFreq * 1.01)) / sampleRate))
    let mid = Math.sin(phase) * 0.22 + Math.sin(phase2) * 0.12
    mid *= decay(t, 0.12)

    // Tiny click at start (not noisy)
    let crack = 0
    if (t < 0.015) {
      const crackEnv = decay(t, 0.004)
      crack = (random() * 2 - 1) * 0.06 * crackEnv
    }

    // Fast decay envelope (deep hit)
    let attack = clamp(progress / 0.03, 0, 1)
    attack = attack * attack * (3 - 2 * attack)
    let tail = clamp((1 - progress) / 0.75, 0, 1)
    tail = tail * tail * (3 - 2 * tail)

    samples[i] = (thud + mid + crack) * attack * tail * 1.2
  }

  return samples
}
