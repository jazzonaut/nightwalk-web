/**
 * Skywalk stations: the static stair, lift shaft, bridge and market structure (recorded once per
 * plan and replayed), plus the live lift cabins, escalator treads and the people on the bridge.
 */
import * as T from 'three'

import { gameplay, scenery, worldgen } from '../core/config.ts'
import { sidewalkTop } from '../core/crosswalks.ts'
import type { Game } from '../core/game.ts'
import { marketBooth } from '../core/refuges.ts'
import { arcade, hall, Lift, rise, type Station } from '../core/skywalks.ts'
import { stationGarden, stationPortal, roofOrchard } from './night-galleries.ts'
import { furnishRefuge } from './after-hours.ts'
import { Batch, captureRun } from './batch.ts'
import { animateMarketCrowd, buildMarketStalls } from './bridge-market.ts'
import { district, localTint } from './districts.ts'
import type { Pedestrians } from './pedestrians.ts'
import { castCityShadow } from './shadows.ts'
import { amber, bridgeTrusses, iron, StreetKit, teal, V, wood } from './street-kit.ts'
import { StaticInstances, type CameraVolumes } from './visibility.ts'

const { front, lift, car, ceiling, link } = hall

const enamel = new T.Color('#365467')
const copper = new T.Color('#9d5e3f')
const steel = new T.Color('#758699')

// Emissive (HDR) trims, sign faces and the lamp-lit station tint base.
const blue = new T.Color(0.09, 0.68, 0.81)
const cream = new T.Color(1.45, 0.84, 0.41)
const opal = new T.Color(0.65, 0.47, 0.31)

/** Tint of the glazing panels. */
const cool = new T.Color(0.34, 0.52, 0.78)

/** Sign texture rows. Tags 13-20 select rows 0-7 and tags 26-27 rows 8-9. */
const rows = [
  '00   STREET',
  '01   MARKET',
  '02   SKYWALK',
  '03   ROOF',
  '↑   LIFT   ↑',
  '↑   STAIRS',
  'SKYWALK',
  'NIGHT ARCADE',
  'NIGHT RAMEN',
  'SIDE B   /   LP',
  'R03   EXPRESS',
  'F01   FERRY',
  'GLASS GARDEN',
  'MOON GARDEN',
  'STEAM ROOM',
  'SOUND BAR',
]

/** Lift drawn for stations the simulation has not created a cabin for yet. */
const parked = new Lift()
const up = new V(0, 1, 0)

/** Stations beyond the facade range by more than this (metres) from the world centre are skipped. */
const chunkPadding = worldgen.chunks.size / 2 + worldgen.roads.minor_spacing

/** Paint the stacked wayfinding sign texture: one 512x128 row per entry in `rows`. */
export function wayfindingTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 128 * rows.length
  const context = canvas.getContext('2d')!
  for (const [i, label] of rows.entries()) {
    context.fillStyle = '#0a1a29'
    context.fillRect(0, i * 128, 512, 128)
    // Violet for the record stall, amber for stairs and ramen, cyan otherwise.
    context.strokeStyle = context.fillStyle =
      i === 9 ? '#c8adff' : i === 5 || i === 8 ? '#ffc58a' : '#88faff'
    context.lineWidth = 4
    context.strokeRect(9, 128 * i + 10, 494, 108)
    context.font = 'bold 62px sans-serif'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.fillText(label, 256, i * 128 + 66, 455)
  }
  const texture = new T.CanvasTexture(canvas)
  texture.anisotropy = 4
  texture.colorSpace = T.SRGBColorSpace
  return texture
}

/** Double-sided lit sign `width` metres wide (4:1 aspect) in an iron frame, facing +-z. */
function sign(kit: StreetKit, x: number, y: number, z: number, width: number, row: number) {
  kit.box(x, y, z, width + 0.12, width * 0.25 + 0.1, 0.14, iron)
  for (const side of [-1, 1])
    kit.box(x, y, z + side * 0.077, width, width * 0.25, 0.018, cream, 13 + row)
}

