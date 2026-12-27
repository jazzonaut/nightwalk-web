// Procedural furnishing of one walk-in room. RoomBuilder writes boxes,
// rounded blocks, cylinders, leaves, prints and glass into shared instance
// pools in door-relative metres: x across the frontage, y up, z inward.

import * as T from 'three'

import { Room, jamb, lintel, type Fitting } from '../core/interior.ts'
import { fraction } from '../core/seed.ts'
import { atlasTile, type InteriorArt } from './interior-art.ts'
import type { Batch } from './batch.ts'

/** Instance pools filled by RoomBuilder. All but `art` and `glass` share the room shader. */
export type RoomPools = {
  boxes: Batch
  roundedBoxes: Batch
  cylinders: Batch
  leaves: Batch
  art: InteriorArt
  glass: Batch
}

/** Per-tenant sign text, colours and the atlas tile shown as its feature print. */
type ShopStyle = {
  title: string
  subtitle: string
  accent: number
  paint: number
  wood: number
  print: number | undefined
}

type Tenant = NonNullable<Room['door']['tenant']>

export const shops: Record<Tenant, ShopStyle> = {
  ramen: {
    title: 'Ramen',
    subtitle: 'ラーメン   /   NOODLE BAR',
    accent: 0xff7929,
    paint: 0x71352a,
    wood: 0xa2522d,
    print: atlasTile.shopSign,
  },
  repair: {
    title: 'Robot Repair',
    subtitle: 'ロボット修理工房   /   SERVICE',
    accent: 0x28cfff,
    paint: 0x234259,
    wood: 0x456576,
    print: atlasTile.shopSign + 1,
  },
  pharmacy: {
    title: 'Tokyo Central',
    subtitle: 'クリニック薬局   /   PHARMACY',
    accent: 0x32dba6,
    paint: 0x30524d,
    wood: 0x496d68,
    print: atlasTile.shopSign + 2,
  },
  hotel: {
    title: 'Capsule Hotel',
    subtitle: 'カプセルホテル   /   CHECK IN',
    accent: 0xc379ff,
    paint: 0x43274b,
    wood: 0x764559,
    print: atlasTile.shopSign + 3,
  },
  records: {
    title: 'Record Shop',
    subtitle: 'レコードショップ   /   VINYL',
    accent: 0xff2382,
    paint: 0x522448,
    wood: 0x78304b,
    print: undefined,
  },
}

// Shared tones. Components above 1 are emissive: the room shader skips
// lighting for them, so they read as lamps and lit strips.
const dark = 0x201f2b
const trim = 0xb8935a
const cream = 0xdec49a
const coolIvory = new T.Color(1.38, 2.34, 2.18)
const warmIvory = new T.Color(2.4, 1.7, 1.04)
const lampShadeGlow = new T.Color(2.25, 1.2, 0.42)

/** Book spines, record sleeves and stacked boxes. */
const covers = [0xe58953, 0x447b82, 0x523c60, 0xa83b48, 0xffcf8a, 0x284157]

// Scratch objects reused for every instance written.
const position = new T.Vector3()
const scale = new T.Vector3()
const tint = new T.Color()
const rotation = new T.Quaternion()
const zAxis = new T.Vector3(0, 0, 1)
const euler = new T.Euler()

/**
 * Builds the structure, decoration and fittings of one room. Call the
 * methods in the order InteriorView uses: instance order is part of the
 * output, and some browser checks inspect the box pool directly.
 */
export class RoomBuilder {
  private readonly room: Room
  private readonly pools: RoomPools
  private readonly seed: number
  private readonly print: number | undefined

  // Room extents in door-relative metres.
  private readonly left: number
  private readonly right: number
  private readonly roomWidth: number
  private readonly middle: number
  private readonly roomHeight: number
  private readonly roomDepth: number

  // Venue and tenant flags.
  private readonly shop: boolean
  private readonly home: boolean
  private readonly records: boolean
  private readonly pharmacy: boolean
  private readonly ramen: boolean
  private readonly repair: boolean
  private readonly hotel: boolean

  /** Accent colour for lit strips, signs and the room shader. */
  readonly accent: number
  /** Wall paint. */
  private readonly paint: number
  /** Timber for shelves, battens and worktops. */
  private readonly wood: number
  /** Emissive accent for lit strips. */
  private readonly glow: T.Color
  /** Emissive off-white for lamps and strip lights. */
  private readonly ivory: T.Color
  /** Upholstery. */
  private readonly fabric: number

  constructor(room: Room, pools: RoomPools, style: ShopStyle | undefined) {
    this.room = room
    this.pools = pools
    this.seed = room.seed
    this.print = style?.print
    this.left = room.left
    this.right = room.right
    this.roomWidth = room.right - room.left
    this.middle = (room.left + room.right) / 2
    this.roomHeight = room.height
    this.roomDepth = room.depth

    const tenant = room.door.tenant
    this.shop = room.venue === 'shop'
    this.home = room.venue === 'home'
    this.records = tenant === 'records'
    this.pharmacy = tenant === 'pharmacy'
    this.ramen = tenant === 'ramen'
    this.repair = tenant === 'repair'
    this.hotel = tenant === 'hotel'

    const home = this.home
    this.accent = style?.accent ?? (home ? 0xf3994e : 0x36d9cf)
    this.paint = style?.paint ?? (home ? 0x655047 : 0x29414f)
    this.wood = style?.wood ?? (home ? 0xa26340 : 0x82523c)
    this.glow = new T.Color(this.accent).multiplyScalar(1.6)
    this.ivory = this.pharmacy || this.repair ? coolIvory : warmIvory
    this.fabric = home ? [0xa44745, 0x365e5d, 0x9f5d36][this.seed % 3] : 0x344453
  }

  // ---- Primitives -------------------------------------------------------

  /** Unit box centred at (x, y, z), optionally rolled by `tilt` radians about z. */
  private box(
    x: number,
    y: number,
    z: number,
    width: number,
    height: number,
    depth: number,
    color: number | T.Color,
    tilt = 0,
  ) {
    this.pools.boxes.put(
      position.set(x, y, z),
      scale.set(width, height, depth),
      tint.set(color),
      rotation.setFromAxisAngle(zAxis, tilt),
    )
  }

