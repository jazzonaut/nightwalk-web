// Uniform grid buckets for short-range neighbour queries on the ground plane.

/** Bucket edge length, in metres. */
const cellSize = 8

/** Row stride for packing a cell (i, j) into one numeric key. */
const rowStride = 65536

/**
 * A spatial hash for bodies on the ground plane. A walker only reacts to
 * bodies within 3.2 m, so `around` with the default reach covers them.
 * Buckets and the result list are reused, so queries allocate nothing
 * during a tick. The array returned by `around` is overwritten by the next call.
 */
export class Nearby<T> {
  private cells = new Map<number, T[]>()
  private pool: T[][] = []
  private result: T[] = []

  /** Empty all buckets, keeping their arrays for reuse. */
  clear() {
    for (const bin of this.cells.values()) {
      bin.length = 0
      this.pool.push(bin)
    }
    this.cells.clear()
  }

  add(x: number, z: number, value: T) {
    const key = Math.floor(x / cellSize) * rowStride + Math.floor(z / cellSize)
    let bin = this.cells.get(key)
    if (!bin) this.cells.set(key, (bin = this.pool.pop() ?? []))
    bin.push(value)
  }

  /** Every value in the cells overlapping a square of half-size `reach` metres around `p`. */
  around(p: { x: number; z: number }, reach = 4) {
    this.result.length = 0
    const lastI = Math.floor((p.x + reach) / cellSize),
      lastJ = Math.floor((p.z + reach) / cellSize)
    for (let i = Math.floor((p.x - reach) / cellSize); i <= lastI; i++)
      for (let j = Math.floor((p.z - reach) / cellSize); j <= lastJ; j++) {
        const bin = this.cells.get(i * rowStride + j)
        if (bin) for (const item of bin) this.result.push(item)
      }
    return this.result
  }
}
