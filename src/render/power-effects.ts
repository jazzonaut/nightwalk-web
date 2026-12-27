// Composite the gravitational lens and a depth-independent scan of city instances.
import * as T from 'three'
import type { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { core, gameplay, physics, roadTraffic, tools } from '../core/config.ts'
import type { Game } from '../core/game.ts'
import { hall } from '../core/skywalks.ts'
import { Batch } from './batch.ts'
import type { View } from './view.ts'
import { bodyStyles } from './motor-models.ts'
import vertexShader from './shaders/spectral.vert.glsl?raw'
import fragmentShader from './shaders/spectral.frag.glsl?raw'
import wallField from './shaders/wall-run.glsl?raw'
import kineticField from './shaders/kinesis.glsl?raw'
import field from './shaders/powers.glsl?raw'

const up = new T.Vector3(0, 1, 0)
const cfg = gameplay.powers
const vehicles = [...Object.keys(roadTraffic.fleet), ...bodyStyles, 'distant', 'cycle', 'robot']

/** Reuses the main pass's culled and interpolated instances, with its own depth for silhouettes. */
class Scan {
  readonly target = new T.WebGLRenderTarget(1, 1)
  readonly scene = new T.Scene()
  private clear = new T.Color()
  private copies = new Map<T.InstancedMesh, T.InstancedMesh>()
  private lines = new T.InstancedBufferGeometry()
  private uniforms = {
    scanOrigin: { value: new T.Vector3() },
    scanRange: { value: cfg.scan_range_m },
    scanPhase: { value: 0 },
    clockTime: { value: 0 },
  }
  private vehicle = this.material(0x10edff)
  private human = this.material(0xff9546)
  private routeTint = new T.Color(0xff50da)
  private routeMaterial = this.material(0xff50da)
  private routes = new Batch(this.scene, new T.BoxGeometry(), 1, 6144, this.routeMaterial)
  private a = new T.Vector3()
  private b = new T.Vector3()

  private drawRoutes(game: Game) {
    const { front, lift, car, ceiling } = hall
    const batch = this.routes
    batch.count = 0
    // Thin illuminated rails mark the shaft and each landing.
    for (const station of game.world.skywalks) {
      const x = station.x + lift,
        z = station.z + front
      const top = station.levels[3] + ceiling
      for (const side of [-car, car]) {
        batch.link(this.a.set(x + side, 0, z), this.b.set(x + side, top, z), 0.09, this.routeTint)
      }
      for (const y of station.levels)
        batch.link(this.a.set(x - car, y, z), this.b.set(x + car, y, z), 0.12, this.routeTint)
    }
    for (const line of game.cables)
      for (let i = 1; i < line.length; i++) batch.link(line[i - 1], line[i], 0.12, this.routeTint)
    batch.flush()
  }

  private material(color: number, frame = false) {
    return new T.ShaderMaterial({
      vertexShader,
      fragmentShader,
      defines: frame ? { FRAME: 1 } : {},
      uniforms: { ...this.uniforms, tint: { value: new T.Color(color) } },
      transparent: frame,
      depthWrite: !frame,
      blending: frame ? T.AdditiveBlending : T.NormalBlending,
    })
  }

  constructor(walls: T.InstancedMesh) {
    this.vehicle.defines.RIGID_GRADE = 1
    const edges = new T.EdgesGeometry(walls.geometry)
    this.lines.setAttribute('position', edges.getAttribute('position'))
    this.lines.setAttribute('frame', walls.instanceMatrix)
    const frame = new T.LineSegments(this.lines, this.material(0x3497dc, true))
    frame.frustumCulled = false
    this.scene.add(frame)
  }

  private show(batch: T.InstancedMesh, material: T.ShaderMaterial) {
    if (!batch.count || !batch.visible) return
    let mesh = this.copies.get(batch)
    if (!mesh) {
      // Share the complete pedestrian rig, including shoes, hats and solved ragdolls.
      if (material === this.human && batch.material instanceof T.ShaderMaterial) {
        const source = batch.material
        material = this.material(0xff9546)
        material.vertexShader = source.vertexShader
        material.vertexColors = source.vertexColors
        material.side = source.side
        material.defines = { ...source.defines, SPECTRAL: 1 }
        if (source.uniforms.jointFrames) material.uniforms.jointFrames = source.uniforms.jointFrames
      }
      mesh = new T.InstancedMesh(batch.geometry, material, 0)
      mesh.instanceMatrix = batch.instanceMatrix
      mesh.instanceColor = batch.instanceColor
      mesh.frustumCulled = false
      this.scene.add(mesh)
      this.copies.set(batch, mesh)
    }
    mesh.count = batch.count
    mesh.visible = true
  }

  draw(view: View, game: Game, people?: readonly T.InstancedMesh[]) {
    const { renderer, camera } = view
    this.uniforms.scanPhase.value = game.powers.scan
    this.uniforms.scanOrigin.value.copy(game.powers.origin)
    this.uniforms.clockTime.value = game.time
    this.lines.instanceCount = view.city.walls.count
    this.drawRoutes(game)
    for (const mesh of this.copies.values()) mesh.visible = false
    for (const name of vehicles) {
      const batch = view.motors.pools.get(name)
      if (batch) this.show(batch, this.vehicle)
    }
    if (people) for (const batch of people) this.show(batch, this.human)
    const canvas = renderer.domElement
    this.target.setSize(canvas.width, canvas.height)
    const previous = renderer.getRenderTarget()
    const alpha = renderer.getClearAlpha()
    renderer.getClearColor(this.clear)
    try {
      renderer.setRenderTarget(this.target)
      renderer.setClearColor(0, 0)
      renderer.clear()
      renderer.render(this.scene, camera)
    } finally {
      renderer.setClearColor(this.clear, alpha)
      renderer.setRenderTarget(previous)
    }
  }
}

/** Switch to a cached grading shader only when at least one ability is visible. */
export class PowerEffects {
  private scan?: Scan
  private plain: T.ShaderMaterial
  private enhanced: T.ShaderMaterial
  private position = new T.Vector3()

  constructor(grade: ShaderPass) {
    this.plain = grade.material
    Object.assign(grade.uniforms, {
      fieldDepth: { value: null },
      signatures: { value: null },
      wallMotion: { value: new T.Vector4(0, 0, 0, 0) },
      wallReach: { value: physics.wall_run.offset_m },
      wallBank: { value: new T.Vector2(1, 0) },
      wallArc: { value: new T.Vector4() },
      wallFoot: { value: new T.Vector3() },
      wallNormal: { value: new T.Vector3() },
      wallForward: { value: new T.Vector3() },
      wallStart: { value: new T.Vector3() },
      tether: { value: new T.Vector4(0, 0, 0, 0) },
      kinetics: { value: new T.Vector4(0, 0, 0, 0) },
      travel: { value: new T.Vector4(0, 0, 0, 0) },
      kineticOrigin: { value: new T.Vector3() },
      lens: { value: new T.Vector4() },
      fieldTime: { value: new T.Vector4() },
      wellCentre: { value: new T.Vector3() },
      wellRadius: { value: cfg.well_radius_m },
      scanRange: { value: cfg.scan_range_m },
      scanOrigin: { value: new T.Vector3() },
      unproject: { value: new T.Matrix4() },
      eyePosition: { value: new T.Vector3() },
    })
    this.enhanced = new T.ShaderMaterial({
      uniforms: grade.uniforms,
      defines: this.plain.defines,
      depthTest: false,
      depthWrite: false,
      vertexShader: this.plain.vertexShader,
      fragmentShader: this.plain.fragmentShader
        .replace('// POWER_FUNCTIONS', kineticField + '\n' + wallField + '\n' + field)
        .replace('// POWER_COMPOSITE', 'color=powerColor(color);'),
    })
  }

  private kinesis(view: View, game: Game) {
    const u = view.grade.uniforms,
      camera = view.camera
    const k = game.kinesis
    const blink = k.gesture === 'blink' ? k.pulse : 0
    const reverse = k.rewinding ? 1 : k.gesture === 'rewind' ? k.pulse : 0
    u.travel.value.set(
      blink,
      reverse,
      k.seconds / tools.kinesis.rewind_s,
      Number(core.graphics.speed_effects),
    )
    u.kinetics.value.set(
      k.clock,
      Number(k.holding),
      k.pulse,
      Number(k.gesture === 'throw' || k.gesture === 'ledge'),
    )
    const tether = u.tether.value
    tether.set(0, 0, 0, 0)
    if (!k.holding && (!k.pulse || blink || reverse)) return
    const centre = k.holding ? k.centre : k.source
    u.kineticOrigin.value.copy(centre)
    const p = this.position.copy(centre).applyMatrix4(camera.matrixWorldInverse)
    const depth = -p.z
    if (depth <= camera.near) return
    p.applyMatrix4(camera.projectionMatrix)
    const crop = u.crop.value
    const metres = k.gesture === 'ledge' ? tools.kinesis.ledge_width_m / 2 : k.radius
    const radius = (metres * camera.projectionMatrix.elements[5]) / (2 * crop.y * depth)
    tether.set(
      0.5 + (0.5 * p.x) / crop.x,
      0.5 + (0.5 * p.y) / crop.y,
      T.MathUtils.clamp(radius, 0.045, 0.36),
      metres,
    )
  }

  update(view: View, game: Game, player: boolean, people?: readonly T.InstancedMesh[]) {
    const { grade, camera } = view
    const powers = game.powers
    const u = grade.uniforms
    const lens = u.lens.value as T.Vector4
    lens.set(0, 0, 0, 0)
    grade.material = this.plain
    u.travel.value.set(0, 0, 0, 0)
    const k = game.kinesis
    const run = game.wallRun
    u.wallMotion.value.set(0, 0, 0, 0)
    if (
      !player ||
      (!powers.active &&
        !powers.scan &&
        !k.holding &&
        !k.pulse &&
        !k.rewinding &&
        !run.strength &&
        !run.pulse)
    )
      return
    if (run.strength || run.pulse) {
      u.wallMotion.value.set(
        run.strength,
        run.kick ? 0 : run.pulse,
        run.kick ? run.pulse : 0,
        run.side,
      )
      u.wallBank.value.set(Math.cos(camera.rotation.z), Math.sin(camera.rotation.z))
      const wall = physics.wall_run
      // Convert vertical speed and gravity to height per metre of horizontal travel.
      u.wallArc.value.set(
        game.time,
        run.warning,
        wall.rise_mps / wall.speed_mps,
        (physics.movement.gravity * wall.gravity_fraction) / (2 * wall.speed_mps ** 2),
      )
      u.wallFoot.value.copy(run.foot)
      u.wallNormal.value.copy(run.normal)
      u.wallForward.value.copy(run.climbing ? up : run.along)
      u.wallStart.value.copy(run.origin)
    }
    this.kinesis(view, game)
    if (powers.active) {
      const p = this.position.copy(powers.centre).applyMatrix4(camera.matrixWorldInverse)
      const depth = -p.z
      if (depth > camera.near) {
        p.applyMatrix4(camera.projectionMatrix)
        const crop = u.crop.value
        const focal = camera.projectionMatrix.elements[5] / (2 * crop.y)
        lens.set(
          0.5 + (0.5 * p.x) / crop.x,
          0.5 + (0.5 * p.y) / crop.y,
          Math.min(0.18, (cfg.core_radius_m * focal) / depth) * powers.strength,
          depth,
        )
      }
    }
    if (powers.scan) {
      if (!this.scan) {
        this.scan = new Scan(view.city.walls)
        view.fold.attach(this.scan.scene)
      }
      this.scan.draw(view, game, people)
      u.signatures.value = this.scan.target.texture
    }
    u.fieldTime.value.set(
      powers.age,
      powers.scan,
      powers.strength,
      Math.max(0, 1 - powers.remaining / cfg.collapse_s),
    )
    u.wellCentre.value.copy(powers.centre)
    u.scanOrigin.value.copy(powers.origin)
    u.eyePosition.value.copy(camera.position)
    u.unproject.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse)
    u.fieldDepth.value = view.antiAlias.sceneDepth
    grade.material = this.enhanced
  }
}
