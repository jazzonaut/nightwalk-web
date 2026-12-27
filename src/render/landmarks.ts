// Civic squares and skyline crowns. Separate batches hold paved squares,
// their arcades and the rooftop crowns of landmark buildings, and drives the river
// landmark models. The fragment shader paints the clock dials and square inlays.

import * as T from 'three'

import type { Block } from '../core/buildings.ts'
import { scenery, worldgen, core } from '../core/config.ts'

import { chunkSize } from '../core/roads.ts'
import { lakeFor } from '../core/lakes.ts'
import { civicKind, fountainOffset, furnitureAxis } from '../core/public-spaces.ts'
import type { World } from '../core/world.ts'
import { Batch } from './batch.ts'
import { addRoofCrown } from './crowns.ts'
import { type Crown, civicPlots, landmarks } from './hierarchy.ts'
import { sidewalkTop, pavementCuts, snapPaving } from './pavement.ts'
import { RiverLandmarks } from './river-landmarks.ts'
import type { CityShadows } from './shadows.ts'
import { StaticInstances } from './visibility.ts'
import fade from './shaders/detail-fade.glsl?raw'
import finish from './shaders/finish.glsl?raw'

/**
 * Fade distance in metres for crowns and river landmarks. Keep a full ring of neighbours
 * for the local height comparison and another chunk of slack for camera motion before the
 * next upload.
 */
export const crownRange = (worldgen.chunks.load_radius - 2) * chunkSize

const V = T.Vector3

// Shared palette. Steel and slate follow the live facade settings in update().
const steel = new T.Color(scenery.facades.alloy)
const bronze = new T.Color(core.graphics.waterways.quay_timber).multiplyScalar(0.45)
const slate = new T.Color(scenery.facades.graphite)

/**
 * Instance colour markers read by the fragment shader. A negative green channel paints a
 * clock dial; a negative red channel paints square paving, with the square kind in blue.
 */
const timber = new T.Color(0, 0, -1)
const clockDial = new T.Color(0, -1, 0)

/** Civic squares, skyline crowns and river landmarks around the loaded city. */
export class Landmarks {
  /** The camera draws a compact subset while shadows retain every loaded piece. */
  readonly visible: StaticInstances
  readonly visiblePaving: StaticInstances
  private paving: Batch
  private pieces: Batch
  private river: RiverLandmarks

  constructor(
    scene: T.Scene,
    atmosphereShader: string,
    uniforms: Record<string, T.IUniform>,
    shadows: CityShadows,
  ) {
    this.river = new RiverLandmarks(scene, atmosphereShader, uniforms, crownRange)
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
 flat out vec2 squareCentre;
 void main(){
 P=(instanceMatrix*vec4(position,1.)).xyz;
 local=position;
 squareCentre=instanceMatrix[3].xz;
 if(instanceColor.r<0.){
   vec2 size=vec2(instanceMatrix[0].x,instanceMatrix[2].z);
   vec2 tileUV=position.xz+.5;
   ${snapPaving}
   P.xz=snapped;
   local.xz=(snapped-lower)/size-.5;
 }
 wallNormal=normalize(mat3(instanceMatrix)*normal);
 tint=instanceColor*(.81+.19*normal.y+.12*normal.x);
 gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
 }`,
        fragmentShader:
          atmosphereShader +
          finish +
          fade +
          `
 varying vec3 local,tint;
 flat in vec3 wallNormal;
 flat in vec2 squareCentre;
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
 // Square paving with a brass border and inlay: a compass with a
 // double ring by default, replaced below for some kinds. Every kind
 // gets lantern glow along the Compass plaza's two arcade lines.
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
 float brass=1.-smoothstep(.00045,.00045+pixel,line);
 vec2 joints=abs(fract((p+.5)*24.)-.5);
 float seam=1.-smoothstep(.004,.004+15.*pixel,min(joints.x,joints.y));
 float grit=texture2D(aggregate,P.xz*.6).r;
 float fleck=texture2D(mineral,P.xz*.31).g;
 float slab=noise(floor((p+.5)*24.+.5)*3.1);
 vec3 stone=mix(vec3(.034,.036,.044),vec3(.077,.071,.066),slab)*(.36+.51*grit+.48*fleck);
 vec3 viewDir=normalize(-surfaceVector());
 c=finishSurface(stone,wallNormal,viewDir,P.xz,.22,1.)*(1.-.52*seam);
 if(kind==6)c=mix(c,vec3(.042,.043,.059)*(.6+noise(P.xz*3.)),.74);
 vec2 metres=abs(P.xz-squareCentre);
 float axis=${furnitureAxis};
 if(kind==2){
    float basin=distance(metres,vec2(axis,${fountainOffset}));
    c*=.39+.61*smoothstep(1.75,2.38,basin);
    c+=vec3(.12,.066,.026)*squareLight*exp(-2.3*abs(basin-1.95))*grit;
 }
 if(kind==0){
   float bed=length(max(vec2(abs(metres.x-axis),metres.y)-vec2(1.25,5.75),vec2(0.)));
   c*=.42+.58*smoothstep(.0,.79,bed);
 }
 c+=foundryBrass(P.xz,wallNormal,viewDir)*(.12+.37*grit)*brass/(1.+115.*pixel);
 vec2 lamps=vec2(abs(p.x)-.376,mod(p.y+.0875,.175)-.0875);
 if(kind==1)c+=vec3(.19,.091,.038)*squareLight*exp(-21.*length(lamps))*(1.-smoothstep(.35,.46,abs(p.y)))*(.4+grit);
 }else if(tint.b<0.){
   vec2 wood=vec2(P.z,abs(wallNormal.y)>.5?P.x:P.y);
   float grain=texture2D(aggregate,wood*vec2(.38,5.4)).r;
   c=finishSurface(vec3(.091,.045,.021)*(.39+grain),wallNormal,normalize(-surfaceVector()),wood,.38,1.);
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
    // The thin inlay follows every street grade break. Keep crown boxes coarse.
    this.paving = new Batch(
      scene,
      new T.BoxGeometry(1, 1, 1, pavementCuts, 1, pavementCuts),
      1,
      1024,
      this.pieces.material as T.ShaderMaterial,
    )
    this.paving.name = 'Civic square paving'
    this.visiblePaving = new StaticInstances(this.paving)
    this.visible = new StaticInstances(this.pieces)
    shadows.addCasters(scene, this.pieces, this.visible)
    this.pieces.name = 'Civic squares and skyline crowns'
  }

