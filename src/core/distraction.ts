// Predict the first impact once and replay the same swept segments during a throw.
import { Vector3 } from 'three'
import { blacklist, tools } from './config.ts'
import type { Game } from './game.ts'
import { solidDistance, terraceCover } from './mission-cover.ts'

const cfg = tools.decoy

/** Bound even a vertical throw above the city. Shared with the preview batch. */
export const throwSegments = 120
// At normal gravity a 100 ms chord misses the parabola by at most 13 mm.
const step = 0.1

/** One cached ballistic arc in world metres. Only points through last are live. */
export class ThrowArc {
  readonly points = Array.from({ length: throwSegments + 1 }, () => new Vector3())
  last = 0
  duration = 0
  private readonly velocity = new Vector3()
  private readonly axis = new Vector3()
  private readonly eye = new Vector3()
  private yaw = NaN
  private pitch = NaN

  get landing() {
    return this.points[this.last]
  }

  /** City solids are static for the lifetime of a deployment. */
  trace(game: Game) {
    const eye = game.eye
    if (this.eye.equals(eye) && game.pitch === this.pitch && game.yaw === this.yaw) return this
    this.eye.copy(eye)
    this.pitch = game.pitch
    this.yaw = game.yaw
    this.points[0].copy(eye)
    this.points[0].y -= cfg.release_drop_m
    const velocity = this.velocity.copy(game.dir)
    velocity.y += cfg.loft
    velocity.setLength(cfg.speed_mps)
    this.last = this.duration = 0
    for (let i = 1; i <= throwSegments; i++) {
      const start = this.points[i - 1]
      const delta = this.axis.copy(velocity).multiplyScalar(step)
      delta.y -= (blacklist.gravity_mps2 * step * step) / 2
      velocity.y -= blacklist.gravity_mps2 * step
      const length = delta.length()
      const distance = solidDistance(game, start, delta.normalize(), length, terraceCover(game))
      this.points[i].copy(start).addScaledVector(delta, distance)
      if (distance < length - 1e-6) {
        this.last = i
        this.duration = step * (i - 1 + distance / length)
        break
      }
    }
    return this
  }

  /** Snapshot at release so changing tools or aim cannot steer a throw. */
  launch() {
    return new Distraction(
      this.points.slice(0, this.last + 1).map((point) => point.clone()),
      this.duration,
    )
  }
}

/** A single device in flight, advanced on the simulation clock. */
class Distraction {
  readonly position: Vector3
  private readonly path: Vector3[]
  private readonly duration: number
  private elapsed = 0

  constructor(path: Vector3[], duration: number) {
    this.path = path
    this.duration = duration
    this.position = path[0].clone()
  }

  /** Return true on first contact, including steps spanning multiple samples. */
  advance(dt: number) {
    this.elapsed += dt
    if (this.elapsed >= this.duration) {
      this.position.copy(this.path[this.path.length - 1])
      return true
    }
    const i = Math.floor(this.elapsed / step)
    const span = Math.min(step, this.duration - i * step)
    this.position.lerpVectors(this.path[i], this.path[i + 1], (this.elapsed - i * step) / span)
    return false
  }
}
