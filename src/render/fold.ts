// One city deformation for the direct, reflected and spectral cameras.
import * as T from 'three'
import { gameplay, worldgen } from '../core/config.ts'
import shader from './shaders/fold.glsl?raw'

const cfg = gameplay.powers
const foldVertex = shader
  .replace('FOLD_ROAD_Y', worldgen.roads.road_height.toFixed(6))
  .replace('FOLD_PI', Math.PI.toString())

/** Curvature follows camera yaw. Simulation, shadow maps and sky stay in flat space. */
export class CityFold {
  private uniform = { value: new T.Vector4(0, 0, 0, cfg.fold_start_m) }
  private materials = new WeakSet<T.Material>()
  private forward = new T.Vector3()
  private eye = new T.Vector3()
  private bounds = new T.Sphere()

  get fogScale() {
    return T.MathUtils.lerp(1, cfg.fold_fog_scale, this.uniform.value.z * cfg.fold_radius_m)
  }

  get active() {
    return this.uniform.value.z > 0
  }

  /** Update once per frame from the physical eye and the reversible 0–1 ramp. */
  update(camera: T.Camera, phase: number) {
    this.eye.copy(camera.position)
    const direction = camera.getWorldDirection(this.forward)
    direction.y = 0
    direction.normalize()
    this.uniform.value.set(
      direction.x,
      direction.z,
      T.MathUtils.smoothstep(phase, 0, 1) / cfg.fold_radius_m,
      cfg.fold_start_m,
    )
  }

  /** Include streamed children and meshes compiled before they join the scene. */
  attach(root: T.Object3D, sky?: T.Object3D) {
    root.traverse((object) => {
      if (object === sky) return
      object.addEventListener('childadded', this.added)
      const material = (object as T.Mesh).material
      if (Array.isArray(material)) material.forEach((m) => this.install(m))
      else if (material) this.install(material)
    })
  }

  private added = (event: { child: T.Object3D }) => this.attach(event.child)

  private install(material: T.Material) {
    if (this.materials.has(material)) return
    this.materials.add(material)
    const compile = material.onBeforeCompile
    const key = material.customProgramCacheKey()
    material.customProgramCacheKey = () => key + '-city-fold'
    material.onBeforeCompile = (program, renderer) => {
      compile.call(material, program, renderer)
      program.uniforms.cityFold = this.uniform
      program.vertexShader =
        program.vertexShader.replace(/void\s+main\s*\(/, 'void flatCityVertex(') + '\n' + foldVertex
    }
  }

  /** Conservative sphere in drawn space, reused immediately by the two frustum tests. */
  transform(source: T.Sphere) {
    const { x, z: curvature, y: z, w: start } = this.uniform.value
    const sphere = this.bounds.copy(source)
    const p = sphere.center
    const run = (p.x - this.eye.x) * x + (p.z - this.eye.z) * z - start
    if (run <= -source.radius) return source
    const radius = 1 / curvature
    const height = p.y - worldgen.roads.road_height
    // Bound the arc, height and the extra compression of tall towers.
    const extra = Math.max(0, height + source.radius - radius / 2)
    sphere.radius *= 2 + (extra + Math.max(0, source.radius - height)) * curvature
    if (run <= 0) return sphere
    const angle = Math.min(Math.PI, run * curvature)
    const returning = Math.max(0, run - Math.PI * radius)
    const excess = Math.max(0, height - radius / 2)
    const arm = height - excess + excess / (1 + 2 * excess * curvature)
    const shift = (radius - arm) * Math.sin(angle) - run - returning
    const cosine = Math.cos(angle)
    const upright = Math.max(0, cosine)
    p.x += x * shift
    p.z += z * shift
    p.y += (radius - arm) * (1 - cosine) - (height - arm) * (1 - upright * upright)
    return sphere
  }
}