  /** Scaled unit shape from `pool`, rotated by yaw, then pitch, then tilt (radians). */
  private shape(
    pool: Batch,
    x: number,
    y: number,
    z: number,
    width: number,
    height: number,
    depth: number,
    color: number | T.Color,
    tilt = 0,
    yaw = 0,
    pitch = 0,
  ) {
    pool.put(
      position.set(x, y, z),
      scale.set(width, height, depth),
      tint.set(color),
      rotation.setFromEuler(euler.set(pitch, yaw, tilt, 'YXZ')),
    )
  }

  /** Upright cylinder of `radius` and `height`, optionally pitched about x (radians). */
  private disc(
    x: number,
    y: number,
    z: number,
    radius: number,
    height: number,
    color: number | T.Color,
    pitch = 0,
  ) {
    this.shape(this.pools.cylinders, x, y, z, radius * 2, height, radius * 2, color, 0, 0, pitch)
  }

  /** Potted plant standing on y, `size` metres tall, in a pot of `tone`. */
  private plant(x: number, y: number, z: number, size: number, tone: number) {
    const seed = this.seed
    this.disc(x, y + 0.14 * size, z, 0.177 * size, 0.28 * size, tone)
    this.disc(x, y + 0.27 * size, z, 0.19 * size, 0.055 * size, trim)
    this.disc(x, y + 0.3 * size, z, 0.165 * size, 0.014 * size, dark)
    // Leaves spiral by the golden angle (about 2.4 rad) and lean out as they rise.
    for (let leaf = 0; leaf < 14; leaf++) {
      const heading = leaf * 2.4 + (seed % 9)
      const lean = 0.15 + leaf * 0.074
      const length = size * (0.65 + 0.35 * fraction(leaf, seed))
      this.shape(
        this.pools.leaves,
        x + Math.sin(lean) * Math.sin(heading) * length * 0.43,
        y + 0.27 * size + Math.cos(lean) * length * 0.43,
        z + Math.sin(lean) * Math.cos(heading) * length * 0.43,
        length * 0.16,
        length,
        0.048 * size,
        [0x53835c, 0x235947, 0x80a856][leaf % 3],
        0,
        heading,
        lean,
      )
    }
  }

  /** Coffee cup with a handle, standing on y. */
  private cup(x: number, y: number, z: number) {
    this.disc(x, y + 0.072, z, 0.065, 0.144, cream)
    this.disc(x, y + 0.145, z, 0.055, 0.005, 0x462820)
    this.box(x + 0.073, y + 0.075, z, 0.04, 0.061, 0.015, cream)
  }

  /**
   * Wall or slab running inward from just behind the facade to z = `end`.
   * Every front cap is recessed behind the facade at local z = 0, keeping
   * the inner wall faces aligned with the exit trim and the rear wall.
   */
  private shell(
    x: number,
    y: number,
    end: number,
    width: number,
    height: number,
    color: number | T.Color,
  ) {
    const inset = 0.02
    this.box(x, y, (end + inset) / 2, width, height, end - inset, color)
  }

  // ---- Room structure ---------------------------------------------------

  /** Floor, ceiling, rear and side walls, shop windows and the door surround. */
  buildShell() {
    const { left, right, middle, roomWidth, roomHeight, roomDepth, paint } = this
    const floorTone = this.pharmacy ? 0x586e70 : this.home || this.ramen ? 0x955a37 : 0x5a4852
    // Meet the pavement cut at the entrance plane. Walls and ceiling stay recessed.
    this.box(middle, -0.038, roomDepth / 2, roomWidth, 0.1, roomDepth, floorTone)
    this.shell(middle, roomHeight + 0.05, roomDepth, roomWidth, 0.1, dark)
    this.box(middle, roomHeight / 2, roomDepth + 0.04, roomWidth, roomHeight, 0.08, paint)

    for (const side of [-1, 1]) {
      const edge = side < 0 ? left : right
      this.shell(edge + side * 0.035, roomHeight / 2, roomDepth, 0.07, roomHeight, paint)
      const pane = this.room.glass
      const inner = jamb + 0.22
      const outer = pane ? (side < 0 ? -pane.left : pane.right) : 0
      if (!pane || outer - inner < 0.4) {
        const frontWidth = Math.abs(edge) - jamb
        this.shell((edge + side * jamb) / 2, roomHeight / 2, 0.14, frontWidth, roomHeight, paint)
      } else this.shopWindow(side, edge, inner, outer, pane.sill, pane.head)

      // Skirting and a lit cornice strip along the side wall, a jamb bead
      // beside the door, then vertical seams down the side wall.
      this.shell(edge - side * 0.025, 0.105, roomDepth, 0.052, 0.21, dark)
      this.shell(edge - side * 0.055, roomHeight - 0.18, roomDepth, 0.11, 0.035, this.glow)
      this.box(side * (jamb + 0.033), lintel / 2, 0.158, 0.066, lintel, 0.036, trim)
      for (let z = 1; z < roomDepth; z += 1.2)
        this.box(edge - side * 0.015, roomHeight / 2, z, 0.04, roomHeight, 0.034, dark)
    }

    // Wall above the door, with a lit strip under the lintel.
    this.shell(0, (roomHeight + lintel) / 2, 0.14, jamb * 2, roomHeight - lintel, paint)
    this.box(0, lintel + 0.05, 0.158, 1.48, 0.055, 0.08, this.ivory)
  }

