import * as T from 'three'
import { core, worldgen } from '../core/config.ts'
import { chunkSize } from '../core/roads.ts'
import { bankSample, banksAt, bridgeDistance, channelAt, crossingHalf } from '../core/waterways.ts'
import { Batch, uploadInstances } from './batch.ts'
import { pavementVertex, sidewalkTop } from './pavement.ts'
import { bridgeSide, bridgeStyle, quayInterval, portals } from './crossings.ts'
import fade from './shaders/detail-fade.glsl?raw'

const w = worldgen.waterways,
  look = core.graphics.waterways
if (
  ![look.quay_lamp_interval, look.bridge_lamp_interval].every(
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
  rows = 2 * halfRows + 1
const stone = new T.Color(look.quay_stone).multiplyScalar(0.54)
const rail = new T.Color(look.rail_color)
const quay = new T.Color(look.quay_light).multiplyScalar(1.65)
const deck = new T.Color(look.bridge_light).multiplyScalar(1.55)

// The signed global knot indices are also used by the generator and movement.
// A spare chunk around the moving pavement plane keeps interpolation in bounds.
export class Waterways {
  private data = new Float32Array(cols * rows * 2)
  private table = new T.DataTexture(this.data, cols, rows, T.RGFormat, T.FloatType)
  private origin = new T.Vector2()
  private furniture: Batch
  private structures: Batch
  private walk: T.InstancedMesh
  readonly uniforms = {
    bankTable: { value: this.table },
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
    const mat = new T.ShaderMaterial({
      uniforms: { ...uniforms, bankEnd: { value: look.detail_end } },
      vertexShader: `
    varying vec3 P,tint;
    void main(){
      P=(instanceMatrix*vec4(position,1.)).xyz;
      tint=instanceColor*(.84+.16*normal.y);
      gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
    }`,
      fragmentShader:
        shared +
        fade +
        `
    varying vec3 tint;
    uniform float bankEnd;
    void main(){fadeDetail(bankEnd);gl_FragColor=vec4(fog(tint),1.);}
    `,
    })
    this.furniture = new Batch(scene, new T.BoxGeometry(), 1, 4096, mat)
    this.furniture.name = 'Quays and crossings'
    this.furniture.visible = false
    const structuralMaterial = new T.ShaderMaterial({
      vertexShader: mat.vertexShader,
      fragmentShader: mat.fragmentShader,
      uniforms: { ...uniforms, bankEnd: { value: look.bridge_structure_end } },
    })
    this.structures = new Batch(scene, this.furniture.geometry, 1, 8192, structuralMaterial)
    this.structures.name = 'Bridge structures'
    this.structures.visible = false
  }
  private chunkX = NaN
  private chunkZ = NaN
  update(enabled: boolean, eye: T.Vector3) {
    const i = Math.floor(eye.x / chunkSize),
      j = Math.floor(eye.z / chunkSize)
    if (enabled ? i === this.chunkX && j === this.chunkZ : Number.isNaN(this.chunkX)) return
    this.chunkX = enabled ? i : NaN
    this.chunkZ = enabled ? j : NaN
    const b = this.furniture
    this.walk.count = 0
    this.structures.count = 0
    b.count = 0
    if (!enabled) {
      this.structures.flush()
      b.flush()
      return
    }
    const x = (i + 0.5) * chunkSize,
      z = (j + 0.5) * chunkSize
    const start = Math.floor(x / w.sample_step) - halfColumns,
      first = channelAt(z) - halfRows
    this.origin.set(start, first)
    const y = worldgen.roads.road_height
    const reach = look.detail_end + chunkSize
    const far = look.bridge_structure_end + chunkSize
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
    for (let row = 0; row < rows; row++) {
      const id = first + row
      for (let i = 0; i < cols; i++) {
        const k = start + i,
          { low, high } = bankSample(id, k)
        const offset = 2 * (row * cols + i)
        this.data[offset] = low
        this.data[offset + 1] = high
        const px = k * w.sample_step
        if (Math.abs(px - x) > reach + w.sample_step) continue
        const interval = quayInterval(k)
        if (interval && i + 1 < cols) {
          const { left, right } = interval
          const end = bankSample(id, k + 1)
          for (const side of [-1, 1]) {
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
            const width = w.quay_width - 0.03
            m.makeScale(right - left, sidewalkTop, width)
            m.elements[2] = d - a
            m.setPosition((left + right) / 2, sidewalkTop / 2, (a + d + side * width) / 2)
            this.walk.setMatrixAt(this.walk.count++, m)
            // Low stone separators with breaks for pedestrians and curb access.
            if (right - left > look.quay_divider_gap + 1 && k % look.quay_open_interval !== 0) {
              const h = look.quay_divider_height
              const block = (height: number, thickness: number, depth: number, c: T.Color) => {
                m.makeScale(right - left - look.quay_divider_gap, thickness, depth)
                m.elements[2] = slope * (right - left - look.quay_divider_gap)
                m.setPosition(
                  (left + right) / 2,
                  sidewalkTop + height,
                  (a + d) / 2 + side * (width - 0.34),
                )
                b.putMatrix(m, c)
              }
              block(h / 2, h, 0.58, rail)
              block(h + 0.035, 0.07, 0.62, stone)
              block(h * 0.72, 0.052, 0.6, quay)
            }
          }
        }
        if (bridgeDistance(px) < 1) continue
        for (const side of [-1, 1]) {
          const pz = side < 0 ? low - 0.45 : high + 0.45
          if (Math.abs(pz - z) > reach) continue
          box(px, lift + 0.49, pz, 0.34, 0.98, 0.34, rail)
          box(px, lift + 0.95, pz, 0.36, 0.11, 0.36, quay)
          if (k % look.quay_lamp_interval === 0) {
            box(px, lift + 2, pz, 0.115, 4, 0.115, rail)
            box(px, lift + 3.72, pz, 0.34, 0.6, 0.34, quay)
            box(px, lift + 4.08, pz, 0.49, 0.12, 0.49, rail)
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
        if (
          style === 'suspension' &&
          Math.abs(w.first_center + id * w.spacing - z) < far + w.bend + w.river_width[1] / 2
        )
          portals(this.structures, id, n * spacing, half)
        for (const side of [-1, 1]) {
          const px = n * spacing + side * half
          const { low, high } = banksAt(id, px)
          if (high < z - far || low > z + far) continue
          bridgeSide(this.structures, style, px, low, high)
          const length = high - low + w.quay_width
          const mid = (low + high) / 2
          this.structures.put(new V(px, y + 0.23, mid), new V(0.5, 0.46, length), rail)
          this.structures.put(new V(px, y + 1.15, mid), new V(0.17, 0.11, length), deck)
          if (
            high < z - reach - w.quay_width ||
            low > z + reach + w.quay_width ||
            Math.abs(px - x) > reach
          )
            continue
          box(px, 0.73, mid, 0.11, 0.105, length, rail)
          const count = Math.ceil(length / look.bridge_post_spacing)
          for (let j = 0; j <= count; j++) {
            const pz = mid + length * (j / count - 0.5)
            const lamp = j % look.bridge_lamp_interval === 0
            box(px, lamp ? 2.35 : 0.57, pz, 0.17, lamp ? 4.7 : 1.14, 0.17, rail)
            if (lamp) {
              box(px, 4.34, pz, 0.32, 0.74, 0.32, deck)
              box(px, 4.8, pz, 0.41, 0.12, 0.41, rail)
            }
          }
        }
      }
    }
    if (this.walk.count) uploadInstances(this.walk.instanceMatrix, this.walk.count)
    this.structures.flush()
    b.flush()
    this.table.needsUpdate = true
  }
}
