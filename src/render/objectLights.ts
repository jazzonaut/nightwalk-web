import { MathUtils, Color, Vector3, Vector4 } from 'three'
const limit = 4

/** Only surfaces near a gameplay light need a contribution. Keep the nearest four. */
export class ObjectLights {
  uniforms = {
    objectCount: { value: 0 },
    objectCenters: { value: Array.from({ length: limit }, () => new Vector4()) },
    objectPower: { value: Array.from({ length: limit }, () => new Color()) },
  }
  private distances = new Float32Array(limit)
  private cutoff = 40 ** 2
  private eye = new Vector3()
  reset(eye: Vector3) {
    this.cutoff = 40 ** 2
    this.eye.copy(eye)
    this.distances.fill(Infinity)
    this.uniforms.objectCount.value = 0
  }
  // Fade to zero at the nearest excluded light, including a tie at the budget boundary.
  finish() {
    const end = Math.sqrt(this.cutoff)
    for (let i = 0; i < this.uniforms.objectCount.value; i++)
      this.uniforms.objectPower.value[i].multiplyScalar(
        1 - MathUtils.smoothstep(Math.sqrt(this.distances[i]), end - 4, end),
      )
  }
  add(p: Vector3, color: Color, energy: number, range: number) {
    const d = p.distanceToSquared(this.eye)
    if (d > 40 ** 2 || energy <= 0) return
    const u = this.uniforms
    const i = this.distances.indexOf(Math.max(...this.distances))
    this.cutoff = Math.min(this.cutoff, Math.max(d, this.distances[i]))
    if (d >= this.distances[i]) return
    this.distances[i] = d
    u.objectCenters.value[i].set(p.x, p.y, p.z, range)
    u.objectPower.value[i].copy(color).multiplyScalar(energy)
    u.objectCount.value = Math.max(u.objectCount.value, i + 1)
  }
}

export const objectLightShader = `
uniform int objectCount;
uniform vec4 objectCenters[${limit}];
uniform vec3 objectPower[${limit}];
vec3 objectLight(vec3 normal){
  vec3 light=vec3(0.);
  for(int i=0;i<${limit};i++){
    if(i>=objectCount) break;
    vec3 offset=objectCenters[i].xyz-P;
    float d2=dot(offset,offset);
    float range=objectCenters[i].w;
    if(d2<range*range){
      float att=1.-d2/(range*range);
      light+=objectPower[i]*max(0.,dot(normal,offset))*att*att*.13/((.35+d2)*sqrt(.001+d2));
    }
  }
  return light;
}`
