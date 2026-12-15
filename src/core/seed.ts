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
