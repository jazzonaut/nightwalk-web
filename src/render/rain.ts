import { booth } from '../core/refuges.ts'
import * as T from 'three'
import { core, presets } from '../core/config.ts'
import { random } from '../core/world.ts'

/** Drops move in world space inside a wrapping volume. A single instanced
 * quad per drop gives subpixel coverage without platform-specific line widths. */
export class Rain extends T.Mesh<T.InstancedBufferGeometry, T.ShaderMaterial> {
  constructor() {
    const w = core.weather
    const geometry = new T.InstancedBufferGeometry()
    const plane = new T.PlaneGeometry()
    geometry.setIndex(plane.index)
    geometry.setAttribute('position', plane.attributes.position)
    // Allocate the heaviest preset once. All lighter looks reuse the same seeded prefix.
    const intensities = [w.rain_intensity, ...presets.map((p) => p.rain_intensity)]
    if (
      !Number.isSafeInteger(w.rain_particle_count) ||
      w.rain_particle_count < 0 ||
      !intensities.every((n) => Number.isFinite(n) && n >= 0) ||
      !(w.rain_fall_speed > 0) ||
      !(w.rain_spawn_height > 0) ||
      !(w.rain_coverage_radius > 0)
    )
      throw new RangeError('Invalid rain volume or preset intensity')
    const maxIntensity = Math.max(...intensities)
    const count = Math.floor(w.rain_particle_count * maxIntensity)
    geometry.instanceCount = Math.floor(w.rain_particle_count * w.rain_intensity)
    const randomValue = random(83, 11)
    const emit = new T.InstancedBufferAttribute(new Float32Array(count * 4), 4)
    const motion = new T.InstancedBufferAttribute(new Float32Array(count * 3), 3)
    const wind = new T.Vector3(w.wind_x, -w.rain_fall_speed, w.wind_z)
    const axis = wind.clone().normalize()
    const right = new T.Vector3(1, 0, 0).cross(axis).normalize(),
      up = axis.clone().cross(right)
    for (let i = 0; i < count; i++) {
      emit.setXYZW(i, randomValue() - 0.5, randomValue() - 0.5, randomValue() - 0.5, randomValue())
      const angle = randomValue() * Math.PI * 2
      const spread = Math.tan(T.MathUtils.degToRad(w.rain_spread_angle) * Math.sqrt(randomValue()))
      const speed = w.rain_fall_speed * (1 + w.rain_velocity_variation * (2 * randomValue() - 1))
      const v = axis
        .clone()
        .addScaledVector(right, spread * Math.cos(angle))
        .addScaledVector(up, spread * Math.sin(angle))
        .setLength(speed)
      motion.setXYZ(i, v.x, v.y, v.z)
    }
    geometry.setAttribute('emit', emit)
    geometry.setAttribute('motion', motion)
    super(
      geometry,
      new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: T.DoubleSide,
        forceSinglePass: true,
        uniforms: {
          cover: { value: new T.Vector4() },
          coverHeight: { value: -1000 },
          refuge: { value: new T.Vector3(0, -1000, 0) },
          time: { value: 0 },
          flash: { value: 0 },
          wind: { value: wind },
          height: { value: w.rain_spawn_height },
          radius: { value: w.rain_coverage_radius },
          lifetime: { value: (w.rain_spawn_height / w.rain_fall_speed) * 1.5 },
          dropSize: { value: new T.Vector2(w.rain_drop_width, w.rain_drop_height) },
          tint: { value: new T.Color(w.rain_color) },
          opacity: { value: w.rain_alpha },
          pixelHeight: { value: 1 },
        },
        vertexShader: `
 attribute vec4 emit;
 attribute vec3 motion;
 uniform float time,radius,height,lifetime,pixelHeight;
 uniform vec3 wind,refuge;
 uniform vec4 cover;
 uniform float coverHeight;
 uniform vec2 dropSize;
 varying float alpha;
 void main(){
    float age=fract(time/lifetime+emit.w)*lifetime;
    vec3 p=vec3(emit.x*2.*radius,height+emit.y,emit.z*2.*radius)+age*(motion+.5*wind*age);
    p.xz=mod(p.xz-cameraPosition.xz+radius,2.*radius)-radius+cameraPosition.xz;
    p.y+=cameraPosition.y;
    vec3 velocity=normalize(motion+wind*age);
    vec4 center=viewMatrix*vec4(p,1.);
    float pixel=max(.0001,-2.*center.z/(pixelHeight*projectionMatrix[1][1]));
    vec2 direction=(mat3(viewMatrix)*velocity).xy;
    vec2 side=normalize(vec2(-direction.y,direction.x)+vec2(.00001));
    center.xy+=position.y*direction*dropSize.y+position.x*side*max(pixel,2.*dropSize.x);
    float d=length(center.xyz);
    alpha=min(1.,2.*dropSize.x/pixel)*smoothstep(.35,1.4,d)*(1.-smoothstep(radius*.7,radius,d));
    if(p.y<coverHeight&&all(lessThan(abs(p.xz-cover.xy),cover.zw)))alpha=0.;
    vec3 local=p-refuge;
    if(local.y>=0.&&local.y<${booth.height}&&abs(local.x)<${booth.halfWidth}&&abs(local.z)<${booth.halfDepth})alpha=0.;
    gl_Position=projectionMatrix*center;
 }`,
        fragmentShader: `
 uniform vec3 tint;
 uniform float opacity,flash;
 varying float alpha;
 void main(){gl_FragColor=vec4(tint*(1.+flash*1.8),alpha*opacity);}
 `,
      }),
    )
    this.frustumCulled = false
    this.visible = w.rain_enabled
  }
  setIntensity(intensity: number) {
    const count = Math.floor(core.weather.rain_particle_count * intensity)
    if (
      !Number.isFinite(intensity) ||
      intensity < 0 ||
      count > this.geometry.getAttribute('emit').count
    )
      throw new RangeError('Invalid rain intensity')
    this.geometry.instanceCount = count
  }
  update(time: number, flash: number, height: number) {
    const u = this.material.uniforms
    u.time.value = time
    u.flash.value = flash
    u.pixelHeight.value = height
  }
}