  /**
   * Front wall on one side of the door with a glazed opening from `inner` to
   * `outer` metres off the door centre line, between `sill` and `head` heights.
   */
  private shopWindow(
    side: number,
    edge: number,
    inner: number,
    outer: number,
    sill: number,
    head: number,
  ) {
    const { roomHeight, paint, wood } = this
    const span = outer - inner,
      paneHeight = head - sill
    const centreX = (side * (inner + outer)) / 2,
      centreY = (sill + head) / 2
    // The full-width wall contact remains solid outside the door.
    this.shell((side * (inner + jamb)) / 2, roomHeight / 2, 0.14, inner - jamb, roomHeight, dark)
    this.shell(
      (side * (outer + Math.abs(edge))) / 2,
      roomHeight / 2,
      0.14,
      Math.abs(edge) - outer,
      roomHeight,
      paint,
    )
    this.shell(centreX, sill / 2, 0.14, span, sill, wood)
    this.shell(centreX, (head + roomHeight) / 2, 0.14, span, roomHeight - head, paint)
    for (const y of [sill, head]) this.box(centreX, y, 0.076, span, 0.084, 0.22, dark)

    // Mullions no more than 2.45 m apart, each with a trim bead on the street side.
    const panes = Math.ceil(span / 2.45)
    for (let i = 0; i <= panes; i++) {
      const x = side * (inner + (i * span) / panes)
      this.box(x, centreY, 0.07, 0.067, paneHeight, 0.177, dark)
      this.box(x, centreY, -0.025, 0.018, paneHeight - 0.084, 0.016, trim)
    }
    this.box(centreX, sill + 0.048, 0.115, span - 0.067, 0.021, 0.27, trim)
    this.pools.glass.put(
      position.set(centreX, centreY, 0.065),
      scale.set(span, paneHeight, 1),
      tint.set(0xffffff),
    )
  }

  /** Exit sign, framed prints on the front and side walls, the doormat and a rug. */
  buildWallArt() {
    const { left, right, middle, roomWidth, roomDepth, seed } = this
    const art = this.pools.art

    // Backlit exit panel and framed skyline prints on the street-facing wall.
    this.box(0, lintel + 0.31, 0.16, 0.77, 0.3, 0.06, 0x155843)
    art.print(atlasTile.exit, 0, lintel + 0.31, 0.196, 0.71, 0.235, 0, 0, 1.4)
    const glass = this.room.glass
    // The plaque index advances even where a plaque is skipped.
    for (let x = left + 1, plaque = 0; x < right - 0.85; x += 1.65, plaque++) {
      if (Math.abs(x) < 1.56 || (glass && x + 0.6 > glass.left && x - 0.6 < glass.right)) continue
      this.box(x, 1.65, 0.18, 1.11, 1.48, 0.06, dark)
      this.box(x, 1.65, 0.22, 1.04, 1.41, 0.035, cream)
      art.print(atlasTile.skyline + ((plaque + seed) % 4), x, 1.65, 0.242, 0.956, 1.32, 0)
    }

    for (const side of [-1, 1]) {
      const edge = side < 0 ? left : right
      if (Math.abs(edge) < 2) {
        // A narrow room hangs a row of three prints along the side wall.
        const span = roomDepth * 0.235
        for (let i = -1; i <= 1; i++)
          this.sideFrame(
            side,
            edge,
            roomDepth * 0.51 + i * (span + 0.26),
            span,
            Math.min(this.roomHeight * 0.54, 2),
            this.roomHeight * 0.54,
            i === 0 && this.print ? this.print : atlasTile.skyline + ((seed + i + 5) % 4),
          )
      } else if (roomDepth > 7) {
        const rearPrint = this.shop
          ? (this.print ?? atlasTile.poster + ((seed + (side < 0 ? 1 : 3)) % 4))
          : this.home
            ? atlasTile.landscape + (seed % 4)
            : atlasTile.skyline + ((seed + side + 4) % 4)
        this.sideFrame(side, edge, roomDepth * 0.78, 1.28, 1.53, 1.81, rearPrint)
        this.sideFrame(
          side,
          edge,
          roomDepth * 0.204,
          1.05,
          1.34,
          1.91,
          atlasTile.skyline + (seed % 4),
        )
      }
    }

    // Doormat, and a rug across the living room floor.
    this.box(0, 0.018, 0.72, 1.55, 0.012, 1.1, dark)
    if (this.home)
      art.print(
        atlasTile.rug,
        middle,
        0.021,
        roomDepth * 0.61,
        Math.min(5.4, roomWidth - 0.4),
        roomDepth * 0.69,
        0,
        -Math.PI / 2,
        0.52,
      )
  }

  /** Framed print on a side wall at depth z, with a picture light above it. */
  private sideFrame(
    side: number,
    edge: number,
    z: number,
    width: number,
    height: number,
    y: number,
    tile: number,
  ) {
    this.box(edge - side * 0.067, y, z, 0.112, height + 0.16, width + 0.16, dark)
    this.box(edge - side * 0.128, y, z, 0.035, height + 0.095, width + 0.095, trim)
    this.pools.art.print(tile, edge - side * 0.15, y, z, width, height, (-side * Math.PI) / 2)
    this.box(edge - side * 0.23, y + height / 2 + 0.15, z, 0.11, 0.035, width * 0.64, trim)
    this.box(edge - side * 0.23, y + height / 2 + 0.128, z, 0.07, 0.016, width * 0.55, this.ivory)
  }

  /**
   * Three ceiling lights along the room centre line. Pendants stay clear
   * of head height and line up with the light pools in the room shader.
   */
  buildCeilingLights() {
    const { middle, roomWidth, roomHeight, roomDepth } = this
    for (let i = 0; i < 3; i++) {
      const z = (roomDepth * (i + 0.5)) / 3
      if (this.home || this.ramen) {
        // Ribbed paper lantern on a cord.
        const drop = Math.min(roomHeight - 2.68, 0.48 + i * 0.09)
        this.disc(middle, roomHeight - drop / 2, z, 0.016, drop, dark)
        this.shape(
          this.pools.leaves,
          middle,
          roomHeight - drop,
          z,
          0.86,
          0.57,
          0.86,
          this.ramen ? this.glow : lampShadeGlow,
        )
        // Ribs trace the shade's ellipsoid (0.43 m radius, 0.285 m half-height),
        // standing slightly proud of it.
        for (let rib = -3; rib <= 3; rib++)
          this.disc(
            middle,
            roomHeight - drop + rib * 0.067,
            z,
            0.437 * Math.sqrt(1 - ((rib * 0.067) / 0.285) ** 2),
            0.009,
            this.wood,
          )
        this.disc(middle, roomHeight - drop + 0.28, z, 0.11, 0.075, trim)
      } else if (this.hotel) {
        // Rail with three drum pendants.
        this.box(middle, roomHeight - 0.055, z, roomWidth, 0.085, 0.074, dark)
        for (const offset of [-1, 0, 1]) {
          const x = middle + offset * roomWidth * 0.31
          this.disc(x, roomHeight - 0.155, z, 0.018, 0.21, trim)
          this.disc(x, roomHeight - 0.32, z, 0.135, 0.234, dark)
          this.disc(x, roomHeight - 0.44, z, 0.125, 0.024, this.ivory)
        }
      } else {
        // Suspended linear fitting.
        for (const side of [-1, 1])
          this.box(
            middle + side * roomWidth * 0.23,
            roomHeight - 0.156,
            z,
            0.017,
            0.312,
            0.017,
            dark,
          )
        this.box(middle, roomHeight - 0.32, z, roomWidth * 0.56, 0.104, 0.24, dark)
        this.box(
          middle,
          roomHeight - 0.38,
          z,
          roomWidth * 0.55,
          0.035,
          0.18,
          this.records ? this.glow : this.ivory,
        )
      }
    }
  }

