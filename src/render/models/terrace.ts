// The Blue Hour roof club and its independently animated occupants.
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { clubStructure } from '../../core/mission-cover.ts'
import type { Deployment } from '../../core/deployment.ts'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import type { BlueHour } from '../../core/blue-hour.ts'
import { Model } from '../night-models.ts'
import { PoliceView } from './police.ts'
import { DroneView } from './search-drone.ts'
import { terraceActor } from './terrace-actor.ts'
import mercer from './mercer.glb?url'
import escort from './escort.glb?url'
import patrol from './patrol.glb?url'

const brass = 0x996349,
  ink = 0x101a30
const honey = new T.Color(2.4, 0.87, 0.25),
  ice = new T.Color(0.06, 1.35, 2.4)

// Brass horizon and a half moon above the club doors.
function crest(m: Model) {
  const origin = -2.58
  m.box(origin, 2.49, -3.2, 1.12, 1.12, 0.08, ink)
  m.box(origin, 2.46, -3.145, 0.9, 0.025, 0.022, honey)
  for (let i = 0; i < 18; i++) {
    const angle = (i * Math.PI) / 18
    const next = ((i + 1) * Math.PI) / 18
    m.rod(
      new T.Vector3(origin + 0.32 * Math.cos(angle), 2.47 + 0.32 * Math.sin(angle), -3.144),
      new T.Vector3(origin + 0.32 * Math.cos(next), 2.47 + 0.32 * Math.sin(next), -3.144),
      0.018,
      ice,
    )
  }
  for (let i = 0; i < 3; i++)
    m.box(origin, 2.37 - i * 0.085, -3.144, 0.68 - 0.14 * i, 0.021, 0.02, ice)
}

// Keep decoration behind the rear route. All venues share the same hard cover.
function market(m: Model) {
  const flame = new T.Color(3, 0.24, 0.046)
  const paper = new T.Color(1.7, 0.84, 0.32)
  for (let i = -5; i <= 5; i++) {
    const x = i * 1.29
    m.box(x, 3.2, -3.13, 1.25, 0.62, 0.045, i % 2 ? 0x832628 : 0x27354d)
    for (const side of [-1, 1]) m.box(x + side * 0.31, 3.2, -3.09, 0.024, 0.6, 0.02, brass)
    m.rod(new T.Vector3(x, 3.7, -2.68), new T.Vector3(x, 3.25, -2.68), 0.018, ink)
    m.ball(x, 3.08, -2.68, 0.19, 0.26, 0.19, i % 2 ? flame : paper)
    for (const sign of [-1, 1]) m.drum(x, 3.08 + sign * 0.23, -2.68, 0.115, 0.05, ink)
  }
  for (const side of [-1, 1]) {
    const x = side * 6.86
    m.box(x, 0.89, 0, 1.04, 1.78, 5.9, 0x1a2030)
    for (let i = 0; i < 16; i++)
      m.box(x - side * 0.54, 0.92, i * 0.35 - 2.58, 0.04, 1.62, 0.21, i % 4 === 0 ? flame : brass)
    m.box(x, 1.83, 0, 1.1, 0.06, 6, paper)
  }
}

function boathouse(m: Model) {
  const jade = new T.Color(0.08, 1.85, 1.22)
  for (let i = -31; i <= 31; i++) {
    const x = i * 0.23
    if (Math.abs(Math.abs(x) - 3.2) < 0.85) continue
    m.box(x, 1.91, -3.28, 0.086, 3.66, 0.19, i % 2 ? 0x62382b : 0x956544)
  }
  for (let i = 0; i < 3; i++) {
    let last = new T.Vector3(-1.4, 2.53 - i * 0.21, -3.1)
    for (let j = 1; j <= 24; j++) {
      const point = new T.Vector3(
        -1.4 + (j * 2.8) / 24,
        2.53 - i * 0.21 + Math.sin((j * Math.PI) / 6) * 0.11,
        -3.1,
      )
      m.rod(last, point, 0.025, jade)
      last = point
    }
  }
  for (const side of [-1, 1])
    for (const z of [-2.3, 0, 2.3]) {
      const x = side * 6.84
      m.drum(x, 0.69, z, 0.24, 1.38, 0x54362a)
      m.drum(x, 1.2, z, 0.26, 0.12, jade)
      m.drum(x, 1.41, z, 0.28, 0.085, brass)
    }
}

