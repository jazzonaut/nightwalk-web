// One city deformation for the direct, reflected and spectral cameras.
import type { Room } from '../core/interior.ts'
import type { World } from '../core/world.ts'
import * as T from 'three'
import { CourtSurface, courtBase, courtHalfWidth } from './court-surface.ts'
import { courtKit } from '../core/sky-courts.ts'
import { StreetSurface } from './street-surface.ts'
import { streetElevation } from '../core/street-elevation.ts'
import { gameplay, worldgen } from '../core/config.ts'
import shader from './shaders/fold.glsl?raw'

const cfg = gameplay.powers
// The interpolation footprint and every lot sharing an anchor must fit in the basin.
const flatRadius = Math.max(0, worldgen.relief.downtown_radius_m - worldgen.roads.major_spacing)
const flatSquared = flatRadius ** 2
const foldVertex = shader
  .replaceAll('COURT_SPAN', worldgen.roads.major_spacing.toFixed(6))
  .replaceAll('COURT_WIDTH', courtHalfWidth.toFixed(6))
  .replaceAll('COURT_BASE', courtBase.toFixed(6))
  .replaceAll('COURT_KERB', courtKit.pierBase.toFixed(6))
  .replace('FLAT_SQUARED', flatSquared.toFixed(5))
  .replace('SUMMIT_SCALE', (Math.max(1, worldgen.relief.summit_m) / 257).toFixed(10))
  .replace('FOLD_ROAD_Y', worldgen.roads.road_height.toFixed(6))
  .replace('FOLD_PI', Math.PI.toString())

/** Curvature follows camera yaw. Simulation, shadow maps and sky stay in flat space. */
export class CityFold {
  private streets = new StreetSurface()
  readonly courts = new CourtSurface()
  private roomFootprint = { value: new T.Vector4(1, 1, -1, -1) }
  private roomLevel = { value: new T.Vector2() }

  /** Use the same door elevation for the shell, indoor actors and pavement cut in both views. */
  setRoom(room?: Room) {
    const bounds = this.roomFootprint.value
    if (!room) {
      bounds.set(1, 1, -1, -1)
      this.roomLevel.value.set(0, 0)
      return
    }
    const { door, inwardX: dx, inwardZ: dz, left, right, depth } = room
    const x0 = door.x + left * dz,
      z0 = door.z - left * dx
    const x1 = door.x + right * dz + depth * dx,
      z1 = door.z - right * dx + depth * dz
    bounds.set(Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1))
    this.roomLevel.value.set(streetElevation(door.x, door.z), room.height)
  }
  private uniform = { value: new T.Vector4(0, 0, 0, cfg.fold_start_m) }
  private materials = new WeakSet<T.Material>()
  private forward = new T.Vector3()
  private eye = new T.Vector3()
  private bounds = new T.Sphere()

  /** Absolute altitude in metres of local y=0 for both cameras. */
  get eyeDatum() {
    return this.streets.origin.value.z
  }

  get fogScale() {
    return T.MathUtils.lerp(1, cfg.fold_fog_scale, this.uniform.value.z * cfg.fold_radius_m)
  }

  get active() {
    return this.uniform.value.z > 0
  }

  /** Update once per frame from the physical eye and the reversible 0–1 ramp. */
  update(camera: T.Camera, phase: number, world?: World, door?: { x: number; z: number }) {
    this.eye.copy(camera.position)
    this.streets.update(this.eye, world)
    if (world) {
      this.courts.update(world.courts, this.eye.x, this.eye.z)
      const origin = this.streets.origin.value
      origin.z = this.courts.eyeDatum(this.eye.x, this.eye.y, this.eye.z, origin.z)
    }
    if (door) this.streets.origin.value.z = streetElevation(door.x, door.z)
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
      program.uniforms.roomFootprint = this.roomFootprint
      program.uniforms.roomLevel = this.roomLevel
      program.uniforms.cityFold = this.uniform
      program.uniforms.courtLevels = this.courts.texture
      program.uniforms.courtOrigin = this.courts.origin
      program.uniforms.streetDatum = this.streets.texture
      program.uniforms.terraces = this.streets.terrace
      program.uniforms.parcelGrid = this.streets.limits
      program.uniforms.streetGrid = this.streets.origin
      program.fragmentShader = '#define CITY_RELIEF\n' + program.fragmentShader
      program.vertexShader =
        program.vertexShader.replace(/void\s+main\s*\(/, 'void flatCityVertex(') + '\n' + foldVertex
    }
  }

  /** Conservative sphere in drawn space, reused immediately by the two frustum tests. */
  transform(source: T.Sphere) {
    const { x, z: curvature, y: z, w: start } = this.uniform.value
    const sphere = this.bounds.copy(source)
    const p = sphere.center
    if (
      !this.active &&
      this.streets.origin.value.z === 0 &&
      p.x * p.x + p.z * p.z < flatSquared &&
      Math.hypot(p.x, p.z) + sphere.radius < flatRadius
    )
      return sphere
    const ground = streetElevation(p.x, p.z)
    // Keep both the surrounding buildings and the displaced court visible.
    const delta = this.courts.datum(p.x, p.y, p.z, ground) - ground
    p.y += ground + delta / 2 - this.streets.origin.value.z
    sphere.radius += Math.abs(delta) / 2
    // A slope can move the far side of the object by at most its horizontal
    // radius times the terrain gradient. Both axes can slope simultaneously.
    sphere.radius *= 1 + Math.SQRT2 * worldgen.relief.max_grade
    if (!this.active) return sphere
    const run = (p.x - this.eye.x) * x + (p.z - this.eye.z) * z - start
    if (run <= -sphere.radius) return sphere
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