  /**
   * Rear wall cladding and decoration: vertical battens (timber, or trim
   * seams on panelled pharmacy, repair and hotel walls), horizontal courses
   * in the ramen shop and pharmacy, then a counter canopy, prints or a clock
   * depending on the venue.
   */
  buildRearWall() {
    const { middle, roomWidth, roomHeight, roomDepth, seed, wood } = this
    const art = this.pools.art
    const panel = this.pharmacy || this.repair || this.hotel
    const pitch = panel ? 1.22 : this.ramen ? 0.48 : 0.18
    const halfBay = this.home ? roomWidth * 0.5 : roomWidth * 0.29
    for (let x = middle - halfBay + 0.08; x < middle + halfBay; x += pitch)
      this.box(
        x,
        roomHeight * 0.5,
        roomDepth - 0.024,
        panel ? 0.024 : this.ramen ? 0.014 : 0.064,
        roomHeight,
        0.05,
        panel ? trim : wood,
      )
    if (this.ramen || this.pharmacy)
      for (let y = 0.4; y < roomHeight; y += this.ramen ? 0.23 : 0.8)
        this.box(middle, y, roomDepth - 0.019, halfBay * 2, 0.016, 0.041, wood)

    if (this.shop) {
      // Canopy over the counter with a lit underside.
      this.box(
        middle,
        roomHeight - 0.17,
        roomDepth - 0.46,
        Math.min(4, roomWidth - 0.3),
        0.15,
        0.8,
        dark,
      )
      this.box(
        middle,
        roomHeight - 0.254,
        roomDepth - 0.61,
        Math.min(3.7, roomWidth - 0.5),
        0.019,
        0.082,
        this.ivory,
      )
    }

    if (this.home) {
      // Triptych of framed landscapes.
      const span = Math.min(1.51, (roomWidth - 0.8) / 3)
      for (let k = -1; k <= 1; k++) {
        const x = middle + k * (span + 0.09)
        this.box(x, 2.08, roomDepth - 0.096, span, 1.65, 0.08, dark)
        this.box(x, 2.08, roomDepth - 0.15, span - 0.055, 1.585, 0.04, cream)
        art.print(
          atlasTile.landscape + ((seed + 5 + k) % 4),
          x,
          2.08,
          roomDepth - 0.177,
          span - 0.14,
          1.49,
        )
      }
    } else if (roomWidth >= 6.5) {
      for (const side of [-1, 1]) {
        const x = middle + side * roomWidth * 0.353
        this.box(x, 1.91, roomDepth - 0.098, 1.39, 1.39, 0.08, dark)
        if (!this.shop && side > 0) this.wallClock(x)
        else art.print(this.rearPrint(side), x, 1.91, roomDepth - 0.143, 1.3, 1.3)
        this.box(x, 1.2, roomDepth - 0.14, 1.56, 0.057, 0.2, wood)
      }
    }
  }

  /** Atlas tile for the framed print on one side of the rear wall. */
  private rearPrint(side: number) {
    const seed = this.seed
    if (!this.shop) return atlasTile.floorPlan
    if (this.print && side < 0) return this.print
    if (this.repair) return atlasTile.floorPlan
    if (this.records) return atlasTile.poster + ((seed + side + 5) % 4)
    return atlasTile.landscape + ((seed + 1) % 4)
  }

  /** Office clock: a dial of 0.57 m radius with twelve hour marks and two hands. */
  private wallClock(x: number) {
    const roomDepth = this.roomDepth
    this.disc(x, 1.91, roomDepth - 0.164, 0.57, 0.084, trim, Math.PI / 2)
    this.disc(x, 1.91, roomDepth - 0.214, 0.522, 0.022, cream, Math.PI / 2)
    for (let hour = 0; hour < 12; hour++) {
      const theta = (Math.PI * hour) / 6
      this.box(
        x + 0.456 * Math.sin(theta),
        1.91 + 0.456 * Math.cos(theta),
        roomDepth - 0.231,
        0.026,
        0.079,
        0.015,
        dark,
        -theta,
      )
    }
    this.box(x + 0.144, 2.038, roomDepth - 0.247, 0.04, 0.409, 0.015, dark, -0.84)
    this.box(x - 0.092, 1.976, roomDepth - 0.25, 0.044, 0.255, 0.015, dark, 0.965)
  }

  /** Backboard and lit strip for the rear wall sign of `signWidth` metres. */
  buildSignBoard(signWidth: number) {
    if (this.home) return
    const { middle, roomDepth } = this
    this.box(middle, 2.19, roomDepth - 0.086, signWidth + 0.1, 0.99, 0.078, dark)
    this.box(middle, 1.69, roomDepth - 0.127, signWidth, 0.025, 0.026, this.glow)
  }

  // ---- Fittings ---------------------------------------------------------

