import { railRuns } from '../core/crossings.ts'
import { StaticInstances, type CameraVolumes } from './visibility.ts'
import * as T from 'three'
import { core, worldgen } from '../core/config.ts'
import { chunkSize } from '../core/roads.ts'
import { bankSample, banksAt, bridgeDistance, pairAt, crossingHalf } from '../core/waterways.ts'
import { landform, retainingWalls } from '../core/terrain.ts'
import { RiverTerrain } from './riverTerrain.ts'
import { Batch, uploadInstances } from './batch.ts'
import { pavementVertex, sidewalkTop } from './pavement.ts'
import { bridgeSide, bridgeStyle, quayInterval, portals } from './crossings.ts'
import finish from './shaders/finish.glsl?raw'
import fade from './shaders/detail-fade.glsl?raw'

const w = worldgen.waterways,
  look = core.graphics.waterways
if (
  ![look.quay_seat_interval, look.quay_lamp_interval, look.bridge_lamp_interval].every(
    (n) => Number.isInteger(n) && n >= 1,
  ) ||
  !(look.bridge_post_spacing >= 1) ||
  !(look.bank_fade > 0) ||
  !(look.detail_end > 0)
)
  throw new RangeError('Invalid waterway lighting or fade distances')
const V = T.Vector3
export const groundSpan = 2000
const halfColumns = Math.ceil((groundSpan / 2 + chunkSize) / w.sample_step) + 1
const halfRows = Math.ceil((groundSpan / 2 + chunkSize) / w.spacing) + 1
const cols = 2 * halfColumns + 1,
  rows = 2 * (halfRows + 1)
const stone = new T.Color(look.quay_stone).multiplyScalar(0.54)
const timber = new T.Color(look.quay_timber).multiplyScalar(0.64)
const rail = new T.Color(look.rail_color)
const quay = new T.Color(look.quay_light).multiplyScalar(1.65)
const deck = new T.Color(look.bridge_light).multiplyScalar(1.55)

