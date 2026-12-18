// Retain only the decisive shot. Replay never advances a rifle or publishes combat events.
import { Vector2, Vector3 } from 'three'
import { contracts } from './config.ts'

/** Distance-indexed projectile samples in metres. The player may fire again during escape. */
export class ShotReplay {
  readonly projectile = new Vector3()
  readonly previous = new Vector3()
  readonly velocity = new Vector3()
  readonly bank = new Vector2()
  private points: Vector3[] = []
  private distances: number[] = []
  private count = 0
  private cursor = 1
  distance = 0
  remaining = 0
  rideTime = 0
  duration = 0
  private sealed = false
  private elapsed = 0

  get playing() {
    return this.sealed && this.rideTime < contracts.replay_s
  }

  /** Store actual swept endpoints, reusing sample storage across nonlethal shots. */
  sample(point: Vector3, metres: number, seconds: number, confirmed = false) {
    if (this.sealed) return
    if (!metres) this.count = 0
    const index = this.count++
    const slot = (this.points[index] ??= new Vector3())
    slot.copy(point)
    this.distances[index] = metres
    this.elapsed = seconds
    if (confirmed) this.finish()
  }

  /** Seal the decisive hit or the last attempted shot when a target escapes. */
  finish() {
    const metres = this.distances[this.count - 1]
    if (!this.sealed && this.count > 1 && metres > 0) {
      this.distance = this.remaining = metres
      this.duration = this.elapsed
      this.sealed = true
      this.projectile.copy(this.points[0])
      this.advance(0)
    }
  }

  /** Ease into the final segment over real seconds, independent of in-game bullet time. */
  advance(seconds: number) {
    if (!this.playing) return
    this.rideTime += seconds
    this.remaining = this.distance * Math.max(0, 1 - this.rideTime / contracts.replay_s) ** 2
    const at = this.distance - this.remaining
    while (this.cursor < this.count - 1 && this.distances[this.cursor] < at) this.cursor++
    const i = this.cursor
    const start = this.distances[i - 1]
    this.previous.copy(this.projectile)
    this.projectile.lerpVectors(
      this.points[i - 1],
      this.points[i],
      (at - start) / (this.distances[i] - start),
    )
    this.velocity.subVectors(this.points[i], this.points[i - 1])
  }
}
