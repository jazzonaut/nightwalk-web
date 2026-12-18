// Road vehicle chase heading, mouse orbit and return to the road on the simulation clock.
import { MathUtils } from 'three'
import { roadTraffic as settings } from './config.ts'
import type { Game } from './game.ts'
import type { Controls, Motor } from './motor.ts'

const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle))

function roadPitch(car: Motor) {
  const pitch = settings.driver_pitch_radians
  return -pitch - (car.free ? Math.sin(car.pitch) * pitch : car.pitch)
}

/** Road seat orientation in radians. Mouse movement is immediate, only tick motion interpolates. */
export class DriverCamera {
  private seat?: Controls
  private heading = 0
  private tilt = 0
  private orbit = 0
  private elevation = 0
  private hold = 0

  /** Signed yaw and pitch changes in radians during the last physics step. */
  yawStep = 0
  pitchStep = 0

  /** Release the previous seat, including when stepping off and immediately boarding again. */
  clear() {
    this.seat = undefined
    this.yawStep = this.pitchStep = 0
  }

  private bind(seat: Controls) {
    if (this.seat === seat) return
    this.seat = seat
    this.heading = wrap(seat.car.yaw + Math.PI)
    this.tilt = roadPitch(seat.car)
    this.hold = this.orbit = this.elevation = this.yawStep = this.pitchStep = 0
  }

  /** Orbit horizontally through a full circle and limit vertical travel. Deltas are in radians. */
  look(game: Game, seat: Controls, dx: number, dy: number) {
    if (!dx && !dy) return
    this.bind(seat)
    this.orbit = wrap(this.orbit - dx)
    this.elevation = this.limit(this.tilt + this.elevation - dy) - this.tilt
    this.hold = settings.driver_look_hold_s
    this.apply(game)
  }

  /** Follow the shortest turn over dt seconds. Hold the chosen view indefinitely at rest. */
  advance(game: Game, seat: Controls, dt: number) {
    this.bind(seat)
    const car = seat.car
    const yaw = this.heading + this.orbit
    const pitch = this.limit(this.tilt + this.elevation)
    const follow = -Math.expm1(-dt / settings.driver_follow_s)
    this.heading = wrap(this.heading + wrap(car.yaw + Math.PI - this.heading) * follow)
    this.tilt = MathUtils.lerp(this.tilt, roadPitch(car), follow)
    const elapsed = Math.max(0, dt - this.hold)
    this.hold = Math.max(0, this.hold - dt)
    if (elapsed && car.speed > settings.stopped_mps) {
      const retain = Math.exp(-elapsed / settings.driver_return_s)
      this.orbit *= retain
      this.elevation *= retain
    }
    this.apply(game)
    this.yawStep = wrap(game.yaw - yaw)
    this.pitchStep = game.pitch - pitch
  }

  private limit(pitch: number) {
    return MathUtils.clamp(pitch, -settings.driver_look_down_rad, settings.driver_look_up_rad)
  }

  private apply(game: Game) {
    game.yaw = wrap(this.heading + this.orbit)
    game.pitch = this.limit(this.tilt + this.elevation)
  }
}
