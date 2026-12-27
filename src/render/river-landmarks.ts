// River landmark monuments on their island foundations, plus the public space models
// (courts, fountains, markets) on civic squares. Meshes are created as sites stream in
// and removed when they leave range; geometry is shared per design.

import * as T from 'three'

import { riverSites, monuments, spaces } from '../core/places.ts'
import { furnitureAxis } from '../core/public-spaces.ts'
import { chunkSize } from '../core/roads.ts'
import { sidewalkTop } from './pavement.ts'
import { courtModel } from './public-spaces.ts'
import { wheelHubHeight, riverModel } from './river-models.ts'
import fade from './shaders/detail-fade.glsl?raw'
import finish from './shaders/finish.glsl?raw'
import surfaces from './shaders/river-landmarks.glsl?raw'

/** A public space on a civic square, centred at (x, z) in metres. */
type Plot = { x: number; z: number; kind: number }

/**
 * Streams river monuments and public space models. The vertex shader turns the wheel rim
 * (pivot.x > 50 sentinel) about the hub and keeps each cabin hanging level about its pivot.
 */
export class RiverLandmarks {
  private material: T.ShaderMaterial
  private publicMaterial: T.ShaderMaterial
  /** Shared geometry per public space kind and per monument kind. */
  private courts = new Map<number, T.BufferGeometry>()
  private models = new Map<number, T.BufferGeometry>()
  /** Live meshes keyed by site position. */
  private instances = new Map<string, T.Mesh>()

  /** `end` is the monument fade distance in metres. */
  constructor(
    private scene: T.Scene,
    atmosphereShader: string,
    uniforms: Record<string, T.IUniform>,
    private end: number,
  ) {
    this.material = new T.ShaderMaterial({
      uniforms,
      vertexShader: `
attribute vec4 paint;
attribute vec2 pivot;
#ifdef PUBLIC_SPACE
varying vec2 detail;
#endif
uniform float time,wheelPeriod;
varying vec3 P,N,metres;
flat out vec4 coating;
void main(){
 vec3 p=position;
 N=normal;
 metres=position;
 coating=paint;
 #ifdef PUBLIC_SPACE
 detail=pivot;
 #else
 if(pivot!=vec2(0.)){
 float a=time*6.2831853/max(1.,wheelPeriod);
 mat2 turn=mat2(cos(a),sin(a),-sin(a),cos(a));
 if(pivot.x>50.){
 vec2 centre=vec2(0.,${wheelHubHeight.toFixed(1)});
 p.xy=centre+turn*(p.xy-centre);
 N.xy=turn*N.xy;
 }else p.xy+=turn*pivot-pivot;
 }
 #endif
 P=(modelMatrix*vec4(p,1.)).xyz;
 gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
}`,
      fragmentShader:
        atmosphereShader +
        finish +
        fade +
        '\nconst float riverEnd=' +
        end.toFixed(2) +
        ';\n' +
        surfaces,
    })
    this.publicMaterial = new T.ShaderMaterial({
      uniforms,
      defines: { PUBLIC_SPACE: 1, NATURAL_TERRAIN: 1, FURNITURE_AXIS: furnitureAxis.toFixed(5) },
      vertexShader: this.material.vertexShader,
      fragmentShader: this.material.fragmentShader,
    })
  }

  /** Adds models for sites near (x, z) in metres and removes those out of range. */
  update(x: number, z: number, plots: Plot[]) {
    const keep = new Set<string>()
    for (const plot of plots) {
      const key = 'plot' + plot.x + ',' + plot.z
      keep.add(key)
      if (this.instances.has(key)) continue
      let geometry = this.courts.get(plot.kind)
      if (!geometry) {
        geometry = courtModel(plot.kind)
        this.courts.set(plot.kind, geometry)
      }
      const mesh = new T.Mesh(geometry, this.publicMaterial)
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
      let geometry = this.models.get(site.kind)
      if (!geometry) {
        geometry = riverModel(site.kind)
        this.models.set(site.kind, geometry)
      }
      const mesh = new T.Mesh(geometry, this.material)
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
