// Rivers around the eye: the bank table texture read by the water and
// pavement shaders, retaining walls, riverwalk quays with dividers, seats and
// lanterns, bridge railings and structures, and the streamed island terrain.

import * as T from 'three'

import { core, worldgen } from '../core/config.ts'
import { railRuns } from '../core/bridges.ts'
import { chunkSize } from '../core/roads.ts'
import { landform, retainingWalls, type Deck } from '../core/terrain.ts'
import {
  bankGap,
  bankSample,
  banksAt,
  bridgeDistance,
  crossingHalf,
  pairAt,
} from '../core/waterways.ts'
import { Batch, uploadInstances } from './batch.ts'
import { paintBridgeSide, bridgeStyle, paintPortals, quayInterval } from './bridges.ts'
import { pavementVertex, sidewalkTop } from './pavement.ts'
import type { Lake } from '../core/lakes.ts'
import { LakeSurface } from './lake-surface.ts'
import { RiverTerrain } from './river-terrain.ts'
import { StaticInstances, type CameraVolumes } from './visibility.ts'
import fade from './shaders/detail-fade.glsl?raw'
import finish from './shaders/finish.glsl?raw'

const river = worldgen.waterways,
  graphics = core.graphics.waterways

if (
  ![graphics.quay_seat_interval, graphics.quay_lamp_interval, graphics.bridge_lamp_interval].every(
    (interval) => Number.isInteger(interval) && interval >= 1,
  ) ||
  !(graphics.bridge_post_spacing >= 1) ||
  !(graphics.bank_fade > 0) ||
  !(graphics.detail_end > 0)
)
  throw new RangeError('Invalid waterway lighting or fade distances')

const V = T.Vector3

/** Side length (metres) of the moving water and pavement ground plane. */
export const groundSpan = 2000

// The bank table covers the ground plane plus a spare chunk on each side,
// so interpolation stays in bounds while the plane moves.
const halfColumns = Math.ceil((groundSpan / 2 + chunkSize) / river.sample_step) + 1
const halfRows = Math.ceil((groundSpan / 2 + chunkSize) / river.spacing) + 1

/** Bank sample knots across the table. */
const cols = 2 * halfColumns + 1

/** Channel ids down the table, always even: two ids share each RGBA texel row. */
const rows = 2 * (halfRows + 1)

/** World height (metres) of the road surface; the water sits `water_drop_m` below. */
const roadY = worldgen.roads.road_height

/** Height (metres) of the kerbed walkway above the road surface. */
const kerbLift = sidewalkTop - roadY

/** Distance (metres) from the chunk centre for quay furniture. */
const quayReach = graphics.detail_end + chunkSize

/** Distance (metres) from the chunk centre for bridge structures and railings. */
const bridgeReach = graphics.bridge_structure_end + chunkSize

const stone = new T.Color(graphics.quay_stone).multiplyScalar(0.54)
const timber = new T.Color(graphics.quay_timber).multiplyScalar(0.64)
const rail = new T.Color(graphics.rail_color)
const quayLight = new T.Color(graphics.quay_light).multiplyScalar(1.65)
const deckLight = new T.Color(graphics.bridge_light).multiplyScalar(1.55)
const bronze = new T.Color('#b57131')

/** Scratch transforms; every batch and instanced mesh copies them on write. */
const matrix = new T.Matrix4()
const scratchPosition = new V()
const scratchSize = new V()

