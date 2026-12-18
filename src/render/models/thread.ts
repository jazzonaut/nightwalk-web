// Macro tracking shot. The world camera follows the simulated round. A separate lens
// keeps the spinning jacket and its wake legible as the main lens changes focal length.
import * as T from 'three'
import { blacklist as settings } from '../../core/config.ts'
import type { ShotReplay } from '../../core/shot-replay.ts'
import type { Blacklist } from '../../core/blacklist.ts'
import fragmentShader from '../shaders/thread.glsl?raw'

/** The launch opens wide, tightens on the sightline, then opens again near the roof. */
export function followRound(
  camera: T.PerspectiveCamera,
  range: Blacklist | ShotReplay,
  lag: number,
) {
  const entry = T.MathUtils.smoothstep(range.rideTime, 0, settings.thread_entry_s)
  const near =
    1 - T.MathUtils.smoothstep(range.remaining, 0, range.distance * settings.thread_brake_fraction)
  const span = Math.max(1 - entry, near * near)
  camera.fov = T.MathUtils.lerp(settings.thread_fov_deg, settings.thread_wide_deg, span)
  camera.position.copy(range.projectile).lerp(range.previous, lag)
  const direction = range.velocity
  camera.rotation.set(
    Math.asin(direction.y / direction.length()),
    Math.atan2(-direction.x, -direction.z),
    0,
    'YXZ',
  )
  camera.translateZ(settings.thread_wake_m)
}

// Axial profile in model units. Recessed base, jacket grooves, guidance collar and nose.
function jacket() {
  const profile = [
    [0, -1.57],
    [0.22, -1.57],
    [0.24, -1.54],
    [0.31, -1.54],
    [0.345, -1.57],
    [0.425, -1.57],
    [0.46, -1.5],
    [0.46, -1.38],
    [0.41, -1.35],
    [0.41, -1.27],
    [0.46, -1.24],
    [0.46, -1.13],
    [0.45, -1.11],
    [0.45, -0.83],
    [0.46, -0.81],
    [0.46, -0.65],
    [0.42, -0.61],
    [0.42, -0.49],
    [0.46, -0.46],
    [0.46, 0.32],
    [0.44, 0.55],
    [0.37, 0.84],
    [0.265, 1.13],
    [0.115, 1.42],
    [0.04, 1.55],
    [0, 1.57],
  ]
  return new T.LatheGeometry(
    profile.map(([radius, y]) => new T.Vector2(radius, y)),
    80,
  )
}

/** Reused close-up mesh and luminous filaments, composited in display space. */
export class Thread {
  private scene = new T.Scene()
  private camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 20)
  private group = new T.Group()
  private round = new T.Mesh(
    jacket(),
    new T.ShaderMaterial({
      uniforms: { clock: { value: 0 } },
      vertexShader: `varying vec3 N,P;
    void main(){
      P=position;
      N=normalMatrix*normal;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
    }`,
      fragmentShader,
    }),
  )

  constructor() {
    this.scene.add(this.group)
    this.group.add(this.round)
    this.camera.position.z = 10
    // Two tapered spirals trail the collar, fading out towards the edge of the frame.
    const points = new Float32Array(2 * 100 * 3)
    const colors = new Float32Array(points.length)
    const indices: number[] = []
    for (let i = 0; i < 100; i++) {
      const t = i / 99
      for (let side = 0; side < 2; side++) {
        const radius = 0.48 + t * 0.6 + side * 0.05 * (1 - t)
        const offset = 6 * i + 3 * side
        points.set([Math.sin(t * 13) * radius, -0.54 - t * 7, Math.cos(t * 13) * radius], offset)
        colors.set([0.09 * (1 - t), 0.76 * (1 - t), 0.98 * (1 - t)], offset)
      }
      const a = i * 2
      if (i) indices.push(a - 2, a - 1, a, a, a - 1, a + 1)
    }
    const spiral = new T.BufferGeometry()
    spiral.setAttribute('position', new T.BufferAttribute(points, 3))
    spiral.setAttribute('color', new T.BufferAttribute(colors, 3))
    spiral.setIndex(indices)
    const ribbon = new T.Mesh(
      spiral,
      new T.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        blending: T.AdditiveBlending,
        depthWrite: false,
        side: T.DoubleSide,
        toneMapped: false,
      }),
    )
    this.round.add(ribbon)
    const second = ribbon.clone()
    second.rotation.y = Math.PI
    this.round.add(second)
  }

  /** Compose the tracking close-up while the main renderer has auto-clear disabled. */
  draw(renderer: T.WebGLRenderer, aspect: number, range: Blacklist | ShotReplay) {
    const entry = T.MathUtils.smoothstep(range.rideTime, 0, settings.thread_entry_s)
    const x = range.bank.x / settings.thread_turn_rad,
      y = range.bank.y / settings.thread_turn_rad
    this.camera.left = -aspect
    this.camera.right = aspect
    this.camera.updateProjectionMatrix()
    this.group.position.set(
      -Math.min(aspect, 1) * (0.37 - 0.09 * entry) - x * 0.12,
      -0.26 - 0.16 * entry - y * 0.12,
      0,
    )
    this.group.scale.setScalar((0.31 - 0.125 * entry) * Math.min(1, aspect))
    this.group.rotation.set(
      -0.32 - 0.42 * entry - y * 0.22,
      0,
      -1.28 + 0.55 * entry + x * 0.32,
      'ZXY',
    )
    this.round.rotation.y = range.rideTime * 9
    this.round.material.uniforms.clock.value = range.rideTime
    renderer.clearDepth()
    renderer.render(this.scene, this.camera)
  }
}
