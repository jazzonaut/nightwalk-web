// Stream absolute ground, roof, shelter heights and lamp influence into one weather grid.
import { Box3, Vector4 } from 'three'
import { worldgen } from '../core/config.ts'
import { chunkSize } from '../core/roads.ts'
import { lampHead } from '../core/street.ts'
import { gradeStep, streetElevation } from '../core/street-elevation.ts'
import { motorwayContacts, foundingDeckEnd } from '../core/motorways.ts'
import { spans } from '../core/viaduct.ts'
import { upland } from '../core/uplands.ts'
import { canopyHeight, passages } from '../core/passages.ts'
import type { World } from '../core/world.ts'

// Snap the grid to the street lattice so overlapping cells survive streaming unchanged.
const halfChunks = 4
const span = 2 * halfChunks * chunkSize
const width = Math.ceil(span / (gradeStep / 4))
const step = span / width
const reach = worldgen.street_lights.light_height

/** RGBA columns at texel centres. All heights are metres above the waterfront. */
export class WeatherField {
  readonly width = width
  readonly pixels = new Float32Array(width * width * 4)
  readonly grid = new Vector4(0, 0, 1 / span, 0)
  private cells?: World['cells']

  private visit(
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    stamp: (i: number, x: number, z: number) => void,
  ) {
    const { x, y: z } = this.grid
    const left = Math.max(0, Math.ceil((x0 - x) / step - 0.5)),
      right = Math.min(width, Math.ceil((x1 - x) / step - 0.5))
    const top = Math.max(0, Math.ceil((z0 - z) / step - 0.5)),
      bottom = Math.min(width, Math.ceil((z1 - z) / step - 0.5))
    for (let j = top; j < bottom; j++)
      for (let k = left; k < right; k++)
        stamp(4 * (j * width + k), x + (k + 0.5) * step, z + (j + 0.5) * step)
  }

  private deck({ min, max }: Box3) {
    this.visit(
      min.x,
      min.z,
      max.x,
      max.z,
      (i) => (this.pixels[i + 2] = Math.max(this.pixels[i + 2], this.pixels[i] + max.y)),
    )
  }

  /** Return true only when a streamed chunk swap requires a texture upload. */
  update(world: World, datum: number) {
    this.grid.w = datum
    if (this.cells === world.cells) return false
    this.cells = world.cells
    const x = (world.center.x + 0.5 - halfChunks) * chunkSize,
      z = (world.center.z + 0.5 - halfChunks) * chunkSize
    this.grid.set(x, z, 1 / span, datum)
    const a = this.pixels
    a.fill(0)
    this.visit(x, z, x + span, z + span, (i, u, v) => (a[i] = streetElevation(u, v)))
    for (const cell of world.cells.values()) {
      const { i: cx, j: cz } = cell
      if (
        Math.abs(cx - world.center.x) > halfChunks + 1 ||
        Math.abs(cz - world.center.z) > halfChunks + 1
      )
        continue
      let base = 0
      for (const {
        box: { min, max },
      } of cell.blocks) {
        if (min.y === 0) base = streetElevation((min.x + max.x) / 2, (min.z + max.z) / 2)
        this.visit(min.x, min.z, max.x, max.z, (i) => (a[i + 1] = Math.max(a[i + 1], base + max.y)))
      }
      if (cell.corridor?.length)
        for (const contact of motorwayContacts(cell.corridor)) this.deck(contact.box)
      if (cz === 0 && Math.abs((cx + 0.5) * chunkSize) < foundingDeckEnd)
        for (const contact of spans(cx)) this.deck(contact.box)
      for (const { covered, line, start, end, width } of passages(cell.blocks))
        if (covered)
          this.visit(
            line - width / 2,
            start,
            line + width / 2,
            end,
            (i, _x, z) => (a[i + 2] = Math.max(a[i + 2], streetElevation(line, z) + canopyHeight)),
          )
      for (const lamp of cell.street?.lamps ?? []) {
        const p = lampHead(lamp.x, lamp.z)
        this.visit(p.x - reach, p.z - reach, p.x + reach, p.z + reach, (i, u, v) => {
          const d = ((p.x - u) ** 2 + (p.z - v) ** 2) / reach ** 2
          a[i + 3] += Math.max(0, 1 - d) ** 3
        })
      }
    }
    const spacing = worldgen.roads.major_spacing
    for (let cx = Math.floor(x / spacing); cx * spacing < x + span; cx++)
      for (let cz = Math.floor(z / spacing); cz * spacing < z + span; cz++) {
        const ridge = upland(cx, cz)
        if (ridge) {
          const { min, max } = ridge.hill
          this.visit(min.x, min.z, max.x, max.z, (i, u, v) => {
            if (ridge.contains(u, v)) a[i + 2] = Math.max(a[i + 2], a[i] + ridge.height(u, v))
          })
        }
      }
    return true
  }
}