/** Stone retaining walls, wet near the waterline and lit by the quay lanterns. */
function wallMaterial(atmosphereShader: string, uniforms: Record<string, T.IUniform>) {
  return new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms: { ...uniforms, stone: { value: stone }, quayGlow: { value: quayLight } },
    vertexShader: `
      varying vec3 P;
      varying vec2 metres;
      void main(){
        P=(instanceMatrix*vec4(position,1.)).xyz;
        metres=vec2(instanceMatrix[0].x==0.?P.z:P.x,P.y);
        gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
      }`,
    fragmentShader:
      atmosphereShader +
      `
      uniform vec3 stone,quayGlow;
      varying vec2 metres;
      void main(){
        vec2 uv=metres;
        float grit=noise(uv*26.);
        float streak=noise(uv*vec2(5.,.65));
        float wetLine=.12+.09*streak+.04*grit;
        float above=uv.y-(${(roadY - river.water_drop_m).toFixed(5)});
        float dry=smoothstep(wetLine-.035,wetLine+.035,above);
        float joint=abs(mod(uv.x+1.5,3.)-1.5);
        float seam=1.-smoothstep(.012,.026+fwidth(uv.x),joint);
        seam*=1.-smoothstep(.04,.3,fwidth(uv.x));
        vec3 c=stone*(.56+.27*grit+.38*streak)*(1.-.72*seam);
        c*=mix(vec3(.18,.34,.33),vec3(1.),dry);
        c*=.65+.35*smoothstep(0.,.5,above);
        // Shadow below the coping and warm spill below the quay lanterns.
        // MSAA may extrapolate outside a subpixel face. Light falloff
        // only applies below the coping, never at negative depths.
        float depth=max(0.,${roadY.toFixed(5)}-P.y);
        float stepSize=${river.sample_step.toFixed(2)};
        float post=abs(mod(P.x+stepSize*.5,stepSize)-stepSize*.5);
        c+=quayGlow*.075*exp(-1.7*post-2.5*depth)*dry;
        c*=.52+.48*smoothstep(0.,.12,depth);
        gl_FragColor=vec4(fog(c),1.);
      }`,
  })
}

/**
 * Quay and bridge furniture. Dark tints get the shared material finish;
 * bright tints are emissive light strips. The TURNED define adds the brass
 * and slatted shading used by the cylinder lanterns.
 */
function furnitureMaterial(atmosphereShader: string, uniforms: Record<string, T.IUniform>) {
  return new T.ShaderMaterial({
    uniforms: { ...uniforms, bankEnd: { value: graphics.detail_end } },
    vertexShader: `
    varying vec3 P,tint,N;
    varying vec2 st;
    flat out float oak;
    void main(){
      P=(instanceMatrix*vec4(position,1.)).xyz;
      N=normalize(mat3(instanceMatrix)*normal);
      st=uv;
      oak=distance(instanceColor,vec3(${timber.r},${timber.g},${timber.b}))<.00001?1.:0.;
      tint=instanceColor*(.84+.16*normal.y);
      gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
    }`,
    fragmentShader:
      atmosphereShader +
      finish +
      fade +
      `
    varying vec3 tint,N;
    varying vec2 st;
    flat in float oak;
    uniform float bankEnd;
    void main(){
      fadeDetail(bankEnd);
      vec3 n=normalize(N),v=normalize(cameraPosition-P);
      vec2 uv=faceMetres(P,n);
      vec3 c=tint;
      if(max(tint.r,max(tint.g,tint.b))<.6){
        c=finishSurface(tint,n,v,uv,.31,1.);
        #ifdef TURNED
        c*=.62+.38*smoothstep(.0,.31,st.y);
        if(tint.r>tint.b*2.)c=foundryBrass(uv,n,v);
        else if(abs(n.y)<.5){
          float ridge=1.-smoothstep(.035,.13+fwidth(st.x)*16.,abs(fract(st.x*16.)-.5));
          c+=vec3(.088,.068,.044)*ridge*smoothstep(.15,.23,st.y)*(1.-smoothstep(.79,.86,st.y));
        }
        #else
        if(oak>.5){
          float fibre=noise(vec2(P.x*2.,st.y*21.))+.32*noise(vec2(P.x*3.,st.y*86.));
          float rim=smoothstep(.43,.5,abs(st.y-.5));
          float bolt=length(vec2((abs(st.x-.5)-.392)*3.,(st.y-.5)*.15));
          c=finishSurface(tint*(.53+.81*fibre),n,v,uv,.55,.93)+vec3(.063,.034,.01)*rim;
          c=mix(c,foundryBrass(uv,n,v),1.-smoothstep(.01,.015+fwidth(bolt),bolt));
        }
        #endif
      }
      #ifdef TURNED
      else if(abs(n.y)<.5){
        float bar=abs(fract(st.x*6.)-.5);
        float rib=1.-smoothstep(.08,.16+fwidth(st.y)*12.,abs(fract(st.y*12.)-.5));
          c*=(.11+.89*smoothstep(.035,.064+fwidth(st.x),bar))*(1.-.27*rib);
          c*=.73+.59*sin(st.y*3.14159);
      }
      #endif
      gl_FragColor=vec4(fog(c),1.);
    }
    `,
  })
}

