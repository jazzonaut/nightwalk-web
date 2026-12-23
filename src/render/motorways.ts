// Motorway decks for the express network: route sign atlas plus a pool of per-region
// instance batches rebuilt when the streamed cells change.

import * as T from 'three'

import { worldgen, scenery } from '../core/config.ts'
import { deckThickness, barrierHeight, streetDistance, type Chord } from '../core/motorways.ts'
import { chunkSize } from '../core/roads.ts'
import { laneWidth, laneHalf } from '../core/street-plan.ts'
import { pierOffset, pierBase } from '../core/viaduct.ts'
import type { World } from '../core/world.ts'
import { Batch } from './batch.ts'
import type { CameraVolumes } from './visibility.ts'

const motorway = worldgen.motorway,
  look = scenery.motorway

const concrete = new T.Color(0x77819a),
  beam = new T.Color(0x37415c),
  bronze = new T.Color(0xb68956),
  asphalt = new T.Color(0x222937),
  paint = new T.Color(0xe1e4cb),
  amber = new T.Color(2.2, 0.55, 0.09)

const V = T.Vector3

/** Scratch transform reused for every instance. */
const matrix = new T.Matrix4()

/** Instances reserved per chord when sizing a pooled batch. */
const instancesPerChord = 32
// Four extra shaft castings and two pairs of collar bands per foot.
const pierTrimCount = 8

/** Row height of each route sign in the atlas, in pixels; four rows fill the sheet. */
const signRow = 192

/**
 * Route sign atlas with four rows: express, city exit, loop junction and link junction.
 * Sign instances select a row with their colour's green channel.
 */
export function routeSignAtlas() {
  const sheet = document.createElement('canvas')
  sheet.width = 768
  sheet.height = 768
  const context = sheet.getContext('2d')!
  for (const [i, label] of [
    'M1   EXPRESS   ↑',
    'EXIT   CITY   ↗',
    'JCT   LOOP   ↗',
    'JCT   LINK   ↗',
  ].entries()) {
    const top = i * signRow
    context.fillStyle = i === 1 ? '#14634d' : '#104481'
    context.fillRect(0, top, 768, signRow)
    context.lineWidth = 6
    context.strokeStyle = context.fillStyle = '#f3ffff'
    context.strokeRect(9, top + 9, 750, 174)
    context.font = 'bold 80px sans-serif'
    context.textAlign = 'center'
    context.fillText(label, 384, top + 124)
  }
  const texture = new T.CanvasTexture(sheet)
  texture.colorSpace = T.SRGBColorSpace
  return texture
}
/**
 * Draws the express motorway network around the camera. Chords are grouped into 2x2 chunk
 * regions, each drawn into one pooled batch so both cameras can cull whole regions.
 */
export class MotorwayRoads {
  private pool: Batch[] = []
  private active = new Map<string, Batch>()
  private scene: T.Scene
  private cube: T.BoxGeometry
  private material: T.Material
  private guide = new T.Color()

  /** `cube` is the unit box shared by all instances, drawn with the viaduct `material`. */
  constructor(scene: T.Scene, cube: T.BoxGeometry, material: T.Material) {
    this.scene = scene
    this.cube = cube
    this.material = material
  }

  /**
   * Rebuilds region batches whose chord set changed. `refresh` forces every region to be
   * redrawn, for example after the look settings change.
   */
  update(world: World, refresh: boolean) {
    this.guide.set(look.guide_light).multiplyScalar(2.3)
    const visible = this.visibleRegions(world)

    for (const [key, batch] of this.active)
      if (refresh || !visible.has(key)) {
        batch.visible = false
        this.pool.push(batch)
        this.active.delete(key)
      }

    for (const [key, chords] of visible) {
      if (this.active.has(key)) continue
      const size = chords.reduce(
        (sum, c) => sum + instancesPerChord + (c.pier ? pierTrimCount * (c.portal ? 2 : 1) : 0),
        0,
      )
      const free = this.pool.findIndex((batch) => batch.instanceMatrix.count >= size)
      const batch =
        free < 0
          ? new Batch(this.scene, this.cube, 1, 2 ** Math.ceil(Math.log2(size)), this.material)
          : this.pool.splice(free, 1)[0]
      this.active.set(key, batch)
      batch.count = 0
      const bounds = new T.Box3()
      for (const chord of chords) {
        bounds.expandByPoint(chord.a.p)
        bounds.expandByPoint(chord.b.p)
        if (chord.pier) bounds.min.y = 0
        this.draw(batch, chord)
      }
      batch.boundingSphere = bounds.expandByScalar(pierOffset + 2).getBoundingSphere(new T.Sphere())
      batch.flush()
    }
  }

