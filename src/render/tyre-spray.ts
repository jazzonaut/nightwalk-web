// Wet-road spray and burnout smoke behind rear tyres, animated entirely in the
// vertex shader from one instance per contact patch.

import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { roadTraffic, scenery } from '../core/config.ts'
import { Batch } from './batch.ts'
import noise from './shaders/noise.glsl?raw'

/** Camera-facing particle quads per instance: the first 5 are mist, the rest droplets. */
const particlesPerWheel = 20

/**
 * One instance per rear contact patch. A fine ballistic fan and a softer
 * wake share the car's interpolated transform, even in the pavement mirror.
 * The instance colour packs (gain, random seed, hue mix) where a negative hue marks smoke.
 */
export class TyreSpray extends Batch {
  private size = new T.Vector3()
  private packed = new T.Color()

  constructor(scene: T.Scene, uniforms: Record<string, T.IUniform>) {
    const quad = new T.PlaneGeometry()
    super(
      scene,
      mergeGeometries(Array(particlesPerWheel).fill(quad)),
      1,
      roadTraffic.capacity * 4,
      new T.ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: false,
        vertexShader: `
        uniform float time,baseWetness;
        varying vec2 st;
        varying vec4 tint;
        float rand(float x){return fract(sin(x)*43758.5453);}
        void main(){
          float id=float(gl_VertexID/4);
          float seed=instanceColor.g+id*31.47;
          bool smoke=instanceColor.b<0.;
          bool mist=smoke||id<5.;
          float cycle=time*(2.3+rand(seed))+(mist?id*.2:rand(seed+1.));
          float age=fract(cycle);
          float scatter=rand(seed+floor(cycle))-.5;
          vec3 at=instanceMatrix[3].xyz;
          vec3 wing=instanceMatrix[0].xyz;
          vec3 back=instanceMatrix[2].xyz;
          float rise=instanceMatrix[1].y;
          at+=age*(wing*(.42+scatter)-back*(.66+.56*rand(seed+2.)));
          at.y+=.035+rise*(mist?age*.87:4.*age*(1.-age)*(.57+scatter));
          vec4 v=viewMatrix*vec4(at,1.);
          vec2 size=mist?vec2(.25+age*1.25,.1+age*.74):vec2(.013,.038);
          v.xy+=position.xy*size;
          st=uv;
          float alpha=instanceColor.r*(smoke?1.:baseWetness)*(1.-age)*smoothstep(.0,.1,age);
          tint=vec4(smoke?vec3(.51,.52,.61):mix(vec3(.24,.34,.51),vec3(.74,.11,.055),instanceColor.b),alpha*(mist?.39:1.));
          if(!mist)tint.rgb+=.32;
          gl_Position=projectionMatrix*v;
        }`,
        fragmentShader:
          noise +
          `
        varying vec2 st;
        varying vec4 tint;
        uniform float time;
        void main(){
          float feather=1.-smoothstep(.0,.49,length(st-.5));
          gl_FragColor=vec4(tint.rgb,feather*tint.a*(.37+.85*noise(st*5.+vec2(0.,-time*2.))));
        }`,
      }),
    )
    this.name = 'Tyre spray'
  }

  /**
   * Emit spray for one rear wheel at `p` with the car's `rot`. `side` is -1 or 1,
   * `speed` in m/s, `wet` the road wetness 0-1. Braking tints the spray red and
   * `smoke` switches to grey burnout smoke.
   */
  wheel(
    p: T.Vector3,
    rot: T.Quaternion,
    side: number,
    id: number,
    speed: number,
    wet: number,
    brake: boolean,
    reverse: boolean,
    smoke = false,
  ) {
    const amount = T.MathUtils.smoothstep(speed, 0, roadTraffic.speed_mps)
    const gain = amount * wet * scenery.street.tyre_spray
    if (gain <= 0) return
    // Lateral spread, rise and rearward reach, all growing with speed.
    this.size.set(
      side * (0.28 + 0.52 * amount),
      0.14 + 0.64 * amount,
      (reverse ? -1 : 1) * (0.71 + 2.58 * amount),
    )
    this.packed.setRGB(gain, (Math.abs(id) % 317) + side * 0.71, smoke ? -1 : brake ? 0.7 : 0.18)
    this.put(p, this.size, this.packed, rot)
  }
}
