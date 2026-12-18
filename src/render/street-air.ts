/**
 * Light caught in the air: glowing spray around lamps, river spans, steam
 * sources, coffee cups, ferry stacks and aircraft. Also builds the facade
 * rain gutters.
 */

import * as T from 'three'

import { scenery, worldgen } from '../core/config.ts'
import { sidewalkTop } from '../core/crosswalks.ts'
import type { Craft } from '../core/traffic.ts'
import { banksAt, pairAt } from '../core/waterways.ts'

import { Batch } from './batch.ts'
import { stackHeight, funnelZ } from './ferry-model.ts'
import { iron, StreetKit, V } from './street-kit.ts'
import noise from './shaders/noise.glsl?raw'

const warm = new T.Color(0.14, 0.082, 0.039),
  cool = new T.Color(0.056, 0.115, 0.16)

/** Height in metres of the spray glow under raised river spans. */
const spanSprayHeight = 1.35

// Scratch objects, copied into the batch by each `put`.
const glowPosition = new V()
const glowScale = new V()
const glowColor = new T.Color()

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

  /**
   * Rebuild the glows within the facade range of `eye`. `lamps` are lamp
   * heads, `sources` steam outlets, `cups` drink positions and `ferries`
   * vessel origins. `t` in seconds animates the drifting wisps.
   */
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
    // A billboard `width` by `height` metres, skipped beyond the facade range.
    const glow = (p: T.Vector3, width: number, height: number, color: T.Color) => {
      if (p.distanceToSquared(eye) < range * range)
        this.put(p, glowScale.set(width, height, 1), color)
    }
    for (const p of lamps) {
      glow(p, 5, 6, warm)
    }
    // Spray hugs the underside of raised river spans.
    const step = worldgen.roads.major_spacing
    const id = pairAt(eye.z)
    if (id % 4 === 0)
      for (let n = Math.floor((eye.x - range) / step); n <= (eye.x + range) / step; n++) {
        if (n % 2 === 0) continue
        const { low, high } = banksAt(id, n * step)
        for (let z = low + 16; z < high - 12; z += 18)
          glow(
            glowPosition.set(n * step + 6 * Math.sin(0.21 * t + z), spanSprayHeight, z),
            39,
            7,
            cool,
          )
      }
    for (const p of sources) glow(p, 4, 3, warm)

    // Four wisps rise from each cup, fading as they climb.
    for (const p of cups)
      for (let i = 0; i < 4; i++) {
        const rise = (t * 0.62 + i / 4 + Math.abs(p.x)) % 1
        glow(
          glowPosition.set(p.x + 0.11 * rise * Math.sin(t * 3 + rise * 5), p.y + 0.66 * rise, p.z),
          0.2 + 0.36 * rise,
          0.48,
          glowColor.setRGB(0.24, 0.23, 0.21).multiplyScalar(1 - rise),
        )
      }
    // A thin trail of condensation catches the cabin light above each stack.
    for (const boat of ferries) {
      if (boat.distanceToSquared(eye) > (range + stackHeight + 6) ** 2) continue
      for (const side of [-1, 1])
        for (let i = 0; i < 7; i++) {
          const rise = (t * 0.39 + i / 7 + side * 0.21 + 1) % 1
          glowPosition.set(
            boat.x + 0.62 * rise + 0.16 * rise * Math.sin(t * 3 + i),
            boat.y + stackHeight + rise * 3.1,
            boat.z + side * funnelZ + 0.32 * rise * Math.sin(i * 1.4 + t),
          )
          glow(
            glowPosition,
            0.62 + rise * 1.92,
            0.94 + rise * 1.77,
            glowColor.setRGB(0.142, 0.144, 0.16).multiplyScalar((1 - rise) ** 2),
          )
        }
    }
    for (const craft of traffic) glow(craft.p, 6, 3, cool)
    this.flush()
  }
}

const copper = new T.Color('#98644b')

/**
 * A gutter run at the top of the first floor with a copper collar and a spout
 * at (`x`, `z`) in metres, discharging onto the pavement.
 */
export function gutter(kit: StreetKit, x: number, z: number) {
  const height = worldgen.facades.ground_floor_height + worldgen.facades.floor_height
  kit.cylinder(x, height, z + 0.5, 0.127, 1.15, iron, 'z')
  kit.cylinder(x, height - 0.088, z, 0.104, 0.21, copper)
  kit.cylinder(x, height - 0.185, z, 0.127, 0.039, iron)
  kit.spout(x, height - 0.2, z, sidewalkTop)
}
