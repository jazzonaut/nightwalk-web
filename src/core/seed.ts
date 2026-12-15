/** Match Nightwalk.Core's unchecked 32-bit FNV combine and xorshift32.
 * Generation order matters. Keep decoration draws off the geometry stream. */
export function hash(...parts: number[]) {
  let value = 2166136261
  for (const part of parts) value = Math.imul(value ^ part, 16777619)
  return value >>> 0
}
export const fraction = (seed: number, purpose: number) =>
  Math.fround(hash(seed, purpose) / 4294967296)
export class Rng {
  state: number
  constructor(seed: number) {
    this.state = seed || 1
  }
  next() {
    let s = this.state
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    return (this.state = s)
  }
  int(max = 2147483648) {
    return (this.next() & 0x7fffffff) % max
  }
  double() {
    return (this.next() & 0xffffff) / 0xffffff
  }
  range(min: number, max: number) {
    const f = Math.fround
    return f(f(min) + f(f(this.double()) * f(f(max) - f(min))))
  }
}

// SkycraftPoiRegistry and road crossings use the seeded System.Random compatibility sequence,
// separate from the xorshift stream that lays out the buildings.
export function systemRandom(seed: number) {
  const table = new Int32Array(56),
    max = 2147483647
  let prev = 161803398 - Math.min(max, Math.abs(seed | 0)),
    next = 1
  table[55] = prev
  for (let i = 1; i < 55; i++) {
    const k = (21 * i) % 55
    table[k] = next
    next = (prev - next) | 0
    if (next < 0) next += max
    prev = table[k]
  }
  for (let n = 0; n < 4; n++)
    for (let i = 1; i <= 55; i++) {
      table[i] -= table[1 + ((i + 30) % 55)]
      if (table[i] < 0) table[i] += max
    }
  let a = 0,
    b = 21
  return () => {
    a = (a % 55) + 1
    b = (b % 55) + 1
    let value = table[a] - table[b]
    if (value === max) value--
    if (value < 0) value += max
    table[a] = value
    return value / max
  }
}
