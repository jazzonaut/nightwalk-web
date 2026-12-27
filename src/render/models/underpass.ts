// Instanced vaulted linings, enamel signs and service runs in the hill galleries.
import * as T from 'three'
import { worldgen } from '../../core/config.ts'
import { pierAxis, pierWidth, type Upland } from '../../core/uplands.ts'
import { arcadeHeight, bore, liningDepth, tunnelBays } from '../../core/underpasses.ts'
import { Batch } from '../batch.ts'
import { underpassAtlas } from '../textures/underpass.ts'
import fade from '../shaders/detail-fade.glsl?raw'
import lining from '../shaders/underpass.glsl?raw'

const top = worldgen.uplands.clearance_m
const { spring, radius, crown } = bore
const p = new T.Vector3(),
  s = new T.Vector3(),
  color = new T.Color()
const iron = new T.Color('#202838'),
  brass = new T.Color('#b08154'),
  ceramic = new T.Color('#526175')
const warm = new T.Color(2.6, 1.26, 0.46)
const palette = [
  new T.Color(0.21, 2.1, 2.4),
  new T.Color(2.7, 0.8, 0.18),
  new T.Color(2.1, 0.39, 0.66),
]

// Elliptical half barrel in metres, with metre-scale UVs around the curve.
function vault() {
  const geometry = new T.PlaneGeometry(1, 1, 8, 32)
  const vertices = geometry.attributes.position
  for (let i = 0; i < vertices.count; i++) {
    const a = vertices.getY(i) * Math.PI
    vertices.setY(i, spring + (crown - spring) * Math.cos(a))
    vertices.setZ(i, radius * Math.sin(a))
  }
  geometry.computeVertexNormals()
  return geometry
}

/** One streamed set shared by the main and wet pavement cameras. */
export class Underpasses {
  private panels: Batch
  private roofs: Batch
  private hardware: Batch
  private signs: Batch
  constructor(
    scene: T.Scene,
    atmosphere: string,
    uniforms: Record<string, T.IUniform>,
    metal: T.Material,
    capacity: number,
  ) {
    const material = new T.ShaderMaterial({
      uniforms: { ...uniforms, enamel: { value: underpassAtlas() } },
      defines: { NATURAL_TERRAIN: 1 },
      side: T.DoubleSide,
      vertexShader: `varying vec3 P,local,face;
 flat out vec3 panel;
 void main(){
   P=(instanceMatrix*vec4(position,1.)).xyz;
   local=position;face=normal;panel=instanceColor;
   if(panel.r==1.)local.y=(uv.y-.5)*${(Math.PI * radius).toFixed(4)};
   gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
 }`,
      fragmentShader: atmosphere + fade + lining,
    })
    const signs = new T.ShaderMaterial({
      uniforms: material.uniforms,
      vertexShader: material.vertexShader,
      fragmentShader: material.fragmentShader,
      defines: { RIGID_GRADE: 1 },
    })
    // Each bay uses two panels, one roof and up to four signs or fan housings.
    const bays = Math.ceil(capacity / 8)
    this.signs = new Batch(scene, new T.BoxGeometry(), 1, 4 * bays, signs)
    this.panels = new Batch(scene, new T.BoxGeometry(1, 1, 1, 8, 1, 4), 1, 2 * bays, material)
    this.roofs = new Batch(scene, vault(), 1, bays, material)
    this.hardware = new Batch(scene, new T.BoxGeometry(1, 1, 1, 4, 1, 1), 1, capacity, metal)
    this.panels.name = 'Tunnel murals and enamel signs'
    this.roofs.name = 'Ceramic vaults'
    this.hardware.name = 'Tunnel services'
  }

  /** Begin a chunk rebuild without changing the generation stream. */
  reset() {
    this.signs.count = this.panels.count = this.roofs.count = this.hardware.count = 0
  }

