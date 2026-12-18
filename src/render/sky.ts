/**
 * The sky: a cached aurora and light-pollution map shared by both cameras,
 * and the ring of distant city silhouettes on the horizon.
 */

import * as T from 'three'

import { core } from '../core/config.ts'
import { Rng } from '../core/seed.ts'

import fragmentShader from './shaders/sky.glsl?raw'

const skyEffects = core.sky_effects

/** Refresh rate of the cached sky map, in frames per second of game time. */
const skyMapRate = 24

/** Seed for the distant skyline, independent of the world seed. */
const skylineSeed = 42

/** Each silhouette box extends this far in metres below the ground. */
const skylineFooting = 120

/** Render the slow-moving curtains once for the entire horizon. Both cameras
 * (main and mirrored) sample this map. Lightning stays at full frame rate. */
export class SkyMap {
  target = new T.WebGLRenderTarget(768, 192, {
    type: T.HalfFloatType,
    depthBuffer: false,
    wrapS: T.RepeatWrapping,
  })
  private camera = new T.OrthographicCamera()
  private clock = { value: 0 }
  private quad: T.Mesh
  private tick = -1
  private aurora = { value: skyEffects.aurora_enabled }

  constructor() {
    const uniforms: Record<string, T.IUniform> = { time: this.clock }
    for (const [key, value] of Object.entries(skyEffects)) {
      if (key.startsWith('aurora_') || key.startsWith('light_pollution_'))
        uniforms[key] = { value: typeof value === 'string' ? new T.Color(value) : value }
    }
    uniforms.aurora_enabled = this.aurora
    this.quad = new T.Mesh(
      new T.PlaneGeometry(2, 2),
      new T.ShaderMaterial({
        uniforms,
        fragmentShader,
        vertexShader: 'varying vec2 tex;void main(){tex=uv;gl_Position=vec4(position.xy,0.,1.);}',
        depthTest: false,
        depthWrite: false,
      }),
    )
    this.quad.frustumCulled = false
  }

  /** Compile the sky map shader ahead of the first frame. */
  prepare(renderer: T.WebGLRenderer, scene: T.Scene) {
    const previous = renderer.getRenderTarget()
    try {
      renderer.setRenderTarget(this.target)
      return renderer.compileAsync(this.quad, this.camera, scene)
    } finally {
      renderer.setRenderTarget(previous)
    }
  }

  /** Force a redraw on the next update, for example after a context loss. */
  invalidate() {
    this.tick = -1
  }

  /** Redraw the map when its tick advances or the aurora setting changes. `time` in seconds. */
  update(renderer: T.WebGLRenderer, time: number) {
    const tick = Math.floor(time * skyMapRate)
    if (tick === this.tick && this.aurora.value === skyEffects.aurora_enabled) return
    this.aurora.value = skyEffects.aurora_enabled
    this.tick = tick
    this.clock.value = tick / skyMapRate
    const previous = renderer.getRenderTarget()
    renderer.setRenderTarget(this.target)
    renderer.render(this.quad, this.camera)
    renderer.setRenderTarget(previous)
  }
}

/**
 * Godot's distant city ring follows the camera horizontally only. `shared`
 * is the city atmosphere prelude that provides the `backdrop` function.
 */
export function distantCity(atmosphereShader: string, uniforms: Record<string, T.IUniform>) {
  const count = skyEffects.silhouettes_enabled ? skyEffects.silhouette_building_count : 0
  const buildings = new T.InstancedMesh(
    new T.BoxGeometry(),
    new T.ShaderMaterial({
      uniforms: {
        ...uniforms,
        silhouetteTint: { value: new T.Color(skyEffects.silhouette_color) },
      },
      vertexShader: `varying vec3 P;
 void main(){
 P=(instanceMatrix*vec4(position,1.)).xyz;
 P.xz+=cameraPosition.xz;
 gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
 }`,
      fragmentShader:
        atmosphereShader +
        `uniform vec3 silhouetteTint;
 void main(){gl_FragColor=vec4(backdrop(normalize(P-cameraPosition),silhouetteTint,.065),1.);}`,
    }),
    count,
  )

  // Keep the order of random draws below. It defines the seeded skyline.
  const rng = new Rng(skylineSeed),
    matrix = new T.Matrix4(),
    scale = new T.Vector3()
  for (let i = 0; i < count; i++) {
    // Position across the ring from 0 (inner edge) to 1 (outer edge).
    const ring = rng.double()
    const radius = T.MathUtils.lerp(
      skyEffects.silhouette_inner_radius,
      skyEffects.silhouette_outer_radius,
      ring,
    )
    const angle = (i / count) * Math.PI * 2 + (rng.double() - 0.5) * 0.03
    const width = rng.range(skyEffects.silhouette_min_width, skyEffects.silhouette_max_width),
      depth = rng.range(skyEffects.silhouette_min_width, skyEffects.silhouette_max_width)
    let height = rng.range(skyEffects.silhouette_min_height, skyEffects.silhouette_max_height)
    // Boost the inner 40% of the ring towards the configured edge height.
    height *= 1 + Math.max(0, 1 - ring / 0.4) * (skyEffects.silhouette_inner_edge_height_boost - 1)
    let widthScale = 1
    if (rng.double() < skyEffects.silhouette_tower_chance) {
      height *= rng.range(
        skyEffects.silhouette_tower_height_min,
        skyEffects.silhouette_tower_height_max,
      )
      widthScale *= skyEffects.silhouette_tower_width_mult
    }
    if (rng.double() < skyEffects.silhouette_spire_chance) {
      height *= skyEffects.silhouette_spire_height_mult
      widthScale *= skyEffects.silhouette_spire_width_mult
    }
    // The box spans from skylineFooting below the ground up to `height`.
    matrix
      .makeRotationY(-angle - Math.PI - (rng.double() - 0.5) * 0.5)
      .scale(scale.set(width * widthScale, height + skylineFooting, depth * widthScale))
    buildings.setMatrixAt(
      i,
      matrix.setPosition(
        Math.cos(angle) * radius,
        height / 2 - skylineFooting / 2,
        Math.sin(angle) * radius,
      ),
    )
  }
  buildings.frustumCulled = false
  buildings.renderOrder = 2
  return buildings
}
