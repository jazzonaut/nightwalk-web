import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { skycraft as cfg } from '../core/config.ts'
import type { Profile } from '../core/destinations.ts'
import type { Craft } from '../core/traffic.ts'

const render = cfg.render
const profiles: Profile[] = ['express', 'commuter', 'drifter']
// Nightwalk SkycraftMeshFactory, in metres with the nose pointing toward -Z.
// Merge each profile once. The surface tag selects chassis, trim or glass.
function body(profile: Profile) {
  const parts: T.BufferGeometry[] = []
  function part(geometry: T.BufferGeometry, x: number, y: number, z: number, tag = 0) {
    const surface = new Float32Array(geometry.attributes.position.count).fill(tag)
    geometry.setAttribute('surface', new T.BufferAttribute(surface, 1))
    parts.push(geometry.translate(x, y, z))
  }
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, tag = 0) =>
    part(new T.BoxGeometry(w, h, d), x, y, z, tag)
  const pod = (
    x: number,
    y: number,
    z: number,
    r1: number,
    r2: number,
    h: number,
    n: number,
    tag = 0,
  ) => part(new T.CylinderGeometry(r1, r2, h, n).rotateX(-Math.PI / 2), x, y, z, tag)
  const glass = (y: number, z: number, r: number, sy: number, sz: number) =>
    part(new T.SphereGeometry(r, 18, 9).scale(1, sy, sz), 0, y, z, 2)
  if (profile === 'express') {
    box(0, 0, 0, 1.2, 0.5, 5)
    box(0, -0.28, 0.1, 1.5, 0.18, 4.4)
    pod(0, 0, -3.5, 0.04, 0.6, 2, 12)
    box(0, -0.1, 0.8, 3.2, 0.08, 0.9)
    box(0, 0.6, 2, 0.08, 0.7, 1)
    glass(0.3, -1, 0.5, 0.55, 1.8)
    box(0, -0.38, 0.1, 0.18, 0.04, 4.4, 1)
    for (const x of [-0.62, 0.62]) box(x, -0.08, 0.1, 0.03, 0.04, 4.4, 1)
    box(0, -0.06, 0.36, 3, 0.03, 0.05, 1)
    pod(0, -0.05, 2.55, 0.36, 0.36, 0.08, 16, 1)
  } else if (profile === 'commuter') {
    part(new T.SphereGeometry(1, 20, 10).scale(0.95, 0.7, 1.6), 0, 0, 0)
    for (const [y, z, r] of [
      [-0.3, 0, 2.5],
      [0, -0.3, 2.2],
      [0.3, -0.6, 1.9],
    ]) {
      part(new T.CylinderGeometry(r, r, 0.1, 3).rotateY(Math.PI), 0, y, z)
      box(0, y, z + r * 0.5 + 0.03, r * Math.sqrt(3), 0.1, 0.04, 1)
    }
    glass(0.55, -0.4, 0.55, 0.7, 1.2)
    for (const x of [-0.55, 0.55]) box(x, -0.05, 1, 0.18, 0.08, 0.3, 1)
  } else {
    box(0, -0.2, 0, 2, 0.4, 3.6)
    box(0, 0.18, 0.1, 1.7, 0.35, 2.8)
    box(0, 0.5, 1.8, 2.2, 0.05, 0.4)
    for (const side of [-1, 1]) {
      pod(side * 0.78, -0.1, 2.15, 0.3, 0.32, 0.6, 14)
      for (const z of [2, 2.3])
        part(new T.TorusGeometry(0.355, 0.025, 6, 24), side * 0.78, -0.1, z, 1)
      box(side * 1.015, -0.02, 0, 0.03, 0.08, 3.4, 1)
    }
    glass(0.5, -0.5, 0.6, 0.45, 1.5)
    box(0, 0.05, -1.83, 0.8, 0.06, 0.05, 1)
    box(0, -0.42, 0, 1.2, 0.04, 3, 1)
  }
  return mergeGeometries(parts)
}