/** Accent colour blended towards the station's district tint. */
function stationTint(station: Station) {
  return opal
    .clone()
    .lerp(localTint(district(station.x, station.z)), scenery.blocks.district_strength)
}

/** Draw the lift cabin at height `y` and the landing doors on every floor. */
function cabinAt(kit: StreetKit, station: Station, cabin: Lift, y: number) {
  const x = station.x + lift
  const z = station.z + front + car
  const tint = stationTint(station)

  // Floor, ceiling and light panel.
  kit.box(x, y - 0.14, z, 3, 0.28, 3, iron)
  kit.box(x, y + 0.012, z, 2.94, 0.024, 2.94, wood)
  kit.box(x, y + 3.08, z, 2.95, 0.2, 2.96, enamel)
  kit.box(x, y + 2.96, z, 1.92, 0.05, 1.85, cream)

  // Side handrails, door jambs with call panels and rear corner posts.
  for (const side of [-1, 1]) {
    kit.box(x + side * 1.36, y + 0.89, z, 0.065, 0.07, 2.72, copper)
    kit.box(x + side * 1.41, y + 1.47, z - 1.26, 0.09, 2.96, 0.24, steel)
    kit.box(x + side * 1.364, y + 1.54, z - 1.26, 0.028, 0.43, 0.19, tint)
    kit.box(x + side * 1.42, y + 1.5, z + 1.42, 0.08, 3, 0.08, tint)
  }

  // Back rail, dado panel and the floor indicator sign.
  kit.box(x, y + 0.89, z + 1.35, 2.78, 0.07, 0.065, copper)
  kit.box(x, y + 0.36, z + 1.43, 2.86, 0.72, 0.05, enamel)
  sign(kit, x, y + 2.55, z + 1.34, 1.96, cabin.moving ? cabin.target : cabin.floor)

  // Sliding landing doors: each 1.5 m leaf shrinks towards its jamb as the door opens.
  for (const [i, floorY] of station.levels.entries()) {
    const open = cabin.floor === i ? cabin.door : 0
    for (const side of [-1, 1]) {
      const width = 1.5 - 1.32 * open
      const dx = side * (1.5 - width * 0.5)
      kit.box(x + dx, floorY + 1.47, z - car, width, 2.94, 0.11, enamel)
      kit.box(x + dx, floorY + 1.45, z - car - 0.064, width * 0.88, 2.36, 0.03, iron)
      kit.box(
        x + side * (1.5 - width + 0.035),
        floorY + 1.47,
        z - car - 0.084,
        0.04,
        2.94,
        0.03,
        open ? amber : blue,
      )
    }
    // Call button lamp, amber on the target floor.
    kit.box(
      x + 1.66,
      floorY + 1.36,
      z - car - 0.12,
      0.11,
      0.13,
      0.035,
      i === cabin.target ? amber : teal,
    )
  }
}

