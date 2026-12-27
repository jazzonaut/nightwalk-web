/**
 * Rising steam from manholes, facade plant outlets, rooftop coolers and food stalls,
 * drawn as camera-facing puffs animated entirely in the vertex shader.
 */

import * as T from 'three'

import { core, scenery } from '../core/config.ts'
import { fraction, hash } from '../core/seed.ts'
import type { World } from '../core/world.ts'

import { uploadInstances } from './batch.ts'
import { displayLightShader } from './object-lights.ts'
import type { Vent } from './relief.ts'
import noise from './shaders/noise.glsl?raw'

/** Puffs per source. The shader staggers them through one rise cycle. */
const layers = 8

/** Maximum distance in metres at which vent and stall steam draws. */
const ventRange = 42

/** The camera moves this far in metres before sources are gathered again. */
const uploadStep = 8

/** Manhole steam draws within this distance in metres, and only below this camera height. */
const manholeRange = 110

/** Seed salts that decide which vents and rooftop coolers steam. */
const ventSalt = 831
const coolerSalt = 832

const cool = new T.Color('#39beff'),
  warm = new T.Color('#ff7450')

/** Instanced steam puffs. Rebuilds its source list on streaming or setting changes. */
export class Mist {
  /** Positions of the steaming vents, for the soundscape. */
  readonly outlets: T.Vector3[] = []

  private cells?: World['cells']
  private vents?: Vent[]
  private roofs?: T.Vector3[]
  private stalls?: T.Vector3[]
  private chance = -1
  private center = new T.Vector3()
  time = { value: 0 }

  mesh = new T.InstancedMesh(
    new T.PlaneGeometry(),
    new T.ShaderMaterial({
      uniforms: {
        time: this.time,
        strength: { value: 0 },
        wind: { value: new T.Vector2(core.weather.wind_x, core.weather.wind_z) },
        roofEnd: { value: 0 },
        range: { value: ventRange },
        eye: { value: new T.Vector3() },
      },
      transparent: true,
      depthWrite: false,
      vertexShader: `
#define RIGID_GRADE
vec3 P;
${displayLightShader}
uniform float time,strength,range,roofEnd;
uniform vec2 wind;
uniform vec3 eye;
varying vec2 tex;
varying float fade,phase;
varying vec3 tint;
void main(){
    vec3 source=instanceMatrix[3].xyz;
    vec2 jet=instanceMatrix[0].xz;
    bool vent=length(jet)>.5;
    bool roof=instanceMatrix[2].x==1.;
    bool kitchen=instanceMatrix[2].x==2.;
    phase=source.x*.13+source.z*.17+source.y*.21;
    float sampleOffset=float(gl_InstanceID%${layers})/${layers}.;
    float rate=kitchen?.58:vent?.43:(roof?.21:.29);
    float age=fract(time*rate+sampleOffset+phase);
    float launch=time-age/rate;
    float burst=smoothstep(-.78,.9,sin(phase*8.+launch*.71)+.32*sin(launch*2.8+phase));
    vec3 p=source;
    p.y+=age*(vent?.46+age*1.98:roof?5.85:4.12);
    // Pressure drives the initial jet, then wind and eddies take over.
    p.xz+=jet*(1.-exp(-age*4.))*2.15+wind*age*age*(roof?1.31:.56);
    p.xz+=vec2(sin(age*6.+phase+time*.62),cos(age*4.+phase+time*.41))*age*.72;
    float size=vent?.68+age*2.84:roof?1.44+age*5.1:.58+age*4.6;
    if(kitchen){
      p=mix(source,p,.34);
      size*=.31;
    }
    float end=vent||kitchen?range:roof?roofEnd:92.;
    fade=strength*smoothstep(.46,2.3,distance(p,eye))*(1.-smoothstep(.48*end,end,distance(source,eye)));
    fade*=smoothstep(.0,.088,age)*(1.-smoothstep(.18,1.,age))*(.48+.64*burst);
    tint=vec3(.23,.28,.37)+instanceMatrix[1].rgb*(.42-.31*age);
    P=p;
    tint+=displayLight(vec3(0.,1.,0.))*1.8;
    phase+=sampleOffset*27.;
    tex=uv;
    vec4 view=viewMatrix*vec4(p,1.);
    view.xy+=position.xy*size;
    gl_Position=projectionMatrix*view;
}`,
      fragmentShader: `
${noise}
uniform float time;
varying vec2 tex;
varying float fade,phase;
varying vec3 tint;
void main(){
    // Curl the translucent edges and advect detail inside each rising puff.
    vec2 p=tex-.5;
    vec2 q=p*3.4+vec2(.12,-.29)*time+phase;
    vec2 curl=vec2(noise(q),noise(q.yx+3.7))-.5;
    q+=.94*curl;
    float billow=.58*noise(q)+.29*noise(q*2.31)+.13*noise(q*4.73);
    float r=length(p+.22*curl);
    float density=(1.-smoothstep(.035,.485,r))*(1.-smoothstep(.39,.5,length(p)));
    float wisps=smoothstep(.19,.79,billow);
    gl_FragColor=vec4(tint*(.68+.68*billow),density*fade*(.11+.72*wisps));
}`,
    }),
    512 * layers,
  )

