import * as T from 'three'
import { Batch } from './batch.ts'
import { scenery, worldgen } from '../core/config.ts'
import { banksAt, pairAt } from '../core/waterways.ts'

import type { Craft } from '../core/traffic.ts'

import { V, StreetKit, runoff } from './streetKit.ts'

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
        fragmentShader: `
 uniform float waterFlow;
 varying vec2 disc;
 varying vec3 power;
 void main(){
 float falloff=max(0.,1.-length(disc));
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
    t: number,
  ) {
    this.count = 0
    const range = scenery.visibility.facade_end
    const fog = (p: T.Vector3, w: number, h: number, color: T.Color) => {
      if (p.distanceToSquared(eye) < range * range) this.put(p, new V(w, h, 1), color)
    }
    const warm = new T.Color(0.14, 0.082, 0.039),
      cool = new T.Color(0.056, 0.115, 0.16)
    for (const p of lamps) fog(p, 5, 6, warm)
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
    for (const craft of traffic) fog(craft.p, 6, 3, cool)
    this.flush()
  }
}

const rain = new T.Color(0.19, 0.25, 0.38)
export function gutter(k: StreetKit, x: number, z: number) {
  const height = worldgen.facades.ground_floor_height + worldgen.facades.floor_height
  for (const offset of [0, 0.041, 0.084, 0.144])
    k.box(x + offset, height / 2, z, 0.018, height - 0.12, 0.022, rain, runoff)
}
