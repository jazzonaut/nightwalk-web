// Half-court practice loop. Positive X points towards the active hoop. Distances are metres.
import { MathUtils } from 'three'
import { furnitureAxis } from './public-spaces.ts'

/** Geometry shared with the two mirrored backboards and the court paint. */
export const basket = {
  board: furnitureAxis,
  rimInset: 0.36,
  height: 3.05,
  radius: 0.12,
  surface: 0.043,
}
// Standard terrestrial acceleration for the ball and takeoff, in m/s².
const gravity = 9.81
const rim = basket.board - basket.rimInset
const catchX = basket.board
const release = 2.35
const takeoff = 1.94,
  airtime = 0.36,
  shot = 2.1

/** Height along a ballistic arc between two endpoints over duration seconds. */
function arc(from: number, to: number, t: number, duration: number) {
  return MathUtils.lerp(from, to, t) + gravity * 0.5 * duration * duration * t * (1 - t)
}

/** Reusable court-local ball centre and sleeve angles in radians for a shot, rebound and bounce pass. */
export class Practice {
  /** Seconds per sequence, including the return pass. */
  static readonly period = 5
  x = 0
  y = 0
  shoot = 0
  catch = 0
  jump = 0

  /** Sample any clock time in seconds without carrying state across chunk evictions. */
  sample(seconds: number) {
    const t = MathUtils.euclideanModulo(seconds, Practice.period)
    const floor = basket.surface + basket.radius
    const hand = 1.36
    this.shoot = 1.39
    this.catch = 1.49
    const air = MathUtils.clamp((t - takeoff) / airtime, 0, 1)
    this.jump = arc(0, 0, air, airtime)
    this.x = release
    this.y = hand
    if (t < 1.6) {
      // Two dribbles. Reverse vertical velocity at ground contact.
      const u = (t % 0.8) / 0.8
      this.y = arc(floor, floor, (u + 0.5) % 1, Math.sqrt((8 * (hand - floor)) / gravity))
      this.shoot -= 0.47 * Math.sin(u * Math.PI) ** 2
      this.catch = 0.38
    } else if (t < shot) {
      const u = MathUtils.smoothstep(t, 1.6, shot)
      this.shoot += u
      this.y += 0.53 * u + this.jump
      this.catch = 0.38
    } else if (t < 3.1) {
      const u = t - shot
      this.x = MathUtils.lerp(release, rim, u)
      this.y = arc(
        hand + 0.53 + arc(0, 0, (shot - takeoff) / airtime, airtime),
        basket.height,
        u,
        1,
      )
      this.shoot = 2.39 - 2 * MathUtils.smoothstep(u, 0.24, 0.92)
      this.catch = 0.38 + 1.11 * MathUtils.smoothstep(u, 0.46, 1)
    } else if (t < 3.45) {
      // The net checks the forward motion before the partner catches the ball.
      const u = (t - 3.1) / 0.35
      this.x = MathUtils.lerp(rim, catchX, u)
      this.y = arc(basket.height, hand, u, 0.35)
      this.shoot = 0.39
      this.catch += 0.58 * Math.sin(Math.PI * u)
    } else if (t < 4) {
      this.x = catchX
      this.shoot = 0.39 + MathUtils.smoothstep(t, 3.55, 4)
      this.catch -= 0.42 * MathUtils.smoothstep(t, 3.75, 4)
    } else {
      const u = t - 4
      this.x = MathUtils.lerp(catchX, release, u)
      this.y = u < 0.5 ? arc(hand, floor, 2 * u, 0.5) : arc(floor, hand, 2 * u - 1, 0.5)
      this.catch = 1.07 - 0.69 * MathUtils.smoothstep(u, 0, 0.7)
    }
    return this
  }
}
