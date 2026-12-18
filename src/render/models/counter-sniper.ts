// Rooftop silhouettes, metal cover, optics and a short-lived incoming tracer.
import * as T from 'three'
import { blacklist, duel as cfg } from '../../core/config.ts'
import type { Blacklist } from '../../core/blacklist.ts'
import type { Duel } from '../../core/duel.ts'
import type { Overwatch } from '../../core/overwatch.ts'
import vertexShader from '../shaders/duel-cover.vert.glsl?raw'
import fragmentShader from '../shaders/duel-cover.frag.glsl?raw'
import { glintMap } from '../textures/glint.ts'
import { Model } from '../night-models.ts'

const V = T.Vector3
const steel = 0x3d526c,
  shade = 0x11172b
const amber = new T.Color(2, 0.45, 0.08)
const size = new V(),
  centre = new V(),
  point = new V()

// A braced stance with a shoulder stock, long barrel and a copper lens hood.
function operator() {
  const m = new Model()
  const coat = 0x283047
  for (const side of [-1, 1]) {
    const boot = new V(side * 0.17, 0.09, side * 0.1)
    const knee = new V(side * 0.13, 0.51, 0.12 + side * 0.09)
    m.box(boot.x, boot.y, boot.z, 0.17, 0.16, 0.32, shade)
    m.rod(boot, knee, 0.087, shade)
    m.rod(knee, new V(side * 0.085, 0.88, 0), 0.106, coat)
    const elbow = new V(side * 0.28, 1.13, 0.2)
    m.rod(new V(side * 0.19, 1.39, 0), elbow, 0.082, steel)
    m.rod(elbow, new V(0, 1.39, side > 0 ? 0.49 : 0.25), 0.063, shade)
  }
  m.ball(0, 1.12, 0, 0.25, 0.4, 0.19, coat)
  m.ball(0, 1.38, 0, 0.294, 0.13, 0.18, steel)
  m.ball(0.038, 1.59, 0.05, 0.157, 0.186, 0.164, shade)
  m.ball(0.038, 1.63, 0.038, 0.169, 0.15, 0.175, steel)
  m.box(0.04, 1.61, 0.2, 0.242, 0.075, 0.045, shade)
  m.box(0.04, 1.61, 0.228, 0.165, 0.016, 0.01, amber)
  m.box(0, 1.415, 0.33, 0.086, 0.12, 0.55, shade)
  m.rod(new V(0, 1.43, 0.5), new V(0, 1.43, 1.07), 0.025, steel)
  m.rod(new V(0, 1.43, 0.92), new V(0, 1.43, 1.12), 0.044, shade)
  m.rod(new V(0, 1.53, 0.23), new V(0, 1.53, 0.52), 0.058, shade)
  m.ball(0, 1.53, 0.52, 0.044, 0.044, 0.007, amber)
  return m.build()
}

/** Persistent duel props. The sight reflection is depth-tested like the operator. */
export class DuelView extends T.Group {
  private operator = new T.Mesh(operator(), new T.MeshBasicMaterial({ vertexColors: true }))
  private panels: T.InstancedMesh
  private current?: Duel | Overwatch
  private transform = new T.Matrix4()
  private glint = new T.Sprite(
    new T.SpriteMaterial({
      map: glintMap(),
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      fog: false,
    }),
  )
  private line = new T.Line(
    new T.BufferGeometry().setFromPoints([new V(), new V()]),
    new T.LineBasicMaterial({
      color: amber,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }),
  )

  constructor(capacity: number) {
    super()
    const material = new T.ShaderMaterial({
      vertexShader,
      fragmentShader,
      fog: true,
      uniforms: T.UniformsUtils.clone(T.UniformsLib.fog),
    })
    this.panels = new T.InstancedMesh(new T.BoxGeometry(), material, capacity)
    this.line.frustumCulled = false
    this.add(this.operator, this.panels, this.glint, this.line)
  }

  /** Position the rifle from the rival's estimate, never from hidden player motion. */
  update(range: Blacklist, duel: Duel | Overwatch, camera: T.PerspectiveCamera) {
    const mind = duel.mind
    if (this.current !== duel) {
      this.current = duel
      this.panels.count = duel.cover.length
      duel.cover.forEach((box, index) => {
        box.getSize(size)
        box.getCenter(centre)
        this.panels.setMatrixAt(
          index,
          this.transform.makeScale(size.x, size.y, size.z).setPosition(centre),
        )
      })
      this.panels.instanceMatrix.needsUpdate = true
      this.panels.computeBoundingSphere()
    }
    const target = 'target' in duel ? duel.target : range.target
    const hit = 'down' in duel ? duel.down : range.hit
    this.operator.visible = !hit
    this.operator.position.copy(target)
    const aim = mind.action === 'committed' ? mind.aim : mind.watch
    this.operator.rotation.y = Math.atan2(duel.home.x + aim - target.x, duel.home.z - target.z)
    this.operator.scale.setScalar(blacklist.height_m / 1.78)
    this.glint.visible = !hit && (duel.flash > 0 || mind.glint > 0)
    if (this.glint.visible) {
      const flash = duel.flash / cfg.flash_s
      this.glint.position
        .set(0, 0, 0.535)
        .applyQuaternion(this.operator.quaternion)
        .add(duel.muzzle)
      const metres =
        this.glint.position.distanceTo(camera.position) *
        Math.tan(T.MathUtils.degToRad(camera.fov) / 2)
      this.glint.scale.setScalar(Math.max(0.35, metres * 0.15) * (1 + flash))
      if (mind.action === 'committed') this.glint.material.color.setRGB(4, 0.13, 0.035)
      else this.glint.material.color.setRGB(1.8, flash ? 0.46 : 1.55, flash ? 0.09 : 1.22)
      this.glint.material.opacity = flash || mind.glint
    }
    this.line.visible = duel.trace > 0
    if (this.line.visible) {
      const positions = this.line.geometry.attributes.position
      point.copy(duel.traceStart).lerp(duel.traceEnd, 0.8)
      positions.setXYZ(0, point.x, point.y, point.z)
      positions.setXYZ(1, duel.traceEnd.x, duel.traceEnd.y, duel.traceEnd.z)
      positions.needsUpdate = true
      this.line.material.opacity = duel.trace / cfg.flash_s
    }
  }
}