  /** Shows each region batch only when it is in view and within the motorway draw distance. */
  filter(view: CameraVolumes, eye: T.Vector3) {
    for (const batch of this.active.values())
      batch.visible =
        view.intersects(batch.boundingSphere!) &&
        batch.boundingSphere!.distanceToPoint(eye) < look.visibility_m
  }

  /**
   * Groups the chords that start in each loaded cell near the camera by 2x2 chunk region.
   * Each key also includes the chord count and end chords, so a region that straddles the
   * stream boundary gets a new key whenever its contents change.
   */
  private visibleRegions(world: World) {
    const groups = new Map<string, Chord[]>()
    const centreX = (world.center.x + 0.5) * chunkSize,
      centreZ = (world.center.z + 0.5) * chunkSize
    for (const { i, j, corridor } of world.cells.values()) {
      const x = (i + 0.5) * chunkSize,
        z = (j + 0.5) * chunkSize
      if (Math.hypot(x - centreX, z - centreZ) > look.visibility_m + 2 * chunkSize) continue
      for (const chord of corridor) {
        const start = chord.a.p
        if (Math.floor(start.x / chunkSize) !== i || Math.floor(start.z / chunkSize) !== j) continue
        const key = Math.floor(i / 2) + ',' + Math.floor(j / 2)
        if (!groups.has(key)) groups.set(key, [])
        groups.get(key)!.push(chord)
      }
    }

    const visible = new Map<string, Chord[]>()
    for (const [key, chords] of groups) {
      const first = chords[0].a.p,
        last = chords.at(-1)!.a.p
      visible.set([key, chords.length, first.x, first.z, last.x, last.z].join('/'), chords)
    }
    return visible
  }