function fleet(profile: Profile) {
  const material = new T.ShaderMaterial({
    uniforms: {
      chassis: { value: new T.Color(profile === 'drifter' ? '#1a2e59' : '#12141c') },
      flash: { value: 0 },
    },
    vertexShader: `
 attribute float surface;
 flat out float tag;
 varying vec3 N,P,accent;
 void main(){
 tag=surface;N=normalize(mat3(instanceMatrix)*normal);accent=instanceColor;
 P=(instanceMatrix*vec4(position,1.)).xyz;
 gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
 }`,
    fragmentShader: `
 uniform vec3 chassis;
 uniform float flash;
 flat in float tag;
 varying vec3 N,P,accent;
 void main(){
 vec3 view=cameraPosition-P;
 float face=max(dot(normalize(N),normalize(view)),0.);
 float edge=pow(1.-face,3.);
 float sky=max(0.,reflect(-normalize(view),normalize(N)).y);
 vec3 color=chassis*(.38+.52*sky+flash)+vec3(.06,.09,.2)*(edge*.4+sky*.16);
 if(tag==1.)color=accent*4.5*(.4+.6*pow(face,.8));
 if(tag==2.)color=accent*(.08+edge*.35)+vec3(.16,.23,.39)*pow(sky,4.);
 float d=length(view);
 gl_FragColor=vec4(mix(color,vec3(.019,.021,.084),1.-exp(-d*.008)),1.);
 }`,
  })
  const batch = new T.InstancedMesh(body(profile), material, cfg.pool.max_pool_size)
  batch.frustumCulled = false
  return batch
}

export class SkycraftRenderer {
  private batches = profiles.map(fleet)
  private near = new WeakSet<Craft>()
  private matrix = new T.Matrix4()
  private tint = new T.Color()
  private scale = new T.Vector3()
  private rotation = new T.Quaternion()
  private lights = new T.InstancedMesh(
    new T.PlaneGeometry(),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      vertexShader: `
 varying vec2 offset;
 varying vec3 tint;
 void main(){
 vec4 origin=viewMatrix*instanceMatrix[3];
 offset=position.xy*2.;
 origin.xy+=position.xy*instanceMatrix[0].x;
 tint=instanceColor;
 gl_Position=projectionMatrix*origin;
 }`,
      fragmentShader: `
 varying vec2 offset;
 varying vec3 tint;
 void main(){float r=length(offset);gl_FragColor=vec4(tint,(1.-smoothstep(.05,1.,r))/(1.+90.*r*r));}
 `,
    }),
    cfg.pool.max_pool_size * 3,
  )
  constructor(scene: T.Scene) {
    for (const mesh of [...this.batches, this.lights]) mesh.setColorAt(0, new T.Color())
    this.lights.frustumCulled = false
    scene.add(...this.batches, this.lights)
  }
  update(crafts: Craft[], camera: T.Vector3, flash: number) {
    for (const mesh of this.batches) {
      mesh.count = 0
      mesh.material.uniforms.flash.value = flash
    }
    this.lights.count = 0
    const m = this.matrix,
      rot = this.rotation
    const light = (
      p: T.Vector3,
      x: number,
      z: number,
      size: number,
      color: string,
      energy: number,
    ) => {
      const pos = new T.Vector3(x, -0.1, z).applyQuaternion(rot).add(p)
      this.lights.setMatrixAt(this.lights.count, m.makeScale(size, size, 1).setPosition(pos))
      this.lights.setColorAt(this.lights.count++, this.tint.set(color).multiplyScalar(energy))
    }
    for (const craft of crafts) {
      const { p, yaw, pitch, profile, scale, hue } = craft
      const mesh = this.batches[profiles.indexOf(profile)]
      rot.setFromEuler(new T.Euler(pitch, yaw + Math.PI, 0, 'YXZ'))
      mesh.setMatrixAt(mesh.count, m.compose(p, rot, this.scale.setScalar(scale)))
      mesh.setColorAt(mesh.count++, this.tint.set(cfg[profile].accent_color).offsetHSL(hue, 0, 0))
      const distance = camera.distanceTo(p)
      if (
        distance >
        render.near_tier_distance +
          (this.near.has(craft) ? render.near_tier_hysteresis : -render.near_tier_hysteresis)
      ) {
        this.near.delete(craft)
        continue
      }
      this.near.add(craft)
      const parked = craft.phase === 'rest'
      const facing = new T.Vector3(0, 0, -1)
        .applyQuaternion(rot)
        .dot(camera.clone().sub(p).normalize())
      const beam = Math.cos(T.MathUtils.degToRad(render.headlight_cone_degrees))
      const strength =
        T.MathUtils.smoothstep(facing, beam - 0.2, 1) *
        (1 - T.MathUtils.smoothstep(distance, render.headlight_range * 0.5, render.headlight_range))
      if (strength > 0)
        light(
          p,
          0,
          profile === 'express' ? -4.55 : profile === 'drifter' ? -1.9 : -2.6,
          3,
          render.headlight_color,
          strength * (parked ? render.headlight_dwell_energy : render.headlight_energy),
        )
      if (facing < 0)
        for (const side of [-1, 1])
          light(
            p,
            0.6 * side,
            profile === 'express' ? 2.65 : profile === 'drifter' ? 2.5 : 1.35,
            render.backlight_range * 0.4,
            render.backlight_color,
            -facing * (parked ? render.backlight_dwell_energy : render.backlight_energy),
          )
    }
    for (const mesh of [...this.batches, this.lights]) {
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    }
  }
}