// The signed global knot indices are also used by the generator and movement.
// A spare chunk around the moving pavement plane keeps interpolation in bounds.
export class Waterways {
  private data = new Float32Array(cols * rows * 2)
  private table = new T.DataTexture(this.data, cols, rows / 2, T.RGBAFormat, T.FloatType)
  private origin = new T.Vector2()
  private terrain: RiverTerrain
  private furniture: Batch
  private hardware: Batch
  private structures: Batch
  private walls: T.InstancedMesh
  private walk: T.InstancedMesh
  readonly uniforms = {
    waterDrop: { value: w.water_drop_m },
    bankTable: { value: this.table },
    structureEnd: { value: look.bridge_structure_end },
    bankOrigin: { value: this.origin },
    channelLayout: { value: new T.Vector4(w.sample_step, w.spacing, w.first_center, w.quay_width) },
    waterLook: {
      value: new T.Vector4(
        crossingHalf,
        look.current_speed,
        look.reflection_strength,
        look.wave_distortion,
      ),
    },
    deepColor: { value: new T.Color(look.deep_color) },
    shallowColor: { value: new T.Color(look.edge_color) },
    quayColor: { value: quay },
    deckColor: { value: deck },
  }
  constructor(
    scene: T.Scene,
    shared: string,
    uniforms: Record<string, T.IUniform>,
    plots: T.InstancedMesh,
    groundFragment: string,
  ) {
    this.terrain = new RiverTerrain(scene, shared, uniforms)
    // Parent the walk to the pavement so both leave the mirror pass together.
    this.walk = new T.InstancedMesh(
      new T.BoxGeometry(),
      new T.ShaderMaterial({
        vertexShader: pavementVertex,
        fragmentShader: groundFragment,
        defines: { SIDEWALK: 1, QUAY: 1 },
        uniforms: {
          ...uniforms,
          bankEnd: { value: look.detail_end },
          quayStone: { value: new T.Color(look.quay_stone) },
          quayColor: { value: quay },
          quayStep: { value: w.sample_step },
        },
      }),
      cols * rows * 2,
    )
    this.walk.name = 'Riverwalk'
    this.walk.frustumCulled = false
    this.walk.count = 0
    plots.add(this.walk)
    // Four shore segments per pair and up to four faces per road crossing.
    const crossings = Math.ceil((cols * w.sample_step) / worldgen.roads.major_spacing) + 2
    this.walls = new T.InstancedMesh(
      new T.PlaneGeometry(),
      new T.ShaderMaterial({
        side: T.DoubleSide,
        uniforms: { ...uniforms, stone: { value: stone }, quayGlow: { value: quay } },
        vertexShader: `
      varying vec3 P;
      varying vec2 metres;
      void main(){
        P=(instanceMatrix*vec4(position,1.)).xyz;
        metres=vec2(instanceMatrix[0].x==0.?P.z:P.x,P.y);
        gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
      }`,
        fragmentShader:
          shared +
          `
      uniform vec3 stone,quayGlow;
      varying vec2 metres;
      void main(){
        vec2 uv=metres;
        float grit=noise(uv*26.);
        float streak=noise(uv*vec2(5.,.65));
        float wetLine=.12+.09*streak+.04*grit;
        float above=uv.y-(${(worldgen.roads.road_height - w.water_drop_m).toFixed(5)});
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
        float depth=max(0.,${worldgen.roads.road_height.toFixed(5)}-P.y);
        float stepSize=${w.sample_step.toFixed(2)};
        float post=abs(mod(P.x+stepSize*.5,stepSize)-stepSize*.5);
        c+=quayGlow*.075*exp(-1.7*post-2.5*depth)*dry;
        c*=.52+.48*smoothstep(0.,.12,depth);
        gl_FragColor=vec4(fog(c),1.);
      }`,
      }),
      2 * rows * (cols + crossings),
    )
    this.walls.name = 'Retaining walls'
    this.walls.frustumCulled = false
    plots.add(this.walls)
    const mat = new T.ShaderMaterial({
      uniforms: { ...uniforms, bankEnd: { value: look.detail_end } },
      vertexShader: `
    varying vec3 P,tint,N;
    varying vec2 st;
    void main(){
      P=(instanceMatrix*vec4(position,1.)).xyz;
      N=normalize(mat3(instanceMatrix)*normal);
      st=uv;
      tint=instanceColor*(.84+.16*normal.y);
      gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
    }`,
      fragmentShader:
        shared +
        finish +
        fade +
        `
    varying vec3 tint,N;
    varying vec2 st;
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
        #endif
      }
      #ifdef TURNED
      else if(abs(n.y)<.5){
        float bar=abs(fract(st.x*6.)-.5);
        c*=.19+.81*smoothstep(.044,.074+fwidth(st.x),bar);
      }
      #endif
      gl_FragColor=vec4(fog(c),1.);
    }
    `,
    })
    this.furniture = new Batch(scene, new T.BoxGeometry(), 1, 4096, mat)
    const turned = new T.ShaderMaterial({
      uniforms: mat.uniforms,
      defines: { TURNED: 1 },
      vertexShader: mat.vertexShader,
      fragmentShader: mat.fragmentShader,
    })
    this.hardware = new Batch(scene, new T.CylinderGeometry(0.5, 0.5, 1, 20), 1, 4096, turned)
    this.hardware.name = 'Quay lanterns'
    this.furniture.name = 'Quays and crossings'
    this.furniture.visible = false
    const structuralMaterial = new T.ShaderMaterial({
      vertexShader: mat.vertexShader,
      fragmentShader: mat.fragmentShader,
      uniforms: { ...uniforms, bankEnd: { value: look.bridge_structure_end } },
    })
    this.structures = new Batch(scene, this.furniture.geometry, 1, 16384, structuralMaterial)
    this.structures.name = 'Bridge structures'
    this.structures.visible = false
    this.visibleQuays = new StaticInstances(this.furniture)
    this.visibleHardware = new StaticInstances(this.hardware)
    this.visibleStructures = new StaticInstances(this.structures)
  }
  refreshIslands() {
    this.chunkX = NaN
    this.terrain.refresh()
  }
  private chunkX = NaN
  private chunkZ = NaN
  private visibleQuays: StaticInstances
  private visibleHardware: StaticInstances
  private visibleStructures: StaticInstances
  filter(view: CameraVolumes, eye: T.Vector3) {
    this.terrain.filter(view, eye)
    this.visibleQuays.filter(view, eye, look.detail_end)
    this.visibleHardware.filter(view, eye, look.detail_end)
    this.visibleStructures.filter(view, eye, look.bridge_structure_end)
  }
  update(eye: T.Vector3) {
    const i = Math.floor(eye.x / chunkSize),
      j = Math.floor(eye.z / chunkSize)
    if (i === this.chunkX && j === this.chunkZ) return
    this.chunkX = i
    this.chunkZ = j
    const b = this.furniture
    this.walk.count = this.walls.count = 0
    this.structures.count = 0
    b.count = this.hardware.count = 0
    const x = (i + 0.5) * chunkSize,
      z = (j + 0.5) * chunkSize
    const start = Math.floor(x / w.sample_step) - halfColumns,
      first = pairAt(z) - 2 * Math.ceil(halfRows / 2)
    this.origin.set(start, first)
    const y = worldgen.roads.road_height
    const reach = look.detail_end + chunkSize
    const far = look.bridge_structure_end + chunkSize
    this.terrain.update(x, z)
    const m = new T.Matrix4()
    const lift = sidewalkTop - y
    const box = (
      x: number,
      h: number,
      z: number,
      width: number,
      height: number,
      depth: number,
      color: T.Color,
    ) => b.put(new V(x, y + h, z), new V(width, height, depth), color)
    const bronze = new T.Color('#b57131')
    const post = (x: number, h: number, z: number, d: number, height: number, c: T.Color) => {
      m.makeScale(d, height, d).setPosition(x, y + h, z)
      this.hardware.putMatrix(m, c)
    }
    const wall = (x: number, z: number, X: number, Z: number) => {
      m.makeScale(X - x, w.water_drop_m, 1)
      m.elements[2] = Z - z
      m.setPosition((x + X) / 2, y - w.water_drop_m / 2, (z + Z) / 2)
      this.walls.setMatrixAt(this.walls.count++, m)
    }
    for (let row = 0; row < rows; row += 2)
      retainingWalls(first + row, start * w.sample_step, (start + cols - 2) * w.sample_step, wall)
    uploadInstances(this.walls.instanceMatrix, this.walls.count)
    for (let row = 0; row < rows; row++) {
      const id = first + row
      for (let i = 0; i < cols; i++) {
        const k = start + i,
          { low, high } = bankSample(id, k)
        const offset = 4 * (Math.floor(row / 2) * cols + i) + 2 * (row % 2)
        this.data[offset] = low
        this.data[offset + 1] = high
        const px = k * w.sample_step
        if (Math.abs(px - x) > reach + w.sample_step) continue
        const end = bankSample(id, k + 1)
        if (
          Math.max(high, end.high) < z - reach - w.quay_width ||
          Math.min(low, end.low) > z + reach + w.quay_width
        )
          continue
        const interval = quayInterval(k)
        const inner = row % 2 === 0 ? 1 : -1
        const gap = (index: number, bank: { low: number; high: number }) =>
          inner > 0
            ? bankSample(id + 1, index).low - bank.high
            : bank.low - bankSample(id - 1, index).high
        const opening = gap(k, { low, high })
        if (interval && i + 1 < cols) {
          const { left, right } = interval
          const throat = Math.min(opening, gap(k + 1, end)) * 0.5
          for (const side of [-1, 1]) {
            if (side === inner && throat < 1) continue
            const startZ = side < 0 ? low : high
            const slope = ((side < 0 ? end.low : end.high) - startZ) / w.sample_step
            const zAt = (u: number) => startZ + slope * (u - px)
            const a = zAt(left),
              d = zAt(right)
            if (
              Math.min(a, d) > z + reach + w.quay_width ||
              Math.max(a, d) < z - reach - w.quay_width
            )
              continue
            // A shear keeps end faces aligned at knots, unlike a rotated box.
            const width = (side === inner ? Math.min(w.quay_width, throat) : w.quay_width) - 0.03
            m.makeScale(right - left, lift, width)
            m.elements[2] = d - a
            m.setPosition((left + right) / 2, y + lift / 2, (a + d + side * width) / 2)
            this.walk.setMatrixAt(this.walk.count++, m)
            // Low stone separators with breaks for pedestrians and curb access.
            if (
              width >= w.quay_width - 0.03 &&
              right - left > look.quay_divider_gap + 1 &&
              k % look.quay_open_interval !== 0
            ) {
              const h = look.quay_divider_height
              const dividerLength = right - left - look.quay_divider_gap
              const block = (
                height: number,
                thickness: number,
                depth: number,
                c: T.Color,
                length = dividerLength,
              ) => {
                m.makeScale(length, thickness, depth)
                m.elements[2] = slope * length
                m.setPosition(
                  (left + right) / 2,
                  sidewalkTop + height,
                  (a + d) / 2 + side * (width - 0.34),
                )
                b.putMatrix(m, c)
              }
              block(h / 2, h, 0.58, rail)
              block(h + 0.035, 0.07, 0.62, stone)
              // Stop the inset light short of the exposed stone ends.
              block(h * 0.72, 0.052, 0.6, quay, dividerLength - 0.08)
              // Short slatted seats are cantilevered from the stone divider.
              // Leave openings and the turns into the bridge clear.
              if (
                k % look.quay_seat_interval === 0 &&
                right - left >= w.sample_step &&
                width >= 3
              ) {
                const seatLength = Math.min(3, dividerLength)
                const seat = (
                  y: number,
                  offset: number,
                  depth: number,
                  height: number,
                  c: T.Color,
                  length = seatLength,
                ) => {
                  m.makeScale(length, height, depth)
                  m.elements[2] = slope * length
                  m.setPosition(
                    (left + right) / 2,
                    sidewalkTop + y,
                    (a + d) / 2 + side * (width - offset),
                  )
                  b.putMatrix(m, c)
                }
                // Let the slats overhang the support at both ends.
                seat(h - 0.095, 0.86, 0.52, 0.12, rail, seatLength - 0.12)
                for (let slat = 0; slat < 3; slat++) seat(h, 0.74 + slat * 0.19, 0.16, 0.07, timber)
                seat(h + 0.19, 0.55, 0.12, 0.3, timber)
              }
            }
          }
        }
        if (bridgeDistance(px) < 1) continue
        for (const side of [-1, 1]) {
          if (side === inner && opening < 2 * w.quay_width) continue
          const pz = side < 0 ? low - 0.45 : high + 0.45
          if (Math.abs(pz - z) > reach) continue
          post(px, lift + 0.45, pz, 0.355, 0.9, rail)
          post(px, lift + 0.068, pz, 0.469, 0.136, rail)
          post(px, lift + 0.81, pz, 0.379, 0.048, bronze)
          post(px, lift + 0.95, pz, 0.35, 0.11, quay)
          post(px, lift + 1.046, pz, 0.399, 0.088, rail)
          if (k % look.quay_lamp_interval === 0) {
            post(px, lift + 2.22, pz, 0.127, 2.45, rail)
            post(px, lift + 3.3, pz, 0.21, 0.21, bronze)
            post(px, lift + 3.42, pz, 0.468, 0.093, rail)
            post(px, lift + 3.73, pz, 0.37, 0.55, quay)
            post(px, lift + 4.04, pz, 0.482, 0.091, bronze)
            post(px, lift + 4.12, pz, 0.358, 0.086, rail)
            post(px, lift + 4.22, pz, 0.092, 0.138, bronze)
          }
        }
      }
      const spacing = worldgen.roads.major_spacing
      for (
        let n = Math.ceil((x - far - crossingHalf) / spacing);
        n * spacing <= x + far + crossingHalf;
        n++
      ) {
        const half = crossingHalf - 0.28
        const style = bridgeStyle(id, n)
        const profile = id % 4 === 0 ? landform(id, n).deck : undefined
        if (
          style === 'suspension' &&
          Math.abs(w.first_center + id * w.spacing - z) < far + w.bend + w.river_width[1] / 2
        )
          portals(this.structures, id, n * spacing, half)
        for (const side of [-1, 1]) {
          const px = n * spacing + side * half
          const { low, high } = profile ?? banksAt(id, px)
          if (high < z - far || low > z + far) continue
          bridgeSide(this.structures, style, px, low, high, profile)
          const length = high - low,
            mid = (low + high) / 2
          const { runs, gap } = railRuns(low, high, style, profile)
          const level = (u: number) => profile?.height(u) ?? 0
          const edge = (batch: Batch, h: number, width: number, thickness: number, c: T.Color) => {
            for (const [a, d] of runs) {
              m.makeScale(width, thickness, d - a)
              m.elements[9] = level(d) - level(a)
              m.setPosition(px, y + h + (level(a) + level(d)) * 0.5 + lift, (a + d) * 0.5)
              batch.putMatrix(m, c)
            }
          }
          edge(this.structures, 0.23, 0.5, 0.46, rail)
          edge(this.structures, 1.15, 0.17, 0.11, deck)
          if (
            high < z - reach - w.quay_width ||
            low > z + reach + w.quay_width ||
            Math.abs(px - x) > reach
          )
            continue
          edge(b, 0.73, 0.11, 0.105, rail)
          const count = Math.ceil(length / look.bridge_post_spacing)
          for (let j = 0; j <= count; j++) {
            const pz = mid + length * (j / count - 0.5)
            if (Math.abs(pz - mid) < gap) continue
            if (j === 0 || j === count) {
              // Capped newels mark the turn without fencing off the promenade.
              box(px, lift + 0.67, pz, 0.71, 1.34, 0.71, rail)
              box(px, lift + 1.35, pz, 0.77, 0.12, 0.77, quay)
              box(px, lift + 1.49, pz, 0.81, 0.16, 0.81, stone)
              continue
            }
            const lamp = j % look.bridge_lamp_interval === 0
            box(
              px,
              lift + level(pz) + (lamp ? 2.35 : 0.57),
              pz,
              0.17,
              lamp ? 4.7 : 1.14,
              0.17,
              rail,
            )
            if (lamp) {
              box(px, lift + level(pz) + 4.34, pz, 0.32, 0.74, 0.32, deck)
              box(px, lift + level(pz) + 4.8, pz, 0.41, 0.12, 0.41, rail)
            }
          }
        }
      }
    }
    if (this.walk.count) uploadInstances(this.walk.instanceMatrix, this.walk.count)
    this.visibleQuays.capture()
    this.visibleHardware.capture()
    this.visibleStructures.capture()
    this.table.needsUpdate = true
  }
}
