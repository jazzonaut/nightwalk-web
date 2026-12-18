import { Euler, MathUtils, Quaternion } from 'three'
import { gameplay, physics } from './config.ts'
const { view_modes: v } = gameplay
const { body, flight } = physics
const { clamp, degToRad } = MathUtils
export const eyeHeight = body.origin_height + body.head_offset

/** Relative to the player's feet. Overhead inspection never rotates the walking body. */
export class PlayerCamera {
  fov = flight.base_fov
  overhead = false
  height = eyeHeight
  orientation = new Quaternion()
  previousHeight = eyeHeight
  previousOrientation = new Quaternion()
  private start = new Quaternion()
  private target = new Quaternion()
  private fromHeight = eyeHeight
  private zoomHeight = v.birds_eye_height
  private yaw = 0
  private pitch = 0
  private elapsed = Infinity
  get locked() {
    return this.overhead || this.elapsed < v.birds_eye_transition_duration
  }
  toggle(yaw: number, pitch: number) {
    if (!this.locked) this.orientation.setFromEuler(new Euler(pitch, yaw, 0, 'YXZ'))
    this.overhead = !this.overhead
    this.previousHeight = this.height
    this.previousOrientation.copy(this.orientation)
    this.start.copy(this.orientation)
    this.fromHeight = this.height
    this.elapsed = 0
    this.yaw = yaw
    this.pitch = this.overhead ? degToRad(v.birds_eye_pitch_degrees) : pitch
    this.zoomHeight = v.birds_eye_height
    this.aim()
  }
  private aim() {
    this.target.setFromEuler(new Euler(this.pitch, this.yaw, 0, 'YXZ'))
  }
  look(dx: number, dy: number) {
    if (!this.overhead || this.elapsed < v.birds_eye_transition_duration) return
    this.yaw -= dx * v.birds_eye_look_sensitivity
    this.pitch = clamp(
      this.pitch - dy * v.birds_eye_look_sensitivity,
      degToRad(v.birds_eye_pitch_min_degrees),
      degToRad(v.birds_eye_pitch_max_degrees),
    )
    this.aim()
    this.orientation.copy(this.target)
    this.previousOrientation.copy(this.target)
  }
  zoom(step: number) {
    this.zoomHeight = clamp(
      this.zoomHeight + step * v.birds_eye_zoom_step,
      v.birds_eye_min_height,
      v.birds_eye_max_height,
    )
  }
  update(dt: number) {
    if (!this.locked) return
    this.previousHeight = this.height
    this.previousOrientation.copy(this.orientation)
    const end = this.overhead ? body.origin_height + this.zoomHeight : eyeHeight
    const duration = v.birds_eye_transition_duration
    if (this.elapsed < duration) {
      this.elapsed += dt
      const t = MathUtils.smoothstep(this.elapsed, 0, duration)
      this.height = MathUtils.lerp(this.fromHeight, end, t)
      this.orientation.slerpQuaternions(this.start, this.target, t)
    } else {
      const step = v.birds_eye_zoom_speed * dt
      this.height += clamp(end - this.height, -step, step)
    }
  }
  updateFov(dt: number, speed: number) {
    const factor = Math.min(1, speed / (flight.speed * flight.sprint_multiplier))
    this.fov = MathUtils.lerp(
      this.fov,
      flight.base_fov + (flight.dynamic_fov ? flight.max_fov_increase * factor : 0),
      Math.min(1, dt * flight.fov_lerp_speed),
    )
  }
}
