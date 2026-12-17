import * as T from 'three'
import noise from './shaders/noise.glsl?raw'
import { stackZ, stackHeight } from './ferryModel.ts'
import { Batch } from './batch.ts'
import { scenery, worldgen } from '../core/config.ts'
import { banksAt, pairAt } from '../core/waterways.ts'

import type { Craft } from '../core/traffic.ts'

import { sidewalkTop } from '../core/crosswalks.ts'
import { V, StreetKit, iron } from './streetKit.ts'

// Soft, depth-tested light in the spray. A single billboard per source
// follows the view in each pass, with attenuation from the physical eye.
export class StreetAir extends Batch {
  constructor(scene: T.Scene, uniforms: Record<string, T.IUniform>) {
    super(
      scene,
      new T.PlaneGeometry(),
      1,
      2048,
      new T.ShaderMaterial({
        uniforms,
        depthWrite: false,
        transparent: true,
        blending: T.AdditiveBlending,
        vertexShader: `
 uniform vec3 detailEye;
 uniform float detailFadeStart,squareEnd;
 varying vec2 disc;
 varying vec3 power;
 void main(){
 vec3 origin=instanceMatrix[3].xyz;
 float dist=distance(origin,detailEye);
 power=instanceColor*smoothstep(.5,4.,dist)*(1.-smoothstep(squareEnd*detailFadeStart,squareEnd,dist));
 disc=position.xy*2.;
 vec4 p=viewMatrix*vec4(origin,1.);
 p.xy+=position.xy*vec2(instanceMatrix[0].x,instanceMatrix[1].y);
 gl_Position=projectionMatrix*p;
 }`,
        fragmentShader:
          noise +
          `
 uniform float time;
 uniform float waterFlow;
 varying vec2 disc;
 varying vec3 power;
 void main(){
 float falloff=max(0.,1.-length(disc));
 // Uneven suspended spray through pools of street light.
 float veil=noise(disc*2.9-vec2(.22,.14)*time);
 falloff*=.93+.25*veil;
 gl_FragColor=vec4(power*(.35+.65*waterFlow)*falloff*falloff*falloff,1.);
 }`,
      }),
    )
    this.name = 'Light in rain'
  }
  update(
    eye: T.Vector3,
    traffic: Craft[],
    lamps: T.Vector3[],
    sources: T.Vector3[],
    cups: T.Vector3[],
    ferries: readonly T.Vector3[],
    t: number,
  ) {
    this.count = 0
    const range = scenery.visibility.facade_end
    const fog = (p: T.Vector3, w: number, h: number, color: T.Color) => {
      if (p.distanceToSquared(eye) < range * range) this.put(p, new V(w, h, 1), color)
    }
    const warm = new T.Color(0.14, 0.082, 0.039),
      cool = new T.Color(0.056, 0.115, 0.16),
      drizzle = new T.Color(0.061, 0.041, 0.028)
    for (const p of lamps) {
      fog(p, 5, 6, warm)
      // A wider, dimmer layer of illuminated drizzle beneath the lamp.
      fog(new V(p.x, p.y * 0.58, p.z), 6, p.y, drizzle)
    }
    // Spray hugs the underside of raised river spans.
    const step = worldgen.roads.major_spacing
    const id = pairAt(eye.z)
    if (id % 4 === 0)
      for (let n = Math.floor((eye.x - range) / step); n <= (eye.x + range) / step; n++) {
        if (n % 2 === 0) continue
        const { low, high } = banksAt(id, n * step)
        for (let z = low + 16; z < high - 12; z += 18)
          fog(new V(n * step + 6 * Math.sin(0.21 * t + z), 1.35, z), 39, 7, cool)
      }
    for (const p of sources) fog(p, 4, 3, warm)
    for (const p of cups)
      for (let i = 0; i < 4; i++) {
        const f = (t * 0.62 + i / 4 + Math.abs(p.x)) % 1
        fog(
          new V(p.x + 0.11 * f * Math.sin(t * 3 + f * 5), p.y + 0.66 * f, p.z),
          0.2 + 0.36 * f,
          0.48,
          new T.Color(0.24, 0.23, 0.21).multiplyScalar(1 - f),
        )
      }
    // A thin trail of condensation catches the cabin light above each stack.
    for (const boat of ferries) {
      if (boat.distanceToSquared(eye) > (range + stackHeight + 6) ** 2) continue
      for (const side of [-1, 1])
        for (let i = 0; i < 7; i++) {
          const u = (t * 0.39 + i / 7 + side * 0.21 + 1) % 1
          const p = new V(
            boat.x + 0.62 * u + 0.16 * u * Math.sin(t * 3 + i),
            boat.y + stackHeight + u * 3.1,
            boat.z + side * stackZ + 0.32 * u * Math.sin(i * 1.4 + t),
          )
          fog(
            p,
            0.62 + u * 1.92,
            0.94 + u * 1.77,
            new T.Color(0.142, 0.144, 0.16).multiplyScalar((1 - u) ** 2),
          )
        }
    }
    for (const craft of traffic) fog(craft.p, 6, 3, cool)
    this.flush()
  }
}

const copper = new T.Color('#98644b')
export function gutter(k: StreetKit, x: number, z: number) {
  const height = worldgen.facades.ground_floor_height + worldgen.facades.floor_height
  k.cylinder(x, height, z + 0.5, 0.127, 1.15, iron, 'z')
  k.cylinder(x, height - 0.088, z, 0.104, 0.21, copper)
  k.cylinder(x, height - 0.185, z, 0.127, 0.039, iron)
  k.spout(x, height - 0.2, z, sidewalkTop)
}
