// The elevated old motorway viaduct along the city's central avenue and the night markets
// built beneath it and in empty plots. Also owns the express network's `MotorwayRoads`.

import { footing } from './footing.ts'
import {
  marketBase,
  marketDepth,
  marketRow,
  lampPoint,
  marketSteps,
} from '../core/market-terrace.ts'
import { streetElevation } from '../core/street-elevation.ts'
import * as T from 'three'
import { RoofSet } from './rain-cover.ts'

import { scenery, worldgen } from '../core/config.ts'
import { foundingDeckEnd } from '../core/motorways.ts'
import { chunkSize } from '../core/roads.ts'
import { laneWidth, laneHalf } from '../core/street-plan.ts'
import {
  markets,
  marketLayout,
  supports,
  pierOffset,
  pierBase,
  crownDepth,
  expresswaySection,
  type Market,
} from '../core/viaduct.ts'
import type { World } from '../core/world.ts'
import { Batch } from './batch.ts'
import { MotorwayRoads, routeSignAtlas } from './motorways.ts'
import { StaticInstances, type CameraVolumes } from './visibility.ts'

import bevelShader from './shaders/bevel.glsl?raw'
import fade from './shaders/detail-fade.glsl?raw'
import finish from './shaders/finish.glsl?raw'

const V = T.Vector3,
  C = T.Color,
  motorway = worldgen.motorway,
  look = scenery.motorway

const basalt = new C(0x514d52)
const steel = new C(0x505978),
  concrete = new C(0x737c93),
  dark = new C(0x21263d),
  brass = new C(0xc18246)
const chalk = new C(0xcac4ae),
  ink = new C(0x222131),
  wood = new C(0x9c5430)

// Dressed stone course height in metres, shared by geometry and mortar joints.
const courseHeight = 0.235

/** Close each stepped market bay down to its own downhill pavement, in booth-local metres. */
function marketBacking(
  m: Market,
  j: number,
  part: (
    across: number,
    y: number,
    along: number,
    width: number,
    height: number,
    length: number,
    color: T.Color,
  ) => void,
) {
  const { x, z, side: facing, levels } = m
  const { pitch, landing } = marketLayout
  const base = marketBase,
    along = j * pitch
  // The aisle sets the shop floor. The opposite pavement sets the height
  // of each stone sill beneath the timber skirt, including the end posts.
  const level = levels[j + 1]
  const widthPerPanel = pitch / 4
  for (let i = 0; i < 4; i++) {
    const mid = along + (i - 1.5) * widthPerPanel
    const bearing = footing(x + facing * 1.82, z + mid, 0.26, widthPerPanel)
    const bottom = bearing.low - level + base - 0.09
    const curb = bearing.high - level + base + scenery.facades.plinth_height_m
    // Raise the masonry a whole course at a time beneath deep storage bays.
    const sill = curb + Math.max(0, Math.floor(-curb / (3 * courseHeight))) * courseHeight
    const head = Math.max(1.09, sill + 0.04)
    part(-1.765, (bottom + sill) / 2, mid, 0.23, sill - bottom, widthPerPanel, basalt)
    part(-1.79, sill - 0.05, mid, 0.27, 0.1, widthPerPanel - 0.008, steel)
    part(-1.705, (head + sill) / 2, mid, 0.102, head - sill, widthPerPanel, wood)
    // Ventilate the deep undercroft only where the opening clears the coping.
    if (sill < -0.32 && (i === 1 || i === 2)) {
      part(-1.78, 0.005, mid, 0.07, 0.45, 0.94, ink)
      for (let n = -2; n <= 2; n++) part(-1.826, n * 0.074, mid, 0.065, 0.028, 0.84, steel)
    }
    if (i === 0 || i === 3) {
      const edge = mid + (i === 0 ? -1 : 1) * (widthPerPanel / 2 - 0.095)
      part(-1.787, (sill + 3.45) / 2, edge, 0.158, 3.45 - sill, 0.155, ink)
      part(-1.8, sill + 0.085, edge, 0.19, 0.17, 0.185, steel)
    }
  }
  // A continuous beam carries the rear wall across the changes in grade.
  part(-1.78, 1.065, along, 0.165, 0.13, pitch - 0.025, ink)
  if (j !== 0) {
    const end = along + j * (pitch / 2 - 0.065)
    part((landing - 1.68) / 2, base - 0.16, end, landing + 1.68, 0.17, 0.2, steel)
    for (const u of [-1.52, 0, 1.52, landing - 0.14]) {
      const foot = footing(x - facing * u, z + end, 0.29, 0.26).low - level + base - 0.09
      if (foot < base - 0.16)
        part(u, (foot + base - 0.16) / 2, end, 0.29, base - 0.16 - foot, 0.26, basalt)
    }
  }
}

