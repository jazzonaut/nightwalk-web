// First-person camera height, orientation and field of view, including the eased transition
// into and out of the overhead (bird's-eye) inspection view.

import { Euler, MathUtils, Quaternion } from 'three'

import { gameplay, physics } from './config.ts'

const { view_modes: viewModes } = gameplay
const { body, flight } = physics
const { clamp, degToRad } = MathUtils

/** Standing eye height in metres above the player's feet. */
export const eyeHeight = body.origin_height + body.head_offset

/** Scratch rotation reused when aiming. */
const scratchEuler = new Euler()

/**
 * Camera relative to the player's feet. Heights are in metres, angles in radians and the
 * field of view in degrees. Overhead inspection never rotates the walking body.
 */
export class PlayerCamera {
  fov = flight.base_fov

  /** True once the overhead view is requested, including while easing into it. */
  overhead = false

  /** Camera height above the feet in metres. */
  height = eyeHeight

  orientation = new Quaternion()

  /** Height and orientation at the previous step, for render interpolation. */
  previousHeight = eyeHeight
  previousOrientation = new Quaternion()

  private start = new Quaternion()

  private target = new Quaternion()

  private fromHeight = eyeHeight

  /** Overhead height above the body origin in metres, changed by zoom. */
  private zoomHeight = viewModes.birds_eye_height

  private yaw = 0

  private pitch = 0

  /** Seconds since the last toggle; Infinity before the first. */
  private elapsed = Infinity

  /** True while overhead or still easing back to first person. */
  get locked() {
    return this.overhead || this.elapsed < viewModes.birds_eye_transition_duration
  }

  /** Switches between first person and overhead, starting from the player's yaw and pitch. */
  toggle(yaw: number, pitch: number) {
    if (!this.locked) this.orientation.setFromEuler(new Euler(pitch, yaw, 0, 'YXZ'))
    this.overhead = !this.overhead
    this.previousHeight = this.height
    this.previousOrientation.copy(this.orientation)
    this.start.copy(this.orientation)
    this.fromHeight = this.height
    this.elapsed = 0
    this.yaw = yaw
    this.pitch = this.overhead ? degToRad(viewModes.birds_eye_pitch_degrees) : pitch
    this.zoomHeight = viewModes.birds_eye_height
    this.aim()
  }

  private aim() {
    this.target.setFromEuler(scratchEuler.set(this.pitch, this.yaw, 0, 'YXZ'))
  }

  /** Turns the overhead view by a mouse delta once the transition has finished. */
  look(dx: number, dy: number) {
    if (!this.overhead || this.elapsed < viewModes.birds_eye_transition_duration) return
    this.yaw -= dx * viewModes.birds_eye_look_sensitivity
    this.pitch = clamp(
      this.pitch - dy * viewModes.birds_eye_look_sensitivity,
      degToRad(viewModes.birds_eye_pitch_min_degrees),
      degToRad(viewModes.birds_eye_pitch_max_degrees),
    )
    this.aim()
    this.orientation.copy(this.target)
    this.previousOrientation.copy(this.target)
  }

  /** Raises or lowers the overhead height by wheel steps. */
  zoom(step: number) {
    this.zoomHeight = clamp(
      this.zoomHeight + step * viewModes.birds_eye_zoom_step,
      viewModes.birds_eye_min_height,
      viewModes.birds_eye_max_height,
    )
  }

  /** Eases the transition, then follows zoom changes at a capped speed. */
  update(dt: number) {
    if (!this.locked) return
    this.previousHeight = this.height
    this.previousOrientation.copy(this.orientation)
    const end = this.overhead ? body.origin_height + this.zoomHeight : eyeHeight
    const duration = viewModes.birds_eye_transition_duration
    if (this.elapsed < duration) {
      this.elapsed += dt
      const t = MathUtils.smoothstep(this.elapsed, 0, duration)
      this.height = MathUtils.lerp(this.fromHeight, end, t)
      this.orientation.slerpQuaternions(this.start, this.target, t)
    } else {
      const step = viewModes.birds_eye_zoom_speed * dt
      this.height += clamp(end - this.height, -step, step)
    }
  }

  /** Widens the field of view with flight speed in m/s when dynamic FOV is enabled. */
  updateFov(dt: number, speed: number) {
    const factor = Math.min(1, speed / (flight.speed * flight.sprint_multiplier))
    this.fov = MathUtils.lerp(
      this.fov,
      flight.base_fov + (flight.dynamic_fov ? flight.max_fov_increase * factor : 0),
      Math.min(1, dt * flight.fov_lerp_speed),
    )
  }
}
