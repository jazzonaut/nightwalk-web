import * as T from 'three'
import { courtModel } from './publicSpaces.ts'
import { sidewalkTop } from './pavement.ts'
import { chunkSize } from '../core/roads.ts'
import { riverSites, monuments, spaces } from '../core/places.ts'
import { hub, riverModel } from './riverModels.ts'
import finish from './shaders/finish.glsl?raw'
import fade from './shaders/detail-fade.glsl?raw'
import surfaces from './shaders/river-landmarks.glsl?raw'

export class RiverLandmarks {
  private material: T.ShaderMaterial
  private publicMaterial: T.ShaderMaterial
  private courts = new Map<number, T.BufferGeometry>()
  private models = new Map<number, T.BufferGeometry>()
  private instances = new Map<string, T.Mesh>()
  constructor(
    private scene: T.Scene,
    shared: string,
    uniforms: Record<string, T.IUniform>,
    private end: number,
  ) {
    this.material = new T.ShaderMaterial({
      uniforms,
      vertexShader: `
attribute vec4 paint;
attribute vec2 pivot;
uniform float time,wheelPeriod;
varying vec3 P,N,metres;
flat out vec4 coating;
void main(){
 vec3 p=position;
 N=normal;
 metres=position;
 coating=paint;
 if(pivot!=vec2(0.)){
 float a=time*6.2831853/max(1.,wheelPeriod);
 mat2 turn=mat2(cos(a),sin(a),-sin(a),cos(a));
 if(pivot.x>50.){
 vec2 centre=vec2(0.,${hub.toFixed(1)});
 p.xy=centre+turn*(p.xy-centre);
 N.xy=turn*N.xy;
 }else p.xy+=turn*pivot-pivot;
 }
 P=(modelMatrix*vec4(p,1.)).xyz;
 gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
}`,
      fragmentShader:
        shared + finish + fade + '\nconst float riverEnd=' + end.toFixed(2) + ';\n' + surfaces,
    })
    this.publicMaterial = new T.ShaderMaterial({
      uniforms,
      defines: { PUBLIC_SPACE: 1 },
      vertexShader: this.material.vertexShader,
      fragmentShader: this.material.fragmentShader,
    })
  }
  update(x: number, z: number, plots: { x: number; z: number; kind: number }[]) {
    const keep = new Set<string>()
    for (const plot of plots) {
      const key = 'plot' + plot.x + ',' + plot.z
      keep.add(key)
      if (this.instances.has(key)) continue
      let g = this.courts.get(plot.kind)
      if (!g) {
        g = courtModel(plot.kind)
        this.courts.set(plot.kind, g)
      }
      const mesh = new T.Mesh(g, this.publicMaterial)
      mesh.name = spaces[plot.kind]
      mesh.position.set(plot.x, sidewalkTop, plot.z)
      this.instances.set(key, mesh)
      this.scene.add(mesh)
    }
    // The widest design reaches 39 m from its centre. One chunk covers
    // this envelope and another covers travel before the next upload.
    for (const site of riverSites(x, z, this.end + 2 * chunkSize)) {
      const key = site.x + ',' + site.z
      keep.add(key)
      if (this.instances.has(key)) continue
      let g = this.models.get(site.kind)
      if (!g) {
        g = riverModel(site.kind)
        this.models.set(site.kind, g)
      }
      const mesh = new T.Mesh(g, this.material)
      mesh.name = monuments[site.kind]
      mesh.position.set(site.x, site.y, site.z)
      this.instances.set(key, mesh)
      this.scene.add(mesh)
    }
    for (const [key, mesh] of this.instances)
      if (!keep.has(key)) {
        this.scene.remove(mesh)
        this.instances.delete(key)
      }
  }
}
