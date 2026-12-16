import * as T from 'three'
import { worldgen, scenery } from '../core/config.ts'
import { deckThickness, barrierHeight, streetDistance, type Chord } from '../core/motorways.ts'
import { pierOffset, pierBase } from '../core/viaduct.ts'
import { laneWidth, laneHalf } from '../core/streetPlan.ts'
import { chunkSize } from '../core/roads.ts'
import type { World } from '../core/world.ts'
import { Batch } from './batch.ts'
import type { CameraVolumes } from './visibility.ts'
const m = worldgen.motorway,
  look = scenery.motorway
const concrete = new T.Color(0x77819a),
  beam = new T.Color(0x37415c),
  asphalt = new T.Color(0x222937),
  paint = new T.Color(0xe1e4cb),
  amber = new T.Color(2.2, 0.55, 0.09)
const V = T.Vector3,
  matrix = new T.Matrix4()
export function directions() {
  const sheet = document.createElement('canvas')
  sheet.width = 768
  sheet.height = 768
  const c = sheet.getContext('2d')!
  for (const [i, label] of [
    'M1   EXPRESS   ↑',
    'EXIT   CITY   ↗',
    'JCT   LOOP   ↗',
    'JCT   LINK   ↗',
  ].entries()) {
    c.fillStyle = i === 1 ? '#14634d' : '#104481'
    c.fillRect(0, i * 192, 768, 192)
    c.lineWidth = 6
    c.strokeStyle = c.fillStyle = '#f3ffff'
    c.strokeRect(9, i * 192 + 9, 750, 174)
    c.font = 'bold 80px sans-serif'
    c.textAlign = 'center'
    c.fillText(label, 384, i * 192 + 124)
  }
  const tex = new T.CanvasTexture(sheet)
  tex.colorSpace = T.SRGBColorSpace
  return tex
}
export class Roads {
  private pool: Batch[] = []
  private active = new Map<string, Batch>()
  private scene: T.Scene
  private cube: T.BoxGeometry
  private material: T.Material
  private guide = new T.Color()
  constructor(scene: T.Scene, cube: T.BoxGeometry, material: T.Material) {
    this.scene = scene
    this.cube = cube
    this.material = material
  }
  update(world: World, refresh: boolean) {
    this.guide.set(look.guide_light).multiplyScalar(2.3)
    const groups = new Map<string, Chord[]>()
    for (const { i, j, corridor } of world.cells.values()) {
      const x = (i + 0.5) * chunkSize,
        z = (j + 0.5) * chunkSize
      if (
        Math.hypot(x - (world.center.x + 0.5) * chunkSize, z - (world.center.z + 0.5) * chunkSize) >
        look.visibility_m + 2 * chunkSize
      )
        continue
      for (const q of corridor) {
        const p = q.a.p
        if (Math.floor(p.x / chunkSize) !== i || Math.floor(p.z / chunkSize) !== j) continue
        const key = Math.floor(i / 2) + ',' + Math.floor(j / 2)
        if (!groups.has(key)) groups.set(key, [])
        groups.get(key)!.push(q)
      }
    }
    // Include the end chords in the key when a group straddles the stream boundary.
    const visible = new Map<string, Chord[]>()
    for (const [key, list] of groups)
      visible.set(
        [
          key,
          list.length,
          list[0].a.p.x,
          list[0].a.p.z,
          list.at(-1)!.a.p.x,
          list.at(-1)!.a.p.z,
        ].join('/'),
        list,
      )
    for (const [key, b] of this.active)
      if (refresh || !visible.has(key)) {
        b.visible = false
        this.pool.push(b)
        this.active.delete(key)
      }
    for (const [key, list] of visible) {
      if (this.active.has(key)) continue
      const size = list.length * 32
      const b = this.pool.findIndex((b) => b.instanceMatrix.count >= size)
      const batch =
        b < 0
          ? new Batch(this.scene, this.cube, 1, 2 ** Math.ceil(Math.log2(size)), this.material)
          : this.pool.splice(b, 1)[0]
      this.active.set(key, batch)
      batch.count = 0
      const bounds = new T.Box3()
      for (const q of list) {
        bounds.expandByPoint(q.a.p)
        bounds.expandByPoint(q.b.p)
        if (q.pier) bounds.min.y = 0
        this.draw(batch, q)
      }
      batch.boundingSphere = bounds.expandByScalar(pierOffset + 2).getBoundingSphere(new T.Sphere())
      batch.flush()
    }
  }
  filter(view: CameraVolumes, eye: T.Vector3) {
    for (const b of this.active.values())
      b.visible =
        view.intersects(b.boundingSphere!) &&
        b.boundingSphere!.distanceToPoint(eye) < look.visibility_m
  }
  private draw(batch: Batch, q: Chord) {
    const { a, b, k, edge, open, pier, portal, sign } = q
    const mid = a.p.clone().lerp(b.p, 0.5)
    const main = edge.kind === 'main'
    const mouth = m.network.mouth_length_m
    const street = (s: number) => streetDistance(edge, s)
    const at = street((a.s + b.s) / 2)
    const apron = (s: number) => 0.055 * (1 - T.MathUtils.smoothstep(street(s), 0, mouth / 4))
    // A ruled surface between two road cross-sections. The spare matrix
    // row carries the variation of the transverse vector along each chord.
    function strip(offset: number, y: number, width: number, h: number, color: T.Color) {
      const l = a.p.clone().addScaledVector(a.normal, offset * a.half),
        r = b.p.clone().addScaledVector(b.normal, offset * b.half)
      l.y -= apron(a.s)
      r.y -= apron(b.s)
      const u = a.normal.clone().multiplyScalar(width || 2 * a.half),
        v = b.normal.clone().multiplyScalar(width || 2 * b.half)
      const axis = r.clone().sub(l)
      matrix.makeBasis(axis, new V(0, h, 0), u.clone().lerp(v, 0.5))
      matrix.elements[3] = v.x - u.x
      matrix.elements[7] = v.z - u.z
      matrix.elements[11] = at < mouth / 3 ? 2 : 1
      matrix.setPosition(l.lerp(r, 0.5).add(new V(0, y, 0)))
      batch.putMatrix(matrix, color)
    }
    const yaw = Math.atan2(a.normal.z, -a.normal.x)
    function box(offset: number, y: number, w: number, h: number, d: number, c: T.Color) {
      const p = mid.clone().addScaledVector(a.normal, offset)
      p.y = y
      matrix
        .makeRotationY(yaw)
        .scale(new V(w, h, d))
        .setPosition(p)
      batch.putMatrix(matrix, c)
    }
    // Raised paint offsets avoid coplanar surfaces at a diverging shoulder.
    const lift = main ? 0 : 0.016
    const deck = deckThickness(edge, (a.s + b.s) / 2)
    strip(0, -deck / 2 - 0.08, 0, deck - 0.16, concrete)
    strip(0, lift - 0.08, 0, 0.16, asphalt)
    if (main) strip(0, 0.018, 0.23, 0.03, paint)
    for (const side of [-1, 1]) {
      if (main && k % 3 === 0) strip((side * laneWidth) / a.half, 0.022, 0.14, 0.024, paint)
      if (at > mouth) {
        strip(side * 0.64, -deck - 0.25, 0.76, 0.52, beam)
        strip(side * 0.64, -deck - 0.54, 0.95, 0.1, concrete)
      }
      if (at < mouth * 0.4 && at > mouth / 8) {
        // Retaining walls close the gap between the sloping deck and kerb.
        const depth = Math.max(0.2, mid.y)
        strip(side * 0.93, -depth / 2, 0.32, depth, beam)
      }
      if (at < mouth / 6) {
        // The level turn uses the avenue shader�s broken edge line.
        if (side > 0 && at > mouth / 12) strip(side * 0.93, 0.16, 0.36, 0.32, concrete)
        continue
      }
      if (open & (side > 0 ? 1 : 2)) {
        if (!main && k % 3 === 0) strip(side * 0.84, lift + 0.02, 0.15, 0.03, paint)
        continue
      }
      if (main || at > mouth / 3)
        strip(side * (main ? laneHalf / a.half : 0.86), lift + 0.02, 0.12, 0.03, paint)
      const barrier = barrierHeight(edge, (a.s + b.s) / 2)
      strip(side * (1 - 0.22 / a.half), barrier / 2, 0.44, barrier, concrete)
      strip(side, barrier - 0.14, 0.1, 0.11, this.guide)
      strip(side, -0.36, 0.12, 0.15, this.guide)
      if (k % 3 === 0) box(side * (a.half - 0.22), mid.y + barrier + 0.05, 0.42, 0.1, 0.45, amber)
      if (main && k % 10 === 5 && !sign && side === (k % 20 === 5 ? 1 : -1)) {
        box(side * (a.half - 0.19), mid.y + 3.4, 0.16, 6.8, 0.16, beam)
        box(side * (a.half - 1.24), mid.y + 6.8, 2.3, 0.18, 0.28, concrete)
        box(side * (a.half - 2.08), mid.y + 6.68, 0.98, 0.09, 0.4, this.guide)
      }
    }
    if (pier) {
      for (const foot of portal ? [-pierOffset, pierOffset] : [0]) {
        const diameter = m.pier_radius_m * 2
        box(foot, pier / 2, diameter, pier, diameter, concrete)
        box(foot, 1, 2 * pierBase - 0.04, 2, 2 * pierBase - 0.04, beam)
        box(foot, 2, 2 * pierBase, 0.12, 2 * pierBase, this.guide)
      }
      box(0, pier - 0.85, portal ? 2 * pierOffset + 2 : a.half * 1.65, 1.7, 2, beam)
    }
    if (sign) {
      const side = q.signSide ?? 1
      const x = sign === 'entry' ? 0 : side * a.half * 0.51
      box(side * (a.half - 0.23), mid.y + 3.4, 0.28, 6.8, 0.28, beam)
      box(x, mid.y + 6.65, 6.6, 0.21, 0.28, concrete)
      box(
        x,
        mid.y + 5.85,
        6.4,
        1.6,
        0.16,
        new T.Color(-1, sign === 'entry' ? 0 : sign === 'exit' ? 1 : sign === 'loop' ? 2 : 3, 0),
      )
    }
  }
}