/**
 * Rivers around the eye. The signed global knot indices are also used by
 * the generator and movement. A spare chunk around the moving pavement plane
 * keeps interpolation in bounds.
 */
export class Waterways {
  /** River-facing bench centres on the actual full-width quay strips, in metres. */
  readonly seats: { x: number; z: number; side: number; slope: number; height: number }[] = []
  /** Bank z extents: each texel packs (low, high) for an even id, then its odd neighbour. */
  private data = new Float32Array(cols * rows * 2)
  private table = new T.DataTexture(this.data, cols, rows / 2, T.RGBAFormat, T.FloatType)
  /** Table origin as (first knot index, first bank id). */
  private origin = new T.Vector2()
  private lakes: LakeSurface
  private terrain: RiverTerrain
  private furniture: Batch
  private hardware: Batch
  private structures: Batch
  private walls: T.InstancedMesh
  private walk: T.InstancedMesh
  private visibleQuays: StaticInstances
  private visibleHardware: StaticInstances
  private visibleStructures: StaticInstances
  /** Chunk indices of the last rebuild; NaN forces the next update to rebuild. */
  private chunkX = NaN
  private chunkZ = NaN

  /** Uniforms shared with the water and ground materials in the city renderer. */
  readonly uniforms = {
    waterDrop: { value: river.water_drop_m },
    bankTable: { value: this.table },
    structureEnd: { value: graphics.bridge_structure_end },
    bankOrigin: { value: this.origin },
    channelLayout: {
      value: new T.Vector4(river.sample_step, river.spacing, river.first_center, river.quay_width),
    },
    waterLook: {
      value: new T.Vector4(
        crossingHalf,
        graphics.current_speed,
        graphics.reflection_strength,
        graphics.wave_distortion,
      ),
    },
    deepColor: { value: new T.Color(graphics.deep_color) },
    shallowColor: { value: new T.Color(graphics.edge_color) },
    quayColor: { value: quayLight },
    deckColor: { value: deckLight },
  }

  constructor(
    scene: T.Scene,
    atmosphereShader: string,
    uniforms: Record<string, T.IUniform>,
    plots: T.InstancedMesh,
    groundFragment: string,
  ) {
    // Creation order sets scene order, which sets draw order. Keep it stable.
    this.lakes = new LakeSurface(plots, atmosphereShader, uniforms)
    this.terrain = new RiverTerrain(scene, atmosphereShader, uniforms)

    // Parent the walk to the pavement so both leave the mirror pass together.
    this.walk = new T.InstancedMesh(
      new T.BoxGeometry(),
      new T.ShaderMaterial({
        vertexShader: pavementVertex,
        fragmentShader: groundFragment,
        defines: { SIDEWALK: 1, QUAY: 1 },
        uniforms: {
          ...uniforms,
          bankEnd: { value: graphics.detail_end },
          quayStone: { value: new T.Color(graphics.quay_stone) },
          quayColor: { value: quayLight },
          quayStep: { value: river.sample_step },
        },
      }),
      cols * rows * 2,
    )
    this.walk.name = 'Riverwalk'
    this.walk.frustumCulled = false
    this.walk.count = 0
    plots.add(this.walk)

    // Four shore segments per pair and up to four faces per road crossing.
    const crossings = Math.ceil((cols * river.sample_step) / worldgen.roads.major_spacing) + 2
    this.walls = new T.InstancedMesh(
      new T.PlaneGeometry(),
      wallMaterial(atmosphereShader, uniforms),
      2 * rows * (cols + crossings),
    )
    this.walls.name = 'Retaining walls'
    this.walls.frustumCulled = false
    plots.add(this.walls)

    const furniture = furnitureMaterial(atmosphereShader, uniforms)
    this.furniture = new Batch(scene, new T.BoxGeometry(), 1, 8192, furniture)
    const turned = new T.ShaderMaterial({
      uniforms: furniture.uniforms,
      defines: { TURNED: 1 },
      vertexShader: furniture.vertexShader,
      fragmentShader: furniture.fragmentShader,
    })
    this.hardware = new Batch(scene, new T.CylinderGeometry(0.5, 0.5, 1, 20), 1, 8192, turned)
    this.hardware.name = 'Quay lanterns'
    this.furniture.name = 'Quays and crossings'
    this.furniture.visible = false

    // Same shading as the furniture, but fading out at the longer structure distance.
    const structuralMaterial = new T.ShaderMaterial({
      vertexShader: furniture.vertexShader,
      fragmentShader: furniture.fragmentShader,
      uniforms: { ...uniforms, bankEnd: { value: graphics.bridge_structure_end } },
    })
    this.structures = new Batch(scene, this.furniture.geometry, 1, 16384, structuralMaterial)
    this.structures.name = 'Bridge structures'
    this.structures.visible = false

    this.visibleQuays = new StaticInstances(this.furniture)
    this.visibleHardware = new StaticInstances(this.hardware)
    this.visibleStructures = new StaticInstances(this.structures)
  }