/** Half-width of the pier crossheads plus clearance, in metres; pads deck bounds. */
const piersWidth = pierOffset + 1.2

// Scratch objects reused for every instance.
const position = new V(),
  scale = new V(),
  matrix = new T.Matrix4()

/** Adds an axis-aligned box centred at (x, y, z) with size (w, h, d) in metres. */
function box(
  batch: Batch,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  color: T.Color,
) {
  batch.put(position.set(x, y, z), scale.set(w, h, d), color)
}

/**
 * Menu board atlas: three rows (night kitchen, coffee, soba), each with a title and a strip
 * of sixteen hanging menu tags. Sign instances pick a row with their colour's red channel.
 */
function menuAtlas() {
  const sheet = document.createElement('canvas')
  sheet.width = 1024
  sheet.height = 768
  const context = sheet.getContext('2d')!
  context.textAlign = 'center'
  for (const [i, title] of [
    '夜 食   •   NIGHT KITCHEN',
    '喫 茶   •   COFFEE',
    'そ ば   •   SOBA',
  ].entries()) {
    const y = i * 256
    context.fillStyle = ['#7d2319', '#194344', '#20274a'][i]
    context.fillRect(0, y, 1024, 256)
    context.fillStyle = '#ffe4aa'
    context.font = 'bold 76px serif'
    context.fillText(title, 512, y + 86)
    for (let tag = 0; tag < 16; tag++) {
      context.fillStyle = tag % 3 ? '#f7c37a' : '#e0a15d'
      context.fillRect(tag * 64 + 6, y + 115, 53, 135)
      context.fillStyle = '#441c16'
      context.font = 'bold 35px serif'
      // Vertical text: one character per line.
      for (let j = 0; j < 3; j++)
        context.fillText(
          ['天ぷら', 'おでん', 'うどん', 'おでん', 'ココア', '抹茶氷', 'そば湯', '焼き鳥'][
            (tag + i) % 8
          ][j],
          tag * 64 + 32,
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
  const geometry = new T.PlaneGeometry(1, 1, 48, 8)
  const { position, uv } = geometry.attributes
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
  geometry.computeVertexNormals()
  return geometry
}

/**
 * Draws the old motorway viaduct (deck, piers and crossheads) for the loaded chunks along
 * the central avenue, the night-market stalls in nearby cells, and the express network.
 * Rebuilt only when the loaded cells or the motorway look settings change.
 */
export class Viaduct {
  readonly roofs = new RoofSet()
  private roads: MotorwayRoads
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
  /** JSON of the look settings used for the last rebuild. */
  private cache = ''

  /** `air` is the shared city lighting GLSL prefix and its uniforms. */
  constructor(scene: T.Scene, air: { shader: string; uniforms: Record<string, T.IUniform> }) {
    const atlas = menuAtlas(),
      routeAtlas = routeSignAtlas()
    // Market materials add rolled board edges, glazed hatches and timber grain;
    // sign materials read the menu atlas.
    const material = (market: boolean, sign = false) =>
      new T.ShaderMaterial({
        defines: market ? { RIGID_GRADE: 1 } : {},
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
 // Lay running bond from the top of each retaining wall. Local vertical
 // coordinates keep bed joints horizontal even on a steep cross slope.
 if(distance(tint,vec3(${basalt.toArray().join(',')}))<.0001 && abs(face.y)<.5){
   float course=(halfSize.y-offset.y)/${courseHeight};
   vec2 grid=vec2(panel.x/.52+.5*mod(floor(course),2.),course);
   vec2 joint=abs(fract(grid+.5)-.5)*vec2(.52,${courseHeight});
   float edge=min(joint.x,joint.y);
   float grain=noise(panel*19.);
   float block=smoothstep(.003,.012+fwidth(edge),edge+.004*(grain-.5));
   col*=mix(.45,.63+.51*noise(floor(grid)*3.1)+.26*grain,block);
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

    this.roads = new MotorwayRoads(scene, cube, metal)

    // One batch per road chunk lets both cameras reject the long runs
    // behind the eye without re-uploading thousands of thin dressings.
    this.decks = Array.from({ length: 2 * worldgen.chunks.load_radius + 1 }, () => {
      const batch = new Batch(scene, cube, 1, 2048, metal)
      // Draw the deck after wall depth and before shading the street below.
      batch.renderOrder = -1
      const top = motorway.height_m + motorway.rise_m + motorway.barrier_m
      batch.boundingSphere = new T.Sphere(
        new V(0, top / 2, 0),
        Math.hypot(chunkSize / 2 + 2, top / 2, piersWidth),
      )
      return batch
    })
    this.columns = new Batch(scene, new T.CylinderGeometry(0.5, 0.5, 1, 28), 1, 2048, metal)
    this.stalls = new Batch(scene, cube, 1, 24576, timber)
    this.globes = new Batch(scene, new T.SphereGeometry(0.5, 16, 10), 1, 1536, timber)
    this.signs = new Batch(scene, cube, 1, 256, material(true, true))

    // Awning cloth with a dyed hem, woven texture and a warm glow from the stall below.
    const fabric = new T.ShaderMaterial({
      side: T.DoubleSide,
      defines: { RIGID_GRADE: 1 },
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

    // Index 0 (columns) culls at the viaduct distance, the rest at the market distance.
    this.visible = [this.columns, this.globes, this.stalls, this.signs, this.awnings].map(
      (batch) => new StaticInstances(batch),
    )
  }

  /** Rebuilds every batch when the loaded cells or the look settings have changed. */
  update(world: World) {
    const key = JSON.stringify(look)
    if (this.previous === world.cells && this.cache === key) return
    this.roofs.reset()
    this.previous = world.cells
    this.roads.update(world, this.cache !== key)
    this.cache = key

    this.guide.set(look.guide_light).multiplyScalar(2.3)
    this.lantern.set(look.lantern).multiplyScalar(3.4)
    const all = [...this.decks, this.columns, this.stalls, this.globes, this.signs, this.awnings]
    for (const batch of all) {
      batch.count = 0
      const material = batch.material as T.ShaderMaterial
      material.uniforms.endRange.value =
        batch.material === this.columns.material ? look.visibility_m : look.market_visibility_m
    }

    // The viaduct follows the avenue near z = 0; skip it when the camera's chunk row is too far.
    const centre = (world.center.z + 0.5) * chunkSize
    if (Math.abs(centre) < look.visibility_m + chunkSize + piersWidth) {
      for (
        let i = world.center.x - worldgen.chunks.load_radius;
        i <= world.center.x + worldgen.chunks.load_radius;
        i++
      ) {
        if (Math.abs((i + 0.5) * chunkSize) >= foundingDeckEnd) continue
        const deck = this.decks[i - world.center.x + worldgen.chunks.load_radius]
        deck.boundingSphere!.center.x = (i + 0.5) * chunkSize
        this.deckRun(i, deck)
        for (const x of supports(i)) this.pier(x, deck)
      }
    }

    const marketReach = 1 + Math.ceil(look.market_visibility_m / chunkSize)
    for (const cell of world.cells.values())
      if (
        Math.abs(cell.i - world.center.x) <= marketReach &&
        Math.abs(cell.j - world.center.z) <= marketReach
      )
        for (const market of markets(cell)) this.marketRow(market)

    for (const batch of all) batch.flush()
    for (const list of this.visible) list.capture()
  }

  /** Culls deck batches and static instances against the view volume and draw distances. */
  filter(view: CameraVolumes, eye: T.Vector3) {
    this.roads.filter(view, eye)
    for (const deck of this.decks)
      deck.visible =
        deck.count > 0 &&
        view.intersects(deck.boundingSphere!) &&
        deck.boundingSphere!.distanceToPoint(eye) < look.visibility_m
    this.visible.forEach((list, i) =>
      list.filter(view, eye, i === 0 ? look.visibility_m : look.market_visibility_m),
    )
  }
  /** Deck, markings, barriers and underside of chunk `chunk`, in 2 m chords. */
  private deckRun(chunk: number, batch: Batch) {
    const deck = motorway.deck_m
    for (let k = 0; k < chunkSize; k += 2) {
      const here = expresswaySection(chunk * chunkSize + k),
        next = expresswaySection(here.x + 2)

      // Shear each chord to keep vertical faces plumb through a bend. `side` places the strip
      // as a fraction of the half-width, from the centreline (0) to an edge (+-1); zero
      // `width` spans the deck.
      const strip = (
        y: number,
        depth: number,
        side: number,
        offset: number,
        width: number,
        color: T.Color,
      ) => {
        const w = width || here.half + next.half
        matrix.makeScale(2, depth, w)
        matrix.elements[1] = next.y - here.y
        matrix.elements[2] = next.z - here.z + side * (next.half - here.half)
        if (!width) matrix.elements[3] = (2 * (next.half - here.half)) / w
        matrix.setPosition(
          here.x + 1,
          (here.y + next.y) / 2 + y,
          (here.z + next.z) / 2 + (side * (here.half + next.half)) / 2 + offset,
        )
        batch.putMatrix(matrix, color)
      }

      strip(-deck / 2, deck, 0, 0, 0, steel)
      strip(-0.086, 0.18, 0, 0, 0, dark)
      strip(0.014, 0.018, 0, 0, 0.18, chalk)
      if ((chunk * chunkSize + k) % 6 === 0)
        for (const side of [-1, 1]) strip(0.014, 0.018, 0, side * laneWidth, 0.14, chalk)

      for (const side of [-1, 1]) {
        strip(motorway.barrier_m / 2, motorway.barrier_m, side, -side * 0.22, 0.44, concrete)
        strip(0.024, 0.021, 0, side * laneHalf, 0.12, brass)
        strip(0.87, 0.19, side, -side * 0.22, 0.475, dark)
        strip(-0.38, 0.13, side, 0, 0.13, this.guide)
        strip(-1.25, 0.35, side, 0, 0.28, dark)
        strip(-deck - 0.22, 0.54, side * 0.62, 0, 0.55, dark)
        strip(-deck - 0.46, 0.13, side * 0.62, 0, 0.95, concrete)
        strip(-deck - 0.12, 0.31, 0, side * 0.71, 0.26, brass)
        strip(-deck - 0.2, 0.32, side * 0.9, 0, 0.22, steel)
        strip(-deck - 0.26, 0.1, side * 0.9, 0, 0.26, brass)
        // Underside light boxes and barrier-top lanterns every 8 m.
        if (k % 8 === 0) {
          const z = here.z + side * 2.1
          box(batch, here.x, here.y - deck - 0.14, z, 3.24, 0.18, 0.56, dark)
          box(batch, here.x, here.y - deck - 0.26, z, 2.9, 0.14, 0.29, this.guide)
          box(
            batch,
            here.x,
            here.y + 1.02,
            here.z + side * (here.half - 0.22),
            0.38,
            0.13,
            0.49,
            this.lantern,
          )
        }
      }
      // Cross beams every 4 m.
      if (k % 4 === 0)
        box(batch, here.x, here.y - deck - 0.05, here.z, 0.22, 0.48, here.half * 2, steel)
    }
  }

  /**
   * A portal pier at avenue position `x`: crosshead, two banded columns either side of the
   * avenue, and flared steel webs that curve up from each column to the deck edge.
   */
  private pier(x: number, batch: Batch) {
    const radius = motorway.pier_radius_m
    const { y, z } = expresswaySection(x),
      top = y - motorway.deck_m,
      base = top - crownDepth
    box(batch, x, top - 0.7, 0, 2.35, 1.4, 2 * (pierOffset + 1), concrete)
    box(batch, x, top - 1.25, 0, 2.42, 0.19, 2 * (pierOffset + 1), dark)

    for (const side of [-1, 1]) {
      const foot = side * pierOffset
      const band = (height: number, bandRadius: number, depth: number, color: T.Color) =>
        box(this.columns, x, height, foot, bandRadius * 2, depth, bandRadius * 2, color)
      band(base / 2, radius, base, concrete)
      band(0.8, pierBase, 1.6, steel)
      band(1.63, pierBase - 0.06, 0.16, brass)
      band(1.8, pierBase - 0.1, 0.09, this.lantern)

      // Twelve fluted ribs around the column.
      for (let i = 0; i < 12; i++) {
        const angle = (i * Math.PI) / 6
        box(
          this.columns,
          x + Math.sin(angle) * (radius + 0.01),
          base / 2,
          foot + Math.cos(angle) * (radius + 0.01),
          0.09,
          base - 1.2,
          0.09,
          steel,
        )
      }
      for (let height = 3; height < base; height += 5) {
        band(height, pierBase - 0.08, 0.24, dark)
        band(height + 0.18, pierBase - 0.1, 0.055, this.guide)
      }

      // Flared webs with curved edges and an illuminated inset on each face.
      const slices = 24
      for (let j = 0; j < slices; j++) {
        const lower = j / slices,
          upper = (j + 1) / slices
        /** Z of the web's outer edge at fraction `q` of the crown height. */
        const edge = (q: number) => foot + (z + 3 * side - foot) * q * q
        const lowerZ = edge(lower),
          upperZ = edge(upper),
          h = crownDepth / slices
        const w = Math.abs((lowerZ + upperZ) / 2 - foot) + 1.65
        matrix.makeScale(2.1, h + 0.003, w)
        matrix.elements[6] = (upperZ - lowerZ) / 2
        // Width taper along local Y, separate from the road's X taper.
        matrix.elements[7] = (-side * (upperZ - lowerZ)) / w
        matrix.setPosition(x, base + h * (j + 0.5), (foot + (lowerZ + upperZ) / 2) / 2)
        batch.putMatrix(matrix, steel)
        for (const face of [-1, 1]) {
          const point = (q: number) => new V(x + face * 1.06, base + crownDepth * q, edge(q))
          batch.link(point(lower), point(upper), 0.105, this.guide)
        }
      }
      for (const face of [-1, 1])
        box(batch, x + face * 0.82, base / 2, foot, 0.12, base, 0.21, brass)
    }
  }

  /**
   * One row of three market booths centred at (x, z). `facing` is +1 or -1 and mirrors the
   * row in X; booth sides (`across`) are measured against it, positions `along` in +Z.
   * Sign instance colours store the menu atlas row in red.
   */
  private marketRow(m: Market) {
    const { x, z, side: facing, levels, stepped } = m
    const stalls = this.stalls,
      lantern = this.lantern
    const batches = [stalls, this.globes, this.signs, this.awnings]
    // Each cord sags between two terraces. Its model
    // transform is rigid, so remove only the grade at each segment midpoint.
    if (facing < 0) {
      const other = marketRow(x + marketLayout.row * 2, z + marketLayout.stagger * 2, 1)
      for (const k of [-1, 0, 1]) {
        const point = (n: number) => lampPoint(m, other, k, n)
        for (let n = 0; n < 12; n++) {
          const a = point(n),
            b = point(n + 1)
          const base = streetElevation((a.x + b.x) / 2, (a.z + b.z) / 2)
          a.y -= base
          b.y -= base
          stalls.link(a, b, 0.042, ink)
          box(
            this.globes,
            a.x,
            a.y + base - streetElevation(a.x, a.z) - 0.15,
            a.z,
            0.17,
            0.25,
            0.17,
            n % 3 ? lantern : this.guide,
          )
        }
        for (const n of [0, 12]) {
          const p = point(n)
          box(stalls, p.x, p.y - 0.48 - streetElevation(p.x, p.z), p.z, 0.09, 1, 0.09, steel)
        }
      }
    }
    const first = batches.map((batch) => batch.count)
    const pitch = marketLayout.pitch
    const part = (
      across: number,
      y: number,
      along: number,
      width: number,
      height: number,
      length: number,
      color: T.Color,
    ) => box(stalls, x - facing * across, y, z + along, width, height, length, color)

    // Recess the service side behind the counter. Keep the rear hatches,
    // enclosed ends and roof within the existing solid booth footprint.
    if (stepped) {
      for (const j of [-1, 0, 1]) {
        part(-0.84, 1.74, j * pitch, 1.66, 3.48, pitch, wood)
        part(0.82, 0.24, j * pitch, 1.66, 0.48, pitch, ink)
        part(0.82, 3.01, j * pitch, 1.66, 0.94, pitch, wood)
        part(0.68, 3.76, j * pitch, 5.2, 0.64, pitch, ink)
        // A stone plinth supports a level timber landing. Treads disappear
        // into the uphill paving and leave a continuous clear centre aisle.
        const { landing } = marketLayout
        const { riser_m: rise, tread_m: run, stair_width_m: width } = worldgen.market_terraces
        const depth = marketDepth
        const base = marketBase
        const along = j * pitch
        part(
          (landing - 1.68) / 2,
          base - depth / 2 - 0.09,
          along,
          landing + 1.68,
          depth,
          pitch - 0.012,
          basalt,
        )
        marketBacking(m, j, part)
        part(landing / 2, base - 0.055, along, landing, 0.11, pitch - 0.018, wood)
        part(landing, base - 0.067, along, 0.034, 0.054, pitch - 0.024, brass)
        part(landing + 0.018, base - 0.114, along, 0.027, 0.025, width - 0.12, lantern)
        for (let i = 1; i <= marketSteps; i++) {
          const u = landing + (i - 0.5) * run,
            h = base - i * rise
          part(u, h - depth / 2, along, run, depth, width, steel)
          part(u, h - 0.022, along, run + 0.026, 0.047, width + 0.042, concrete)
          part(u + run / 2, h - 0.045, along, 0.025, 0.032, width - 0.12, brass)
        }
        // Low side rails leave the stair mouth and counter clear.
        for (const end of [-1, 1]) {
          const length = (pitch - width) / 2 - 0.09
          const v = along + end * (width / 2 + length / 2)
          for (const d of [-1, 1])
            part(
              landing - 0.09,
              base + 0.43,
              v + d * (length / 2 - 0.05),
              0.067,
              0.86,
              0.067,
              steel,
            )
          part(landing - 0.09, base + 0.86, v, 0.095, 0.073, length, wood)
          part(landing - 0.09, base + 0.48, v, 0.04, 0.045, length, brass)
          const edge = along + end * (pitch / 2 - 0.14)
          part((landing + 2.7) / 2, base + 0.86, edge, landing - 2.7, 0.073, 0.095, wood)
          part((landing + 2.7) / 2, base + 0.48, edge, landing - 2.7, 0.045, 0.04, brass)
        }
      }
    } else {
      part(-0.84, 1.74, 0, 1.66, 3.48, 13.6, wood)
      part(0.82, 0.24, 0, 1.66, 0.48, 13.6, ink)
      part(0.82, 3.01, 0, 1.66, 0.94, 13.6, wood)
      part(0.68, 3.76, 0, 5.2, 0.64, 14, ink)
    }
    // The three stepped caps share the dimensions of the ink roof boards above.
    if (stepped)
      for (const j of [-1, 0, 1])
        this.roofs.add(x - facing * 0.68, z + j * pitch, 5.2, pitch, levels[j + 1] + 4.08)
    else this.roofs.add(x - facing * 0.68, z, 5.2, 14, levels[1] + 4.08)
    // Slatted end walls, folded signs and a weather cap on each booth.
    for (const end of [-1, 1]) {
      const endZ = end * 6.84
      for (let k = -5; k <= 5; k++)
        part(k * 0.296, 1.91, endZ, 0.235, 3.06, 0.09, k % 2 ? wood : brass)
      for (const y of [0.55, 1.37, 3.33]) part(0, y, endZ * 1.016, 3.45, 0.12, 0.12, ink)
      part(0, 2.36, endZ * 1.02, 2.39, 1.34, 0.16, ink)
      box(this.signs, x, 2.36, z + end * 7.08, 2.18, 1.14, 0.08, new C(facing + 1, 0, 0))
      part(0.68, 3.83, end * 6.98, 5.37, 0.18, 0.21, brass)
      part(0.7, 3.48, end * 7.04, 4.9, 0.052, 0.08, lantern)
    }
    for (let i = -12; i <= 12; i++) part(0.68, 4.1, i * 0.565, 5.32, 0.13, 0.08, steel)

    // Three booths per row, each with its own awning colour.
    for (let j = -1; j <= 1; j++) {
      const along = j * marketLayout.pitch
      const cloth = [new C(0x9d3929), new C(0x146467), new C(0x543158)][j + 1]
      matrix.makeRotationY(facing > 0 ? 0 : Math.PI).setPosition(x + facing * 1.66, 3.42, z + along)
      this.awnings.putMatrix(matrix, cloth)
      this.roofs.add(x + facing * (1.66 + 0.69 / 2), z + along, 0.69, 4.12, levels[j + 1] + 3.42)

      // Service-side hatches and louvres face the pavement. A negative blue channel marks
      // a glazed pane; red holds the pane index and green the interior atlas row.
      part(-1.72, 2.01, along, 0.12, 1.84, 3.95, ink)
      for (let pane = -2; pane <= 2; pane++) {
        part(
          -1.79,
          stepped ? 2.015 : 2.18,
          along + pane * 0.71,
          0.055,
          stepped ? 1.42 : 1.09,
          0.62,
          new C(pane, j + 2, -1),
        )
        for (let slat = 0; slat < 4; slat++)
          part(-1.84, 2.71 - slat * 0.12, along + pane * 0.71, 0.08, 0.06, 0.68, wood)
      }
      if (stepped) {
        // Fixed street windows have a narrow sill. Service is on the level aisle.
        part(-1.8, 1.17, along, 0.19, 0.11, 4.1, wood)
        part(-1.9, 1.205, along, 0.036, 0.038, 4.12, brass)
      } else {
        part(-1.86, 1.43, along, 0.28, 0.09, 4.22, brass)

        // Raised drip edge and angled brackets supporting the serving ledge.
        part(-1.995, 1.45, along, 0.035, 0.076, 4.21, wood)
        for (const side of [-1, 1]) {
          const p = z + along + side * 1.46
          stalls.link(
            new V(x + facing * 1.71, 1.08, p),
            new V(x + facing * 1.96, 1.4, p),
            0.068,
            brass,
          )
        }
      }
      part(-1.81, 2.93, along, 0.08, 0.047, 2.78, lantern)
      if (!stepped) part(-1.73, 1.8, along + 2.12, 0.18, 3.44, 0.18, ink)
      part(1.7, 3, along, 0.1, 0.92, 4.51, ink)
      part(0.04, 1.73, along, 0.09, 1.06, 4.44, ink)
      part(0.13, 2.17, along, 0.18, 0.055, 4.32, lantern)
      for (const end of [-1, 1]) {
        part(0.84, 1.35, along + end * 2.22, 1.68, 1.82, 0.12, wood)
        part(0.19, 1.56, along + end * 1.52, 0.38, 0.07, 1.25, brass)
        for (let i = 0; i < 4; i++)
          part(0.18, 1.76, along + end * (1.09 + i * 0.28), 0.19, 0.33, 0.2, i % 2 ? chalk : dark)
      }
      box(this.signs, x - facing * 1.77, 2.99, z + along, 0.06, 0.85, 4.27, new C(j + 1, 0, 0))

      // Customer counter, canopy valance and stools on the courtyard side.
      part(marketLayout.counter, 0.76, along, 0.95, 1.52, 4.45, wood)
      part(2.09, marketLayout.counterTop - 0.065, along, 1.08, 0.13, 4.52, brass)
      part(2.56, 1.41, along, 0.06, 0.04, 4.46, lantern)
      part(2.5, 3.38, along, 0.14, 0.048, 4.05, lantern)
      for (let k = -3; k <= 3; k++) {
        part(3.19, 3.38, along + k * 0.64, 0.1, 0.52, 0.62, cloth)
        part(3.25, 3.24, along + k * 0.64, 0.03, 0.05, 0.56, brass)
        if (Math.abs(k) < 2) continue // Keep the serving hatch clear between the condiment racks.
        part(1.94, 1.74, along + k * 0.43, 0.13, 0.34, 0.13, k % 2 ? dark : brass)
        part(1.94, 1.94, along + k * 0.43, 0.06, 0.09, 0.06, chalk)
      }
      for (const end of [-1, 1]) {
        part(2.7, 1.76, along + end * 2.17, 0.22, 3.52, 0.22, wood)
        part(3.15, 0.45, along + end * 0.82, 0.15, 0.9, 0.15, steel)
        part(3.15, 0.85, along + end * 0.82, 0.56, 0.14, 0.56, cloth)
        const lampAlong = along + end * 1.68
        box(this.globes, x - facing * 2.74, 2.91, z + lampAlong, 0.46, 0.79, 0.46, lantern)
        for (const cap of [-1, 1]) part(2.74, 2.91 + cap * 0.4, lampAlong, 0.22, 0.1, 0.22, dark)
        box(this.globes, x - facing * 2.31, 1.61, z + along + end * 0.82, 0.32, 0.15, 0.32, chalk)
      }
    }
    // All parts of one booth share the same platform. Preserve each rigid
    // transform and compensate only for the grade at its origin.
    for (const [index, batch] of batches.entries()) {
      const data = batch.instanceMatrix.array
      for (let i = first[index]; i < batch.count; i++) {
        const offset = 16 * i + 12
        const along = data[offset + 2] - z
        const level = levels[1 + Math.max(-1, Math.min(1, Math.round(along / pitch)))]
        data[offset + 1] += level - streetElevation(data[offset], data[offset + 2])
      }
    }
  }
}