  /** Append uninterrupted sections only. Open shopping links retain both rows of shops. */
  add(land: Upland) {
    const z = land.pathZ
    const theme =
      Math.abs(Math.round((land.x + 2 * land.z) / worldgen.roads.major_spacing)) % palette.length
    const lamp = palette[theme]
    const box = (x: number, y: number, d: number, w: number, h: number, b: number, tint: T.Color) =>
      this.hardware.put(p.set(x, y, z + d), s.set(w, h, b), tint)
    let mural = 0
    for (const { left, right, entry, exit, road } of tunnelBays(land)) {
      const x = (left + right) / 2,
        length = right - left
      mural = 1 - mural
      const span = length - pierWidth
      const floor = road ? 0 : arcadeHeight
      this.roofs.put(p.set(x, 0, z), s.set(length, 1, 1), color.setRGB(1, theme, 0))
      for (const side of [-1, 1]) {
        const edge = side * pierAxis
        this.panels.put(
          p.set(x, (top + floor) / 2, z + edge),
          s.set(span + 0.08, top - floor, liningDepth),
          color.setRGB(0, theme, side < 0 ? mural : 1 - mural),
        )
        // Recessed wall lamps, cable trays, bronze reveals and a low crash plinth.
        for (const f of [-1, 1]) {
          const face = edge + (f * liningDepth) / 2
          if (road) {
            box(x, 0.49, face + f * 0.045, span, 0.49, 0.11, iron)
            box(x, 0.76, face + f * 0.058, span, 0.045, 0.116, brass)
            box(x, 3.47, face + f * 0.083, span, 0.25, 0.19, iron)
            box(x, 3.43, face + f * 0.18, span * 0.92, 0.082, 0.038, lamp)
          }
          box(x, 5.84, face + f * 0.08, span, 0.32, 0.2, iron)
          box(x, 5.8, face + f * 0.181, span * 0.78, 0.072, 0.028, warm)
        }
        // Twin louvred extractor housings in the upper tile band.
        if (road && span > 4) {
          this.signs.put(
            p.set(x, 4.52, z + side * (radius - 0.072)),
            s.set(3.12, 1.12, 0.21),
            color.setRGB(3, theme, 0),
          )
        }
        for (const y of [6.36, 6.6, 6.84])
          box(x, y, side * (radius - 0.06), span, 0.113, 0.14, y === 6.36 ? brass : iron)
        for (const k of [-1, 0, 1])
          box(x + k * span * 0.35, 6.6, side * (radius - 0.14), 0.108, 0.82, 0.1, ceramic)
        // Twin continuous overhead raceways with separate fluorescent battens.
        const offset = radius * 0.47
        const y = spring + (crown - spring) * Math.sqrt(1 - (offset / radius) ** 2) - 0.23
        box(x, y, side * offset, length, 0.33, 0.52, iron)
        box(x, y - 0.182, side * offset, span * 0.81, 0.065, 0.24, lamp)
        box(x, y - 0.164, side * (offset + 0.22), length, 0.04, 0.044, brass)
        if (side < 0 ? !entry : !exit) continue
        const px = (side < 0 ? left : right) + side * bore.signOffset
        const height = bore.signY
        const width = bore.signWidth - 0.16
        for (const sign of [-1, 1]) {
          const hanger = top - height
          box(px, height + hanger / 2, sign * width * 0.34, 0.13, hanger, 0.12, iron)
          box(px, height + sign * 0.61, 0, 0.32, 0.065, width + 0.16, brass)
          box(px, height, sign * (width / 2 + 0.043), 0.32, 1.23, 0.08, brass)
        }
        this.signs.put(
          p.set(px, height, z),
          s.set(bore.signDepth - 0.02, bore.signHeight - 0.1, width),
          color.setRGB(2, theme, road ? 0 : 3),
        )
      }
    }
  }

  /** Upload all tunnel batches together after the last visible ridge. */
  flush() {
    this.signs.flush()
    this.panels.flush()
    this.roofs.flush()
    this.hardware.flush()
  }
}