  /** Force a rebuild on the next update after island scenery settings change. */
  refreshIslands() {
    this.chunkX = NaN
    this.terrain.refresh()
  }

  /** Cull captured instances to the camera volumes. */
  filter(view: CameraVolumes, eye: T.Vector3) {
    this.terrain.filter(view, eye)
    this.visibleQuays.filter(view, eye, graphics.detail_end)
    this.visibleHardware.filter(view, eye, graphics.detail_end)
    this.visibleStructures.filter(view, eye, graphics.bridge_structure_end)
  }

  /**
   * Rebuild the bank table, walls, quays and bridges when the eye enters a
   * new chunk. Instances are written row by row (channel id), then column by
   * column (knot), then bridges for that row, so instance order is stable.
   */
  update(eye: T.Vector3, time = 0, lakes: Lake[] = []) {
    this.lakes.update(lakes)
    const chunkX = Math.floor(eye.x / chunkSize),
      chunkZ = Math.floor(eye.z / chunkSize)
    if (chunkX === this.chunkX && chunkZ === this.chunkZ) return this.terrain.moveCabins(time)
    this.chunkX = chunkX
    this.chunkZ = chunkZ
    this.walk.count = this.walls.count = 0
    this.structures.count = 0
    this.furniture.count = this.hardware.count = 0

    // Chunk centre, first table knot and first table bank id.
    const x = (chunkX + 0.5) * chunkSize,
      z = (chunkZ + 0.5) * chunkSize
    const start = Math.floor(x / river.sample_step) - halfColumns,
      first = pairAt(z) - 2 * Math.ceil(halfRows / 2)
    this.origin.set(start, first)
    this.terrain.update(x, z, lakes)
    this.terrain.moveCabins(time)

    this.seats.length = 0
    this.placeWalls(first, start)
    for (let row = 0; row < rows; row++) {
      const id = first + row
      // Even rows are the low-z channel of a pair, so the paired channel lies at +z.
      const inner = row % 2 === 0 ? 1 : -1
      for (let i = 0; i < cols; i++) {
        const knot = start + i,
          { low, high } = bankSample(id, knot)
        const offset = 4 * (Math.floor(row / 2) * cols + i) + 2 * (row % 2)
        this.data[offset] = low
        this.data[offset + 1] = high
        this.placeQuays(id, knot, inner, x, z, low, high, i + 1 < cols)
      }
      this.placeBridges(id, x, z)
    }

    if (this.walk.count) uploadInstances(this.walk.instanceMatrix, this.walk.count)
    this.visibleQuays.capture()
    this.visibleHardware.capture()
    this.visibleStructures.capture()
    this.table.needsUpdate = true
  }

