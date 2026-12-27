/** GPU rain: seeded drops animated entirely in the vertex shader. */

import * as T from 'three'
import { roofLookup } from './rain-cover.ts'

import { core, presets } from '../core/config.ts'
import { booth } from '../core/refuges.ts'
import { random } from '../core/world.ts'

/** Drops move in world space inside a wrapping volume. A single instanced
 * quad per drop gives subpixel coverage without platform-specific line widths.
 * The view sets the `cover`, `coverHeight` and `refuge` uniforms to keep rain
 * out of the room, skywalk or booth around the camera. */
export class Rain extends T.Mesh<T.InstancedBufferGeometry, T.ShaderMaterial> {
  private presetCount = 0

  constructor() {
    const weather = core.weather
    const geometry = new T.InstancedBufferGeometry()
    const plane = new T.PlaneGeometry()
    geometry.setIndex(plane.index)
    geometry.setAttribute('position', plane.attributes.position)
    // Allocate the heaviest preset once. All lighter looks reuse the same seeded prefix.
    const intensities = [weather.rain_intensity, ...presets.map((p) => p.rain_intensity)]
    if (
      !Number.isSafeInteger(weather.rain_particle_count) ||
      weather.rain_particle_count < 0 ||
      !intensities.every((n) => Number.isFinite(n) && n >= 0) ||
      !(weather.rain_fall_speed > 0) ||
      !(weather.rain_spawn_height > 0) ||
      !(weather.rain_coverage_radius > 0)
    )
      throw new RangeError('Invalid rain volume or preset intensity')
    const maxIntensity = Math.max(...intensities)
    const count = Math.floor(weather.rain_particle_count * maxIntensity)
    geometry.instanceCount = Math.floor(weather.rain_particle_count * weather.rain_intensity)
    const nextRandom = random(83, 11)
    const emit = new T.InstancedBufferAttribute(new Float32Array(count * 4), 4)
    const motion = new T.InstancedBufferAttribute(new Float32Array(count * 3), 3)
    const wind = new T.Vector3(weather.wind_x, -weather.rain_fall_speed, weather.wind_z)
    const axis = wind.clone().normalize()
    const right = new T.Vector3(1, 0, 0).cross(axis).normalize(),
      up = axis.clone().cross(right),
      velocity = new T.Vector3()

    // Each drop: a spawn offset and age phase, then a velocity within the spread cone.
    // Keep the order of random draws so every intensity shares the same prefix.
    for (let i = 0; i < count; i++) {
      emit.setXYZW(i, nextRandom() - 0.5, nextRandom() - 0.5, nextRandom() - 0.5, nextRandom())
      const angle = nextRandom() * Math.PI * 2
      const spread = Math.tan(
        T.MathUtils.degToRad(weather.rain_spread_angle) * Math.sqrt(nextRandom()),
      )
      const speed =
        weather.rain_fall_speed * (1 + weather.rain_velocity_variation * (2 * nextRandom() - 1))
      velocity
        .copy(axis)
        .addScaledVector(right, spread * Math.cos(angle))
        .addScaledVector(up, spread * Math.sin(angle))
        .setLength(speed)
      motion.setXYZ(i, velocity.x, velocity.y, velocity.z)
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
          height: { value: weather.rain_spawn_height },
          radius: { value: weather.rain_coverage_radius },
          lifetime: { value: (weather.rain_spawn_height / weather.rain_fall_speed) * 1.5 },
          dropSize: { value: new T.Vector2(weather.rain_drop_width, weather.rain_drop_height) },
          tint: { value: new T.Color(weather.rain_color) },
          opacity: { value: weather.rain_alpha },
          pixelHeight: { value: 1 },
          slow: { value: 0 },
          wake: { value: new T.Vector4() },
        },
        vertexShader: `
 attribute vec4 emit;
 attribute vec3 motion;
 uniform float time,radius,height,lifetime,pixelHeight;
 uniform vec3 wind,refuge;
 uniform vec4 cover,wake;
 uniform float slow;
 ${roofLookup}
 float gradeHeight(vec2 xz);
 uniform float coverHeight;
 uniform sampler2D weatherField;
 uniform vec4 fieldGrid;
 uniform vec2 dropSize;
 varying float alpha;
 void main(){
    float age=fract(time/lifetime+emit.w)*lifetime;
    vec3 p=vec3(emit.x*2.*radius,height+emit.y,emit.z*2.*radius)+age*(motion+.5*wind*age);
    p.xz=mod(p.xz-cameraPosition.xz+radius,2.*radius)-radius+cameraPosition.xz;
    p.y+=cameraPosition.y;
    if(wake.w>0.){
      vec3 local=p-wake.xyz;
      vec3 axis=-vec3(viewMatrix[0].z,viewMatrix[1].z,viewMatrix[2].z);
      float ahead=dot(axis,local);
      vec3 radial=local-axis*ahead;
      float ripple=1.-smoothstep(0.,wake.w,length(radial));
      p+=radial/max(length(radial),.001)*ripple*wake.w*(1.-smoothstep(0.,wake.w*3.,ahead));
    }
    // Test after wake displacement. Every corner has the same view
    // depth and shelter, so the whole quad can safely collapse offscreen.
    vec4 center=viewMatrix*vec4(p,1.);
    gl_Position=vec4(2.,2.,2.,1.);
    alpha=0.;
    if(center.z>=0.||center.z<=-radius)return;
    float roof=roofAt(p.xz);
    // Keep the leading edge of each streak above the roof.
    if(roof>=0.&&p.y+gradeHeight(p.xz)-.5*dropSize.y<roof)return;
    vec2 gridUV=(p.xz-fieldGrid.xy)*fieldGrid.z;
    if(all(lessThan(abs(gridUV-.5),vec2(.5)))){
      vec3 site=textureLod(weatherField,gridUV,0.).rgb;
      if(p.y+site.r<max(site.g,site.b))return;
    }
    if(p.y<coverHeight&&all(lessThan(abs(p.xz-cover.xy),cover.zw)))return;
    vec3 local=p-refuge;
    if(local.y>=0.&&local.y<${booth.height}&&abs(local.x)<${booth.halfWidth}&&abs(local.z)<${booth.halfDepth})return;

    float pixel=max(.0001,-2.*center.z/(pixelHeight*projectionMatrix[1][1]));
    float streak=mix(dropSize.y,2.*dropSize.x,slow);
    float width=max(pixel,2.*dropSize.x);
    // The projected drop direction and its perpendicular are at most
    // unit length. Include the full streak and its minimum pixel width.
    float reach=radius+.5*(abs(streak)+width);
    if(dot(center.xyz,center.xyz)>reach*reach)return;

    vec3 velocity=normalize(motion+wind*age);
    vec2 direction=(mat3(viewMatrix)*velocity).xy;
    vec2 side=normalize(vec2(-direction.y,direction.x)+vec2(.00001));
    center.xy+=position.y*direction*streak+position.x*side*width;
    float d=length(center.xyz);
    alpha=min(1.,2.*dropSize.x/pixel)*smoothstep(.35,1.4,d)*(1.-smoothstep(radius*.7,radius,d));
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
    this.presetCount = geometry.instanceCount
    this.frustumCulled = false
    this.visible = weather.rain_enabled
  }

  /** Draw `intensity` times the configured particle count, up to the allocated maximum. */
  setIntensity(intensity: number) {
    const count = Math.floor(core.weather.rain_particle_count * intensity)
    if (
      !Number.isFinite(intensity) ||
      intensity < 0 ||
      count > this.geometry.getAttribute('emit').count
    )
      throw new RangeError('Invalid rain intensity')
    this.geometry.instanceCount = this.presetCount = count
  }

  /** Wet overrides can bring rain to a dry look. Auto restores the preset's count. */
  selectWeather(forceRain: boolean) {
    this.geometry.instanceCount =
      this.presetCount ||
      (forceRain ? Math.floor(core.weather.rain_particle_count * core.weather.rain_intensity) : 0)
  }

  /** `time` in seconds, lightning `flash` from 0 upwards and the render height in pixels. */
  update(time: number, flash: number, pixelHeight: number) {
    const uniforms = this.material.uniforms
    uniforms.time.value = time
    uniforms.flash.value = flash
    uniforms.pixelHeight.value = pixelHeight
  }
}
