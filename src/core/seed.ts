// Deterministic random sources shared with the original C# Nightwalk.Core. Generation order
// matters: keep decoration draws off the geometry stream so visuals never shift the layout.

/** FNV-1a 32-bit prime and offset basis. */
const FNV_OFFSET_BASIS = 2166136261
const FNV_PRIME = 16777619

/** 2^32, mapping an unsigned 32-bit hash onto [0, 1). */
const UINT32_RANGE = 4294967296

/** Combines integers with Nightwalk.Core's unchecked 32-bit FNV combine. Returns an unsigned value. */
export function hash(...parts: number[]) {
  let value = FNV_OFFSET_BASIS
  for (const part of parts) value = Math.imul(value ^ part, FNV_PRIME)
  return value >>> 0
}

/**
 * A stateless float in [0, 1) for `seed` and a fixed `purpose` tag, rounded to float32 to
 * match the C# single-precision result. Order independent, so safe for decoration.
 */
export const fraction = (seed: number, purpose: number) =>
  Math.fround(hash(seed, purpose) / UINT32_RANGE)

/** Nightwalk.Core's xorshift32 stream. A zero seed is replaced by 1, which xorshift requires. */
export class Rng {
  state: number

  constructor(seed: number) {
    this.state = seed || 1
  }

  /** Next raw signed 32-bit state. */
  next() {
    let state = this.state
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    return (this.state = state)
  }

  /** Integer in [0, max). */
  int(max = 2147483648) {
    return (this.next() & 0x7fffffff) % max
  }

  /** Double in [0, 1] from the low 24 bits. */
  double() {
    return (this.next() & 0xffffff) / 0xffffff
  }

  /** Float in [min, max], evaluated in float32 steps exactly like the C# source. */
  range(min: number, max: number) {
    const fround = Math.fround
    return fround(fround(min) + fround(fround(this.double()) * fround(fround(max) - fround(min))))
  }
}

/**
 * The .NET `System.Random(seed)` subtractive generator, returning `NextDouble()` values in
 * [0, 1). SkycraftPoiRegistry and road crossings use this sequence, separate from the
 * xorshift stream that lays out the buildings.
 */
export function systemRandom(seed: number) {
  const table = new Int32Array(56),
    max = 2147483647
  let previous = 161803398 - Math.min(max, Math.abs(seed | 0)),
    next = 1
  table[55] = previous
  for (let i = 1; i < 55; i++) {
    const index = (21 * i) % 55
    table[index] = next
    next = (previous - next) | 0
    if (next < 0) next += max
    previous = table[index]
  }
  for (let round = 0; round < 4; round++)
    for (let i = 1; i <= 55; i++) {
      table[i] -= table[1 + ((i + 30) % 55)]
      if (table[i] < 0) table[i] += max
    }

  let current = 0,
    lagged = 21
  return () => {
    current = (current % 55) + 1
    lagged = (lagged % 55) + 1
    let value = table[current] - table[lagged]
    if (value === max) value--
    if (value < 0) value += max
    table[current] = value
    return value / max
  }
}
