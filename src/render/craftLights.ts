import { landing } from './airframes.ts'
import * as T from 'three'
import { skycraft } from '../core/config.ts'
import type { Motor } from '../core/motor.ts'
import type { Flight as Craft } from '../core/traffic.ts'
const c = skycraft.render
const limit = 4

/** A bounded set of shadowless spot and tail lights for the custom city materials. */
export class CraftLights {
  private nearby: (Craft | Motor)[] = []
  uniforms = {
    craftCount: { value: 0 },
    craftPosition: { value: Array.from({ length: limit }, () => new T.Vector4()) },
    craftForward: { value: Array.from({ length: limit }, () => new T.Vector4()) },
    headColor: { value: new T.Color(c.headlight_color) },
    tailColor: { value: new T.Color(c.backlight_color) },
  }
  update(pool: Craft[], eye: T.Vector3, motors: Motor[] = []) {
    this.nearby.length = 0
    for (const craft of pool)
      if (eye.distanceToSquared(craft.p) < c.near_tier_distance ** 2) this.nearby.push(craft)
    for (const v of motors)
      if (eye.distanceToSquared(v.p) < c.near_tier_distance ** 2) this.nearby.push(v)
    this.nearby.sort((a, b) => a.p.distanceToSquared(eye) - b.p.distanceToSquared(eye))
    const u = this.uniforms
    const end = this.nearby[limit]?.p.distanceTo(eye) ?? c.near_tier_distance
    u.craftCount.value = Math.min(limit, this.nearby.length)
    for (let i = 0; i < u.craftCount.value; i++) {
      const vehicle = this.nearby[i]
      const { p, yaw } = vehicle,
        pitch = 'brake' in vehicle ? -vehicle.pitch : vehicle.pitch,
        { idle, drop } = 'brake' in vehicle ? { idle: 0, drop: -0.76 } : landing(vehicle),
        fade = 1 - T.MathUtils.smoothstep(p.distanceTo(eye), end - 6, end)
      u.craftPosition.value[i].set(
        p.x,
        p.y - drop,
        p.z,
        fade * T.MathUtils.lerp(c.headlight_energy, c.headlight_dwell_energy, idle),
      )
      u.craftForward.value[i].set(
        Math.sin(yaw) * Math.cos(pitch),
        Math.sin(pitch),
        Math.cos(yaw) * Math.cos(pitch),
        fade *
          ('brake' in vehicle
            ? vehicle.brake
              ? 0.23
              : 0.085
            : T.MathUtils.lerp(c.backlight_energy, c.backlight_dwell_energy, idle)),
      )
    }
  }
}

export const craftLightShader = `
uniform int craftCount;
uniform vec4 craftPosition[${limit}],craftForward[${limit}];
uniform vec3 headColor,tailColor;
vec3 craftLight(vec3 normal){
 vec3 result=vec3(0.);
 for(int i=0;i<${limit};i++){
    if(i>=craftCount)break;
    vec3 dir=craftForward[i].xyz;
    vec3 v=P-craftPosition[i].xyz;
    vec3 beam=v-dir*.5+vec3(0.,.2,0.);
    float d=length(beam);
    vec3 ray=beam/max(.001,d);
    float cone=smoothstep(${Math.cos(T.MathUtils.degToRad(c.headlight_cone_degrees)).toFixed(5)},1.,dot(ray,dir));
    float range=1.-smoothstep(0.,${c.headlight_range.toFixed(3)},d);
    result+=headColor*craftPosition[i].w*cone*range*max(0.,-dot(normal,ray))/(2.+.23*d*d);
    vec3 rear=v+dir*.8;
    vec3 side=vec3(dir.z,0.,-dir.x)*.6;
    float tail=min(length(rear-side),length(rear+side));
    result+=tailColor*craftForward[i].w*.24*(1.-smoothstep(0.,${c.backlight_range.toFixed(3)},tail));
 }
 return result;
}
`
