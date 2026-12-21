// Small point-light pools for glowing objects. Each pool keeps the few sources nearest the
// eye and exposes them as uniforms; the matching GLSL helper sums their contribution.

import { MathUtils, Color, Vector3, Vector4 } from 'three'

/** Sources per pool. Also the uniform array length in the generated GLSL. */
const maxLights = 4

/** Sources farther than this from the eye, in metres, are ignored. */
const cullDistance = 40

/** Width in metres of the fade before the nearest excluded source. */
const fadeWidth = 4

/** Keep the nearest four sources in each independent light pool. */
export class ObjectLights {
  uniforms = {
    objectCount: { value: 0 },
    /** Highest point in metres reached by any retained light sphere. */
    objectTop: { value: 0 },
    /** xyz is the position in metres, w the range in metres. */
    objectCenters: { value: Array.from({ length: maxLights }, () => new Vector4()) },
    /** Colour multiplied by energy. */
    objectPower: { value: Array.from({ length: maxLights }, () => new Color()) },
  }

  /** Squared eye distance of each slot; Infinity marks an empty slot. */
  private distances = new Float32Array(maxLights)
  /** Squared distance of the nearest source that did not make the cut. */
  private cutoff = cullDistance ** 2
  private eye = new Vector3()

  /** Empties the pool at the start of a frame, measuring distances from `eye`. */
  reset(eye: Vector3) {
    this.cutoff = cullDistance ** 2
    this.eye.copy(eye)
    this.distances.fill(Infinity)
    this.uniforms.objectCount.value = 0
    this.uniforms.objectTop.value = 0
  }

  /** Bound the selected lights in height and fade to zero at the nearest excluded light, including ties. */
  finish() {
    const end = Math.sqrt(this.cutoff)
    const { objectCount, objectCenters, objectTop, objectPower } = this.uniforms
    for (let i = 0; i < objectCount.value; i++) {
      // Match the uniform precision before adding the radius.
      const sphere = objectCenters.value[i]
      const top = Math.fround(sphere.y) + Math.fround(sphere.w)
      objectTop.value = i === 0 ? top : Math.max(objectTop.value, top)
      objectPower.value[i].multiplyScalar(
        1 - MathUtils.smoothstep(Math.sqrt(this.distances[i]), end - fadeWidth, end),
      )
    }
  }

  /**
   * Offers a source at `position` with `range` in metres. It replaces the farthest slot
   * when closer; sources beyond the cull distance or with no energy are ignored.
   */
  add(position: Vector3, color: Color, energy: number, range: number) {
    const distanceSquared = position.distanceToSquared(this.eye)
    if (distanceSquared > cullDistance ** 2 || energy <= 0) return
    const uniforms = this.uniforms
    const slot = this.distances.indexOf(Math.max(...this.distances))
    this.cutoff = Math.min(this.cutoff, Math.max(distanceSquared, this.distances[slot]))
    if (distanceSquared >= this.distances[slot]) return
    this.distances[slot] = distanceSquared
    uniforms.objectCenters.value[slot].set(position.x, position.y, position.z, range)
    uniforms.objectPower.value[slot].copy(color).multiplyScalar(energy)
    uniforms.objectCount.value = Math.max(uniforms.objectCount.value, slot + 1)
  }
}

/**
 * GLSL declaring `<prefix>Top` in metres, `<prefix>Count`, `<prefix>Centers`, `<prefix>Power` uniforms and a
 * `<prefix>Light(normal)` function that sums the pool's diffuse light at world point P.
 */
function lightShader(prefix: 'object' | 'counter' | 'display') {
  return `
uniform int ${prefix}Count;
uniform float ${prefix}Top;
uniform vec4 ${prefix}Centers[${maxLights}];
uniform vec3 ${prefix}Power[${maxLights}];
vec3 ${prefix}Light(vec3 normal){
  if(P.y>${prefix}Top)return vec3(0.);
  vec3 light=vec3(0.);
  for(int i=0;i<${maxLights};i++){
    if(i>=${prefix}Count) break;
    vec3 offset=${prefix}Centers[i].xyz-P;
    float d2=dot(offset,offset);
    float range=${prefix}Centers[i].w;
    if(d2<range*range){
      float att=1.-d2/(range*range);
      light+=${prefix}Power[i]*max(0.,dot(normal,offset))*att*att*.13/((.35+d2)*sqrt(.001+d2));
    }
  }
  return light;
}`
}

/** GLSL light helpers for the object, display and counter pools. */
export const objectLightShader = lightShader('object')
export const displayLightShader = lightShader('display')
export const counterLightShader = lightShader('counter')