function club(type: string) {
  const strip =
    type === 'street'
      ? new T.Color(2.4, 0.27, 0.09)
      : type === 'island'
        ? new T.Color(0.08, 1.85, 1.22)
        : ice
  const m = new Model()
  // Raised deck with narrow inlaid boards and a pair of low perimeter lights.
  m.box(...clubStructure.deck, ink)
  for (let i = 0; i < 50; i++)
    m.box(i * 0.3 - 7.35, -0.014, 0, 0.292, 0.028, 8.6, i % 3 === 0 ? 0x344158 : 0x303b52)
  m.box(0, -0.12, 4.31, 14.9, 0.049, 0.035, strip)
  m.box(0, -0.31, 4.31, 15, 0.07, 0.035, brass)
  for (let i = -5; i <= 5; i++) m.box(i * 1.46, 0.49, 4.18, 0.044, 0.98, 0.045, 0x495578)
  m.box(...clubStructure.rail, brass)
  m.box(...clubStructure.base, ink)

  // Smoked glazing, warm interior bays, brass fins and a luminous blue soffit.
  m.box(...clubStructure.doors, ink)
  for (let i = -5; i <= 5; i++) {
    const x = i * 1.29
    m.box(x, 1.85, -3.39, 1.23, 3.44, 0.05, i % 3 === 0 ? 0x774339 : 0x253451)
    m.box(x, 3.28, -3.34, 1.19, 0.042, 0.04, honey)
    for (let j = 0; j < 7; j++) m.box(x, 2.42 + j * 0.105, -3.33, 1.23, 0.036, 0.055, ink)
    m.box(x + 0.632, 1.86, -3.27, 0.042, 3.7, 0.28, brass)
    if (i % 3 === 0) m.box(x - 0.54, 1.55, -3.28, 0.033, 2.8, 0.06, honey)
  }
  m.box(...clubStructure.canopy, ink)
  m.box(0, 3.76, -2.39, 14.9, 0.055, 0.05, strip)
  m.box(0, 0.13, -3.23, 14.8, 0.26, 0.48, ink)
  if (type === 'street') market(m)
  else if (type === 'island') boathouse(m)
  else crest(m)
  // Cocktail tables with hooded amber lamps at the quiet end of the terrace.
  if (type === 'roof')
    for (const x of [-5.35, -3.6]) {
      m.drum(x, 0.04, 2.95, 0.27, 0.08, ink)
      m.drum(x, 0.51, 2.95, 0.044, 1, brass)
      m.drum(x, 1, 2.95, 0.44, 0.068, 0x734443, 0.44, 24)
      m.drum(x, 1.13, 2.95, 0.026, 0.21, brass)
      m.drum(x, 1.25, 2.95, 0.114, 0.094, honey, 0.076)
      m.drum(x - 0.2, 1.12, 3.05, 0.033, 0.18, 0x8ba6b3)
    }
  if (type === 'roof')
    for (const side of [-1, 1]) {
      for (const z of [-1.5, 1.7]) {
        const x = side * 6.86
        m.box(x, 0.31, z, 1.01, 0.62, 2.94, ink)
        m.box(x, 0.54, z, 1.04, 0.04, 2.96, honey)
        for (let j = 0; j < 17; j++) {
          const height = 0.5 + 0.33 * Math.cos(j * 4)
          m.ball(
            x + 0.23 * Math.cos(j * 2),
            0.68,
            z - 1.25 + j * 0.155,
            0.18,
            height,
            0.17,
            j % 2 ? 0x28605b : 0x173e47,
          )
        }
      }
    }
  // Bake the fixed pool of light below each lamp into the deck vertices.
  const geometry = m.build()
  const { position, color } = geometry.attributes
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      y = position.getY(i),
      z = position.getZ(i)
    if (y > 0 || y < -0.03) continue
    const amber = Math.exp(-((x + 4.5) ** 2 / 3 + (z - 3) ** 2))
    const rim = Math.max(0, z / 4.3)
    color.setXYZ(
      i,
      color.getX(i) + 0.13 * amber,
      color.getY(i) + 0.042 * amber + 0.025 * rim,
      color.getZ(i) + 0.045 * rim,
    )
  }
  const deck = new T.Mesh(geometry, new T.MeshBasicMaterial({ vertexColors: true }))

  return deck
}

