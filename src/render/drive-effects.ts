// Additive drive glow under skycraft: lift-jet ribbons, rear wakes and the
// rippling wash disc on the road during take-off and landing.

import * as T from 'three'

import { scenery, skycraft, worldgen } from '../core/config.ts'
import type { RenderedFlight as Craft } from '../core/traffic.ts'
import { shuttleCapacity } from '../core/transit.ts'
import {
  airframeEnds,
  airframeNames,
  passengerWidth,
  liftStations,
  type Model,
} from './airframes.ts'
import { uploadInstances } from './batch.ts'

const driveConfig = skycraft.render

/** Local Z of the front and rear lift units for each airframe. */
const liftStationsByModel = new Map(airframeNames.map((name) => [name, liftStations(name)]))

/**
 * One instanced draw for all drive effects. Per craft: four vertical jet ribbons,
 * two trailing wakes and one road disc, so capacity is seven per craft.
 * Each instance matrix stores the ribbon axis in column 0, the width and the
 * disc flag in column 1 (elements 4 and 5) and the start point in column 3.
 */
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
        jetRate: { value: driveConfig.jet_radians_per_second },
        washRate: { value: driveConfig.wash_radians_per_second },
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

  /** Start a frame at `time` seconds; clears all instances. */
  begin(time: number) {
    this.mesh.count = 0
    this.mesh.material.uniforms.clock.value = time
  }

  /** Furthest extent in metres of any effect from the craft origin, for culling bounds. */
  reach(scale: number) {
    // Include the full ribbon width even when the camera looks along a jet.
    return Math.max(
      driveConfig.wash_radius,
      scale * Math.hypot(driveConfig.wake_length, driveConfig.wake_width / 2),
      scale *
        Math.hypot(
          driveConfig.jet_length + driveConfig.jet_boost_length,
          driveConfig.jet_width / 2,
        ),
    )
  }

  /** Append one instance at `point` along `axis`; `ring` selects the flat road disc. */
  private emit(width: number, power: number, ring = false) {
    const matrix = this.matrix.identity().setPosition(this.point)
    this.axis.toArray(matrix.elements, 0)
    matrix.elements[4] = width
    matrix.elements[5] = Number(ring)
    this.mesh.setMatrixAt(this.mesh.count, matrix)
    this.mesh.setColorAt(
      this.mesh.count++,
      this.tint.fromArray(driveConfig.drive_linear_rgb).multiplyScalar(power),
    )
  }

  /** Set `point` to a craft-local position (metres before scaling) in world space. */
  private placePoint(
    x: number,
    y: number,
    z: number,
    scale: number,
    rotation: T.Quaternion,
    origin: T.Vector3,
  ) {
    this.point.set(x, y, z).multiplyScalar(scale).applyQuaternion(rotation).add(origin)
  }

  /**
   * Add the wakes, lift jets and landing wash for one craft. `origin` and `rotation`
   * are the rendered body transform, `fade` the distance fade and `idle` the landed
   * idle fraction (0 flying, 1 parked).
   */
  add(
    craft: Craft,
    name: Model,
    origin: T.Vector3,
    rotation: T.Quaternion,
    fade: number,
    idle: number,
  ) {
    const intensity = fade * scenery.fleet.drive_glow * (1 - idle)
    if (intensity <= 0) return
    const scale = craft.scale
    const speed = T.MathUtils.clamp(craft.speed / Math.max(0.001, skycraft.drifter.speed), 0, 1)
    const vertical = craft.phase === 'rise' || craft.phase === 'land'
    // Jets lengthen near the ground while rising or landing.
    const boost = vertical
      ? 1 -
        T.MathUtils.smoothstep(
          craft.p.y - craft.landingHeight,
          0,
          skycraft.landing.takeoff_clearance * 0.5,
        )
      : 0

    // Jets end just above the landing surface while rising or landing, and the road otherwise.
    // The destination holds the pad until the craft regains cruising altitude.
    const jetFloor = worldgen.roads.road_height + (vertical ? craft.landingHeight : 0)

    for (const sign of [-1, 1]) {
      // Wake trailing from each exhaust, lengthening with speed.
      if (speed > 0) {
        this.placePoint(sign * 0.55, -0.332, airframeEnds[name][1] + 0.075, scale, rotation, origin)
        this.axis.set(0, 0, driveConfig.wake_length * scale * speed).applyQuaternion(rotation)
        this.emit(driveConfig.wake_width * scale, intensity * speed * driveConfig.wake_energy)
      }

      // Downward jet under each lift unit, clipped to end 0.01 m (scaled) above the jet floor.
      for (const z of liftStationsByModel.get(name)!) {
        this.placePoint(sign * (passengerWidth(name) + 0.056), -0.51, z, scale, rotation, origin)
        this.axis.set(
          0,
          -Math.min(
            origin.y - jetFloor - 0.52 * scale,
            scale * (driveConfig.jet_length + boost * driveConfig.jet_boost_length),
          ),
          0,
        )
        this.emit(
          driveConfig.jet_width * scale,
          intensity * (driveConfig.jet_energy + boost * driveConfig.jet_boost_energy),
        )
      }
    }

    // Wash disc on the landing surface, just above the road to avoid z-fighting.
    if (vertical) {
      const near =
        1 -
        T.MathUtils.smoothstep(
          craft.p.y - craft.landingHeight,
          skycraft.landing.settle_altitude,
          driveConfig.gear_height,
        )
      if (near > 0) {
        this.point.copy(origin).y = craft.landingHeight + worldgen.roads.road_height + 0.014
        this.axis.set(0, 0, 0)
        this.emit(driveConfig.wash_radius * 2, intensity * near * driveConfig.wash_energy, true)
      }
    }
  }

  /** Finish the frame: hide the mesh when empty and upload the used instance range. */
  flush() {
    this.mesh.visible = this.mesh.count > 0
    uploadInstances(this.mesh.instanceMatrix, this.mesh.count)
    uploadInstances(this.mesh.instanceColor!, this.mesh.count)
  }
}