  /** Sheared wall planes along every shore in the table, from the water up to the road. */
  private placeWalls(first: number, start: number) {
    const wall = (x: number, z: number, endX: number, endZ: number) => {
      matrix.makeScale(endX - x, river.water_drop_m, 1)
      matrix.elements[2] = endZ - z
      matrix.setPosition((x + endX) / 2, roadY - river.water_drop_m / 2, (z + endZ) / 2)
      this.walls.setMatrixAt(this.walls.count++, matrix)
    }
    for (let row = 0; row < rows; row += 2)
      retainingWalls(
        first + row,
        start * river.sample_step,
        (start + cols - 2) * river.sample_step,
        wall,
      )
    uploadInstances(this.walls.instanceMatrix, this.walls.count)
  }

  /**
   * Quay walkway segments and bollards for one bank knot. `low` and `high`
   * are the bank's z extents at this knot; `hasNext` is false on the last
   * table column, which has no following knot to span to.
   */
  private placeQuays(
    id: number,
    knot: number,
    inner: number,
    x: number,
    z: number,
    low: number,
    high: number,
    hasNext: boolean,
  ) {
    const px = knot * river.sample_step
    if (Math.abs(px - x) > quayReach + river.sample_step) return
    const end = bankSample(id, knot + 1)
    if (
      Math.max(high, end.high) < z - quayReach - river.quay_width ||
      Math.min(low, end.low) > z + quayReach + river.quay_width
    )
      return

    const interval = quayInterval(knot)
    const opening = bankGap(id, inner, knot, { low, high })
    if (interval && hasNext) {
      const { left, right } = interval
      const throat = Math.min(opening, bankGap(id, inner, knot + 1, end)) * 0.5
      for (const side of [-1, 1]) {
        if (side === inner && throat < 1) continue
        const startZ = side < 0 ? low : high
        const slope = ((side < 0 ? end.low : end.high) - startZ) / river.sample_step
        const leftZ = startZ + slope * (left - px),
          rightZ = startZ + slope * (right - px)
        if (
          Math.min(leftZ, rightZ) > z + quayReach + river.quay_width ||
          Math.max(leftZ, rightZ) < z - quayReach - river.quay_width
        )
          continue
        // A shear keeps end faces aligned at knots, unlike a rotated box.
        // The inner walk narrows to half the land between the paired channels at a throat.
        const width =
          (side === inner ? Math.min(river.quay_width, throat) : river.quay_width) - 0.03
        matrix.makeScale(right - left, kerbLift, width)
        matrix.elements[2] = rightZ - leftZ
        matrix.setPosition(
          (left + right) / 2,
          roadY + kerbLift / 2,
          (leftZ + rightZ + side * width) / 2,
        )
        this.walk.setMatrixAt(this.walk.count++, matrix)
        if (
          width >= river.quay_width - 0.03 &&
          right - left > graphics.quay_divider_gap + 1 &&
          knot % graphics.quay_open_interval !== 0
        )
          this.placeDivider(knot, side, width, slope, left, right, leftZ, rightZ)
      }
    }

    if (bridgeDistance(px) < 1) return
    for (const side of [-1, 1]) {
      if (side === inner && opening < 2 * river.quay_width) continue
      const pz = side < 0 ? low - 0.45 : high + 0.45
      if (Math.abs(pz - z) > quayReach) continue
      this.placeBollard(px, pz, knot % graphics.quay_lamp_interval === 0)
    }
  }