  /** Furnish one fitting. `index` is its position in `room.fittings`. */
  buildFitting(fitting: Fitting, index: number) {
    switch (fitting.kind) {
      case 'divider':
        return this.divider(fitting)
      case 'bench':
        return this.bench(fitting)
      case 'workbench':
        return this.workbench(fitting)
      case 'bar':
        return this.bar(fitting)
      case 'shelf':
        if (this.hotel || this.repair || this.ramen) return this.cubbyShelf(fitting)
        if (this.records && fitting.w > 1) return this.vinylBins(fitting)
        return this.stockShelf(fitting, index)
      case 'plant':
        return this.plant(
          fitting.x,
          0,
          fitting.z,
          fitting.h * 0.94,
          fitting.side > 0 ? cream : 0x965238,
        )
      case 'chair':
        return this.home ? this.armchair(fitting) : this.officeChair(fitting)
      case 'sofa':
        return this.sofa(fitting)
      case 'table':
        return this.table(fitting)
      default:
        // Counters and desks share a worktop and a screen.
        return this.counterOrDesk(fitting)
    }
  }

  /** Low timber wall topped by slatted screening. */
  private divider({ x, z, w: width, h: height, d: depth }: Fitting) {
    const { wood } = this
    this.box(x, 0.386, z, width, 0.77, depth, wood)
    this.box(x, 0.79, z, width, 0.038, depth, trim)
    this.box(x, height - 0.05, z, width, 0.1, depth, dark)
    const slats = Math.ceil(width / 0.17)
    for (let i = 0; i < slats; i++)
      this.box(
        x + ((i + 0.5) / slats - 0.5) * width,
        (height + 0.72) / 2,
        z,
        0.064,
        height - 0.8,
        depth * 0.84,
        wood,
      )
    this.box(x, height - 0.118, z, width, 0.018, 0.045, this.ivory)
  }

  /** Upholstered waiting bench with three seat cushions and a cushion at one end. */
  private bench({ x, z, w: width, d: depth, side }: Fitting) {
    const rounded = this.pools.roundedBoxes
    this.box(x, 0.23, z, width, 0.42, depth, dark)
    this.shape(rounded, x + side * 0.36, 0.71, z, 0.17, 0.73, depth, this.wood)
    for (const k of [-1, 0, 1]) {
      const seatZ = z + (k * depth) / 3
      this.shape(
        rounded,
        x - side * 0.05,
        0.48,
        seatZ,
        width - 0.12,
        0.16,
        depth / 3 - 0.035,
        0x735573,
      )
      this.shape(rounded, x + side * 0.22, 0.76, seatZ, 0.16, 0.56, depth / 3 - 0.035, 0x594260)
    }
    this.shape(rounded, x, 0.66, z + 0.91, 0.32, 0.26, 0.42, 0xe29c64, side * 0.16)
  }

  /** Repair bench: drawers, a pegboard of hanging tools, a shelf and two robot heads. */
  private workbench({ x, z, w: width, h: height, d: depth, side }: Fitting) {
    const { wood, seed, glow } = this
    this.box(x, 0.44, z, width - 0.12, 0.86, depth - 0.1, dark)
    this.box(x, height - 0.04, z, width, 0.08, depth, wood)
    for (let bay = -2; bay <= 2; bay++) {
      const bayZ = z + bay * 0.584
      for (let drawer = 0; drawer < 3; drawer++) {
        this.box(x - side * 0.49, 0.2 + 0.24 * drawer, bayZ, 0.095, 0.208, 0.55, 0x315574)
        this.box(x - side * 0.552, 0.23 + 0.24 * drawer, bayZ, 0.03, 0.035, 0.22, trim)
      }
      this.box(x + side * 0.36, 1.6, bayZ, 0.06, 1.16, 0.571, dark)
      // Tools hang from a rail at 1.98 m on cords of seeded length.
      for (let tool = -1; tool <= 1; tool++) {
        const drop = 0.23 + 0.35 * fraction(seed, 60 + 3 * bay + tool)
        const toolZ = bayZ + tool * 0.168
        this.box(x + side * 0.31, 1.98 - drop / 2, toolZ, 0.042, drop, 0.046, trim)
        this.box(
          x + side * 0.31,
          1.98 - drop,
          toolZ,
          0.076,
          0.15,
          0.074,
          tool ? 0xd97c40 : 0x7d9598,
        )
      }
    }
    this.box(x, 2.23, z, width, 0.093, depth, wood)
    this.box(x, 2.17, z, 0.08, 0.025, depth, this.ivory)
    for (const headZ of [z - 0.94, z + 0.71]) {
      this.box(x, height + 0.12, headZ, 0.38, 0.24, 0.44, 0x87878c)
      this.box(x - side * 0.197, height + 0.13, headZ, 0.032, 0.11, 0.318, dark)
      for (const eye of [-1, 1])
        this.box(x - side * 0.221, height + 0.12, headZ + eye * 0.1, 0.02, 0.054, 0.035, glow)
    }
  }

  /** Noodle bar with two stools, each facing a bowl with chopsticks and a drink. */
  private bar({ x, z, h: height, d: depth, side }: Fitting) {
    const top = x + side * 0.21
    this.box(top, (height - 0.1) * 0.5, z, 0.51, height - 0.1, depth - 0.1, dark)
    this.box(top, height - 0.05, z, 0.72, 0.1, depth, this.wood)
    this.box(top - side * 0.34, height - 0.13, z, 0.022, 0.042, depth, this.glow)
    for (const seatZ of [z - 0.54, z + 0.54]) {
      const stool = x - side * 0.36
      this.disc(stool, 0.03, seatZ, 0.21, 0.05, trim)
      this.disc(stool, 0.34, seatZ, 0.048, 0.64, dark)
      this.disc(stool, 0.67, seatZ, 0.214, 0.09, 0xa63526)
      this.disc(top, height + 0.062, seatZ, 0.135, 0.123, cream)
      this.disc(top, height + 0.125, seatZ, 0.12, 0.008, 0xbb6628)
      for (const offset of [-0.014, 0.014])
        this.box(top, height + 0.137, seatZ + offset, 0.338, 0.01, 0.01, this.wood)
      this.disc(top + side * 0.19, height + 0.112, seatZ + 0.23, 0.052, 0.224, 0x7b1e15)
    }
  }

