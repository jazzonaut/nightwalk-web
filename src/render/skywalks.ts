import * as T from 'three'
import { sidewalkTop } from '../core/crosswalks.ts'
import { district, localTint } from './districts.ts'
import { shopfronts, marketCrowd } from './bridgeMarket.ts'
import { arcade, hall, rise, type Station, Lift } from '../core/skywalks.ts'
import { scenery, gameplay, worldgen } from '../core/config.ts'
import type { Game } from '../core/game.ts'
import { bridgeTrusses, StreetKit, wood, amber, iron, teal, V } from './streetKit.ts'
import { StaticInstances, type CameraVolumes } from './visibility.ts'
import { furnish } from './afterHours.ts'
import { marketBooth } from '../core/refuges.ts'
import type { Pedestrians } from './pedestrians.ts'
import { Batch, captureRun } from './batch.ts'
import { castCityShadow } from './shadows.ts'

const { front, lift, car, ceiling, link } = hall
const enamel = new T.Color('#365467'),
  copper = new T.Color('#9d5e3f'),
  steel = new T.Color('#758699')
const blue = new T.Color(0.09, 0.68, 0.81),
  cream = new T.Color(1.45, 0.84, 0.41),
  opal = new T.Color(0.65, 0.47, 0.31)
const cool = new T.Color(0.34, 0.52, 0.78)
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
]
export function wayfinding() {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 128 * rows.length
  const ctx = canvas.getContext('2d')!
  for (const [i, label] of rows.entries()) {
    ctx.fillStyle = '#0a1a29'
    ctx.fillRect(0, i * 128, 512, 128)
    ctx.strokeStyle = ctx.fillStyle =
      i === 9 ? '#c8adff' : i === 5 || i === 8 ? '#ffc58a' : '#88faff'
    ctx.lineWidth = 4
    ctx.strokeRect(9, 128 * i + 10, 494, 108)
    ctx.font = 'bold 62px sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(label, 256, i * 128 + 66, 455)
  }
  const texture = new T.CanvasTexture(canvas)
  texture.anisotropy = 4
  texture.colorSpace = T.SRGBColorSpace
  return texture
}
function sign(k: StreetKit, x: number, y: number, z: number, w: number, row: number) {
  k.box(x, y, z, w + 0.12, w * 0.25 + 0.1, 0.14, iron)
  for (const side of [-1, 1]) k.box(x, y, z + side * 0.077, w, w * 0.25, 0.018, cream, 13 + row)
}

function stationTint(s: Station) {
  return opal.clone().lerp(localTint(district(s.x, s.z)), scenery.blocks.district_strength)
}
function carAt(k: StreetKit, s: Station, c: Lift, y: number) {
  const x = s.x + lift,
    z = s.z + front + car
  const tint = stationTint(s)
  k.box(x, y - 0.14, z, 3, 0.28, 3, iron)
  k.box(x, y + 0.012, z, 2.94, 0.024, 2.94, wood)
  k.box(x, y + 3.08, z, 2.95, 0.2, 2.96, enamel)
  k.box(x, y + 2.96, z, 1.92, 0.05, 1.85, cream)
  for (const side of [-1, 1]) {
    k.box(x + side * 1.36, y + 0.89, z, 0.065, 0.07, 2.72, copper)
    k.box(x + side * 1.41, y + 1.47, z - 1.26, 0.09, 2.96, 0.24, steel)
    k.box(x + side * 1.364, y + 1.54, z - 1.26, 0.028, 0.43, 0.19, tint)
    k.box(x + side * 1.42, y + 1.5, z + 1.42, 0.08, 3, 0.08, tint)
  }
  k.box(x, y + 0.89, z + 1.35, 2.78, 0.07, 0.065, copper)
  k.box(x, y + 0.36, z + 1.43, 2.86, 0.72, 0.05, enamel)
  sign(k, x, y + 2.55, z + 1.34, 1.96, c.moving ? c.target : c.floor)
  for (const [i, h] of s.levels.entries()) {
    const open = c.floor === i ? c.door : 0
    for (const side of [-1, 1]) {
      const width = 1.5 - 1.32 * open
      const dx = side * (1.5 - width * 0.5)
      k.box(x + dx, h + 1.47, z - car, width, 2.94, 0.11, enamel)
      k.box(x + dx, h + 1.45, z - car - 0.064, width * 0.88, 2.36, 0.03, iron)
      k.box(
        x + side * (1.5 - width + 0.035),
        h + 1.47,
        z - car - 0.084,
        0.04,
        2.94,
        0.03,
        open ? amber : blue,
      )
    }
    k.box(x + 1.66, h + 1.36, z - car - 0.12, 0.11, 0.13, 0.035, i === c.target ? amber : teal)
  }
}