  /**
   * Rebuilds crowns, squares and river landmarks for the loaded cells.
   * Returns the landmark winners chosen for this layout.
   */
  update(world: World) {
    const plots = []
    this.paving.count = this.pieces.count = 0
    steel.set(scenery.facades.alloy)
    slate.set(scenery.facades.graphite)

    const winners = landmarks(world.cells)
    for (const [block, kind] of winners) {
      if (block.indigo) continue
      if (block.seed % 4 === 0) this.crown(block, kind)
      else addRoofCrown(this.pieces, block, steel, bronze)
    }

    // Squares only within facade range (in chunks), plus one for slack.
    for (const cell of world.cells.values()) {
      const reach = Math.ceil(scenery.visibility.facade_end / chunkSize) + 1
      if (Math.max(Math.abs(cell.i - world.center.x), Math.abs(cell.j - world.center.z)) > reach)
        continue
      for (const plot of civicPlots(cell)) {
        if (lakeFor(cell, plot)) continue
        const [minX, minZ, maxX, maxZ] = plot
        const centerX = (minX + maxX) / 2
        const centerZ = (minZ + maxZ) / 2
        const kind = civicKind(cell, plot)
        if (kind !== 1) plots.push({ x: centerX, z: centerZ, kind })
        this.square(
          centerX,
          centerZ,
          Math.min(maxX - minX, maxZ - minZ) - 2 * worldgen.roads.sidewalk_width,
          kind,
        )
      }
    }

    this.river.update((world.center.x + 0.5) * chunkSize, (world.center.z + 0.5) * chunkSize, plots)
    this.visiblePaving.capture()
    this.visible.capture()
    return winners
  }