/** Dress each planned structural part (decks, steps, rails, walls, canopies, glazing). */
function dressParts(kit: StreetKit, station: Station, glass: Batch, tint: T.Color) {
  const center = new V()
  const size = new V()
  for (const { box, role } of station.parts) {
    box.getCenter(center)
    box.getSize(size)
    const { x: cx, y: cy, z: cz } = center
    const { x: width, y: height, z: depth } = size

    if (role === 'glazing') {
      glass.put(center, size, cool)
      continue
    }

    if (role === 'rail') {
      // Skip short stair balusters. `balustrade` draws the sloping stair rails.
      if (depth <= 0.5 && width < 0.11) continue
      kit.box(cx, cy - 0.43, cz, width, 0.25, depth, enamel)
      const alongX = width > depth
      const length = Math.max(width, depth)
      kit.cylinder(cx, cy + 0.54, cz, 0.096, length, copper, alongX ? 'x' : 'z')
      kit.box(cx, cy + 0.4, cz, width, 0.032, depth, tint)
      for (const railY of [-0.12, 0.14])
        kit.cylinder(cx, cy + railY, cz, 0.022, length, steel, alongX ? 'x' : 'z')
      // Balusters at most 1.55 m apart.
      const spans = Math.ceil(length / 1.55)
      for (let i = 0; i <= spans; i++)
        kit.cylinder(
          cx + (alongX ? width * (i / spans - 0.5) : 0),
          cy,
          cz + (alongX ? 0 : depth * (i / spans - 0.5)),
          0.073,
          1.1,
          steel,
        )
      continue
    }

    if (role === 'belt') continue

    if (role === 'wall') {
      kit.box(cx, cy, cz, width, height, depth, wood)
      continue
    }

    kit.box(
      cx,
      cy,
      cz,
      width,
      height,
      depth,
      role === 'deck' ? wood : role === 'canopy' ? enamel : iron,
      role === 'canopy' ? 28 : role === 'deck' && depth > hall.flight ? 24 : 0,
    )
    if (role === 'step') {
      // Tread plate and copper nosing on the leading edge.
      kit.box(cx, cy + 0.122, cz, width * 0.98, 0.008, depth * 0.92, steel)
      kit.box(
        cx,
        cy + 0.126,
        cz + (cx < station.x + hall.stair ? -0.42 : 0.42) * depth,
        width,
        0.012,
        0.048,
        copper,
      )
    } else if (role === 'deck' || role === 'canopy') {
      // Edge beams with a trim strip along both long sides.
      const alongX = width > depth
      for (const side of [-1, 1]) {
        const px = cx + (alongX ? 0 : side * width * 0.5)
        const pz = cz + (alongX ? side * depth * 0.5 : 0)
        kit.box(px, cy, pz, alongX ? width : 0.095, height + 0.03, alongX ? 0.095 : depth, iron)
        kit.box(
          px,
          cy,
          pz,
          alongX ? width : 0.112,
          0.048,
          alongX ? 0.112 : depth,
          role === 'deck' ? copper : steel,
        )
      }
    }
  }
}

/**
 * Sloping or level balustrade pair `width` metres apart, centred `offsetX` from the station,
 * from local z `start` to `end`, climbing `climb` metres from base height `y`.
 */
function balustrade(
  kit: StreetKit,
  station: Station,
  tint: T.Color,
  offsetX: number,
  y: number,
  start: number,
  end: number,
  climb: number,
  width: number,
) {
  const { x, z } = station
  for (const side of [-1, 1]) {
    const railX = x + offsetX + (width / 2) * side
    // Base rail, tinted mid rail and copper handrail.
    for (const [height, color] of [
      [0.08, iron],
      [0.94, tint],
      [1.05, copper],
    ] as const)
      kit.tube(
        new V(railX, y + height, z + start),
        new V(railX, y + climb + height, z + end),
        color === copper ? 0.096 : 0.073,
        color,
      )
    for (let j = 0; j <= 8; j++) {
      const f = j / 8
      kit.cylinder(
        railX,
        y + climb * f + 0.54,
        z + T.MathUtils.lerp(start, end, f),
        0.06,
        1.08,
        steel,
      )
    }
  }
}

/** Roof-to-ground lift shaft posts, stair posts and the frame at the back of the hall. */
function liftShaft(kit: StreetKit, station: Station, tint: T.Color) {
  const { x, z } = station
  const top = station.levels[3]
  for (const side of [-1, 1]) {
    for (const edge of [front, front + car * 2]) {
      kit.box(x + lift + side * car, (top + ceiling) / 2, z + edge, 0.19, top + ceiling, 0.19, iron)
      kit.box(
        x + lift + side * (car + 0.11),
        (top + ceiling) / 2,
        z + edge,
        0.038,
        top + ceiling,
        0.056,
        tint,
      )
    }
    for (let h = 3.8; h < top; h += 3.8)
      kit.box(x + lift + side * car, h, z + front + car, 0.14, 0.1, 3, steel)
    for (const edge of [-4, 4])
      kit.box(x + hall.stair + side * 2, rise, z + edge, 0.15, rise * 2, 0.15, steel)
    for (const edge of [-8, -4]) kit.box(x + side * 7.55, top / 2, z + edge, 0.21, top, 0.21, iron)
  }
}

