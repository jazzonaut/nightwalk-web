import * as T from 'three'
import { core } from '../core/config.ts'
import { Rng } from '../core/seed.ts'
import fragmentShader from './shaders/sky.glsl?raw'
const c = core.sky_effects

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
  private aurora = { value: c.aurora_enabled }
  constructor() {
    const uniforms: Record<string, T.IUniform> = { time: this.clock }
    for (const [key, value] of Object.entries(c)) {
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
  prepare(renderer: T.WebGLRenderer, scene: T.Scene) {
    const previous = renderer.getRenderTarget()
    try {
      renderer.setRenderTarget(this.target)
      return renderer.compileAsync(this.quad, this.camera, scene)
    } finally {
      renderer.setRenderTarget(previous)
    }
  }
  invalidate() {
    this.tick = -1
  }
  update(renderer: T.WebGLRenderer, time: number) {
    const tick = Math.floor(time * 24)
    if (tick === this.tick && this.aurora.value === c.aurora_enabled) return
    this.aurora.value = c.aurora_enabled
    this.tick = tick
    this.clock.value = tick / 24
    const previous = renderer.getRenderTarget()
    renderer.setRenderTarget(this.target)
    renderer.render(this.quad, this.camera)
    renderer.setRenderTarget(previous)
  }
}

/** Godot's distant city ring follows the camera horizontally only. */
export function distantCity(shared: string, uniforms: Record<string, T.IUniform>) {
  const n = c.silhouettes_enabled ? c.silhouette_building_count : 0
  const buildings = new T.InstancedMesh(
    new T.BoxGeometry(),
    new T.ShaderMaterial({
      uniforms: { ...uniforms, silhouetteTint: { value: new T.Color(c.silhouette_color) } },
      vertexShader: `varying vec3 P;
 void main(){
 P=(instanceMatrix*vec4(position,1.)).xyz;
 P.xz+=cameraPosition.xz;
 gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
 }`,
      fragmentShader:
        shared +
        `uniform vec3 silhouetteTint;
 void main(){gl_FragColor=vec4(backdrop(normalize(P-cameraPosition),silhouetteTint,.065),1.);}`,
    }),
    n,
  )
  const r = new Rng(42),
    matrix = new T.Matrix4(),
    scale = new T.Vector3()
  for (let i = 0; i < n; i++) {
    const ring = r.double()
    const radius = T.MathUtils.lerp(c.silhouette_inner_radius, c.silhouette_outer_radius, ring)
    const angle = (i / n) * Math.PI * 2 + (r.double() - 0.5) * 0.03
    const w = r.range(c.silhouette_min_width, c.silhouette_max_width),
      d = r.range(c.silhouette_min_width, c.silhouette_max_width)
    let height = r.range(c.silhouette_min_height, c.silhouette_max_height)
    height *= 1 + Math.max(0, 1 - ring / 0.4) * (c.silhouette_inner_edge_height_boost - 1)
    let factor = 1
    if (r.double() < c.silhouette_tower_chance) {
      height *= r.range(c.silhouette_tower_height_min, c.silhouette_tower_height_max)
      factor *= c.silhouette_tower_width_mult
    }
    if (r.double() < c.silhouette_spire_chance) {
      height *= c.silhouette_spire_height_mult
      factor *= c.silhouette_spire_width_mult
    }
    matrix
      .makeRotationY(-angle - Math.PI - (r.double() - 0.5) * 0.5)
      .scale(scale.set(w * factor, height + 120, d * factor))
    buildings.setMatrixAt(
      i,
      matrix.setPosition(Math.cos(angle) * radius, height / 2 - 60, Math.sin(angle) * radius),
    )
  }
  buildings.frustumCulled = false
  buildings.renderOrder = 2
  return buildings
}
