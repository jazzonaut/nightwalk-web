import { worldgen } from '../core/config.ts'
import { uploadInstances } from './batch.ts'
import noise from './shaders/noise.glsl?raw'
import * as T from 'three'
import type { World } from '../core/world.ts'
/** A small instanced billboard pool. Keep the vapor in world space during camera turns. */
export class Mist {
  private cells?: World['cells']
  private center = new T.Vector3()
  time = { value: 0 }
  mesh = new T.InstancedMesh(
    new T.PlaneGeometry(),
    new T.ShaderMaterial({
      uniforms: { time: this.time },
      transparent: true,
      depthWrite: false,
      vertexShader: `
uniform float time;
varying vec2 tex;
varying float fade;
void main(){
vec3 p=instanceMatrix[3].xyz;
float age=fract(time*.21+float(gl_InstanceID%8)*.618+p.x*.13+p.z*.17);
p.y+=age*9.;
p.x+=sin(age*7.+p.z+time*.62)*age*1.3;
p.z+=cos(age*4.+p.x+time*.41)*age;
float size=1.9+age*6.;
float d=distance(p,cameraPosition);
fade=smoothstep(.7,3.,d)*(1.-smoothstep(45.,92.,d))*sin(age*3.14);
tex=uv;
vec4 view=viewMatrix*vec4(p,1.);
view.xy+=position.xy*size;
gl_Position=projectionMatrix*view;}`,
      fragmentShader: `
${noise}
uniform float time;
varying vec2 tex;
varying float fade;
void main(){
float density=1.-smoothstep(.03,.5,length(tex-.5));
vec2 q=tex*4.+vec2(.13,-.32)*time;
float billow=.65*noise(q)+.35*noise(q*2.4);
gl_FragColor=vec4(.21,.23,.28,density*fade*(.07+.29*billow));}`,
    }),
    512,
  )
  constructor(scene: T.Scene) {
    this.mesh.frustumCulled = false
    scene.add(this.mesh)
  }
  update(p: T.Vector3, t: number, world: World) {
    this.time.value = t
    // The shader fades each plume out by 92 m. Retain a margin for camera movement.
    if (this.cells === world.cells && this.center.distanceToSquared(p) < 8 ** 2) return
    this.cells = world.cells
    this.center.copy(p)
    const m = new T.Matrix4()
    let count = 0
    if (p.y < 110)
      for (const cell of world.cells.values())
        for (const { x, z, smoke } of cell.street!.covers) {
          if (!smoke || (x - p.x) ** 2 + (z - p.z) ** 2 > 110 ** 2) continue
          m.makeTranslation(x, worldgen.roads.road_height, z)
          for (let k = 0; k < 8 && count < this.mesh.instanceMatrix.count; k++)
            this.mesh.setMatrixAt(count++, m)
        }
    this.mesh.count = count
    this.mesh.visible = count > 0
    uploadInstances(this.mesh.instanceMatrix, count)
  }
}
