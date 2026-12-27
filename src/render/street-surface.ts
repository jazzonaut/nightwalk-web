// Stream the same triangle pairs as the CPU road profile into a vertex texture.
import * as T from 'three'
import { elevationKnot, streetStep, streetElevation } from '../core/street-elevation.ts'
import type { World } from '../core/world.ts'
import { worldgen } from '../core/config.ts'
import { chunkSize } from '../core/roads.ts'
import { upland } from '../core/uplands.ts'
import { ridgeLookout } from '../core/ridge-lookout.ts'
import { lookoutRise } from './models/ridge-lookout.ts'
import { groundSpan } from './waterways.ts'

const radius = Math.ceil((groundSpan / 2 + chunkSize) / streetStep) + 1
const width = 2 * radius
// One metre texels. RG encodes elevation above the quay
// (16 bits over the configured range), B counts half-storeys, A is coverage.
const span = (2 * worldgen.chunks.load_radius + 1) * chunkSize
const summit = Math.max(worldgen.relief.summit_m, 1)
const storey = worldgen.facades.floor_height
const top = worldgen.roads.road_height + worldgen.roads.curb_height

/** One height per shared street vertex in metres. */
export class StreetSurface {
  private parcels = new Uint8Array(span * span * 4)
  private pixels = new Uint32Array(this.parcels.buffer)
  private stamp = new Uint8Array(4)
  private packed = new Uint32Array(this.stamp.buffer)
  private cells?: World['cells']
  readonly terrace = {
    value: new T.DataTexture(this.parcels, span, span),
  }
  readonly limits = { value: new T.Vector4(0, 0, storey, top) }
  constructor() {
    this.terrace.value.minFilter = this.terrace.value.magFilter = T.LinearFilter
  }

  // Stacked sections share the ground footprint's datum. Absorb the height
  // difference in the plinth so shop doors still meet the sloping pavement.
  private foundations(world: World) {
    if (this.cells === world.cells) return
    this.cells = world.cells
    const origin = this.limits.value
    origin.x = Infinity
    origin.y = Infinity
    for (const key of world.cells.keys()) {
      const [i, j] = key.split(',').map(Number)
      origin.x = Math.min(origin.x, i * chunkSize)
      origin.y = Math.min(origin.y, j * chunkSize)
    }
    this.parcels.fill(0)
    for (const cell of world.cells.values()) {
      const blocks = cell.blocks
      for (let k = 0; k < blocks.length; k++) {
        const {
          id,
          box: { min, max },
        } = blocks[k]
        if (min.y !== 0) continue
        let last = k
        while (last + 1 < blocks.length && blocks[last + 1].id === id) last++
        const centre = streetElevation((min.x + max.x) / 2, (min.z + max.z) / 2)
        const height = Math.round((65535 * centre) / summit)
        this.stamp[0] = height >>> 8
        this.stamp[1] = height & 255
        this.stamp[2] = Math.min(255, Math.ceil((2 * blocks[last].box.max.y) / storey))
        this.stamp[3] = 255
        const left = Math.max(0, Math.floor(min.x - origin.x) - 1),
          right = Math.min(span, Math.ceil(max.x - origin.x) + 1)
        const front = Math.max(0, Math.floor(min.z - origin.y) - 1),
          back = Math.min(span, Math.ceil(max.z - origin.y) + 1)
        if (left >= right) continue
        for (let j = front; j < back; j++)
          this.pixels.fill(this.packed[0], j * span + left, j * span + right)
      }
    }
    this.terrace.value.needsUpdate = true
  }

  private eyeAdjustment(p: T.Vector3, datum: number) {
    // The simulation uses local heights for the boardwalk and its scope.
    // Keep the eye on their shared datum while walking out over the slope.
    if (p.y >= worldgen.uplands.clearance_m) {
      const spacing = worldgen.roads.major_spacing
      const land = upland(Math.floor(p.x / spacing), Math.floor(p.z / spacing))
      const deck = land && ridgeLookout(land)
      if (deck) {
        const rise = lookoutRise(deck, p, datum)
        if (rise !== 0) return rise
      }
    }
    const origin = this.limits.value
    const x = p.x - origin.x - 0.5,
      z = p.z - origin.y - 0.5,
      i = Math.floor(x),
      j = Math.floor(z)
    if (!(i >= 0 && j >= 0 && i < span - 1 && j < span - 1)) return 0
    const k = j * span + i
    const channel = (c: number) => {
      const at = (index: number) => this.parcels[index * 4 + c]
      const lerp = T.MathUtils.lerp
      return lerp(lerp(at(k), at(k + 1), x - i), lerp(at(k + span), at(k + span + 1), x - i), z - j)
    }
    const delta = ((256 * channel(0) + channel(1)) * summit) / 65535 - (datum * channel(3)) / 255
    const above = p.y - top
    const roof = (channel(2) * 0.5 + 1) * storey
    return (
      delta *
      T.MathUtils.smoothstep(above, 0, Math.max(storey, 2 * Math.abs(delta))) *
      (1 - T.MathUtils.smoothstep(above, roof, roof + 2 * storey))
    )
  }

  private data = new Float32Array(width * width)
  readonly texture = {
    value: new T.DataTexture(this.data, width, width, T.RedFormat, T.FloatType),
  }
  readonly origin = { value: new T.Vector4(Infinity, Infinity, 0, streetStep) }

  /** One chunk-aligned atlas for both views. Z holds the current eye's street datum. */
  update(eye: T.Vector3, world?: World) {
    if (world) this.foundations(world)
    const x = (Math.floor(eye.x / chunkSize) * chunkSize) / streetStep - radius
    const z = (Math.floor(eye.z / chunkSize) * chunkSize) / streetStep - radius
    const origin = this.origin.value
    const datum = streetElevation(eye.x, eye.z)
    origin.z = datum + this.eyeAdjustment(eye, datum)
    if (origin.x === x && origin.y === z) return
    origin.x = x
    origin.y = z
    for (let j = 0, k = 0; j < width; j++)
      for (let i = 0; i < width; i++) this.data[k++] = elevationKnot(x + i, z + j)
    this.texture.value.needsUpdate = true
  }
}