  /**
   * Grid of cubbies facing the aisle: hotel lockers or sleeping pods, repair
   * parts bins, or ramen crockery. Shares outside dimensions with the shelving.
   */
  private cubbyShelf({ x, z, w: width, h: height, d: depth, side }: Fitting) {
    const { wood, glow } = this
    const front = x - (side * width) / 2
    this.box(x, height / 2, z, width * 0.92, height, depth - 0.04, dark)
    const columns = width > 1 ? 3 : 4,
      rows = width > 1 ? 2 : 3
    const pitch = depth / columns,
      rise = height / rows
    for (let row = 0; row < rows; row++)
      for (let column = 0; column < columns; column++) {
        const y = (row + 0.5) * rise,
          cellZ = z - depth / 2 + (column + 0.5) * pitch
        this.box(front, y, cellZ, 0.045, rise - 0.04, pitch - 0.035, wood)
        if (this.hotel) {
          this.box(front - side * 0.026, y, cellZ, 0.027, rise - 0.107, pitch - 0.117, dark)
          this.box(front - side * 0.047, y + rise * 0.36, cellZ, 0.015, 0.023, pitch * 0.7, glow)
          if (width < 1) {
            // Sleeping pod: pillow and folded blanket.
            this.box(front - side * 0.05, y - rise * 0.25, cellZ, 0.051, 0.117, pitch * 0.8, cream)
            this.box(
              front - side * 0.078,
              y - rise * 0.14,
              cellZ + 0.19,
              0.076,
              0.107,
              0.26,
              0xc0a3cd,
            )
          } else this.box(front - side * 0.07, y, cellZ - 0.16, 0.05, 0.12, 0.038, trim)
        } else if (this.repair) {
          this.box(front - side * 0.04, y, cellZ, 0.085, rise * 0.63, pitch * 0.73, 0x152a39)
          this.box(
            front - side * 0.092,
            y + 0.05,
            cellZ,
            0.036,
            rise * 0.26,
            pitch * 0.59,
            0x447493,
          )
          for (const offset of [-0.1, 0.1])
            this.box(front - side * 0.12, y - 0.103, cellZ + offset, 0.021, 0.038, 0.085, glow)
        } else {
          // Ramen: three jars with lids on a shelf lip.
          this.box(front - side * 0.04, y, cellZ, 0.076, rise * 0.88, pitch * 0.93, 0x461e17)
          for (const offset of [-0.23, 0, 0.23]) {
            this.disc(
              front - side * 0.08,
              y - 0.082,
              cellZ + offset,
              0.085,
              0.25,
              offset === 0 ? 0x824b2e : cream,
            )
            this.disc(front - side * 0.08, y + 0.09, cellZ + offset, 0.038, 0.1, trim)
          }
          this.box(front - side * 0.083, y - rise * 0.39, cellZ, 0.23, 0.045, pitch, wood)
        }
      }
    this.box(x, height, z, width, 0.057, depth, wood)
  }

  /** Open vinyl bins with individual sleeves. The front cover faces the entrance. */
  private vinylBins({ x, z, w: width, d: depth }: Fitting) {
    const { wood, seed } = this
    const art = this.pools.art
    this.box(x, 0.52, z, width, 1.01, depth, wood)
    this.box(x, 0.08, z, width + 0.03, 0.16, depth + 0.03, dark)
    for (let bin = 0; bin < 3; bin++) {
      const binX = x + (bin - 1) * 0.356
      for (let sleeve = 0; sleeve < 14; sleeve++) {
        const sleeveZ = z - depth * 0.5 + 0.12 + 0.143 * sleeve
        this.box(
          binX,
          1.122,
          sleeveZ,
          0.338,
          0.29 + 0.06 * fraction(bin * 27 + sleeve, seed),
          0.041,
          covers[(bin + sleeve + seed) % 6],
        )
        if (sleeve % 5 === 0)
          art.print(
            atlasTile.poster + ((bin + sleeve + seed) % 4),
            binX,
            1.165,
            sleeveZ - 0.024,
            0.326,
            0.285,
          )
      }
      art.print(
        atlasTile.poster + ((bin + seed) % 4),
        binX,
        0.656,
        z - depth / 2 - 0.018,
        0.327,
        0.327,
      )
    }
    for (const sign of [-1, 1]) {
      const face = x + sign * (width / 2 + 0.006)
      for (let i = -1; i <= 1; i++)
        art.print(
          atlasTile.poster + ((seed + i + 5) % 4),
          face,
          0.573,
          z + i * 0.558,
          0.469,
          0.469,
          (sign * Math.PI) / 2,
        )
    }
    for (const side of [-1, 1])
      this.box(x + side * (width / 2 - 0.021), 1.05, z, 0.045, 0.35, depth - 0.04, wood)
    this.box(x, 1.02, z - depth / 2 - 0.01, width - 0.09, 0.034, 0.05, this.glow)
  }

