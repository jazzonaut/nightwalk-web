// Feeds the nearest skycraft and road vehicles to the city materials as a few
// shadowless headlight cones and tail glows (see `vehicleLightShader`).

import * as T from 'three'

import { skycraft } from '../core/config.ts'
import type { Motor } from '../core/motor.ts'
import type { RenderedFlight as Craft } from '../core/traffic.ts'
import { landing } from './airframes.ts'

const lampConfig = skycraft.render

/** Number of vehicle lights uploaded per frame; sizes the shader uniform arrays. */
const maxLights = 4

/** Road vehicles sit on their wheels: no landing idle, lamps 0.76 m above the contact point. */
const roadLampPose = { idle: 0, drop: -0.76 }

/** Road vehicles carry a brake flag; skycraft flights do not. */
function isMotor(vehicle: Craft | Motor): vehicle is Motor {
  return 'brake' in vehicle
}

/** A bounded set of shadowless spot and tail lights for the custom city materials. */
export class CraftLights {
  private nearby: (Craft | Motor)[] = []

  /**
   * Shader uniforms. `craftPosition.w` is the headlight energy and `craftForward.w`
   * the tail-light energy, both faded out towards the cut-off distance.
   */
  uniforms = {
    craftCount: { value: 0 },
    craftPosition: { value: Array.from({ length: maxLights }, () => new T.Vector4()) },
    craftForward: { value: Array.from({ length: maxLights }, () => new T.Vector4()) },
    headColor: { value: new T.Color(lampConfig.headlight_color) },
    tailColor: { value: new T.Color(lampConfig.backlight_color) },
  }

  /** Pick the nearest vehicles within the near-tier distance of `eye` and refresh the uniforms. */
  update(pool: Craft[], eye: T.Vector3, motors: Motor[] = []) {
    this.nearby.length = 0
    for (const craft of pool)
      if (eye.distanceToSquared(craft.p) < lampConfig.near_tier_distance ** 2)
        this.nearby.push(craft)
    for (const motor of motors)
      if (eye.distanceToSquared(motor.p) < lampConfig.near_tier_distance ** 2)
        this.nearby.push(motor)
    this.nearby.sort((a, b) => a.p.distanceToSquared(eye) - b.p.distanceToSquared(eye))

    // Fade lights out over the last 6 m before the first vehicle that misses the cut.
    const uniforms = this.uniforms
    const end = this.nearby[maxLights]?.p.distanceTo(eye) ?? lampConfig.near_tier_distance
    const count = Math.min(maxLights, this.nearby.length)
    uniforms.craftCount.value = 0
    for (let i = 0; i < count; i++) {
      const vehicle = this.nearby[i]
      const { p, yaw } = vehicle,
        pitch = isMotor(vehicle) ? -vehicle.pitch : vehicle.pitch,
        { idle, drop } = isMotor(vehicle) ? roadLampPose : landing(vehicle),
        fade = 1 - T.MathUtils.smoothstep(p.distanceTo(eye), end - 6, end)
      // Distances are sorted, so every remaining light is also dark.
      if (fade === 0) break
      uniforms.craftCount.value++
      uniforms.craftPosition.value[i].set(
        p.x,
        p.y - drop,
        p.z,
        fade *
          T.MathUtils.lerp(lampConfig.headlight_energy, lampConfig.headlight_dwell_energy, idle),
      )
      uniforms.craftForward.value[i].set(
        Math.sin(yaw) * Math.cos(pitch),
        Math.sin(pitch),
        Math.cos(yaw) * Math.cos(pitch),
        fade *
          (isMotor(vehicle)
            ? vehicle.brake
              ? 0.23
              : 0.085
            : T.MathUtils.lerp(
                lampConfig.backlight_energy,
                lampConfig.backlight_dwell_energy,
                idle,
              )),
      )
    }
  }
}

/**
 * GLSL for `craftLight(normal)`: summed headlight cones and tail glows at the
 * fragment world position `P`. Declares the uniforms in `CraftLights.uniforms`.
 */
export const vehicleLightShader = `
uniform int craftCount;
uniform vec4 craftPosition[${maxLights}],craftForward[${maxLights}];
uniform vec3 headColor,tailColor;
vec3 craftLight(vec3 normal){
 vec3 result=vec3(0.);
 for(int i=0;i<${maxLights};i++){
    if(i>=craftCount)break;
    vec3 dir=craftForward[i].xyz;
    vec3 v=P-craftPosition[i].xyz;
    vec3 beam=v-dir*.5+vec3(0.,.2,0.);
    // Test the cone before normalizing the ray. A back-facing surface
    // receives no headlight even when the fragment is inside the cone.
    const float cutoff=${Math.cos(T.MathUtils.degToRad(lampConfig.headlight_cone_degrees)).toFixed(5)};
    float axial=dot(beam,dir);
    bool inside=cutoff<=0.||(axial>0.&&axial*axial>=cutoff*cutoff*dot(beam,beam));
    if(inside&&dot(beam,normal)<0.){
        float d=length(beam);
        vec3 ray=beam/max(.001,d);
        float cone=smoothstep(cutoff,1.,dot(ray,dir));
        float range=1.-smoothstep(0.,${lampConfig.headlight_range.toFixed(3)},d);
        result+=headColor*craftPosition[i].w*cone*range*max(0.,-dot(normal,ray))/(2.+.23*d*d);
    }
    // Both tail lamps lie within one lateral offset of the rear centre.
    vec3 rear=v+dir*.8;
    const float tailRange=${lampConfig.backlight_range.toFixed(3)};
    const float offset=.6;
    if(dot(rear,rear)>(tailRange+offset)*(tailRange+offset))continue;
    vec3 side=vec3(dir.z,0.,-dir.x)*offset;
    float tail=min(length(rear-side),length(rear+side));
    result+=tailColor*craftForward[i].w*.24*(1.-smoothstep(0.,tailRange,tail));
 }
 return result;
}
`
