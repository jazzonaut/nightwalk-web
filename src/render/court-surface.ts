// A shared level reference for each S30 district, independent of the street mesh.
import { DataTexture, FloatType, MathUtils, RGBAFormat, Vector2 } from 'three'
import { worldgen } from '../core/config.ts'
import { courtKit, type Court } from '../core/sky-courts.ts'
import { chunkSize } from '../core/roads.ts'
import { streetElevation } from '../core/street-elevation.ts'
import { eyeHeight } from '../core/player-camera.ts'

const span = worldgen.roads.major_spacing
const size = Math.ceil(((2 * worldgen.chunks.load_radius + 1) * chunkSize) / span) + 3
// The street lift meets the pavement at the bottom. Finish the transition
// below the occupied market, at the base of its residential wings.
const market = worldgen.sky_courts.market_floor * worldgen.facades.floor_height
/** Start of the rigid residential wings in metres above the district datum. */
export const courtBase = market - courtKit.wingDepth
/** Boulevard reservation up to the neighbouring building line, in metres. */
export const courtHalfWidth = worldgen.roads.major_width / 2 + worldgen.roads.sidewalk_width

/** Signed boulevard addresses map to a centre, half length, deck datum and crown in metres. */
export class CourtSurface {
  private data = new Float32Array(size * size * 4)
  readonly texture = { value: new DataTexture(this.data, size, size, RGBAFormat, FloatType) }
  readonly origin = { value: new Vector2() }
  private active?: readonly Court[]

  /** Refresh when the simulation streams a new set of districts. */
  update(courts: readonly Court[], x: number, z: number) {
    if (courts === this.active) return
    this.active = courts
    const origin = this.origin.value
    origin.set(
      Math.round(x / (2 * span)) - Math.floor(size / 2),
      Math.floor(z / span) - Math.floor(size / 2),
    )
    this.data.fill(0)
    for (const c of courts) {
      const i = Math.round(c.x / (2 * span)) - origin.x,
        j = Math.floor(c.z / span) - origin.y
      if (i < 0 || j < 0 || i >= size || j >= size) continue
      this.data.set(
        [c.z, c.reach + courtKit.half + courtKit.depth, streetElevation(c.x, c.z), c.top],
        4 * (j * size + i),
      )
    }
    this.texture.value.needsUpdate = true
  }

  /** Blend only the approach beyond the terminal and the piers below the market. */
  datum(x: number, y: number, z: number, base: number) {
    if (y <= courtKit.pierBase) return base
    const column = Math.round(x / (2 * span)),
      offset = Math.abs(x - column * 2 * span)
    if (offset >= courtHalfWidth) return base
    const row = Math.floor(z / span)
    const i = column - this.origin.value.x,
      j = row - this.origin.value.y
    if (i < 0 || j < 0 || i >= size || j >= size) return base
    const k = 4 * (j * size + i)
    const top = this.data[k + 3]
    if (!top) return base
    const dz = Math.abs(z - this.data[k])
    const edge = (row + (z > this.data[k] ? 1 : 0)) * span
    const end = Math.abs(edge - this.data[k])
    const w = 1 - MathUtils.smoothstep(dz, this.data[k + 1], end)
    const weight =
      w *
      MathUtils.clamp((y - courtKit.pierBase) / (courtBase - courtKit.pierBase), 0, 1) *
      (1 - MathUtils.smoothstep(y, top, top + worldgen.facades.floor_height))
    return MathUtils.lerp(base, this.data[k + 2], weight)
  }

  /** Match the lift floor underfoot and ease out at the adjoining facade during flight. */
  eyeDatum(x: number, y: number, z: number, base: number) {
    const lateral = Math.abs(x - Math.round(x / (2 * span)) * 2 * span)
    const fade = MathUtils.smoothstep(lateral, courtKit.edge, courtHalfWidth)
    return MathUtils.lerp(this.datum(x, y - eyeHeight, z, base), base, fade)
  }
}
