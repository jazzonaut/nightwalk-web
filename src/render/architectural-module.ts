// Stream Blender castings into a shared instanced batch. Distant geometry remains
// authoritative until both the mesh and the corresponding light atlas are ready.
import * as T from 'three'
import type { CameraVolumes } from './visibility.ts'
import { scenery } from '../core/config.ts'
import { Batch } from './batch.ts'
import { atmosphereCore } from './city-shaders.ts'
import finish from './shaders/finish.glsl?raw'
import surface from './shaders/architectural-finish.glsl?raw'
import vertexShader from './shaders/architectural-module.vert.glsl?raw'
import fragment from './shaders/architectural-module.frag.glsl?raw'

const tint = new T.Color(),
  centre = new T.Vector3()
const transform = new T.Matrix4(),
  bounds = new T.Box3()

/** One GLB primitive with instanced attachments and a complementary dithered fallback. */
export class ArchitecturalModule {
  private batch?: Batch
  private frameTime = 0
  private started = false
  private readyAt = 0
  constructor(
    private scene: T.Scene,
    private uniforms: Record<string, T.IUniform>,
    private url: string,
    private light?: string,
    private salon = false,
  ) {}

  private async load() {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js')
    const [asset, map] = await Promise.all([
      new GLTFLoader().loadAsync(this.url),
      this.light ? new T.TextureLoader().loadAsync(this.light) : null,
    ])
    const mesh = asset.scene.children[0]
    if (
      !(mesh instanceof T.Mesh) ||
      !mesh.geometry.attributes.uv1 ||
      !mesh.geometry.attributes.color
    )
      throw Error('Missing architectural surface channels')
    if (map) {
      map.colorSpace = T.SRGBColorSpace
      map.flipY = false
      map.anisotropy = 4
    }
    const material = new T.ShaderMaterial({
      uniforms: { ...this.uniforms, irradiance: { value: map } },
      defines: this.salon ? { BAKED: 1, SALON: 1 } : map ? { BAKED: 1 } : {},
      side: T.DoubleSide,
      vertexColors: true,
      vertexShader,
      fragmentShader: atmosphereCore + finish + surface + fragment,
    })
    mesh.geometry.computeBoundingBox()
    const batch = new Batch(this.scene, mesh.geometry, 1, this.salon ? 64 : 1024, material)
    batch.name = mesh.name
    batch.visible = false
    this.batch = batch
    this.readyAt = performance.now()
    mesh.material.dispose()
  }
  /** Place a bay up to end metres away. Recessed inserts vanish edge-on behind their jambs. */
  put(matrix: T.Matrix4, eye: T.Vector3, end: number, recessed = false) {
    centre.setFromMatrixPosition(matrix).sub(eye)
    const distance = centre.length()
    if (distance >= end) return 0
    let facing = 1
    if (recessed) {
      // Local +Z is the unit wall normal. The street mirror has the same horizontal eye.
      const m = matrix.elements
      const outward = -(centre.x * m[8] + centre.z * m[10])
      if (outward <= 0) return 0
      facing = T.MathUtils.smoothstep(outward / distance, 0, 0.1)
    }
    const weight = facing * this.coverage(distance, end, 1)
    if (weight) this.batch!.putMatrix(matrix, tint.setRGB(weight, 1, 1))
    return weight
  }
  /** All trees on a ledge share one fallback mesh and switch together. */
  putGroup(matrices: T.Matrix4[], eye: T.Vector3, end: number) {
    let nearest = Infinity
    for (const matrix of matrices)
      nearest = Math.min(nearest, centre.setFromMatrixPosition(matrix).distanceToSquared(eye))
    const weight = this.coverage(Math.sqrt(nearest), end, matrices.length)
    if (weight)
      for (const matrix of matrices) this.batch!.putMatrix(matrix, tint.setRGB(weight, 1, 1))
    return weight
  }
  private coverage(distance: number, end: number, count: number) {
    if (distance >= end) return 0
    if (!this.started) {
      this.started = true
      void this.load().catch((error) => console.warn('Using procedural facade', this.url, error))
    }
    const batch = this.batch
    if (!batch || batch.count + count > batch.instanceMatrix.count) return 0
    return (
      (1 - T.MathUtils.smoothstep(distance, end * scenery.visibility.fade_start_fraction, end)) *
      T.MathUtils.smoothstep(
        this.frameTime - this.readyAt,
        0,
        1000 * scenery.indigo_tower.module_fade_seconds,
      )
    )
  }
  /** Compact after computing fallback weights and light spill so offscreen lights still illuminate the street. */
  flush(view: CameraVolumes) {
    const batch = this.batch
    if (!batch) return
    let visible = 0
    for (let i = 0; i < batch.count; i++) {
      batch.getMatrixAt(i, transform)
      bounds.copy(batch.geometry.boundingBox!).applyMatrix4(transform)
      if (!view.intersectsBox(bounds)) continue
      if (visible !== i) {
        batch.setMatrixAt(visible, transform)
        batch.instanceColor!.copyAt(visible, batch.instanceColor!, i)
      }
      visible++
    }
    batch.count = visible
    batch.flush()
  }
  /** Start a new camera pass after the prior frame has been rendered. */
  reset() {
    this.frameTime = performance.now()
    if (this.batch) this.batch.count = 0
  }
}
