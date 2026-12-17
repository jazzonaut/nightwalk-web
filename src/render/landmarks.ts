import { publicSpace } from '../core/places.ts'
import { roofFrame } from './crowns.ts'
import { RiverLandmarks } from './riverLandmarks.ts'
import { marketLot } from '../core/viaduct.ts'
import { castCityShadow } from './shadows.ts'
import * as T from 'three'
import type { World } from '../core/world.ts'
import type { Block } from '../core/buildings.ts'
import { scenery, worldgen, core } from '../core/config.ts'
import { chunkSize } from '../core/roads.ts'
import { Batch } from './batch.ts'
import { sidewalkTop } from './pavement.ts'
import { type Crown, civicPlots, landmarks } from './hierarchy.ts'
import finish from './shaders/finish.glsl?raw'
import fade from './shaders/detail-fade.glsl?raw'

// Keep a full ring of neighbours for the local height comparison and
// another chunk of slack for camera motion before the next upload.
export const crownRange = (worldgen.chunks.load_radius - 2) * chunkSize
const steel = new T.Color(scenery.facades.alloy)
const bronze = new T.Color(core.graphics.waterways.quay_timber).multiplyScalar(0.45)
const slate = new T.Color(scenery.facades.graphite)
const V = T.Vector3
export class Landmarks {
  private pieces: Batch
  private river: RiverLandmarks
  constructor(scene: T.Scene, shared: string, uniforms: Record<string, T.IUniform>) {
    this.river = new RiverLandmarks(scene, shared, uniforms, crownRange)
    this.pieces = new Batch(
      scene,
      new T.BoxGeometry(),
      1,
      32768,
      new T.ShaderMaterial({
        uniforms,
        vertexShader: `
 varying vec3 P,local,tint;
 flat out vec3 wallNormal;
 void main(){
 P=(instanceMatrix*vec4(position,1.)).xyz;
 local=position;
 wallNormal=normalize(mat3(instanceMatrix)*normal);
 tint=instanceColor*(.81+.19*normal.y+.12*normal.x);
 gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
 }`,
        fragmentShader:
          shared +
          finish +
          fade +
          `
 varying vec3 local,tint;
 flat in vec3 wallNormal;
 uniform float squareLight,squareEnd;
 void main(){
 // The blue sky fills the shaded canopy and roof steel.
 vec3 c=tint+vec3(.001,.005,.023);
 if(tint.g<0.&&abs(wallNormal.z)>.5){
    // Backlit enamel dial. Read from the outside of either clock face.
    vec2 dial=vec2(local.x*sign(local.z),local.y)*2.;
    float r=length(dial),aa=max(.008,fwidth(r));
    float angle=atan(dial.x,dial.y+.0001);
    float band=smoothstep(.7-aa,.7+aa,r)*(1.-smoothstep(.86-aa,.86+aa,r));
    float ticks=band*smoothstep(.71,.96,cos(angle*12.));
    float scale=1.-smoothstep(.025,.085,aa);
    float minuteMarks=band*smoothstep(.75,.84,r)*smoothstep(.52,.92,cos(angle*60.))*scale;
    float bezel=1.-smoothstep(.023,.023+aa,abs(r-.885));
    float rim=1.-smoothstep(.015,.015+aa,abs(r-.94));
    float elapsed=time*6.2831853/3600.;
    vec2 hand=vec2(sin(1.1+elapsed),cos(1.1+elapsed));
    vec2 shortHand=vec2(sin(-1.48+elapsed/12.),cos(-1.48+elapsed/12.));
    float minute=length(dial-hand*clamp(dot(dial,hand),0.,.76));
    float hour=length(dial-shortHand*clamp(dot(dial,shortHand),0.,.51));
    float hands=1.-smoothstep(.037,.037+aa,min(minute,hour));
    vec3 copper=foundryBrass(P.xy,wallNormal,normalize(cameraPosition-P));
    float hub=1.-smoothstep(.072,.072+aa,r);
    float studs=1.-smoothstep(.041,.041+aa,length(abs(dial)-.86));
    c=vec3(.009,.027,.039)*(.64+noise(P.xy*.85));
    c+=copper*(bezel+hub+studs+.34*smoothstep(.96,1.02,r));
    c+=vec3(1.,.54,.19)*(.07*exp(-r)+max(max(ticks+.39*minuteMarks,hands),rim));
 }else if(tint.r<0.){
 // Paving centred on the open pickup route. A brass compass and
 // double border lead to the two covered benches.
 vec2 p=local.xz;
 float d=length(p),edge=max(abs(p.x),abs(p.y));
 float pixel=max(.0001,fwidth(d));
 float ring=min(abs(d-.212),abs(d-.18));
 float ray=min(min(abs(p.x),abs(p.y)),abs(abs(p.x)-abs(p.y))*.7071);
 float star=ray+.19*d;
 float line=min(min(ring,abs(edge-.461)),abs(star-.031));
 // Top faces preserve the full colour attribute. Inlay for each walk
 // follows the same local coordinates as the surrounding furniture.
 int kind=int(tint.b+.5);
 if(kind==0)line=min(abs(edge-.461),abs(d-.19-.033*cos(8.*atan(p.y,p.x))));
 if(kind==2)line=min(abs(edge-.461),abs(mod(d+.035,.07)-.035)+max(0.,d-.31));
 if(kind==4)line=min(abs(edge-.461),abs(max(abs(p.x),abs(p.y))-.235));
 if(kind==5)line=min(abs(edge-.461),abs(abs(p.x)+abs(p.y)-.3));
 if(kind==6)line=min(abs(edge-.461),abs(abs(p.x)-.291)+step(.045,mod(p.y+.5,.08)));
 float brass=1.-smoothstep(.001,.001+pixel,line);
 vec2 joints=abs(fract((p+.5)*24.)-.5);
 float seam=1.-smoothstep(.012,.012+24.*pixel,min(joints.x,joints.y));
 c=vec3(.01,.022,.075)*(.76+.4*noise(P.xz*1.4))*(1.-.48*seam);
 if(kind==6)c=mix(c,vec3(.042,.043,.059)*(.6+noise(P.xz*3.)),.74);
 if(kind==2)c+=vec3(.0,.094,.16)*squareLight*exp(-14.*length(abs(p)-vec2(.31,.2)));
 if(kind==0)c+=vec3(.013,.043,.018)*exp(-12.*abs(abs(p.x)-.32));
 c+=(kind==2?vec3(.1,.45,.56):vec3(.38,.19,.067))*brass/(1.+115.*pixel);
 vec2 lamps=vec2(abs(p.x)-.376,mod(p.y+.0875,.175)-.0875);
 c+=vec3(.18,.128,.094)*squareLight*exp(-12.*length(lamps))*(1.-smoothstep(.35,.46,abs(p.y)));
 }else if(max(tint.r,max(tint.g,tint.b))<.5){
    vec2 metres=faceMetres(P,wallNormal);
    vec3 eye=normalize(cameraPosition-P);
    c=finishSurface(max(c,vec3(.012)),wallNormal,eye,metres,.55,1.);
    if(tint.r>tint.b)c=mix(c,foundryBrass(metres,wallNormal,eye),.36);
 }
 fadeDetail(tint.r<0.||P.y<6.?squareEnd:${crownRange.toFixed(1)});
 gl_FragColor=vec4(fog(c),1.);
 }`,
      }),
    )
    castCityShadow(this.pieces)
    this.pieces.name = 'Civic squares and skyline crowns'
  }
  update(world: World) {
    const plots = []
    this.pieces.count = 0
    steel.set(scenery.facades.alloy)
    slate.set(scenery.facades.graphite)
    const winners = landmarks(world.cells)
    for (const [block, kind] of winners) {
      if (block.seed % 4 === 0) this.crown(block, kind)
      else roofFrame(this.pieces, block, steel, bronze)
    }
    for (const cell of world.cells.values()) {
      const reach = Math.ceil(scenery.visibility.facade_end / chunkSize) + 1
      if (Math.max(Math.abs(cell.i - world.center.x), Math.abs(cell.j - world.center.z)) > reach)
        continue
      for (const [x, z, X, Z] of civicPlots(cell)) {
        const kind = publicSpace((x + X) / 2, (z + Z) / 2, marketLot(x, z, X, Z))
        if (kind !== 1) plots.push({ x: (x + X) / 2, z: (z + Z) / 2, kind })
        this.square(
          (x + X) / 2,
          (z + Z) / 2,
          Math.min(X - x, Z - z) - 2 * worldgen.roads.sidewalk_width,
          kind,
        )
      }
    }
    this.river.update((world.center.x + 0.5) * chunkSize, (world.center.z + 0.5) * chunkSize, plots)
    this.pieces.flush()
    return winners
  }
  private crown({ box }: Block, kind: Crown) {
    const c = box.getCenter(new V()),
      size = box.getSize(new V())
    const y = box.max.y,
      h = scenery.blocks.crown_height
    const twin = kind === 'frame'
    const lens = new T.Color(twin ? '#93dfec' : '#ffc479').multiplyScalar(1.38)
    // Stay on the outside corners to leave the rooftop landing clear.
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const x = c.x + (sx * size.x) / 2,
          z = c.z + (sz * size.z) / 2
        const tall = twin ? sx > 0 : sx === sz
        const top = h * (tall ? (twin ? 1.5 : 0.67) : 0.44)
        const part = (a: number, b: number, width: number, color: T.Color, inset = 0) =>
          this.pieces.put(
            new V(x - sx * inset, y + (a + b) / 2, z - sz * inset),
            new V(width, b - a, width),
            color,
          )
        part(-Math.min(size.y * 0.85, h * 1.65), top * 0.28, 1.36, steel)
        part(-Math.min(size.y * 0.8, h * 1.5), top * 0.24, 0.24, lens, -0.72)
        part(top * 0.28, top * 0.34, 1.54, bronze)
        part(top * 0.34, top * 0.72, 1.08, slate)
        for (const s of [-1, 1])
          this.pieces.put(
            new V(x + sx * 0.51, y + top * 0.53, z + sz * s * 0.38),
            new V(0.16, top * 0.36, 0.12),
            lens,
          )
        part(top * 0.72, top * 0.8, 1.16, lens)
        part(top * 0.8, top, 0.54, steel)
        if (tall) part(top, top + 2, 0.18, lens)
      }
    for (const side of [-1, 1]) {
      const across = twin ? size.z : size.x
      const length = across - 1.3
      const beam = (level: number, thickness: number, depth: number, color: T.Color) => {
        this.pieces.put(
          new V(
            c.x + (twin ? (side * size.x) / 2 : 0),
            y + level,
            c.z + (twin ? 0 : (side * size.z) / 2),
          ),
          new V(twin ? depth : length, thickness, twin ? length : depth),
          color,
        )
      }
      const top = h * (twin && side > 0 ? 1.18 : 0.21)
      if (!twin) {
        // A stepped copper pediment on the facade line, clear of the roof centre.
        const width = Math.min(length * 0.74, h * 0.47)
        const front = (
          offset: number,
          level: number,
          out: number,
          w: number,
          height: number,
          d: number,
          color: T.Color,
        ) =>
          this.pieces.put(
            new V(c.x + offset, y + level, c.z + side * (size.z / 2 + out)),
            new V(w, height, d),
            color,
          )
        front(0, h * 0.45, 0, width, h * 0.9, 1.36, steel)
        for (const s of [-1, 1])
          for (let i = 0; i < 3; i++) {
            const offset = s * (width / 2 + 0.31 + i * 0.61)
            if (Math.abs(offset) > length / 2) continue
            const level = h * (0.76 - i * 0.14)
            front(offset, level * 0.5, 0, 0.59, level, 1.43, bronze)
            front(offset, level * 0.5, 0.74, 0.12, level, 0.1, lens)
          }
        if (kind === 'clock') {
          front(0, h * 0.6, 0.72, width, width, 0.16, new T.Color(0, -1, 0))
          // Ribbed bell chamber, copper pilasters and a stepped weather cap.
          const sill = h * 0.6 - width * 0.5
          for (const s of [-1, 1]) {
            front(s * width * 0.466, h * 0.44, 0.736, width * 0.045, h * 0.87, 0.24, bronze)
            front(s * width * 0.466, sill, 0.87, width * 0.076, 0.43, 0.29, bronze)
          }
          front(0, sill - 0.21, 0.816, width * 0.93, 0.29, 0.47, bronze)
          front(0, sill - 0.49, 0.732, width * 0.83, 0.11, 0.19, lens)
          for (let i = -3; i <= 3; i++) {
            const height = Math.max(0.22, sill - h * 0.23 - 0.76 - Math.abs(i) * 0.21)
            front(
              i * width * 0.109,
              sill - 0.67 - height / 2,
              0.791,
              width * 0.073,
              height,
              0.28,
              bronze,
            )
          }
          front(0, h * 0.876, 0.1, width * 1.04, 0.36, 1.83, bronze)
          front(0, h * 1.027, 0, width * 0.72, 0.26, 1.56, steel)
          front(0, h * 1.062, 0, width * 0.43, 0.89, 1.11, bronze)
        } else
          for (let i = -2; i <= 2; i++) {
            const height = h * (0.84 - Math.abs(i) * 0.097)
            front(i * width * 0.18, height * 0.5, 0.71, width * 0.15, height, 0.32, bronze)
            front(i * width * 0.18, height * 0.5, 0.89, 0.095, height, 0.08, lens)
          }
        front(0, h * 0.91, 0, width * 0.82, 0.44, 1.48, lens)
        front(0, h * 0.97, 0, width * 0.61, h * 0.1, 1.24, bronze)
        front(0, h * 1.15, 0, 0.31, h * 0.29, 0.32, steel)
        front(0, h * 1.31, 0, 0.26, 0.64, 0.26, lens)
      }
      if (twin && side > 0) {
        // A slatted signal gallery on the high edge of Northline buildings.
        for (let i = -4; i <= 4; i++) {
          const rise = (1 - Math.abs(i) * 0.15) * top * 0.23
          const px = c.x + size.x / 2,
            pz = c.z + (length * i) / 10
          this.pieces.put(new V(px, y + top - rise * 0.5, pz), new V(0.51, rise, 0.41), steel)
          this.pieces.put(new V(px, y + top - rise, pz), new V(0.6, 0.32, 0.48), lens)
        }
      }
      beam(top, 1.05, 0.92, steel)
      beam(top - 0.55, 0.15, 0.8, lens)
      for (const s of [-1, 1]) {
        const end = new V(
          c.x + (twin ? (side * size.x) / 2 : (s * length) / 2),
          y + top,
          c.z + (twin ? (s * length) / 2 : (side * size.z) / 2),
        )
        this.pieces.link(
          end,
          end
            .clone()
            .add(new V(twin ? 0 : -s * length * 0.32, -top, twin ? -s * length * 0.32 : 0)),
          0.41,
          steel,
        )
      }
    }
  }
  private square(x: number, z: number, size: number, kind: number) {
    const box = (
      u: number,
      y: number,
      v: number,
      w: number,
      h: number,
      d: number,
      color: T.Color,
    ) => this.pieces.put(new V(x + u, sidewalkTop + y, z + v), new V(w, h, d), color)
    box(0, 0.016, 0, size, 0.032, size, new T.Color(-1, 0, kind))
    if (kind !== 1) return
    const lamp = new T.Color(core.graphics.waterways.quay_light).multiplyScalar(
      1.45 * scenery.blocks.square_lighting,
    )
    for (const s of [-1, 1]) {
      const u = s * size * 0.376
      const length = size * 0.76
      // A pair of timber arcades frames a clear axis in both directions.
      box(u, 4, 0, 3.4, 0.24, length, slate)
      box(u - s * 1.64, 3.91, 0, 0.17, 0.28, length, bronze)
      box(u - s * 1.57, 3.76, 0, 0.09, 0.055, length, lamp)
      for (let k = -8; k <= 8; k++) box(u, 4.18, (k * length) / 18, 3.78, 0.15, 0.18, bronze)
      for (let i = -2; i <= 2; i++) {
        const v = i * size * 0.175
        box(u + s * 0.82, 1.94, v, 0.34, 3.88, 0.34, steel)
        box(u + s * 0.82, 0.43, v, 0.67, 0.85, 0.67, slate)
        box(u + s * 0.82, 3.66, v, 1.61, 0.18, 0.34, bronze)
        box(u, 3.57, v, 0.065, 0.66, 0.065, bronze)
        box(u, 2.99, v, 0.45, 0.78, 0.45, lamp)
        for (const edge of [-1, 1]) {
          box(u - s * 0.23, 2.99, v + edge * 0.2, 0.045, 0.78, 0.04, slate)
          box(u, 2.99 + edge * 0.27, v, 0.47, 0.036, 0.47, bronze)
        }
        for (const cap of [-1, 1]) box(u, 2.99 + cap * 0.408, v, 0.56, 0.09, 0.56, slate)
        if (i === 0) continue
        const seat = v - Math.sign(v) * size * 0.0875
        for (const end of [-1, 1]) {
          const leg = seat + end * size * 0.054
          box(u, 0.27, leg, 0.69, 0.48, 0.15, steel)
          box(u + s * 0.38, 0.66, leg, 0.09, 0.78, 0.11, steel)
        }
        for (let slat = -2; slat <= 2; slat++)
          box(u + slat * 0.165, 0.52, seat, 0.147, 0.08, size * 0.15, bronze)
        for (const y of [0.75, 0.95]) box(u + s * 0.29, y, seat, 0.09, 0.16, size * 0.15, bronze)
      }
    }
  }
}