  /**
   * Low stone separator along the water edge of a full-width walk segment,
   * with breaks for pedestrians and curb access, and an occasional bench.
   */
  private placeDivider(
    knot: number,
    side: number,
    width: number,
    slope: number,
    left: number,
    right: number,
    leftZ: number,
    rightZ: number,
  ) {
    const height = graphics.quay_divider_height
    const dividerLength = right - left - graphics.quay_divider_gap
    // A sheared box along the segment, `inset` metres in from the walk's water edge.
    const part = (
      length: number,
      sizeY: number,
      depth: number,
      y: number,
      inset: number,
      color: T.Color,
      offset = 0,
    ) => {
      matrix.makeScale(length, sizeY, depth)
      matrix.elements[2] = slope * length
      matrix.setPosition(
        (left + right) / 2 + offset,
        sidewalkTop + y,
        (leftZ + rightZ) / 2 + side * (width - inset) + slope * offset,
      )
      this.furniture.putMatrix(matrix, color)
    }

    part(dividerLength, height, 0.58, height / 2, 0.34, rail)
    part(dividerLength, 0.07, 0.62, height + 0.035, 0.34, stone)
    // Stop the inset light short of the exposed stone ends.
    part(dividerLength - 0.08, 0.052, 0.6, height * 0.72, 0.34, quayLight)

    // Short slatted seats are cantilevered from the stone divider.
    // Leave openings and the turns into the bridge clear.
    if (
      knot % graphics.quay_seat_interval === 0 &&
      right - left >= river.sample_step &&
      width >= 3
    ) {
      const seatLength = Math.min(3, dividerLength)
      this.seats.push({
        x: (left + right) / 2,
        z: (leftZ + rightZ) / 2 + side * (width - 0.91),
        side,
        slope,
        height: height + 0.035,
      })
      // Let the slats overhang the support at both ends.
      part(seatLength - 0.12, 0.12, 0.52, height - 0.095, 0.86, rail)
      for (let slat = 0; slat < 3; slat++)
        part(seatLength, 0.07, 0.16, height, 0.74 + slat * 0.19, timber)
      for (let i = 0; i < 3; i++)
        part(seatLength, 0.092, 0.087, height + 0.112 + i * 0.12, 0.57 - i * 0.021, timber)
      for (const hand of [-1, 1]) {
        const x = hand * seatLength * 0.392
        part(0.069, 0.531, 0.065, height + 0.143, 0.48, rail, x)
        part(0.092, 0.22, 0.074, height + 0.128, 1.07, rail, x)
        part(0.104, 0.047, 0.58, height + 0.24, 0.822, bronze, x)
        part(0.089, 0.029, 0.435, height + 0.274, 0.84, timber, x)
        part(0.135, 0.041, 0.137, height + 0.048, 1.07, bronze, x)
      }
    }
  }

  /** Turned cylinder stack: a short bollard, or a full lamp post when `lamp` is set. */
  private placeBollard(px: number, pz: number, lamp: boolean) {
    this.cylinder(px, kerbLift + 0.45, pz, 0.355, 0.9, rail)
    this.cylinder(px, kerbLift + 0.068, pz, 0.469, 0.136, rail)
    this.cylinder(px, kerbLift + 0.81, pz, 0.379, 0.048, bronze)
    this.cylinder(px, kerbLift + 0.95, pz, 0.35, 0.11, quayLight)
    this.cylinder(px, kerbLift + 1.046, pz, 0.399, 0.088, rail)
    this.cylinder(px, kerbLift + 0.182, pz, 0.398, 0.038, bronze)
    this.cylinder(px, kerbLift + 0.232, pz, 0.373, 0.043, rail)
    this.cylinder(px, kerbLift + 0.708, pz, 0.39, 0.032, bronze)
    this.cylinder(px, kerbLift + 1.1, pz, 0.32, 0.035, bronze)
    if (!lamp) return
    this.cylinder(px, kerbLift + 2.22, pz, 0.127, 2.45, rail)
    for (const level of [1.19, 1.275, 3.13, 3.22])
      this.cylinder(px, kerbLift + level, pz, 0.204, 0.043, bronze)
    this.cylinder(px, kerbLift + 3.362, pz, 0.318, 0.067, rail)
    this.cylinder(px, kerbLift + 3.714, pz, 0.423, 0.026, bronze)
    this.cylinder(px, kerbLift + 3.3, pz, 0.21, 0.21, bronze)
    this.cylinder(px, kerbLift + 3.42, pz, 0.468, 0.093, rail)
    this.cylinder(px, kerbLift + 3.73, pz, 0.37, 0.55, quayLight)
    this.cylinder(px, kerbLift + 4.04, pz, 0.482, 0.091, bronze)
    this.cylinder(px, kerbLift + 4.12, pz, 0.358, 0.086, rail)
    this.cylinder(px, kerbLift + 4.22, pz, 0.092, 0.138, bronze)
  }

  /** One lantern cylinder of `diameter` and `height` metres, centred `y` above the road. */
  private cylinder(
    x: number,
    y: number,
    z: number,
    diameter: number,
    height: number,
    color: T.Color,
  ) {
    matrix.makeScale(diameter, height, diameter).setPosition(x, roadY + y, z)
    this.hardware.putMatrix(matrix, color)
  }