/** Per-floor lift signs, call panels, door trims and the soffits under each upper deck. */
function floorFittings(kit: StreetKit, station: Station) {
  const { x, z } = station
  for (const [i, y] of station.levels.entries()) {
    sign(kit, x + lift, y + 3.07, z + front - 0.15, 2.09, i)
    kit.box(x + lift + 1.66, y + 1.43, z + front, 0.25, 0.69, 0.19, iron)
    for (const side of [-1, 1]) {
      kit.box(x + lift + side * 1.52, y + 1.51, z + front - 0.136, 0.055, 2.98, 0.04, cream)
    }
    if (!i) continue
    for (const px of [-5, 0, 5]) kit.box(x + px, y - 0.27, z - 6, 3, 0.17, 3.65, enamel)
    if (i < 3)
      for (const px of [-5, 0, 5])
        kit.box(x + px, y + ceiling - 0.12, z - 6, 2.15, 0.074, 0.34, cream)
  }
}

/** A small planted overlook at the top, clear of the route to the roof. */
function overlook(kit: StreetKit, station: Station) {
  const { x, z } = station
  const top = station.levels[3]
  for (const dx of station.gardenArrival ? [-4.2, 4.2] : [-3, 1.8]) {
    kit.box(x + dx, top + 0.31, z - 7.54, 3.5, 0.62, 0.76, enamel)
    kit.box(x + dx, top + 0.64, z - 7.54, 3.57, 0.075, 0.81, copper)
    // Reuse the balcony garden cutouts in two staggered rows.
    for (const side of [-1, 1]) {
      const height = side < 0 ? 0.95 : 0.64
      kit.box(
        x + dx + side * 0.13,
        top + 0.65 + height * 0.5,
        z - 7.54 + side * 0.21,
        3.22,
        height,
        0.015,
        iron,
        25,
      )
    }
  }
}

/** The covered bridge to the next station: truss posts with knee braces, side beams and drains. */
function bridgeSpan(kit: StreetKit, station: Station, next: Station, tint: T.Color) {
  const { x, z } = station
  const end = next.z + hall.back
  const floor = rise * 2
  for (let j = 0; j < bridgeTrusses; j++) {
    const trussZ = T.MathUtils.lerp(z + front, end, j / bridgeTrusses)
    for (const side of [-1, 1]) {
      if (station.marketZ !== undefined && Math.abs(trussZ - station.marketZ) < arcade.half)
        continue
      const post = x + side * link
      kit.cylinder(post, floor + 1.65, trussZ, 0.164, 3.3, enamel)
      for (const collarY of [0.23, 2.19, 3.14])
        kit.cylinder(post, floor + collarY, trussZ, 0.207, 0.094, copper)
      // A rolled steel knee rises from the collar and meets the crossbeam.
      const kneePoint = (i: number) => {
        const angle = (i * Math.PI) / 12
        return new V(
          post - side * 0.95 * (1 - Math.cos(angle)),
          floor + 2.19 + 0.99 * Math.sin(angle),
          trussZ,
        )
      }
      for (let i = 0; i < 6; i++) kit.tube(kneePoint(i), kneePoint(i + 1), 0.105, copper)
      kit.cylinder(post - side * 0.088, floor + 1.68, trussZ, 0.041, 0.78, tint)
    }
    kit.box(x, floor + 3.24, trussZ, 3.56, 0.1, 0.18, copper)
    kit.cylinder(x, floor + 3.145, trussZ, 0.091, 1.82, opal, 'x')
  }

  // Side girders with diagonal web bars, and a downpipe at each side 12 m along.
  for (const side of [-1, 1]) {
    const length = end - z - front
    kit.box(x + side * link, floor - 0.73, z + front + length / 2, 0.18, 1.04, length, iron)
    for (let j = 0; j < bridgeTrusses; j++)
      kit.bar(
        new V(x + side * link, floor - 0.2, z + front + (j * length) / bridgeTrusses),
        new V(x + side * link, floor - 1.18, z + front + ((j + 1) * length) / bridgeTrusses),
        0.15,
        steel,
      )
    const outlet = x + side * (link + 0.16)
    kit.cylinder(outlet, floor - 0.92, z + 12, 0.166, 0.67, copper)
    kit.cylinder(outlet, floor - 0.75, z + 12, 0.198, 0.07, steel)
    kit.spout(outlet, floor - 1.25, z + 12, sidewalkTop)
  }
}