function structure(k: StreetKit, s: Station, glass: Batch) {
  const x = s.x,
    z = s.z,
    top = s.levels[3]
  const tint = stationTint(s)
  const center = new V(),
    size = new V()
  for (const { box, role } of s.parts) {
    box.getCenter(center)
    box.getSize(size)
    const { x: a, y: b, z: d } = center
    const { x: w, y: h, z: l } = size
    if (role === 'glazing') {
      glass.put(center, size, cool)
      continue
    }
    if (role === 'rail') {
      // Consecutive stair balusters share a sloping handrail below.
      if (l <= 0.5 && w < 0.11) continue
      k.box(a, b - 0.43, d, w, 0.25, l, enamel)
      const along = w > l
      k.cylinder(a, b + 0.54, d, 0.096, Math.max(w, l), copper, along ? 'x' : 'z')
      k.box(a, b + 0.4, d, w, 0.032, l, tint)
      for (const h of [-0.12, 0.14])
        k.cylinder(a, b + h, d, 0.022, Math.max(w, l), steel, along ? 'x' : 'z')
      const n = Math.ceil(Math.max(w, l) / 1.55)
      for (let i = 0; i <= n; i++)
        k.cylinder(
          a + (along ? w * (i / n - 0.5) : 0),
          b,
          d + (along ? 0 : l * (i / n - 0.5)),
          0.073,
          1.1,
          steel,
        )
      continue
    }
    if (role === 'belt') continue
    if (role === 'wall') {
      k.box(a, b, d, w, h, l, wood)
      continue
    }
    k.box(
      a,
      b,
      d,
      w,
      h,
      l,
      role === 'deck' ? wood : role === 'canopy' ? enamel : iron,
      role === 'canopy' ? 28 : role === 'deck' && l > hall.flight ? 24 : 0,
    )
    if (role === 'step') {
      k.box(a, b + 0.122, d, w * 0.98, 0.008, l * 0.92, steel)
      k.box(a, b + 0.126, d + (a < x + hall.stair ? -0.42 : 0.42) * l, w, 0.012, 0.048, copper)
    } else if (role === 'deck' || role === 'canopy') {
      const along = w > l
      for (const side of [-1, 1]) {
        const px = a + (along ? 0 : side * w * 0.5),
          pz = d + (along ? side * l * 0.5 : 0)
        k.box(px, b, pz, along ? w : 0.095, h + 0.03, along ? 0.095 : l, iron)
        k.box(
          px,
          b,
          pz,
          along ? w : 0.112,
          0.048,
          along ? 0.112 : l,
          role === 'deck' ? copper : steel,
        )
      }
    }
  }
  // Tie the market balcony to the landing.
  for (const dx of [-3.9, -1.95, 0, 1.95, 3.9]) {
    k.box(x + dx, rise - 0.31, z - 9.45, 0.14, 0.28, 3.1, iron)
    k.box(x + dx, rise - 0.45, z - 9.45, 0.23, 0.045, 3.1, steel)
  }
  for (const side of [-1, 1]) {
    for (const edge of [front, front + car * 2]) {
      k.box(x + lift + side * car, (top + ceiling) / 2, z + edge, 0.19, top + ceiling, 0.19, iron)
      k.box(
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
      k.box(x + lift + side * car, h, z + front + car, 0.14, 0.1, 3, steel)
    for (const edge of [-4, 4])
      k.box(x + hall.stair + side * 2, rise, z + edge, 0.15, rise * 2, 0.15, steel)
    for (const edge of [-8, -4]) k.box(x + side * 7.55, top / 2, z + edge, 0.21, top, 0.21, iron)
  }
  const balustrade = (
    cx: number,
    y: number,
    start: number,
    end: number,
    dy: number,
    width: number,
  ) => {
    for (const side of [-1, 1]) {
      const a = x + cx + (width / 2) * side
      for (const [off, col] of [
        [0.08, iron],
        [0.94, tint],
        [1.05, copper],
      ] as const)
        k.tube(
          new V(a, y + off, z + start),
          new V(a, y + dy + off, z + end),
          col === copper ? 0.096 : 0.073,
          col,
        )
      for (let j = 0; j <= 8; j++) {
        const f = j / 8
        k.cylinder(a, y + dy * f + 0.54, z + T.MathUtils.lerp(start, end, f), 0.06, 1.08, steel)
      }
    }
  }
  for (let n = 0; n < 2; n++) {
    balustrade(hall.stair - 1, n * rise, -4, 4, rise / 2, 2)
    balustrade(hall.stair + 1, n * rise + rise / 2, 4, -4, rise / 2, 2)
  }
  for (const [i, y] of s.levels.entries()) {
    sign(k, x + lift, y + 3.07, z + front - 0.15, 2.09, i)
    k.box(x + lift + 1.66, y + 1.43, z + front, 0.25, 0.69, 0.19, iron)
    for (const side of [-1, 1]) {
      k.box(x + lift + side * 1.52, y + 1.51, z + front - 0.136, 0.055, 2.98, 0.04, cream)
    }
    if (!i) continue
    for (const px of [-5, 0, 5]) k.box(x + px, y - 0.27, z - 6, 3, 0.17, 3.65, enamel)
    if (i < 3)
      for (const px of [-5, 0, 5])
        k.box(x + px, y + ceiling - 0.12, z - 6, 2.15, 0.074, 0.34, cream)
  }
  // Suspended station blades can be read from either approach.
  sign(k, x + lift, 4.15, z - 4.34, 3.22, 4)
  sign(k, x + hall.stair, 3.38, z - 4.35, 3.26, 5)
  for (const dx of [-7.08, -4.12]) k.box(x + dx, 5.6, z - 4.35, 0.057, 4.6, 0.057, steel)
  // Use the same enamel district plaques as the neighbouring shops.
  sign(k, x, rise - 0.66, z - 11.12, 5.32, 8 + district(x, z))
  sign(k, x, rise + 2.95, z - 8.12, 3.15, 7)
  sign(k, x, rise * 2 - 0.5, z - 8.09, 4.22, 6)
  furnish(k, marketBooth(s), [], [])
  // A small planted overlook at the top, clear of the route to the roof.
  for (const dx of [-3, 1.8]) {
    k.box(x + dx, top + 0.31, z - 7.54, 3.5, 0.62, 0.76, enamel)
    k.box(x + dx, top + 0.64, z - 7.54, 3.57, 0.075, 0.81, copper)
    // Reuse the balcony garden cutouts in two staggered rows.
    for (const side of [-1, 1]) {
      const height = side < 0 ? 0.95 : 0.64
      k.box(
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
  if (!s.next) return
  if (s.marketZ !== undefined) shopfronts(k, s, s.marketZ)
  balustrade(-2.7, rise, front, 12, rise, 1.8)
  const end = s.next.z + hall.back
  for (let j = 0; j < bridgeTrusses; j++) {
    const d = T.MathUtils.lerp(z + front, end, j / bridgeTrusses)
    for (const side of [-1, 1]) {
      if (s.marketZ !== undefined && Math.abs(d - s.marketZ) < arcade.half) continue
      const post = x + side * link,
        floor = rise * 2
      k.cylinder(post, floor + 1.65, d, 0.164, 3.3, enamel)
      for (const h of [0.23, 2.19, 3.14]) k.cylinder(post, floor + h, d, 0.207, 0.094, copper)
      // A rolled steel knee rises from the collar and meets the crossbeam.
      const point = (i: number) => {
        const angle = (i * Math.PI) / 12
        return new V(
          post - side * 0.95 * (1 - Math.cos(angle)),
          floor + 2.19 + 0.99 * Math.sin(angle),
          d,
        )
      }
      for (let i = 0; i < 6; i++) k.tube(point(i), point(i + 1), 0.105, copper)
      k.cylinder(post - side * 0.088, floor + 1.68, d, 0.041, 0.78, tint)
    }
    k.box(x, rise * 2 + 3.24, d, 3.56, 0.1, 0.18, copper)
    k.cylinder(x, rise * 2 + 3.145, d, 0.091, 1.82, opal, 'x')
  }
  for (const side of [-1, 1]) {
    const len = end - z - front
    k.box(x + side * link, rise * 2 - 0.73, z + front + len / 2, 0.18, 1.04, len, iron)
    for (let j = 0; j < bridgeTrusses; j++)
      k.bar(
        new V(x + side * link, rise * 2 - 0.2, z + front + (j * len) / bridgeTrusses),
        new V(x + side * link, rise * 2 - 1.18, z + front + ((j + 1) * len) / bridgeTrusses),
        0.15,
        steel,
      )
    const outlet = x + side * (link + 0.16)
    k.cylinder(outlet, 2 * rise - 0.92, z + 12, 0.166, 0.67, copper)
    k.cylinder(outlet, 2 * rise - 0.75, z + 12, 0.198, 0.07, steel)
    k.spout(outlet, 2 * rise - 1.25, z + 12, sidewalkTop)
  }
}

export class SkywalkView {
  private fixed: StreetKit
  private moving: StreetKit
  private glass: Batch
  private visible: StaticInstances
  private stations?: Station[]
  private structures = new WeakMap<Station['parts'], () => void>()
  private range = 0
  private palette = ''
  private point = new V()
  private rotation = new T.Quaternion()
  private movingBounds = new T.Box3()
  constructor(scene: T.Scene, shared: string, u: Record<string, T.IUniform>) {
    this.fixed = new StreetKit(scene, shared, u, 24576)
    this.moving = new StreetKit(scene, shared, u, 4096)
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
        uniforms: u,
        transparent: true,
        depthWrite: false,
        vertexShader:
          'varying vec3 P;void main(){P=(instanceMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);}',
        fragmentShader:
          shared +
          `uniform vec3 detailEye;uniform float detailFadeStart,squareEnd;
 void main(){float a=1.-smoothstep(detailFadeStart*squareEnd,squareEnd,distance(P,detailEye));gl_FragColor=vec4(fog(vec3(.081,.18,.24)),a*.16);}`,
      }),
    )
  }
  update(g: Game, eye: T.Vector3, volumes: CameraVolumes, people?: Pedestrians) {
    const list = g.world.skywalks,
      end = scenery.visibility.facade_end
    const palette = scenery.blocks.district_colors.join() + scenery.blocks.district_strength
    if (this.stations !== list || this.range !== end || this.palette !== palette) {
      if (this.range !== end || this.palette !== palette) this.structures = new WeakMap()
      this.palette = palette
      this.stations = list
      this.range = end
      this.fixed.range = end
      this.fixed.reset()
      this.glass.count = 0
      for (const s of list) {
        const pad = end + chunkPadding
        if (
          Math.abs(s.x - (g.world.center.x + 0.5) * worldgen.chunks.size) > pad ||
          Math.abs(s.z - (g.world.center.z + 0.5) * worldgen.chunks.size) > pad
        )
          continue
        // The planner preserves parts only when the roof and both bridge
        // connections are unchanged. Moving cabins and people stay live.
        const append = this.structures.get(s.parts)
        if (append) append()
        else {
          const start = this.glass.count
          const solid = this.fixed.record(() => structure(this.fixed, s, this.glass))
          const glass = captureRun(this.glass, start)
          this.structures.set(s.parts, () => {
            solid()
            glass?.()
          })
        }
      }
      this.fixed.flush()
      this.glass.flush()
      this.visible.capture()
    }
    this.visible.filter(volumes, eye)
    this.fixed.visibleRounds.filter(volumes, eye)
    const k = this.moving
    k.range = end
    k.reset()
    for (const s of list) {
      if (
        Math.abs(eye.x - s.x) > end + 10 ||
        Math.abs(eye.z - s.z) > end + worldgen.roads.minor_spacing
      )
        continue
      // Cover every landing, the car below the lowest floor and a full
      // tread beyond either end. Bridge pedestrians have independent bounds.
      const bounds = this.movingBounds
      bounds.min.set(s.x - hall.half, s.levels[0] - car, s.z + hall.back)
      bounds.max.set(s.x + hall.half, s.levels[3] + ceiling, s.z + front + 2 * hall.flight + car)
      if (bounds.distanceToPoint(eye) <= end && volumes.intersectsBox(bounds)) {
        const c = g.vertical.cars.get(s.id) ?? parked
        carAt(k, s, c, T.MathUtils.lerp(c.y, c.previous, g.interpolationLag))
        if (!s.next) continue
        const count = worldgen.skywalks.treads_per_flight * 2,
          run = (2 * hall.flight) / count
        const phase = ((g.time * gameplay.lifts.escalator_mps) / run) % 1
        for (let j = 0; j < count; j++) {
          const f = Math.min(1, (j + phase + 0.5) / count)
          const y = rise * (1 + f),
            z = s.z + front + (j + phase) * run
          k.box(s.x - 2.7, y - 0.12, z, 1.77, 0.24, run, iron)
          k.box(s.x - 2.7, y, z - run * 0.42, 1.76, 0.028, 0.045, amber)
        }
      }
      if (!s.next || !people || !scenery.street.pedestrian_chance) continue
      if (s.marketZ !== undefined)
        marketCrowd(people, s, s.marketZ, g.time, this.point, this.rotation)
      const length = s.next.z - s.z - 4
      for (const side of [-1, 1]) {
        const speed = scenery.street.walking_speed
        const clock = (g.time * speed + side * length * 0.29 + 2 * length) % (2 * length)
        const progress = Math.min(clock, 2 * length - clock)
        const stride = clock * 4.5
        this.point.set(s.x + side * 0.74, 2 * rise, s.z - 5 + progress)
        this.rotation.setFromAxisAngle(up, clock < length ? 0 : Math.PI)
        people.walk(
          this.point,
          this.rotation,
          0.31 * Math.sin(stride),
          Math.cos(stride),
          side < 0 ? 0.27 : 0.82,
          0,
          g.time,
          true,
        )
      }
    }
    k.flush()
    this.moving.visibleRounds.filter(volumes, eye)
  }
}
const parked = new Lift()
const up = new V(0, 1, 0)
const chunkPadding = worldgen.chunks.size / 2 + worldgen.roads.minor_spacing