  /**
   * Adds the deck, markings, barriers, gantries, piers and signs for one chord. Instance
   * colours with a negative red channel select a route sign row (green channel) in the shader.
   */
  private draw(batch: Batch, chord: Chord) {
    const { a, b, k: index, edge, open, pier, portal, sign } = chord
    const mid = a.p.clone().lerp(b.p, 0.5)
    const main = edge.kind === 'main'
    const mouth = motorway.network.mouth_length_m
    const street = (s: number) => streetDistance(edge, s)
    const fromStreet = street((a.s + b.s) / 2)
    // Sink the deck slightly near the street so it meets the avenue surface.
    const apron = (s: number) => 0.055 * (1 - T.MathUtils.smoothstep(street(s), 0, mouth / 4))

    // A ruled surface between two road cross-sections. The spare matrix
    // row carries the variation of the transverse vector along each chord.
    function strip(offset: number, y: number, width: number, height: number, color: T.Color) {
      const left = a.p.clone().addScaledVector(a.normal, offset * a.half),
        right = b.p.clone().addScaledVector(b.normal, offset * b.half)
      left.y -= apron(a.s)
      right.y -= apron(b.s)
      const startSpan = a.normal.clone().multiplyScalar(width || 2 * a.half),
        endSpan = b.normal.clone().multiplyScalar(width || 2 * b.half)
      const axis = right.clone().sub(left)
      matrix.makeBasis(axis, new V(0, height, 0), startSpan.clone().lerp(endSpan, 0.5))
      matrix.elements[3] = endSpan.x - startSpan.x
      matrix.elements[7] = endSpan.z - startSpan.z
      // Values above 1 mark the approach section, which dithers into the avenue.
      matrix.elements[11] = fromStreet < mouth / 3 ? 2 : 1
      matrix.setPosition(left.lerp(right, 0.5).add(new V(0, y, 0)))
      batch.putMatrix(matrix, color)
    }

    const yaw = Math.atan2(a.normal.z, -a.normal.x)
    /** An axis-aligned box `offset` metres across the road from the chord midpoint. */
    function box(offset: number, y: number, w: number, h: number, d: number, color: T.Color) {
      const p = mid.clone().addScaledVector(a.normal, offset)
      p.y = y
      matrix
        .makeRotationY(yaw)
        .scale(new V(w, h, d))
        .setPosition(p)
      batch.putMatrix(matrix, color)
    }

    // Raised paint offsets avoid coplanar surfaces at a diverging shoulder.
    const lift = main ? 0 : 0.016
    const deck = deckThickness(edge, (a.s + b.s) / 2)
    strip(0, -deck / 2 - 0.08, 0, deck - 0.16, concrete)
    strip(0, lift - 0.08, 0, 0.16, asphalt)
    if (main) strip(0, 0.018, 0.23, 0.03, paint)

    for (const side of [-1, 1]) {
      if (main && index % 3 === 0) strip((side * laneWidth) / a.half, 0.022, 0.14, 0.024, paint)
      if (fromStreet > mouth) {
        strip(side * 0.64, -deck - 0.25, 0.76, 0.52, beam)
        strip(side * 0.64, -deck - 0.54, 0.95, 0.1, concrete)
      }
      if (fromStreet < mouth * 0.4 && fromStreet > mouth / 8) {
        // Retaining walls close the gap between the sloping deck and kerb.
        const depth = Math.max(0.2, mid.y)
        strip(side * 0.93, -depth / 2, 0.32, depth, beam)
      }
      if (fromStreet < mouth / 6) {
        // The level turn uses the avenue shader's broken edge line.
        if (side > 0 && fromStreet > mouth / 12) strip(side * 0.93, 0.16, 0.36, 0.32, concrete)
        continue
      }
      // Bit 1 marks the +1 side open and bit 2 the -1 side; open sides have no barrier.
      if (open & (side > 0 ? 1 : 2)) {
        if (!main && index % 3 === 0) strip(side * 0.84, lift + 0.02, 0.15, 0.03, paint)
        continue
      }
      if (main || fromStreet > mouth / 3)
        strip(side * (main ? laneHalf / a.half : 0.86), lift + 0.02, 0.12, 0.03, paint)

      // Barrier with guide light strips and amber reflectors on top.
      const barrier = barrierHeight(edge, (a.s + b.s) / 2)
      strip(side * (1 - 0.22 / a.half), barrier / 2, 0.44, barrier, concrete)
      strip(side, barrier - 0.14, 0.1, 0.11, this.guide)
      strip(side, -0.36, 0.12, 0.15, this.guide)
      if (index % 3 === 0)
        box(side * (a.half - 0.22), mid.y + barrier + 0.05, 0.42, 0.1, 0.45, amber)

      // Lamp standards alternate sides every ten chords on the main line.
      if (main && index % 10 === 5 && !sign && side === (index % 20 === 5 ? 1 : -1)) {
        box(side * (a.half - 0.19), mid.y + 3.4, 0.16, 6.8, 0.16, beam)
        box(side * (a.half - 1.24), mid.y + 6.8, 2.3, 0.18, 0.28, concrete)
        box(side * (a.half - 2.08), mid.y + 6.68, 0.98, 0.09, 0.4, this.guide)
      }
    }

    if (pier) {
      // `pier` is the support height in metres; portals straddle a street with two feet.
      for (const foot of portal ? [-pierOffset, pierOffset] : [0]) {
        const diameter = motorway.pier_radius_m * 2
        // A cruciform shaft leaves four recessed corners inside the original
        // square footprint. Two warm metal splines catch the roadway light.
        box(foot, pier / 2, diameter * 0.84, pier, diameter * 0.84, beam)
        box(foot, pier / 2, diameter, pier, diameter * 0.56, concrete)
        box(foot, pier / 2, diameter * 0.56, pier, diameter, concrete)
        box(foot, pier / 2, diameter * 0.11, pier, diameter + 0.045, bronze)
        box(foot, pier / 2, diameter + 0.045, pier, diameter * 0.11, bronze)
        const collar = 2 * pierBase - 0.08
        for (const y of pier > 6 ? [pier * 0.5, pier - 2] : []) {
          box(foot, y, collar, 0.48, collar, beam)
          box(foot, y - 0.16, collar + 0.05, 0.09, collar + 0.05, bronze)
        }
        box(foot, 1, 2 * pierBase - 0.04, 2, 2 * pierBase - 0.04, beam)
        box(foot, 2, 2 * pierBase, 0.12, 2 * pierBase, this.guide)
      }
      box(0, pier - 0.85, portal ? 2 * pierOffset + 2 : a.half * 1.65, 1.7, 2, beam)
    }

    if (sign) {
      const side = chord.signSide ?? 1
      const x = sign === 'entry' ? 0 : side * a.half * 0.51
      box(side * (a.half - 0.23), mid.y + 3.4, 0.28, 6.8, 0.28, beam)
      box(x, mid.y + 6.65, 6.6, 0.21, 0.28, concrete)
      const row = sign === 'entry' ? 0 : sign === 'exit' ? 1 : sign === 'loop' ? 2 : 3
      box(x, mid.y + 5.85, 6.4, 1.6, 0.16, new T.Color(-1, row, 0))
    }
  }
}