/** Build every static part of one station into `kit` and its glazing into `glass`. */
function structure(kit: StreetKit, station: Station, glass: Batch) {
  const { x, z } = station
  const tint = stationTint(station)

  dressParts(kit, station, glass, tint)

  // Tie the market balcony to the landing.
  for (const dx of [-3.9, -1.95, 0, 1.95, 3.9]) {
    kit.box(x + dx, rise - 0.31, z - 9.45, 0.14, 0.28, 3.1, iron)
    kit.box(x + dx, rise - 0.45, z - 9.45, 0.23, 0.045, 3.1, steel)
  }

  stationPortal(kit, station)
  liftShaft(kit, station, tint)

  // Stair balustrades: up the first flight, back along the second, for both storeys.
  for (let n = 0; n < (station.highWalk ? 3 : 2); n++) {
    balustrade(kit, station, tint, hall.stair - 1, n * rise, -4, 4, rise / 2, 2)
    balustrade(kit, station, tint, hall.stair + 1, n * rise + rise / 2, 4, -4, rise / 2, 2)
  }

  floorFittings(kit, station)

  // Suspended station blades can be read from either approach.
  sign(kit, x + lift, 4.15, z - 4.34, 3.22, 4)
  sign(kit, x + hall.stair, 3.38, z - 4.35, 3.26, 5)
  for (const dx of [-7.08, -4.12]) kit.box(x + dx, 5.6, z - 4.35, 0.057, 4.6, 0.057, steel)
  // Use the same enamel district plaques as the neighbouring shops.
  sign(kit, x, rise - 0.66, z - 11.12, 5.32, 8 + district(x, z))
  sign(kit, x, rise + 2.95, z - 8.12, 3.15, 7)
  sign(kit, x, rise * 2 - 0.5, z - 8.09, 4.22, 6)
  furnishRefuge(kit, marketBooth(station), [], [])

  overlook(kit, station)

  if (!station.next) return
  if (station.marketZ !== undefined) buildMarketStalls(kit, station, station.marketZ)
  stationGarden(kit, station)
  if (station.highWalk) roofOrchard(kit, station, station.next)
  balustrade(
    kit,
    station,
    tint,
    (hall.returnLeft + hall.returnRight) / 2,
    rise * 2,
    front,
    front + 2 * hall.flight,
    -rise,
    hall.returnRight - hall.returnLeft,
  )
  // Escalator balustrade up to the bridge.
  balustrade(kit, station, tint, -2.7, rise, front, 12, rise, 1.8)
  bridgeSpan(kit, station, station.next, tint)
}