  /**
   * Shelving stocked with books, records or pharmacy boxes. Both aisles of a
   * double-sided gondola share one set of boards with separate stock on each
   * side. The carcass is recessed behind the exposed board ends.
   */
  private stockShelf({ x, z, w: width, h: height, d: depth, side }: Fitting, index: number) {
    const { wood, seed, pharmacy } = this
    this.box(x, height / 2, z, width * 0.88, height, depth - 0.04, dark)
    const tiers = height > 2 ? 5 : 3
    const faces = width > 1 ? [-1, 1] : [side]
    // Spines are 0.14 m apart. Keep the last slot clear of the end board.
    const slots = Math.floor(depth / 0.14) - 1
    for (let tier = 0; tier < tiers; tier++) {
      const y = 0.12 + (tier * (height - 0.16)) / tiers
      this.box(x, y, z, width, 0.055, depth, wood)
      for (const sign of faces) {
        const face = x - (sign * width) / 2
        for (let slot = 0; slot < slots; slot++) {
          // 2654435761 is Knuth's multiplicative hash constant.
          const roll = fraction(seed, Math.imul(index * 8192 + tier * 53 + slot, 2654435761))
          // Gaps, grouped stock and horizontal book stacks interrupt rows of spines.
          if (roll < 0.09) continue
          if (!pharmacy && slot % 7 === 1 && roll > 0.67 && slot + 3 < slots) {
            for (let layer = 0; layer < 3; layer++)
              this.box(
                face + sign * 0.116,
                y + 0.063 + layer * 0.066,
                z - depth / 2 + 0.14 + (slot + 1.5) * 0.14 + 0.012 * layer,
                0.28,
                0.061,
                0.48 - 0.02 * layer,
                covers[(seed + slot + layer) % 6],
              )
            slot += 3
            continue
          }
          const slotZ = z - depth / 2 + 0.14 + slot * 0.14
          if (pharmacy) {
            const boxHeight = 0.145 + 0.041 * ((tier + Math.floor(slot / 4)) % 4) + 0.023 * roll
            const band = [0x28bea7, 0x62a3ce, 0xee9570, 0x398378][(tier + Math.floor(slot / 5)) % 4]
            this.box(
              face + sign * 0.098,
              y + 0.03 + boxHeight / 2,
              slotZ,
              0.196,
              boxHeight,
              0.126,
              0x9bacac,
            )
            this.box(face - sign * 0.004, y + 0.082, slotZ, 0.01, 0.05, 0.123, band)
            this.box(face - sign * 0.004, y + 0.158, slotZ, 0.01, 0.014, 0.087, dark)
            continue
          }
          const spineHeight = 0.22 + 0.11 * roll
          this.box(
            face + sign * 0.12,
            y + 0.03 + spineHeight / 2,
            slotZ,
            0.26,
            spineHeight,
            0.128,
            covers[Math.floor(roll * covers.length)],
          )
          this.box(face - sign * 0.014, y + 0.1, slotZ, 0.012, 0.018, 0.104, trim)
        }
      }
    }
    this.box(x, height, z, width, 0.065, depth, wood)
    this.box(x, height - 0.053, z, width + 0.018, 0.023, depth, this.glow)

    if (pharmacy) {
      // End panel with a lit green cross.
      const front = z - depth / 2
      this.box(x, height * 0.5, front, width - 0.02, height, 0.043, wood)
      this.box(x, height * 0.55, front - 0.031, width * 0.59, 0.12, 0.024, this.glow)
      this.box(x, height * 0.55, front - 0.032, 0.12, width * 0.59, 0.024, this.glow)
      if (width > 1) return
    }

    // Plants and face-out titles break up the rows of spines.
    this.plant(x, height + 0.04, z - depth * 0.34, 0.62, cream)
    if (this.records)
      for (let sleeve = 0; sleeve < 3; sleeve++) {
        const sleeveZ = z + (sleeve - 1) * 0.73
        this.box(x, height + 0.385, sleeveZ, 0.075, 0.661, 0.66, dark)
        this.pools.art.print(
          atlasTile.poster + ((sleeve + seed) % 4),
          x - side * 0.043,
          height + 0.385,
          sleeveZ,
          0.642,
          0.64,
          (-side * Math.PI) / 2,
        )
      }
  }

  /** Home armchair with arms, seat cushion and a scatter cushion. */
  private armchair({ x, z, w: width, d: depth, side }: Fitting) {
    const { fabric } = this
    const rounded = this.pools.roundedBoxes
    this.shape(rounded, x, 0.33, z, width, 0.48, depth, fabric)
    this.shape(rounded, x + side * 0.441, 0.762, z, 0.253, 0.62, depth, fabric)
    for (const arm of [-1, 1])
      this.shape(rounded, x, 0.548, z + arm * 0.475, width, 0.438, 0.178, fabric)
    this.shape(rounded, x - side * 0.1, 0.55, z, 0.81, 0.18, 0.806, 0xc68c56)
    this.shape(rounded, x + side * 0.245, 0.755, z, 0.255, 0.41, 0.465, 0x407471, -side * 0.21)
  }

  /** Swivel office chair on a disc base. */
  private officeChair({ x, z }: Fitting) {
    const rounded = this.pools.roundedBoxes
    this.disc(x, 0.22, z, 0.054, 0.36, dark)
    this.disc(x, 0.075, z, 0.29, 0.045, 0x425269)
    this.shape(rounded, x, 0.49, z, 0.6, 0.126, 0.57, 0x465166)
    this.shape(rounded, x, 0.791, z - 0.248, 0.57, 0.669, 0.11, dark)
    for (const arm of [-1, 1]) {
      this.box(x + arm * 0.274, 0.59, z, 0.048, 0.26, 0.052, dark)
      this.box(x + arm * 0.274, 0.722, z, 0.063, 0.046, 0.316, 0x526178)
    }
  }

  /** Three-seat sofa on turned feet with two scatter cushions. */
  private sofa({ x, z, w: width, d: depth }: Fitting) {
    const { fabric } = this
    const rounded = this.pools.roundedBoxes
    this.shape(rounded, x, 0.234, z, width, 0.29, depth, fabric)
    for (const end of [-1, 1]) {
      this.shape(rounded, x + end * (width / 2 - 0.12), 0.454, z, 0.244, 0.523, depth, fabric)
      for (const foot of [-1, 1])
        this.disc(x + end * (width / 2 - 0.218), 0.075, z + 0.298 * foot, 0.058, 0.15, this.wood)
    }
    for (const seat of [-1, 0, 1]) {
      const cushion = (width - 0.52) / 3
      this.shape(
        rounded,
        x + cushion * seat,
        0.418,
        z - 0.084,
        cushion - 0.014,
        0.171,
        0.654,
        fabric,
      )
      this.shape(
        rounded,
        x + cushion * seat,
        0.647,
        z + 0.269,
        cushion - 0.014,
        0.608,
        0.253,
        fabric,
      )
      if (seat)
        this.shape(
          rounded,
          x + width * 0.305 * seat,
          0.695,
          z - 0.016,
          0.474,
          0.44,
          0.225,
          seat < 0 ? trim : 0x447372,
          -seat * 0.21,
        )
    }
  }

