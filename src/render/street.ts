import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { StaticInstances } from './visibility.ts'
import { castCityShadow } from './shadows.ts'
import finish from './shaders/finish.glsl?raw'
import * as T from 'three'
import { lampGeometry, lampHead } from './lamp.ts'
import { worldgen as cfg } from '../core/config.ts'
import type { streetFurniture } from '../core/street.ts'

const c = cfg.street_lights,
  cover = cfg.manholes
const vertexShader = `
varying vec3 P,tint,N;
varying vec2 originXZ;
void main(){
 originXZ=instanceMatrix[3].xz;
 P=(instanceMatrix*vec4(position,1.)).xyz;
 N=normalize(mat3(instanceMatrix)*normal);
 #ifdef USE_COLOR
 tint=color;
 #endif
 gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
}`
function drainCover() {
  const r = cover.cover_diameter / 2,
    lip = cover.rim_width
  const parts: T.BufferGeometry[] = [new T.CircleGeometry(r, 40).rotateX(-Math.PI / 2)]
  for (const radius of [r - lip, r - lip * 0.1])
    parts.push(new T.TorusGeometry(radius, lip * 0.081, 5, 40).rotateX(-Math.PI / 2))
  for (let j = 0; j < 8; j++) {
    const angle = (j * Math.PI) / 4
    parts.push(
      new T.CylinderGeometry(0.21 * lip, 0.24 * lip, 0.011, 6).translate(
        (r - lip * 0.56) * Math.sin(angle),
        0.004,
        (r - lip * 0.56) * Math.cos(angle),
      ),
    )
  }
  return mergeGeometries(parts)
}
export class Street {
  readonly visibleLamps: StaticInstances
  private lampShadows: T.InstancedMesh
  lamps: T.InstancedMesh
  covers: T.InstancedMesh
  constructor(scene: T.Scene, uniforms: Record<string, T.IUniform>, shared: string) {
    this.lamps = new T.InstancedMesh(
      lampGeometry(),
      new T.ShaderMaterial({
        uniforms,
        vertexColors: true,
        vertexShader,
        fragmentShader:
          shared +
          finish +
          `
        varying vec3 tint,N;
        void main(){
          vec3 n=normalize(N);
          vec3 c=tint;
          if(tint.r<.8){
            c=finishSurface(c,n,normalize(cameraPosition-P),faceMetres(P,n),.67,1.);
            c*=.34+.66*smoothstep(.1,.64,P.y);
          }
          gl_FragColor=vec4(fog(c),1.);
        }`,
      }),
      1024,
    )
    // Offscreen lamps can still cast visible shadows.
    this.visibleLamps = new StaticInstances(this.lamps)
    this.lampShadows = new T.InstancedMesh(
      this.lamps.geometry,
      this.lamps.material,
      this.lamps.instanceMatrix.count,
    )
    castCityShadow(this.lampShadows)
    this.lampShadows.layers.disable(0)
    this.lampShadows.frustumCulled = false
    scene.add(this.lampShadows)
    this.covers = new T.InstancedMesh(
      drainCover(),
      new T.ShaderMaterial({
        uniforms,
        vertexShader,
        fragmentShader:
          shared +
          `
 varying vec2 originXZ;
 varying vec3 N;
 void main(){
 vec2 p=P.xz-originXZ;
 vec2 cell=abs(fract(p/${((cover.grid_spacing * cover.cover_diameter) / 2).toFixed(4)})-.5);
 float width=${(cover.grid_bar_width / (cover.grid_spacing * cover.cover_diameter)).toFixed(4)};
 float aa=min(.3,fwidth(cell.x)+fwidth(cell.y));
 float bars=1.-smoothstep(width*.7-aa*.27,width*1.5+aa*.27,min(cell.x,cell.y));
 float rim=step(${(cover.cover_diameter / 2 - cover.rim_width).toFixed(3)},length(p));
 vec3 c=vec3(${new T.Color(cover.material_color).toArray().join(',')})*(.12+.88*max(bars,rim));
 vec3 v=normalize(cameraPosition-P);
 c+=streetReflection(reflect(-v,normalize(N)),3.)*(.05+.22*rim+.25*(1.-N.y));
 gl_FragColor=vec4(fog(c),1.);
 }`,
      }),
      1024,
    )
    for (const mesh of [this.lamps, this.covers]) {
      mesh.frustumCulled = false
      scene.add(mesh)
    }
  }
  update(cells: Iterable<{ street?: ReturnType<typeof streetFurniture> }>, cx: number, cz: number) {
    let lights = 0,
      covers = 0
    const m = new T.Matrix4()
    for (const { street } of cells) {
      if (!street) continue
      for (const { x, z } of street.lamps)
        if (Math.hypot(x - cx, z - cz) < c.lod_light_distance + 64)
          this.lamps.setMatrixAt(
            lights++,
            m.makeRotationY(lampHead(x, z).angle).setPosition(x, 0, z),
          )
      for (const { x, y, z } of street.covers)
        if (Math.hypot(x - cx, z - cz) < 165)
          this.covers.setMatrixAt(covers++, m.makeTranslation(x, y + cover.cover_depth, z))
    }
    this.lamps.count = lights
    this.covers.count = covers
    this.visibleLamps.capture()
    this.lampShadows.count = lights
    this.lampShadows.instanceMatrix.array.set(
      this.lamps.instanceMatrix.array.subarray(0, lights * 16),
    )
    this.lampShadows.instanceMatrix.needsUpdate = this.covers.instanceMatrix.needsUpdate = true
  }
}