  /**
   * Adds a rooftop crown to a landmark block: corner towers plus either twin signal beams
   * ('frame') or a stepped facade pediment, with a clock face for 'clock'.
   */
  private crown({ box }: Block, kind: Crown) {
    const center = box.getCenter(new V())
    const size = box.getSize(new V())
    const roofY = box.max.y
    const crownHeight = scenery.blocks.crown_height
    const twin = kind === 'frame'
    const lens = new T.Color(twin ? '#93dfec' : '#ffc479').multiplyScalar(1.38)

    // Corner towers. Stay on the outside corners to leave the rooftop landing clear.
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const x = center.x + (sx * size.x) / 2
        const z = center.z + (sz * size.z) / 2
        const tall = twin ? sx > 0 : sx === sz
        const top = crownHeight * (tall ? (twin ? 1.5 : 0.67) : 0.44)
        // Column from `bottom` to `upper` metres above the roof, `inset` towards the centre.
        const part = (bottom: number, upper: number, width: number, color: T.Color, inset = 0) =>
          this.pieces.put(
            new V(x - sx * inset, roofY + (bottom + upper) / 2, z - sz * inset),
            new V(width, upper - bottom, width),
            color,
          )
        part(-Math.min(size.y * 0.85, crownHeight * 1.65), top * 0.28, 1.36, steel)
        part(-Math.min(size.y * 0.8, crownHeight * 1.5), top * 0.24, 0.24, lens, -0.72)
        part(top * 0.28, top * 0.34, 1.54, bronze)
        part(top * 0.34, top * 0.72, 1.08, slate)
        for (const s of [-1, 1])
          this.pieces.put(
            new V(x + sx * 0.51, roofY + top * 0.53, z + sz * s * 0.38),
            new V(0.16, top * 0.36, 0.12),
            lens,
          )
        part(top * 0.72, top * 0.8, 1.16, lens)
        part(top * 0.8, top, 0.54, steel)
        if (tall) part(top, top + 2, 0.18, lens)
      }