  /** Coffee table with a stack of books, a magazine, a plant and a cup. */
  private table({ x, z, w: width, h: height, d: depth }: Fitting) {
    for (const end of [-1, 1]) {
      for (const leg of [-1, 1])
        this.disc(
          x + end * width * 0.405,
          height * 0.46,
          z + depth * 0.38 * leg,
          0.037,
          height * 0.92,
          trim,
        )
    }
    this.shape(this.pools.roundedBoxes, x, height - 0.057, z, width, 0.114, depth, this.wood)
    for (let book = 0; book < 3; book++)
      this.box(x - 0.45, height + 0.022 + book * 0.044, z, 0.36, 0.044, 0.46, covers[book])
    this.pools.art.print(
      atlasTile.skyline + (this.seed % 4),
      x - 0.45,
      height + 0.134,
      z,
      0.354,
      0.45,
      0,
      -Math.PI / 2,
    )
    this.plant(x + 0.545, height, z + 0.08, 0.37, cream)
    this.cup(x + 0.126, height, z - 0.071)
  }

  /**
   * Shop counter (slatted front, lit strip) or office desk (two panel legs),
   * each with a monitor, keyboard, cup, plant and a tenant-specific prop.
   */
  private counterOrDesk({ kind, x, z, w: width, h: height, d: depth, side }: Fitting) {
    const { wood, glow, records, repair, ramen, pharmacy, seed } = this
    const counter = kind === 'counter'
    if (counter) {
      this.box(x, 0.473, z, width - 0.11, 0.916, depth - 0.11, dark)
      for (let slat = -width * 0.46; slat < width * 0.46; slat += 0.096)
        this.box(x + slat, 0.462, z - depth * 0.46, 0.043, 0.813, 0.06, wood)
      this.box(x, height - 0.149, z - depth * 0.46, width * 0.94, 0.026, 0.043, glow)
    } else {
      for (const end of [-1, 1]) {
        this.box(x + end * width * 0.42, height * 0.45, z, 0.062, height * 0.9, depth * 0.85, dark)
        this.box(x + end * width * 0.42, 0.045, z, 0.12, 0.09, depth * 0.91, dark)
      }
      this.box(x, height - 0.152, z, width * 0.9, 0.12, 0.196, dark)
    }
    this.box(x, height - 0.045, z, width, 0.09, depth, wood)

    // Monitor on a stand, showing the tenant print or a work screen.
    const screenZ = z + (depth > 1 ? -0.318 : 0.036)
    this.box(x, height + 0.189, screenZ, 0.068, 0.37, 0.048, trim)
    this.box(x, height + 0.018, screenZ, 0.335, 0.027, 0.191, dark)
    this.box(x, height + 0.441, screenZ, 0.795, 0.478, 0.072, dark)
    this.pools.art.print(
      counter
        ? (this.print ?? atlasTile.poster + 1)
        : side < 0
          ? atlasTile.floorPlan
          : atlasTile.transitMap,
      x,
      height + 0.441,
      screenZ - 0.042,
      0.766,
      0.445,
      Math.PI,
      0,
      1.26,
    )

    // Keyboard with 4 rows of 13 keys.
    this.box(x, height + 0.015, screenZ - 0.29, 0.446, 0.03, 0.142, 0x323340)
    for (let row = 0; row < 4; row++)
      for (let key = 0; key < 13; key++)
        this.box(
          x + (key - 6) * 0.032,
          height + 0.034,
          screenZ - 0.335 + 0.031 * row,
          0.027,
          0.009,
          0.025,
          0x8195a1,
        )
    this.cup(x + 0.365, height, screenZ - 0.18)

    if (depth > 1) {
      // Deep desk: plant, a floor plan laid flat and a desk lamp.
      this.plant(x - 0.22, height, z + 0.65, 0.52, cream)
      this.pools.art.print(
        atlasTile.floorPlan,
        x + 0.16,
        height + 0.005,
        z + 0.39,
        0.44,
        0.51,
        0,
        -Math.PI / 2,
      )
      this.disc(x - 0.388, height + 0.04, z + 0.071, 0.121, 0.06, dark)
      this.box(x - 0.388, height + 0.32, z + 0.071, 0.033, 0.58, 0.033, trim)
      this.disc(x - 0.388, height + 0.626, z + 0.071, 0.143, 0.129, dark)
      this.disc(x - 0.388, height + 0.553, z + 0.071, 0.13, 0.015, this.ivory)
      return
    }

    this.plant(x + width * 0.364, height, z, 0.52, cream)
    if (counter && records) {
      // Turntable with a record and tone arm.
      this.box(x - width * 0.31, height + 0.068, z, 0.68, 0.136, 0.5, dark)
      this.disc(x - width * 0.31, height + 0.148, z, 0.222, 0.016, 0x0c0a14)
      this.disc(x - width * 0.31, height + 0.16, z, 0.067, 0.009, this.accent)
      this.box(x - width * 0.31 + 0.211, height + 0.196, z, 0.016, 0.024, 0.29, trim)
    } else if (counter && repair) {
      // Robot head under repair.
      const centre = x - width * 0.31
      this.shape(this.pools.roundedBoxes, centre, height + 0.212, z, 0.53, 0.42, 0.427, 0xb2ccdb)
      this.box(centre, height + 0.238, z - 0.21, 0.433, 0.191, 0.048, dark)
      for (const eye of [-0.104, 0.104])
        this.box(centre + eye, height + 0.246, z - 0.242, 0.056, 0.076, 0.02, glow)
      this.disc(centre, height + 0.48, z, 0.016, 0.13, dark)
      this.disc(centre, height + 0.565, z, 0.045, 0.046, glow)
    } else if (counter && ramen) {
      // Stacked bowls.
      for (let bowl = 0; bowl < 5; bowl++)
        this.disc(x - width * 0.33, height + 0.061 + bowl * 0.04, z, 0.154, 0.105, cream)
    } else if (counter && pharmacy) {
      // Medicine bottles.
      for (let bottle = 0; bottle < 4; bottle++) {
        const bottleX = x - width * 0.35 + bottle * 0.14
        this.disc(bottleX, height + 0.096, z, 0.058, 0.19, 0xf5eee0)
        this.disc(bottleX, height + 0.204, z, 0.053, 0.034, 0x298d88)
        this.disc(bottleX, height + 0.085, z, 0.06, 0.05, 0x77cfc4)
      }
    } else {
      // Stacked files.
      for (let file = 0; file < 4; file++)
        this.box(
          x - width * 0.33,
          height + 0.035 + file * 0.066,
          z,
          0.41,
          0.064,
          0.36,
          covers[(seed + file) % 6],
        )
    }
  }
}