  /** `lights` is the city uniform table, for the shop display light spill. */
  constructor(scene: T.Scene, lights: Record<string, T.IUniform>) {
    for (const key of ['displayTop', 'displayCount', 'displayPower', 'displayCenters'])
      this.mesh.material.uniforms[key] = lights[key]
    this.mesh.frustumCulled = false
    scene.add(this.mesh)
  }

  /**
   * Animate from the eye at time `t` in seconds. Gathers sources again when
   * the inputs change or the eye has moved `uploadStep` metres.
   */
  update(
    eye: T.Vector3,
    t: number,
    world: World,
    vents: Vent[],
    roofs: (T.Vector3 & { seedHeight?: number })[],
    stalls: T.Vector3[],
  ) {
    const street = scenery.street
    const uniforms = this.mesh.material.uniforms
    this.time.value = t * street.steam_speed
    uniforms.eye.value.copy(eye)
    uniforms.roofEnd.value = Math.min(scenery.visibility.model_end, scenery.visibility.trim_end)
    uniforms.strength.value = street.steam_strength
    uniforms.range.value = Math.min(ventRange, scenery.visibility.trim_end)
    this.mesh.visible = street.steam_strength > 0
    if (
      this.cells === world.cells &&
      this.vents === vents &&
      this.roofs === roofs &&
      this.stalls === stalls &&
      this.chance === street.vent_chance &&
      this.center.distanceToSquared(eye) < uploadStep ** 2
    )
      return
    this.cells = world.cells
    this.vents = vents
    this.roofs = roofs
    this.stalls = stalls
    this.chance = street.vent_chance
    this.center.copy(eye)
    const matrix = new T.Matrix4()
    let count = 0
    this.outlets.length = 0

    // Pack one source into an instance matrix, repeated for each puff layer.
    // The shader reads the exhaust direction (dx, dz) and colour from the first
    // two columns, the kind (0 street or vent, 1 rooftop cooler, 2 stall) from
    // element [2].x and the source position from the translation.
    const emit = (
      x: number,
      y: number,
      z: number,
      dx: number,
      dz: number,
      color: T.Color,
      kind = 0,
    ) => {
      matrix.set(dx, color.r, kind, x, 0, color.g, 0, y, dz, color.b, 1, z, 0, 0, 0, 1)
      for (let layer = 0; layer < layers && count < this.mesh.instanceMatrix.count; layer++)
        this.mesh.setMatrixAt(count++, matrix)
    }

    if (eye.y < manholeRange)
      for (const cell of world.cells.values())
        for (const { x, y, z, smoke } of cell.street!.covers) {
          if (smoke && (x - eye.x) ** 2 + (z - eye.z) ** 2 < manholeRange ** 2)
            emit(x, y, z, 0, 0, Math.sin(x + z) > 0 ? cool : warm)
        }
    for (const { x, y, z, dx, dz, light, rise = 0 } of vents) {
      if ((x - eye.x) ** 2 + (y - eye.y) ** 2 + (z - eye.z) ** 2 > (ventRange + uploadStep) ** 2)
        continue
      if (fraction(hash(Math.round(x), Math.round(y), Math.round(z)), ventSalt) < this.chance) {
        emit(x, y + rise, z, dx, dz, light)
        this.outlets.push(new T.Vector3(x, y + rise, z))
      }
    }
    for (const stall of stalls) {
      if (stall.distanceToSquared(eye) < (ventRange + uploadStep) ** 2)
        emit(stall.x, stall.y, stall.z, 0, 0, warm, 2)
    }
    // Cooler placements already account for terraces, model scale and streamed roofs.
    for (const cooler of roofs) {
      if (cooler.distanceToSquared(eye) > (scenery.visibility.model_end + uploadStep) ** 2) continue
      const seed = hash(
        Math.round(cooler.x),
        Math.round(cooler.seedHeight ?? cooler.y),
        Math.round(cooler.z),
      )
      if (fraction(seed, coolerSalt) < this.chance)
        emit(cooler.x, cooler.y, cooler.z, 0, 0, cool, 1)
    }
    this.mesh.count = count
    uploadInstances(this.mesh.instanceMatrix, count)
  }
}