// Unit cabinet scaled from the same box used by movement, optics and ballistics.
function switchgear() {
  const m = new Model()
  m.box(0, 0, 0, 1, 1, 1, 0x25364b)
  for (const side of [-1, 1]) {
    for (let i = -1; i <= 1; i++) {
      const x = i * 0.325
      m.box(x, 0, 0.5 * side, 0.316, 0.93, 0.02, 0x445970)
      for (let j = 0; j < 9; j++) m.box(x, 0.38 - j * 0.026, 0.52 * side, 0.25, 0.012, 0.024, ink)
      m.box(x + 0.108, -0.06, 0.52 * side, 0.018, 0.092, 0.05, brass)
      m.box(x - 0.11, -0.36, 0.52 * side, 0.04, 0.016, 0.03, honey)
    }
  }
  return new T.Mesh(m.build(), new T.MeshBasicMaterial({ vertexColors: true }))
}

/** Persistent lazy-loaded scene shared by both Blue Hour sessions. */
export class Terrace extends T.Group {
  private police!: PoliceView
  private drone = new DroneView()
  private cabinet = switchgear()
  private readonly decks = new Map<string, ReturnType<typeof club>>()
  private pier = new T.Mesh(new T.BoxGeometry(), new T.MeshBasicMaterial({ color: ink }))
  private current?: BlueHour
  private actors: ReturnType<typeof terraceActor>[] = []
  private doubles: ReturnType<typeof terraceActor>[] = []

  /** Load all three local rigs before starting the city clock. */
  static async load() {
    const loader = new GLTFLoader()
    const assets = await Promise.all([mercer, escort, patrol].map((url) => loader.loadAsync(url)))
    const terrace = new Terrace()
    terrace.police = new PoliceView(assets[2])
    terrace.add(terrace.police, terrace.drone, terrace.pier, terrace.cabinet)
    for (const type of ['roof', 'street', 'island']) {
      const deck = club(type)
      terrace.decks.set(type, deck)
      terrace.add(deck)
    }
    const extra = { ...assets[2], scene: clone(assets[2].scene) as T.Group }
    const doubles = Array.from({ length: 2 }, () => ({
      ...assets[0],
      scene: clone(assets[0].scene) as T.Group,
    }))
    terrace.actors = assets.map((asset, index) => terraceActor(asset, index))
    terrace.actors.push(terraceActor(extra, 2))
    terrace.doubles = doubles.map((double) => terraceActor(double, 0))
    for (const actor of [...terrace.actors, ...terrace.doubles]) terrace.add(actor.root)
    return terrace
  }

  /** Sample the current stance and distance-driven animation of each subject. */
  update(watch: BlueHour, deployment: Deployment | undefined, eye: T.Vector3, lag: number) {
    this.police.update(deployment?.police, watch.elapsed, eye, lag)
    if (this.current !== watch) {
      this.current = watch
      const { site, profile } = watch.contract
      for (const [type, deck] of this.decks) {
        deck.visible = type === site.type
        if (deck.visible) deck.position.fromArray(site.deck_m)
      }
      this.cabinet.visible = !!deployment?.cabinet
      if (deployment?.cabinet) {
        deployment.cabinet.getCenter(this.cabinet.position)
        deployment.cabinet.getSize(this.cabinet.scale)
      }
      this.pier.visible = site.type === 'island'
      const pier = deployment?.pier
      if (pier && this.pier.visible) {
        pier.getSize(this.pier.scale)
        pier.getCenter(this.pier.position)
      }
      for (const actor of this.actors) actor.root.visible = false
      this.actors[0].tint.set(profile.tint)
      for (const actor of this.doubles) {
        actor.root.visible = false
        actor.tint.set(profile.tint)
      }
    }
    const drone = deployment?.drone
    this.drone.visible = !!drone && !drone.crashed
    if (drone && this.drone.visible) this.drone.update(drone, watch.elapsed)
    for (const person of watch.subjects) {
      const double = watch.impostor?.doubles.indexOf(person) ?? -1
      const actor = double >= 0 ? this.doubles[double] : this.actors[person.index]
      actor.root.visible = person.present || person.down
      if (actor.root.visible)
        actor.update(
          person,
          deployment?.phase === 'success' && deployment.replay.playing && person === watch.principal
            ? watch.elapsed - person.fallTime(watch.elapsed)
            : watch.elapsed,
          watch.isGuard(person) ? deployment?.guards[person.index - 1] : undefined,
        )
    }
  }
}
