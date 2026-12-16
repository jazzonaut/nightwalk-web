import * as T from 'three'
import { shuttleCapacity } from '../core/transit.ts'
import { scenery, skycraft, worldgen } from '../core/config.ts'
import type { Flight as Craft } from '../core/traffic.ts'
import { ends, models, passengerWidth, liftStations, type Model } from './airframes.ts'
import { uploadInstances } from './batch.ts'

const cfg = skycraft.render
const pods = new Map(models.map((name) => [name, liftStations(name)]))
// Per taxi, four vertical jet ribbons, two trailing wakes and one road disc.
// Store the ribbon axis in column 0, width and disc flag in column 1.
export class DriveEffects {
  private matrix = new T.Matrix4()
  private point = new T.Vector3()
  private axis = new T.Vector3()
  private tint = new T.Color()
  readonly mesh = new T.InstancedMesh(
    new T.PlaneGeometry(),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      forceSinglePass: true,
      blending: T.AdditiveBlending,
      uniforms: {
        clock: { value: 0 },
        jetRate: { value: cfg.jet_radians_per_second },
        washRate: { value: cfg.wash_radians_per_second },
      },
      vertexShader: `
 varying vec3 glow;
 varying vec2 st;
 varying float ring;
 void main(){
 vec3 start=instanceMatrix[3].xyz,axis=instanceMatrix[0].xyz;
 float width=instanceMatrix[1].x;
 ring=instanceMatrix[1].y;
 st=uv;
 vec3 crossAxis=cross(cameraPosition-start,axis);
 vec3 side=crossAxis/max(.0001,length(crossAxis));
 vec3 p=start+axis*uv.y+side*position.x*width;
 if(ring>.5)p=start+vec3(position.x,0.,position.y)*width;
 glow=instanceColor;
 gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
 }`,
      fragmentShader: `
 uniform float clock,jetRate,washRate;
 varying vec3 glow;
 varying vec2 st;
 varying float ring;
 void main(){
 float x=abs(st.x-.5)*2.;
 float a=exp(-x*x*6.)*pow(1.-st.y,2.)*(.86+.14*sin(33.*st.y-jetRate*clock));
 if(ring>.5){
 float r=length(st-.5)*2.;
 float ripple=.5+.5*cos(39.*r-washRate*clock+1.24*sin(st.x*27.+st.y*31.+clock));
 a=(.09+.31*ripple*ripple)*smoothstep(.17,.43,r)*(1.-smoothstep(.47,1.,r));
 }
 gl_FragColor=vec4(glow,a);
 }`,
    }),
    (skycraft.pool.max_pool_size + shuttleCapacity) * 7,
  )
  constructor() {
    this.mesh.frustumCulled = false
    this.mesh.setColorAt(0, this.tint)
  }
  begin(time: number) {
    this.mesh.count = 0
    this.mesh.material.uniforms.clock.value = time
  }
  reach(scale: number) {
    // Include the full ribbon width even when the camera looks along a jet.
    return Math.max(
      cfg.wash_radius,
      scale * Math.hypot(cfg.wake_length, cfg.wake_width / 2),
      scale * Math.hypot(cfg.jet_length + cfg.jet_boost_length, cfg.jet_width / 2),
    )
  }
  private emit(width: number, power: number, ring = false) {
    const m = this.matrix.identity().setPosition(this.point)
    this.axis.toArray(m.elements, 0)
    m.elements[4] = width
    m.elements[5] = Number(ring)
    this.mesh.setMatrixAt(this.mesh.count, m)
    this.mesh.setColorAt(
      this.mesh.count++,
      this.tint.fromArray(cfg.drive_linear_rgb).multiplyScalar(power),
    )
  }
  add(c: Craft, name: Model, origin: T.Vector3, rot: T.Quaternion, fade: number, idle: number) {
    const intensity = fade * scenery.fleet.drive_glow * (1 - idle)
    if (intensity <= 0) return
    const s = c.scale
    const speed = T.MathUtils.clamp(c.speed / Math.max(0.001, skycraft.drifter.speed), 0, 1)
    const vertical = c.phase === 'rise' || c.phase === 'land'
    const boost = vertical
      ? 1 -
        T.MathUtils.smoothstep(c.p.y - c.landingHeight, 0, skycraft.landing.takeoff_clearance * 0.5)
      : 0
    for (const sign of [-1, 1]) {
      if (speed > 0) {
        this.point
          .set(sign * 0.55, -0.332, ends[name][1] + 0.075)
          .multiplyScalar(s)
          .applyQuaternion(rot)
          .add(origin)
        this.axis.set(0, 0, cfg.wake_length * s * speed).applyQuaternion(rot)
        this.emit(cfg.wake_width * s, intensity * speed * cfg.wake_energy)
      }
      for (const z of pods.get(name)!) {
        this.point
          .set(sign * (passengerWidth(name) + 0.056), -0.51, z)
          .multiplyScalar(s)
          .applyQuaternion(rot)
          .add(origin)
        this.axis.set(
          0,
          -Math.min(
            origin.y - worldgen.roads.road_height - 0.52 * s,
            s * (cfg.jet_length + boost * cfg.jet_boost_length),
          ),
          0,
        )
        this.emit(cfg.jet_width * s, intensity * (cfg.jet_energy + boost * cfg.jet_boost_energy))
      }
    }
    if (vertical) {
      const near =
        1 -
        T.MathUtils.smoothstep(
          c.p.y - c.landingHeight,
          skycraft.landing.settle_altitude,
          cfg.gear_height,
        )
      if (near > 0) {
        this.point.copy(origin).y = c.landingHeight + worldgen.roads.road_height + 0.014
        this.axis.set(0, 0, 0)
        this.emit(cfg.wash_radius * 2, intensity * near * cfg.wash_energy, true)
      }
    }
  }
  flush() {
    this.mesh.visible = this.mesh.count > 0
    uploadInstances(this.mesh.instanceMatrix, this.mesh.count)
    uploadInstances(this.mesh.instanceColor!, this.mesh.count)
  }
}