/** Renders every skywalk station in range: cached static structure plus live moving parts. */
export class SkywalkView {
  private fixed: StreetKit
  private moving: StreetKit
  private glass: Batch
  private visible: StaticInstances
  private stations?: Station[]
  /** Replay functions for recorded structures, keyed by the planner's parts list. */
  private structures = new WeakMap<Station['parts'], () => void>()
  private range = 0
  private palette = ''
  private point = new V()
  private rotation = new T.Quaternion()
  private movingBounds = new T.Box3()

  constructor(scene: T.Scene, atmosphereShader: string, uniforms: Record<string, T.IUniform>) {
    this.fixed = new StreetKit(scene, atmosphereShader, uniforms, 49152)
    this.moving = new StreetKit(scene, atmosphereShader, uniforms, 4096)
    this.fixed.name = 'Skywalk structures'
    // Let the opaque bridge occlude expensive facades behind the market.
    this.fixed.renderOrder = -1
    this.moving.name = 'Lift cabins and escalators'
    castCityShadow(this.fixed)
    castCityShadow(this.fixed.rounds)
    this.visible = new StaticInstances(this.fixed, this.fixed.details)
    this.glass = new Batch(
      scene,
      new T.BoxGeometry(),
      1,
      512,
      new T.ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: false,
        vertexShader:
          'varying vec3 P;void main(){P=(instanceMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);}',
        fragmentShader:
          atmosphereShader +
          `uniform vec3 detailEye;uniform float detailFadeStart,squareEnd;
 void main(){float a=1.-smoothstep(detailFadeStart*squareEnd,squareEnd,distance(P,detailEye));gl_FragColor=vec4(fog(vec3(.081,.18,.24)),a*.16);}`,
      }),
    )
  }

  /** Rebuild static structure when the station list or look changes, then redraw live parts. */
  update(game: Game, eye: T.Vector3, volumes: CameraVolumes, people?: Pedestrians) {
    const stations = game.world.skywalks
    const end = scenery.visibility.facade_end
    const palette = scenery.blocks.district_colors.join() + scenery.blocks.district_strength
    if (this.stations !== stations || this.range !== end || this.palette !== palette)
      this.rebuild(game, stations, end, palette)
    this.visible.filter(volumes, eye)
    this.fixed.visibleRounds.filter(volumes, eye)

    const kit = this.moving
    kit.range = end
    kit.reset()
    for (const station of stations) {
      if (
        Math.abs(eye.x - station.x) > end + 10 ||
        Math.abs(eye.z - station.z) > end + worldgen.roads.minor_spacing
      )
        continue
      // Cover every landing, the car below the lowest floor and a full
      // tread beyond either end. Bridge pedestrians have independent bounds.
      const bounds = this.movingBounds
      bounds.min.set(station.x - hall.half, station.levels[0] - car, station.z + hall.back)
      bounds.max.set(
        station.x + hall.half,
        station.levels[3] + ceiling,
        station.z + front + 2 * hall.flight + car,
      )
      if (bounds.distanceToPoint(eye) <= end && volumes.intersectsBox(bounds)) {
        const cabin = game.vertical.cars.get(station.id) ?? parked
        cabinAt(
          kit,
          station,
          cabin,
          T.MathUtils.lerp(cabin.y, cabin.previous, game.interpolationLag),
        )
        if (!station.next) continue
        this.escalator(kit, station, game.time)
      }
      if (!station.next || !people || !scenery.street.pedestrian_chance) continue
      if (station.marketZ !== undefined)
        animateMarketCrowd(people, station, station.marketZ, game.time, this.point, this.rotation)
      this.bridgeWalkers(people, station, station.next, game.time)
    }
    kit.flush()
    this.moving.visibleRounds.filter(volumes, eye)
  }

  /** Re-record (or replay cached) static structure for stations near the loaded chunks. */
  private rebuild(game: Game, stations: Station[], end: number, palette: string) {
    if (this.range !== end || this.palette !== palette) this.structures = new WeakMap()
    this.palette = palette
    this.stations = stations
    this.range = end
    this.fixed.range = end
    this.fixed.reset()
    this.glass.count = 0
    for (const station of stations) {
      const pad = end + chunkPadding
      if (
        Math.abs(station.x - (game.world.center.x + 0.5) * worldgen.chunks.size) > pad ||
        Math.abs(station.z - (game.world.center.z + 0.5) * worldgen.chunks.size) > pad
      )
        continue
      // The planner preserves parts only when the roof and both bridge
      // connections are unchanged. Moving cabins and people stay live.
      const append = this.structures.get(station.parts)
      if (append) append()
      else {
        const start = this.glass.count
        const solid = this.fixed.record(() => structure(this.fixed, station, this.glass))
        const glass = captureRun(this.glass, start)
        this.structures.set(station.parts, () => {
          solid()
          glass?.()
        })
      }
    }
    this.fixed.flush()
    this.glass.flush()
    this.visible.capture()
  }

  /** Escalator treads climbing one level to the bridge deck at the configured belt speed. */
  private escalator(kit: StreetKit, station: Station, time: number) {
    const count = worldgen.skywalks.treads_per_flight * 2
    const run = (2 * hall.flight) / count
    const phase = ((time * gameplay.lifts.escalator_mps) / run) % 1
    for (let j = 0; j < count; j++) {
      const f = Math.min(1, (j + phase + 0.5) / count)
      const y = rise * (1 + f)
      const z = station.z + front + (j + phase) * run
      kit.box(station.x - 2.7, y - 0.12, z, 1.77, 0.24, run, iron)
      kit.box(station.x - 2.7, y, z - run * 0.42, 1.76, 0.028, 0.045, amber)
    }
  }

  /** Two people pacing the bridge to the next station and back, one per side. */
  private bridgeWalkers(people: Pedestrians, station: Station, next: Station, time: number) {
    // Pause at the garden rail, then retrace the sheltered promenade.
    const walk = hall.gardenEnd - hall.front - 1
    const speed = scenery.street.walking_speed
    const period = walk / speed + scenery.street.browsing_seconds
    const clock = (time + (station.seed % 31)) % (period * 2)
    const back = clock >= period
    const distance = Math.min(walk, (clock % period) * speed)
    const stride = distance < walk ? distance * 4.5 : 0
    this.point.set(
      station.x - 0.83,
      rise,
      station.z + hall.front + (back ? walk - distance : distance),
    )
    // Turn towards the overlook during the stop and ease into the return walk.
    const pause = T.MathUtils.clamp(
      ((clock % period) - walk / speed) / scenery.street.browsing_seconds,
      0,
      1,
    )
    const turn =
      T.MathUtils.smoothstep(pause, 0, 0.28) * 0.43 + T.MathUtils.smoothstep(pause, 0.76, 1) * 0.57
    this.rotation.setFromAxisAngle(up, (back ? Math.PI : 0) + turn * Math.PI)
    people.walk(
      this.point,
      this.rotation,
      0.28 * Math.sin(stride),
      distance < walk ? Math.cos(stride) : 0,
      0.58,
      0.46 * Math.sin(pause * Math.PI * 2),
      time,
      true,
      0.71 * Math.sin(pause * Math.PI),
    )
    const length = next.z - station.z - 4
    for (const side of [-1, 1]) {
      const speed = scenery.street.walking_speed
      const clock = (time * speed + side * length * 0.29 + 2 * length) % (2 * length)
      const progress = Math.min(clock, 2 * length - clock)
      const stride = clock * 4.5
      this.point.set(station.x + side * 0.74, 2 * rise, station.z - 5 + progress)
      this.rotation.setFromAxisAngle(up, clock < length ? 0 : Math.PI)
      people.walk(
        this.point,
        this.rotation,
        0.31 * Math.sin(stride),
        Math.cos(stride),
        side < 0 ? 0.27 : 0.82,
        0,
        time,
        true,
      )
    }
  }
}