    // Two facades: beams spanning the roof edge, with a pediment or signal gallery.
    for (const side of [-1, 1]) {
      const across = twin ? size.z : size.x
      const length = across - 1.3
      /** Beam along the roof edge at `level` metres above the roof. */
      const beam = (level: number, thickness: number, depth: number, color: T.Color) => {
        this.pieces.put(
          new V(
            center.x + (twin ? (side * size.x) / 2 : 0),
            roofY + level,
            center.z + (twin ? 0 : (side * size.z) / 2),
          ),
          new V(twin ? depth : length, thickness, twin ? length : depth),
          color,
        )
      }
      const top = crownHeight * (twin && side > 0 ? 1.18 : 0.21)
      if (!twin) {
        // A stepped copper pediment on the facade line, clear of the roof centre.
        const width = Math.min(length * 0.74, crownHeight * 0.47)
        /** Box on the facade: `offset` along it, `outward` from it, `level` above the roof. */
        const front = (
          offset: number,
          level: number,
          outward: number,
          boxWidth: number,
          height: number,
          depth: number,
          color: T.Color,
        ) =>
          this.pieces.put(
            new V(center.x + offset, roofY + level, center.z + side * (size.z / 2 + outward)),
            new V(boxWidth, height, depth),
            color,
          )
        front(0, crownHeight * 0.45, 0, width, crownHeight * 0.9, 1.36, steel)
        for (const s of [-1, 1])
          for (let i = 0; i < 3; i++) {
            const offset = s * (width / 2 + 0.31 + i * 0.61)
            if (Math.abs(offset) > length / 2) continue
            const level = crownHeight * (0.76 - i * 0.14)
            front(offset, level * 0.5, 0, 0.59, level, 1.43, bronze)
            front(offset, level * 0.5, 0.74, 0.12, level, 0.1, lens)
          }
        if (kind === 'clock') {
          front(0, crownHeight * 0.6, 0.72, width, width, 0.16, clockDial)
          // Ribbed bell chamber, copper pilasters and a stepped weather cap.
          const sill = crownHeight * 0.6 - width * 0.5
          for (const s of [-1, 1]) {
            front(
              s * width * 0.466,
              crownHeight * 0.44,
              0.736,
              width * 0.045,
              crownHeight * 0.87,
              0.24,
              bronze,
            )
            front(s * width * 0.466, sill, 0.87, width * 0.076, 0.43, 0.29, bronze)
          }
          front(0, sill - 0.21, 0.816, width * 0.93, 0.29, 0.47, bronze)
          front(0, sill - 0.49, 0.732, width * 0.83, 0.11, 0.19, lens)
          for (let i = -3; i <= 3; i++) {
            const height = Math.max(0.22, sill - crownHeight * 0.23 - 0.76 - Math.abs(i) * 0.21)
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
          front(0, crownHeight * 0.876, 0.1, width * 1.04, 0.36, 1.83, bronze)
          front(0, crownHeight * 1.027, 0, width * 0.72, 0.26, 1.56, steel)
          front(0, crownHeight * 1.062, 0, width * 0.43, 0.89, 1.11, bronze)
        } else
          // Five fluted pilasters, tallest in the middle.
          for (let i = -2; i <= 2; i++) {
            const height = crownHeight * (0.84 - Math.abs(i) * 0.097)
            front(i * width * 0.18, height * 0.5, 0.71, width * 0.15, height, 0.32, bronze)
            front(i * width * 0.18, height * 0.5, 0.89, 0.095, height, 0.08, lens)
          }
        // Cornice, attic and finial.
        front(0, crownHeight * 0.91, 0, width * 0.82, 0.44, 1.48, lens)
        front(0, crownHeight * 0.97, 0, width * 0.61, crownHeight * 0.1, 1.24, bronze)
        front(0, crownHeight * 1.15, 0, 0.31, crownHeight * 0.29, 0.32, steel)
        front(0, crownHeight * 1.31, 0, 0.26, 0.64, 0.26, lens)
      }
      if (twin && side > 0) {
        // A slatted signal gallery on the high edge of Northline buildings.
        for (let i = -4; i <= 4; i++) {
          const rise = (1 - Math.abs(i) * 0.15) * top * 0.23
          const slatX = center.x + size.x / 2
          const slatZ = center.z + (length * i) / 10
          this.pieces.put(
            new V(slatX, roofY + top - rise * 0.5, slatZ),
            new V(0.51, rise, 0.41),
            steel,
          )
          this.pieces.put(new V(slatX, roofY + top - rise, slatZ), new V(0.6, 0.32, 0.48), lens)
        }
      }
      beam(top, 1.05, 0.92, steel)
      beam(top - 0.55, 0.15, 0.8, lens)
      // Diagonal braces from each beam end down to the roof.
      for (const s of [-1, 1]) {
        const end = new V(
          center.x + (twin ? (side * size.x) / 2 : (s * length) / 2),
          roofY + top,
          center.z + (twin ? (s * length) / 2 : (side * size.z) / 2),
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

  /**
   * Adds a paved civic square of `size` metres centred on (x, z). Kind 1 squares also get
   * two timber arcades with lanterns and benches along opposite edges.
   */
  private square(x: number, z: number, size: number, kind: number) {
    /** Box at offset (u, y, v) metres from the square centre at pavement height. */
    const box = (
      u: number,
      y: number,
      v: number,
      width: number,
      height: number,
      depth: number,
      color: T.Color,
    ) => this.pieces.put(new V(x + u, sidewalkTop + y, z + v), new V(width, height, depth), color)
    this.paving.put(
      new V(x, sidewalkTop + 0.016, z),
      new V(size, 0.032, size),
      new T.Color(-1, 0, kind),
    )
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
      for (let rafter = -8; rafter <= 8; rafter++)
        box(u, 4.18, (rafter * length) / 18, 3.78, 0.15, 0.18, bronze)
      for (let i = -2; i <= 2; i++) {
        // Posts, plinths and brackets, with a hanging lantern between them.
        const v = i * size * 0.175
        box(u + s * 0.82, 1.94, v, 0.34, 3.88, 0.34, steel)
        box(u + s * 0.82, 0.43, v, 0.67, 0.85, 0.67, slate)
        box(u + s * 0.82, 3.66, v, 1.61, 0.18, 0.34, bronze)
        box(u, 3.57, v, 0.065, 0.66, 0.065, bronze)
        box(u, 2.99, v, 0.34, 0.65, 0.34, lamp)
        for (const edge of [-1, 1]) {
          for (const face of [-1, 1])
            box(u + face * 0.17, 2.99, v + edge * 0.17, 0.031, 0.68, 0.031, slate)
          box(u, 2.99 + edge * 0.26, v, 0.37, 0.026, 0.37, bronze)
        }
        for (const cap of [-1, 1]) box(u, 2.99 + cap * 0.35, v, 0.43, 0.076, 0.43, slate)
        if (i === 0) continue

        // A slatted bench between each pair of posts.
        const seat = v - Math.sign(v) * size * 0.0875
        for (const end of [-1, 1]) {
          const leg = seat + end * size * 0.054
          box(u, 0.44, leg, 0.71, 0.086, 0.102, steel)
          box(u, 0.08, leg, 0.69, 0.096, 0.178, slate)
          for (const d of [-1, 1]) {
            box(u + d * 0.267, 0.261, leg, 0.078, 0.31, 0.093, steel)
            box(u + d * 0.267, 0.116, leg, 0.124, 0.068, 0.136, bronze)
          }
          box(u + s * 0.38, 0.66, leg, 0.09, 0.78, 0.11, steel)
        }
        for (let slat = -2; slat <= 2; slat++)
          box(u + slat * 0.165, 0.52, seat, 0.147, 0.08, size * 0.15, timber)
        for (const y of [0.75, 0.95]) box(u + s * 0.29, y, seat, 0.09, 0.16, size * 0.15, timber)
      }
    }
  }
}
