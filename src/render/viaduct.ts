import { Roads, directions } from './motorways.ts'
import { oldEnd } from '../core/motorways.ts'
import { StaticInstances, type CameraVolumes } from './visibility.ts'
import * as T from 'three'
import { scenery, worldgen } from '../core/config.ts'
import { laneWidth, laneHalf } from '../core/streetPlan.ts'
import { chunkSize } from '../core/roads.ts'
import {
  cord,
  markets,
  supports,
  pierOffset,
  pierBase,
  crownDepth,
  section,
  type Market,
} from '../core/viaduct.ts'
import type { World } from '../core/world.ts'
import { Batch } from './batch.ts'
import fade from './shaders/detail-fade.glsl?raw'
import bevelShader from './shaders/bevel.glsl?raw'
import finish from './shaders/finish.glsl?raw'
const V = T.Vector3,
  C = T.Color,
  m = worldgen.motorway,
  look = scenery.motorway
const steel = new C(0x505978),
  concrete = new C(0x737c93),
  dark = new C(0x21263d),
  brass = new C(0xc18246)
const chalk = new C(0xcac4ae),
  ink = new C(0x222131),
  wood = new C(0x9c5430)
const position = new V(),
  scale = new V(),
  matrix = new T.Matrix4()
function box(
  b: Batch,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  c: T.Color,
) {
  b.put(position.set(x, y, z), scale.set(w, h, d), c)
}
function menu() {
  const sheet = document.createElement('canvas')
  sheet.width = 1024
  sheet.height = 768
  const c = sheet.getContext('2d')!
  c.textAlign = 'center'
  for (const [i, title] of [
    '夜 食   •   NIGHT KITCHEN',
    '喫 茶   •   COFFEE',
    'そ ば   •   SOBA',
  ].entries()) {
    const y = i * 256
    c.fillStyle = ['#7d2319', '#194344', '#20274a'][i]
    c.fillRect(0, y, 1024, 256)
    c.fillStyle = '#ffe4aa'
    c.font = 'bold 76px serif'
    c.fillText(title, 512, y + 86)
    for (let k = 0; k < 16; k++) {
      c.fillStyle = k % 3 ? '#f7c37a' : '#e0a15d'
      c.fillRect(k * 64 + 6, y + 115, 53, 135)
      c.fillStyle = '#441c16'
      c.font = 'bold 35px serif'
      for (let j = 0; j < 3; j++)
        c.fillText(
          ['天ぷら', 'おでん', 'うどん', 'おでん', 'ココア', '抹茶氷', 'そば湯', '焼き鳥'][
            (k + i) % 8
          ][j],
          k * 64 + 32,
          y + 154 + 39 * j,
        )
    }
  }
  const map = new T.CanvasTexture(sheet)
  map.colorSpace = T.SRGBColorSpace
  return map
}
// A quarter ellipse over each service hatch, with eight scallops in the hem.
function awningGeometry() {
  const g = new T.PlaneGeometry(1, 1, 48, 8)
  const { position, uv } = g.attributes
  for (let i = 0; i < position.count; i++) {
    const u = uv.getX(i),
      t = 1 - uv.getY(i),
      angle = (t * Math.PI) / 2
    const fold = 1 - Math.cos(u * 16 * Math.PI)
    position.setXYZ(
      i,
      0.69 * Math.sin(angle),
      0.31 * (Math.cos(angle) - 1) - 0.042 * fold * t ** 4,
      4.12 * (u - 0.5),
    )
  }
  g.computeVertexNormals()
  return g
}
export class Viaduct {
  private roads: Roads
  private previous?: World['cells']
  private decks: Batch[]
  private columns: Batch
  private awnings: Batch
  private stalls: Batch
  private globes: Batch
  private signs: Batch
  private visible: StaticInstances[]
  private guide = new C()
  private lantern = new C()
  private cache = ''
  constructor(scene: T.Scene, air: { shader: string; uniforms: Record<string, T.IUniform> }) {
    const atlas = menu(),
      routeAtlas = directions()
    const material = (market: boolean, sign = false) =>
      new T.ShaderMaterial({
        uniforms: {
          ...air.uniforms,
          endRange: { value: market ? look.market_visibility_m : look.visibility_m },
          atlas: { value: atlas },
          routeAtlas: { value: routeAtlas },
        },
        vertexShader: `varying vec3 P,N,tint,offset;flat out vec3 halfSize;varying vec2 card; varying float approach;
 void main(){
 vec3 local=position;
 // Unused affine row stores the change in deck width over this chord.
 if(instanceMatrix[2].w==0.)local.z*=1.+instanceMatrix[0].w*local.x+instanceMatrix[1].w*local.y;
 P=(instanceMatrix*vec4(local,1.)).xyz;
 if(instanceMatrix[2].w!=0.)P.xz+=vec2(instanceMatrix[0].w,instanceMatrix[1].w)*local.x*local.z;
 N=normalize(mat3(instanceMatrix)*normal);
 halfSize=dot(position,position)>.74 ? .5*vec3(instanceMatrix[0].x,instanceMatrix[1].y,instanceMatrix[2].z):vec3(0.);
 offset=position*2.*halfSize;
 tint=instanceColor;
 approach=instanceMatrix[2].w>1.?1.:0.;
 card=instanceColor.r<0.?vec2(uv.x,(uv.y+3.-instanceColor.g)/4.):vec2(uv.x,(uv.y+instanceColor.x)/3.);
 gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
 }`,
        fragmentShader:
          air.shader +
          finish +
          bevelShader +
          fade +
          `
 varying vec3 N,tint,offset;flat in vec3 halfSize;varying vec2 card; varying float approach;
 uniform sampler2D atlas,routeAtlas,retail;
 uniform float glassReflection,interiorStrength;
 uniform float endRange;
 void main(){
 vec3 face=normalize(N),n=face;
 ${market && !sign ? 'if(halfSize.x>0.)n=rolledNormal(face,offset,halfSize);' : ''}
 fadeDetail(endRange);
 // Fade the apron into the wet avenue while the two surfaces coincide.
 if(approach>.5 && P.y<.5){
   float coverage=smoothstep(.05,.28,P.y);
   if(coverage<fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))))discard;
 }
 vec3 v=normalize(cameraPosition-P);
 vec3 col=tint*ambientScale*(vec3(.29,.31,.45)+.4*max(n.y,0.));
 vec2 panel=faceMetres(P,face);
 ${
   market && !sign
     ? `
 // The negative blue channel marks a glazed hatch. The other channels
 // hold the pane index and atlas row so neighbouring panes share a room.
 if(tint.b<0.){
   if(abs(face.x)<.5){
      gl_FragColor=vec4(fog(vec3(.014,.022,.036)),1.);
      return;
   }
   vec2 aperture=offset.zy/(2.*halfSize.zy);
   vec2 st=vec2((tint.r+aperture.x)*.2,aperture.y)+.5;
   vec2 back=st-.22*v.zy/max(.4,abs(v.x))*vec2(.31,1.);
   vec2 limit=abs(back-.5);
   float inside=1.-smoothstep(.45,.5,max(limit.x,limit.y));
   vec2 coord=vec2(clamp(back.x,.02,.98),(tint.g+clamp(back.y,.04,.96))*.25);
   vec3 interior=textureLod(retail,coord,1.2).rgb;
   float bevel=1.-smoothstep(.43,.5,max(abs(aperture.x),abs(aperture.y)));
   vec3 city=streetReflection(reflect(-v,n),1.75);
   col=vec3(.012,.019,.026)+glassReflection*city*1.32;
   col+=interiorStrength*inside*(vec3(.74,.38,.16)*interior+.032*vec3(1.,.46,.14));
   col*=.35+.65*bevel;
   col+=vec3(.18,.071,.022)*pow(clamp(st.y,0.,1.),3.);
   gl_FragColor=vec4(fog(col),1.);
   return;
 }
 // Stretch the weathering along the timber grain. Stagger the boards
 // with a low-frequency variation and filter the joints at a distance.
 bool timber=distance(tint,vec3(${wood.toArray().join(',')}))<.0001;
 if(timber){
   float board=panel.x*4.;
   float pixel=max(.001,fwidth(board));
   float seam=1.-smoothstep(.01,.04+pixel,abs(fract(board)-.5));
   float fibre=noise(panel*vec2(28.,1.6));
   col*=.76+.46*fibre-.38*seam*(1.-smoothstep(.08,.55,pixel));
 }
 col=finishSurface(col,n,v,panel*(timber?vec2(5.,.57):vec2(2.4)),.35,1.)+edgeLight(face,n);
 `
     : 'col=finishSurface(col,n,v,panel,.35,1.);'
 }
 if(max(max(tint.r,tint.g),tint.b)>1.)col=tint;
 ${sign ? 'col=texture2D(atlas,card).rgb*1.5;' : ''}
 if(approach>.5)col*=mix(.12,1.,smoothstep(.08,1.5,P.y));
 if(tint.r<0. && tint.b>=0.)col=texture2D(routeAtlas,card).rgb*1.75;
 gl_FragColor=vec4(fog(col),1.);
 }`,
      })
    const metal = material(false),
      timber = material(true),
      cube = new T.BoxGeometry()
    // One batch per road chunk lets both cameras reject the long runs
    // behind the eye without re-uploading thousands of thin dressings.
    this.roads = new Roads(scene, cube, metal)
    this.decks = Array.from({ length: 2 * worldgen.chunks.load_radius + 1 }, () => {
      const b = new Batch(scene, cube, 1, 2048, metal)
      // Draw the deck after wall depth and before shading the street below.
      b.renderOrder = -1
      const top = m.height_m + m.rise_m + m.barrier_m
      b.boundingSphere = new T.Sphere(
        new V(0, top / 2, 0),
        Math.hypot(chunkSize / 2 + 2, top / 2, piersWidth),
      )
      return b
    })
    this.columns = new Batch(scene, new T.CylinderGeometry(0.5, 0.5, 1, 28), 1, 2048, metal)
    this.stalls = new Batch(scene, cube, 1, 12288, timber)
    this.globes = new Batch(scene, new T.SphereGeometry(0.5, 16, 10), 1, 1536, timber)
    this.signs = new Batch(scene, cube, 1, 256, material(true, true))
    const fabric = new T.ShaderMaterial({
      side: T.DoubleSide,
      uniforms: timber.uniforms,
      vertexShader: `varying vec3 P,N,tint;varying vec2 cloth;
      void main(){
        P=(instanceMatrix*vec4(position,1.)).xyz;
        N=mat3(instanceMatrix)*normal;
        tint=instanceColor;
        cloth=uv;
        gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
      }`,
      fragmentShader:
        air.shader +
        fade +
        `
      varying vec3 N,tint; varying vec2 cloth;
      uniform float endRange;
      void main(){
        float aa=max(.001,fwidth(cloth.y));
        float hem=1.-smoothstep(.014,.022+aa,abs(cloth.y-.092));
        fadeDetail(endRange);
        vec3 n=normalize(N);
        vec3 dyed=mix(tint,vec3(.78,.41,.16),hem*.8);
        float weave=.85+.3*noise(cloth*vec2(66.,9.));
        vec3 c=dyed*weave*(vec3(.28,.32,.51)+.49*abs(n.y))*ambientScale;
        c+=vec3(.18,.067,.019)*(1.-cloth.y)*(.7+.3*cos(cloth.x*16.*3.141593));
        gl_FragColor=vec4(fog(c),1.);
      }`,
    })
    this.awnings = new Batch(scene, awningGeometry(), 1, this.signs.instanceMatrix.count, fabric)
    this.visible = [this.columns, this.globes, this.stalls, this.signs, this.awnings].map(
      (b) => new StaticInstances(b),
    )
  }
  update(world: World) {
    const key = JSON.stringify(look)
    if (this.previous === world.cells && this.cache === key) return
    this.previous = world.cells
    this.roads.update(world, this.cache !== key)
    this.cache = key
    this.guide.set(look.guide_light).multiplyScalar(2.3)
    this.lantern.set(look.lantern).multiplyScalar(3.4)
    const all = [...this.decks, this.columns, this.stalls, this.globes, this.signs, this.awnings]
    for (const b of all) {
      b.count = 0
      const mat = b.material as T.ShaderMaterial
      mat.uniforms.endRange.value =
        b.material === this.columns.material ? look.visibility_m : look.market_visibility_m
    }
    const centre = (world.center.z + 0.5) * chunkSize
    if (Math.abs(centre) < look.visibility_m + chunkSize + piersWidth) {
      for (
        let i = world.center.x - worldgen.chunks.load_radius;
        i <= world.center.x + worldgen.chunks.load_radius;
        i++
      ) {
        if (Math.abs((i + 0.5) * chunkSize) >= oldEnd) continue
        const b = this.decks[i - world.center.x + worldgen.chunks.load_radius]
        b.boundingSphere!.center.x = (i + 0.5) * chunkSize
        this.run(i, b)
        for (const x of supports(i)) this.pier(x, b)
      }
    }
    const r = 1 + Math.ceil(look.market_visibility_m / chunkSize)
    for (const c of world.cells.values())
      if (Math.abs(c.i - world.center.x) <= r && Math.abs(c.j - world.center.z) <= r)
        for (const p of markets(c)) this.row(p)
    for (const b of all) b.flush()
    for (const list of this.visible) list.capture()
  }
  filter(view: CameraVolumes, eye: T.Vector3) {
    this.roads.filter(view, eye)
    for (const b of this.decks)
      b.visible =
        b.count > 0 &&
        view.intersects(b.boundingSphere!) &&
        b.boundingSphere!.distanceToPoint(eye) < look.visibility_m
    this.visible.forEach((list, i) =>
      list.filter(view, eye, i === 0 ? look.visibility_m : look.market_visibility_m),
    )
  }
  private run(i: number, b: Batch) {
    for (let k = 0; k < chunkSize; k += 2) {
      const a = section(i * chunkSize + k),
        d = section(a.x + 2)
      // Shear each chord to keep vertical faces plumb through a bend.
      const strip = (
        h: number,
        depth: number,
        side: number,
        offset: number,
        width: number,
        color: T.Color,
      ) => {
        const w = width || a.half + d.half
        matrix.makeScale(2, depth, w)
        matrix.elements[1] = d.y - a.y
        matrix.elements[2] = d.z - a.z + side * (d.half - a.half)
        if (!width) matrix.elements[3] = (2 * (d.half - a.half)) / w
        matrix.setPosition(
          a.x + 1,
          (a.y + d.y) / 2 + h,
          (a.z + d.z) / 2 + (side * (a.half + d.half)) / 2 + offset,
        )
        b.putMatrix(matrix, color)
      }
      strip(-m.deck_m / 2, m.deck_m, 0, 0, 0, steel)
      strip(-0.086, 0.18, 0, 0, 0, dark)
      strip(0.014, 0.018, 0, 0, 0.18, chalk)
      if ((i * chunkSize + k) % 6 === 0)
        for (const s of [-1, 1]) strip(0.014, 0.018, 0, s * laneWidth, 0.14, chalk)
      for (const s of [-1, 1]) {
        strip(m.barrier_m / 2, m.barrier_m, s, -s * 0.22, 0.44, concrete)
        strip(0.024, 0.021, 0, s * laneHalf, 0.12, brass)
        strip(0.87, 0.19, s, -s * 0.22, 0.475, dark)
        strip(-0.38, 0.13, s, 0, 0.13, this.guide)
        strip(-1.25, 0.35, s, 0, 0.28, dark)
        strip(-m.deck_m - 0.22, 0.54, s * 0.62, 0, 0.55, dark)
        strip(-m.deck_m - 0.46, 0.13, s * 0.62, 0, 0.95, concrete)
        strip(-m.deck_m - 0.12, 0.31, 0, s * 0.71, 0.26, brass)
        strip(-m.deck_m - 0.2, 0.32, s * 0.9, 0, 0.22, steel)
        strip(-m.deck_m - 0.26, 0.1, s * 0.9, 0, 0.26, brass)
        if (k % 8 === 0) {
          box(b, a.x, a.y - m.deck_m - 0.14, a.z + s * 2.1, 3.24, 0.18, 0.56, dark)
          box(b, a.x, a.y - m.deck_m - 0.26, a.z + s * 2.1, 2.9, 0.14, 0.29, this.guide)
          box(b, a.x, a.y + 1.02, a.z + s * (a.half - 0.22), 0.38, 0.13, 0.49, this.lantern)
        }
      }
      if (k % 4 === 0) box(b, a.x, a.y - m.deck_m - 0.05, a.z, 0.22, 0.48, a.half * 2, steel)
    }
  }
  private pier(x: number, b: Batch) {
    const { y, z } = section(x),
      top = y - m.deck_m,
      base = top - crownDepth
    box(b, x, top - 0.7, 0, 2.35, 1.4, 2 * (pierOffset + 1), concrete)
    box(b, x, top - 1.25, 0, 2.42, 0.19, 2 * (pierOffset + 1), dark)
    for (const s of [-1, 1]) {
      const foot = s * pierOffset
      const band = (h: number, r: number, d: number, c: T.Color) =>
        box(this.columns, x, h, foot, r * 2, d, r * 2, c)
      band(base / 2, m.pier_radius_m, base, concrete)
      band(0.8, pierBase, 1.6, steel)
      band(1.63, pierBase - 0.06, 0.16, brass)
      band(1.8, pierBase - 0.1, 0.09, this.lantern)
      for (let i = 0; i < 12; i++) {
        const a = (i * Math.PI) / 6
        box(
          this.columns,
          x + Math.sin(a) * (m.pier_radius_m + 0.01),
          base / 2,
          foot + Math.cos(a) * (m.pier_radius_m + 0.01),
          0.09,
          base - 1.2,
          0.09,
          steel,
        )
      }
      for (let h = 3; h < base; h += 5) {
        band(h, pierBase - 0.08, 0.24, dark)
        band(h + 0.18, pierBase - 0.1, 0.055, this.guide)
      }
      // Flared webs with curved edges and an illuminated inset on each face.
      for (let j = 0; j < 24; j++) {
        const a = j / 24,
          d = (j + 1) / 24
        const edge = (q: number) => foot + (z + 3 * s - foot) * q * q
        const u = edge(a),
          v = edge(d),
          h = crownDepth / 24
        const w = Math.abs((u + v) / 2 - foot) + 1.65
        matrix.makeScale(2.1, h + 0.003, w)
        matrix.elements[6] = (v - u) / 2
        // Width taper along local Y, separate from the road's X taper.
        matrix.elements[7] = (-s * (v - u)) / w
        matrix.setPosition(x, base + h * (j + 0.5), (foot + (u + v) / 2) / 2)
        b.putMatrix(matrix, steel)
        for (const f of [-1, 1]) {
          const p = (q: number) => new V(x + f * 1.06, base + crownDepth * q, edge(q))
          b.link(p(a), p(d), 0.105, this.guide)
        }
      }
      for (const f of [-1, 1]) box(b, x + f * 0.82, base / 2, foot, 0.12, base, 0.21, brass)
    }
  }
  private row({ x, z, side: s }: Market) {
    const b = this.stalls,
      lantern = this.lantern
    const part = (u: number, h: number, v: number, w: number, d: number, l: number, c: T.Color) =>
      box(b, x - s * u, h, z + v, w, d, l, c)
    part(0, 1.74, 0, 3.34, 3.48, 13.6, wood)
    part(0.68, 3.76, 0, 5.2, 0.64, 14, ink)
    // Slatted end walls, folded signs and a weather cap on each booth.
    for (const a of [-1, 1]) {
      const end = a * 6.84
      for (let k = -5; k <= 5; k++)
        part(k * 0.296, 1.91, end, 0.235, 3.06, 0.09, k % 2 ? wood : brass)
      for (const h of [0.55, 1.37, 3.33]) part(0, h, end * 1.016, 3.45, 0.12, 0.12, ink)
      part(0, 2.36, end * 1.02, 2.39, 1.34, 0.16, ink)
      box(this.signs, x, 2.36, z + a * 7.08, 2.18, 1.14, 0.08, new C(s + 1, 0, 0))
      part(0.68, 3.83, a * 6.98, 5.37, 0.18, 0.21, brass)
      part(0.7, 3.48, a * 7.04, 4.9, 0.052, 0.08, lantern)
    }
    for (let i = -12; i <= 12; i++) part(0.68, 4.1, i * 0.565, 5.32, 0.13, 0.08, steel)
    if (s < 0)
      for (const k of [-1, 0, 1]) {
        const point = (n: number) => cord(x, z, k, n)
        for (let n = 0; n < 12; n++) {
          b.link(point(n), point(n + 1), 0.042, ink)
          const p = point(n)
          box(this.globes, p.x, p.y - 0.15, p.z, 0.17, 0.25, 0.17, n % 3 ? lantern : this.guide)
        }
        for (const n of [0, 12]) box(b, point(n).x, 4.5, point(n).z, 0.09, 1, 0.09, steel)
      }
    for (let j = -1; j <= 1; j++) {
      const v = j * 4.6
      const cloth = [new C(0x9d3929), new C(0x146467), new C(0x543158)][j + 1]
      matrix.makeRotationY(s > 0 ? 0 : Math.PI).setPosition(x + s * 1.66, 3.42, z + v)
      this.awnings.putMatrix(matrix, cloth)
      // Service-side hatches and louvres face the pavement.
      part(-1.72, 2.01, v, 0.12, 1.84, 3.95, ink)
      for (let pane = -2; pane <= 2; pane++) {
        part(-1.79, 2.18, v + pane * 0.71, 0.055, 1.09, 0.62, new C(pane, j + 2, -1))
        for (let slat = 0; slat < 4; slat++)
          part(-1.84, 2.71 - slat * 0.12, v + pane * 0.71, 0.08, 0.06, 0.68, wood)
      }
      part(-1.86, 1.43, v, 0.28, 0.09, 4.22, brass)
      // Raised drip edge and angled brackets supporting the serving ledge.
      part(-1.995, 1.45, v, 0.035, 0.076, 4.21, wood)
      for (const side of [-1, 1]) {
        const p = z + v + side * 1.46
        b.link(new V(x + s * 1.71, 1.08, p), new V(x + s * 1.96, 1.4, p), 0.068, brass)
      }
      part(-1.81, 2.93, v, 0.08, 0.047, 2.78, lantern)
      part(-1.73, 1.8, v + 2.12, 0.18, 3.44, 0.18, ink)
      part(1.7, 2.3, v, 0.1, 1.56, 4.51, ink)
      box(this.signs, x - s * 1.77, 2.77, z + v, 0.06, 1.09, 4.27, new C(j + 1, 0, 0))
      part(2.08, 0.76, v, 0.95, 1.52, 4.45, wood)
      part(2.09, 1.51, v, 1.08, 0.13, 4.52, brass)
      part(2.56, 1.41, v, 0.06, 0.04, 4.46, lantern)
      part(2.5, 3.38, v, 0.14, 0.048, 4.05, lantern)
      for (let k = -3; k <= 3; k++) {
        part(3.19, 3.38, v + k * 0.64, 0.1, 0.52, 0.62, cloth)
        part(3.25, 3.24, v + k * 0.64, 0.03, 0.05, 0.56, brass)
        part(1.94, 1.74, v + k * 0.43, 0.13, 0.34, 0.13, k % 2 ? dark : brass)
        part(1.94, 1.94, v + k * 0.43, 0.06, 0.09, 0.06, chalk)
      }
      for (const a of [-1, 1]) {
        part(2.7, 1.76, v + a * 2.17, 0.22, 3.52, 0.22, wood)
        part(3.15, 0.45, v + a * 0.82, 0.15, 0.9, 0.15, steel)
        part(3.15, 0.85, v + a * 0.82, 0.56, 0.14, 0.56, cloth)
        const p = v + a * 1.68
        box(this.globes, x - s * 2.74, 2.91, z + p, 0.46, 0.79, 0.46, lantern)
        for (const f of [-1, 1]) part(2.74, 2.91 + f * 0.4, p, 0.22, 0.1, 0.22, dark)
        box(this.globes, x - s * 2.31, 1.61, z + v + a * 0.82, 0.32, 0.15, 0.32, chalk)
      }
    }
  }
}
const piersWidth = pierOffset + 1.2