  /** Box furniture centred `y` metres above the road. */
  private box(
    x: number,
    y: number,
    z: number,
    width: number,
    height: number,
    depth: number,
    color: T.Color,
  ) {
    this.furniture.put(
      scratchPosition.set(x, roadY + y, z),
      scratchSize.set(width, height, depth),
      color,
    )
  }

  /** Bridge structures, railings and posts where major roads cross river `id`. */
  private placeBridges(id: number, x: number, z: number) {
    const spacing = worldgen.roads.major_spacing
    for (
      let roadIndex = Math.ceil((x - bridgeReach - crossingHalf) / spacing);
      roadIndex * spacing <= x + bridgeReach + crossingHalf;
      roadIndex++
    ) {
      const half = crossingHalf - 0.28
      const style = bridgeStyle(id, roadIndex)
      // Only wide rivers (every fourth id) can carry a raised deck.
      const profile = id % 4 === 0 ? landform(id, roadIndex).deck : undefined
      if (
        style === 'suspension' &&
        Math.abs(river.first_center + id * river.spacing - z) <
          bridgeReach + river.bend + river.river_width[1] / 2
      )
        paintPortals(this.structures, id, roadIndex * spacing, half)
      for (const side of [-1, 1])
        this.placeBridgeSide(id, style, profile, roadIndex * spacing + side * half, x, z)
    }
  }

  /** Structure, railings and posts along one edge of a bridge at road x `px`. */
  private placeBridgeSide(
    id: number,
    style: ReturnType<typeof bridgeStyle>,
    profile: Deck,
    px: number,
    x: number,
    z: number,
  ) {
    const { low, high } = profile ?? banksAt(id, px)
    if (high < z - bridgeReach || low > z + bridgeReach) return
    paintBridgeSide(this.structures, style, px, low, high, profile)

    const length = high - low,
      mid = (low + high) / 2
    const { runs, gap } = railRuns(low, high, style, profile)
    const level = (u: number) => profile?.height(u) ?? 0
    // A rail sheared to follow the deck profile over each run.
    const edge = (batch: Batch, y: number, width: number, thickness: number, color: T.Color) => {
      for (const [from, to] of runs) {
        matrix.makeScale(width, thickness, to - from)
        matrix.elements[9] = level(to) - level(from)
        matrix.setPosition(
          px,
          roadY + y + (level(from) + level(to)) * 0.5 + kerbLift,
          (from + to) * 0.5,
        )
        batch.putMatrix(matrix, color)
      }
    }
    edge(this.structures, 0.23, 0.5, 0.46, rail)
    edge(this.structures, 1.15, 0.17, 0.11, deckLight)

    if (
      high < z - quayReach - river.quay_width ||
      low > z + quayReach + river.quay_width ||
      Math.abs(px - x) > quayReach
    )
      return
    edge(this.furniture, 0.73, 0.11, 0.105, rail)
    const count = Math.ceil(length / graphics.bridge_post_spacing)
    for (let j = 0; j <= count; j++) {
      const pz = mid + length * (j / count - 0.5)
      if (Math.abs(pz - mid) < gap) continue
      if (j === 0 || j === count) {
        // Capped newels mark the turn without fencing off the promenade.
        this.box(px, kerbLift + 0.67, pz, 0.71, 1.34, 0.71, rail)
        this.box(px, kerbLift + 1.35, pz, 0.77, 0.12, 0.77, quayLight)
        this.box(px, kerbLift + 1.49, pz, 0.81, 0.16, 0.81, stone)
        continue
      }
      const lamp = j % graphics.bridge_lamp_interval === 0
      this.box(
        px,
        kerbLift + level(pz) + (lamp ? 2.35 : 0.57),
        pz,
        0.17,
        lamp ? 4.7 : 1.14,
        0.17,
        rail,
      )
      if (lamp) {
        this.box(px, kerbLift + level(pz) + 4.34, pz, 0.32, 0.74, 0.32, deckLight)
        this.box(px, kerbLift + level(pz) + 4.8, pz, 0.41, 0.12, 0.41, rail)
      }
    }
  }
}
