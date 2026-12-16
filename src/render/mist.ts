import { scenery, worldgen } from '../core/config.ts'
import { fraction, hash } from '../core/seed.ts'
import { uploadInstances } from './batch.ts'
import noise from './shaders/noise.glsl?raw'
import type { Vent } from './relief.ts'
import * as T from 'three'
import type { World } from '../core/world.ts'

const layers = 8
const ventRange = 42
export class Mist {
  readonly outlets: T.Vector3[] = []
  private cells?: World['cells']
  private vents?: Vent[]
  private chance = -1
  private center = new T.Vector3()
  time = { value: 0 }
  mesh = new T.InstancedMesh(
    new T.PlaneGeometry(),
    new T.ShaderMaterial({
      uniforms: {
        time: this.time,
        strength: { value: 0 },
        range: { value: ventRange },
        eye: { value: new T.Vector3() },
      },
      transparent: true,
      depthWrite: false,
      vertexShader: `
uniform float time,strength,range;
uniform vec3 eye;
varying vec2 tex;
varying float fade,phase;
varying vec3 tint;
void main(){
    vec3 source=instanceMatrix[3].xyz;
    vec2 jet=instanceMatrix[0].xz;
    bool vent=length(jet)>.5;
    phase=source.x*.13+source.z*.17+source.y*.21;
    float sampleOffset=float(gl_InstanceID%${layers})/${layers}.;
    float age=fract(time*(vent?.43:.29)+sampleOffset+phase);
    // Pressure at emission time keeps each puff coherent as it travels.
    float burst=smoothstep(-.6,.86,sin(phase*8.+time*.64-age*(vent?1.49:2.21)));
    vec3 p=source;
    p.y+=age*(vent?.55+age*1.75:4.4);
    p.xz+=jet*sqrt(age)*2.8+age*vec2(.74,.18);
    p.xz+=vec2(sin(age*6.+phase+time*.62),cos(age*4.+phase+time*.41))*age*.52;
    float size=vent?1.2+age*2.4:.68+age*4.8;
    float end=vent?range:92.;
    fade=strength*smoothstep(.65,2.6,distance(p,eye))*(1.-smoothstep(.48*end,end,distance(source,eye)));
    fade*=smoothstep(.0,.12,age)*(1.-smoothstep(.22,1.,age))*(.12+.88*burst);
    tint=vec3(.16,.2,.28)+instanceMatrix[1].rgb*(.26-.18*age);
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
    vec2 q=tex*3.4+vec2(.13,-.32)*time+phase;
    float billow=.6*noise(q)+.29*noise(q*2.4)+.11*noise(q*5.1);
    float density=1.-smoothstep(.04,.49,length(tex-.5)+.13*(.5-billow));
    gl_FragColor=vec4(tint,density*fade*.38*smoothstep(.15,.84,billow));
}`,
    }),
    2048,
  )
  constructor(scene: T.Scene) {
    this.mesh.frustumCulled = false
    scene.add(this.mesh)
  }
  update(p: T.Vector3, t: number, world: World, vents: Vent[]) {
    const s = scenery.street
    const u = this.mesh.material.uniforms
    this.time.value = t * s.steam_speed
    u.eye.value.copy(p)
    u.strength.value = s.steam_strength
    u.range.value = Math.min(ventRange, scenery.visibility.trim_end)
    this.mesh.visible = s.steam_strength > 0
    if (
      this.cells === world.cells &&
      this.vents === vents &&
      this.chance === s.vent_chance &&
      this.center.distanceToSquared(p) < 8 ** 2
    )
      return
    this.cells = world.cells
    this.vents = vents
    this.chance = s.vent_chance
    this.center.copy(p)
    const m = new T.Matrix4()
    let count = 0
    this.outlets.length = 0
    // The shader uses the first two columns for the exhaust direction and local colour.
    const emit = (x: number, y: number, z: number, dx: number, dz: number, c: T.Color) => {
      m.set(dx, c.r, 0, x, 0, c.g, 0, y, dz, c.b, 1, z, 0, 0, 0, 1)
      for (let k = 0; k < layers && count < this.mesh.instanceMatrix.count; k++)
        this.mesh.setMatrixAt(count++, m)
    }
    const cool = new T.Color('#39beff'),
      warm = new T.Color('#ff7450')
    if (p.y < 110)
      for (const cell of world.cells.values())
        for (const { x, z, smoke } of cell.street!.covers) {
          if (smoke && (x - p.x) ** 2 + (z - p.z) ** 2 < 110 ** 2)
            emit(x, worldgen.roads.road_height, z, 0, 0, Math.sin(x + z) > 0 ? cool : warm)
        }
    for (const { x, y, z, dx, dz, light } of vents) {
      if ((x - p.x) ** 2 + (y - p.y) ** 2 + (z - p.z) ** 2 > (ventRange + 8) ** 2) continue
      if (fraction(hash(Math.round(x), Math.round(y), Math.round(z)), 831) < this.chance) {
        emit(x, y, z, dx, dz, light)
        this.outlets.push(new T.Vector3(x, y, z))
      }
    }
    this.mesh.count = count
    uploadInstances(this.mesh.instanceMatrix, count)
  }
}
