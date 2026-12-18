// Instanced street lamps (with an offscreen shadow copy) and drain covers for the streamed cells.

import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

import { worldgen } from '../core/config.ts'
import type { streetFurniture } from '../core/street.ts'
import { lampGeometry, lampHead } from './lamp.ts'
import { castCityShadow } from './shadows.ts'
import { StaticInstances } from './visibility.ts'
import finish from './shaders/finish.glsl?raw'

const lights = worldgen.street_lights,
  cover = worldgen.manholes

/** Instance capacity for both lamps and covers. */
const capacity = 1024

/** Lamps are kept this far (metres) beyond the light LOD distance so their poles stay visible. */
const lampMargin = 64

/** Drain covers farther than this from the streaming centre (metres) are skipped. */
const coverRange = 165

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

/** Round cast drain cover: plate, two rim tori and eight raised studs, lying flat at y = 0. */
function drainCover() {
  const radius = cover.cover_diameter / 2,
    lip = cover.rim_width
  const parts: T.BufferGeometry[] = [new T.CircleGeometry(radius, 40).rotateX(-Math.PI / 2)]
  for (const ringRadius of [radius - lip, radius - lip * 0.1])
    parts.push(new T.TorusGeometry(ringRadius, lip * 0.081, 5, 40).rotateX(-Math.PI / 2))
  for (let j = 0; j < 8; j++) {
    const angle = (j * Math.PI) / 4
    parts.push(
      new T.CylinderGeometry(0.21 * lip, 0.24 * lip, 0.011, 6).translate(
        (radius - lip * 0.56) * Math.sin(angle),
        0.004,
        (radius - lip * 0.56) * Math.cos(angle),
      ),
    )
  }
  return mergeGeometries(parts)
}

/** Street lamps and drain covers near the streaming centre. */
export class Street {
  /** Per-camera visibility selection over the full captured lamp set. */
  readonly visibleLamps: StaticInstances

  /** Copy of every placed lamp on a shadow-only layer, so offscreen lamps still cast shadows. */
  private lampShadows: T.InstancedMesh

  lamps: T.InstancedMesh
  covers: T.InstancedMesh

  constructor(scene: T.Scene, uniforms: Record<string, T.IUniform>, atmosphereShader: string) {
    this.lamps = new T.InstancedMesh(
      lampGeometry(),
      new T.ShaderMaterial({
        uniforms,
        vertexColors: true,
        vertexShader,
        // Bright vertex colours (red >= 0.8) mark the lit lens; the dark cast body gets the
        // shared metal finish and darkens towards its base.
        fragmentShader:
          atmosphereShader +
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
      capacity,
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

    // The cover grating is a square grid of bars inside a solid rim, measured from the centre.
    this.covers = new T.InstancedMesh(
      drainCover(),
      new T.ShaderMaterial({
        uniforms,
        vertexShader,
        fragmentShader:
          atmosphereShader +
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
      capacity,
    )

    for (const mesh of [this.lamps, this.covers]) {
      mesh.frustumCulled = false
      scene.add(mesh)
    }
  }

  /** Rebuild lamp and cover instances from `cells` around the streaming centre `(cx, cz)`. */
  update(cells: Iterable<{ street?: ReturnType<typeof streetFurniture> }>, cx: number, cz: number) {
    let lampCount = 0,
      coverCount = 0
    const matrix = new T.Matrix4()
    for (const { street } of cells) {
      if (!street) continue
      for (const { x, z } of street.lamps)
        if (Math.hypot(x - cx, z - cz) < lights.lod_light_distance + lampMargin)
          this.lamps.setMatrixAt(
            lampCount++,
            matrix.makeRotationY(lampHead(x, z).angle).setPosition(x, 0, z),
          )
      for (const { x, y, z } of street.covers)
        if (Math.hypot(x - cx, z - cz) < coverRange)
          this.covers.setMatrixAt(coverCount++, matrix.makeTranslation(x, y + cover.cover_depth, z))
    }
    this.lamps.count = lampCount
    this.covers.count = coverCount
    this.visibleLamps.capture()
    this.lampShadows.count = lampCount
    this.lampShadows.instanceMatrix.array.set(
      this.lamps.instanceMatrix.array.subarray(0, lampCount * 16),
    )
    this.lampShadows.instanceMatrix.needsUpdate = this.covers.instanceMatrix.needsUpdate = true
  }
}
