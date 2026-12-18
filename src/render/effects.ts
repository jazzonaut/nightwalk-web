/**
 * Per-frame effects outside the static city: puzzle objects, the Warden and
 * its seekers, air traffic and shuttles (with interpolated poses), building
 * activity highlights and rain.
 */

import * as T from 'three'

import { gameplay, resonance, roadTraffic, scenery } from '../core/config.ts'
import type { Game } from '../core/game.ts'
import { AirTraffic, type RenderedFlight } from '../core/traffic.ts'
import type { Shuttle } from '../core/transit.ts'

import { Aliveness } from './aliveness.ts'
import { Batch } from './batch.ts'
import type { City } from './city.ts'
import { Objects } from './objects.ts'
import { Rain } from './rain.ts'
import { SkycraftRenderer } from './skycraft.ts'

const V = T.Vector3

/** An HDR colour: the first six hex digits of `color`, scaled by `power`. */
const bright = (color: string, power = 3) => new T.Color(color.slice(0, 7)).multiplyScalar(power)

const cyan = bright('#00faff')
const red = bright('#ff2244')

/** Dark shards between the lit ones in the Warden's cluster. */
const darkShard = bright('#132038', 1)

const shardScale = new V(20, 35, 19)
const ringScale = new V().setScalar(2)

/** Seeker rings lie flat, a quarter turn about X. */
const ringTilt = new T.Quaternion().setFromAxisAngle(new V(1, 0, 0), 1.57)

/** Length in metres of the cone that points each seeker along its aim. */
const seekerConeLength = 30

/** Base radius in metres of the seeker's aiming cone. */
const seekerConeRadius = 10

// Scratch objects reused every frame.
const spin = new T.Quaternion()
const spinAngles = new T.Euler()
const coreScale = new V()
const shardOffset = new V()
const shardPosition = new V()
const aim = new V()
const coneStart = new V()

/** Draws dynamic effects and the interpolated air fleet each frame. */
export class Effects {
  objects: Objects

  /** The air traffic drawn this frame, either the game's or the tour's. */
  traffic = new AirTraffic()

  /** Air traffic and shuttles passed to the fleet renderer this frame. */
  flights: RenderedFlight[] = []

  private riddenPoses = new WeakMap<RenderedFlight, RenderedFlight>()
  private shuttlePoses = new WeakMap<Shuttle, RenderedFlight & { occupied?: number }>()
  fleet: SkycraftRenderer
  activity: Aliveness
  private tourTraffic = new AirTraffic()

  /** Seeker aiming cones. */
  private readonly cones: Batch
  /** Tetrahedral shards orbiting the Warden. */
  private readonly shards: Batch
  /** Octahedral Warden cores. */
  private readonly cores: Batch
  /** Seeker rings. */
  private readonly rings: Batch
  /** All four, for the per-frame reset and upload. */
  private readonly batches: Batch[]

  rain = new Rain()

  constructor(scene: T.Scene, city: City) {
    this.fleet = new SkycraftRenderer(scene, city.atmosphere)
    this.activity = new Aliveness(scene)
    this.objects = new Objects(scene, city.objectLights)
    // Creation order sets the scene order, so keep cones, shards, cores, rings.
    this.cones = new Batch(scene, new T.ConeGeometry(1, 1, 20), 0.16)
    this.shards = new Batch(scene, new T.TetrahedronGeometry())
    this.cores = new Batch(scene, new T.OctahedronGeometry())
    this.rings = new Batch(scene, new T.TorusGeometry(1, 0.07, 6, 24))
    this.batches = [this.cones, this.shards, this.cores, this.rings]
    // Add fixed-light faceted shading to the Warden core, its shards and the seeker cones.
    for (const mesh of [this.cones, this.shards, this.cores]) {
      const material = mesh.material as T.MeshBasicMaterial
      material.onBeforeCompile = (shader) => {
        shader.vertexShader =
          'varying float facet;\n' +
          shader.vertexShader.replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
          facet=.23+.77*abs(dot(normalize(mat3(instanceMatrix)*normal),normalize(vec3(.2,.7,-.6))));`,
          )
        shader.fragmentShader =
          'varying float facet;\n' +
          shader.fragmentShader.replace(
            '#include <color_fragment>',
            `#include <color_fragment>
          diffuseColor.rgb*=facet;`,
          )
      }
    }
    scene.add(this.rain)
  }

  /**
   * Draw one frame. `t` and `dt` are in seconds. `lag` is the fraction of a
   * simulation tick to interpolate back towards the previous poses.
   */
  draw(
    game: Game,
    camera: T.Camera,
    t: number,
    dt: number,
    playing: boolean,
    mirror?: T.Camera,
    shuttles: Shuttle[] = [],
    lag = 0,
    tour = false,
    foot = game.street.traffic.foot,
  ) {
    for (const batch of this.batches) batch.count = 0
    this.objects.draw(game, camera, t, playing)
    this.drawWarden(game, t)
    this.traffic = tour ? this.tourTraffic : game.aircraft
    if (tour || game.flyby) this.traffic.update(camera.position, dt, game.world)

    // Keep the cabin, lamps and lift jets in step with the passenger camera
    // between simulation ticks. Leave timetable and boarding positions intact.
    this.flights.length = 0
    this.flights.push(...this.traffic.pool)
    const ridden = game.street.sky?.craft
    if (ridden && !tour && lag) {
      // Inherit live flight state, overriding only the interpolated transform.
      let pose = this.riddenPoses.get(ridden)
      if (!pose) {
        pose = Object.assign(Object.create(ridden), { p: new V() }) as RenderedFlight
        this.riddenPoses.set(ridden, pose)
      }
      pose.p.copy(ridden.p).addScaledVector(game.renderOffset, lag)
      const delta = ridden.lastYaw - ridden.yaw
      pose.yaw = ridden.yaw + Math.atan2(Math.sin(delta), Math.cos(delta)) * lag
      this.flights[this.flights.indexOf(ridden)] = pose
    }
    for (const shuttle of shuttles) this.flights.push(this.shuttlePose(shuttle, lag, foot))

    this.fleet.update(this.flights, camera, mirror, t)
    this.activity.update(game, t)
    for (const batch of this.batches) batch.flush()
  }

  /** The Warden's core, its orbiting shards and each seeker's ring and aiming cone. */
  private drawWarden(game: Game, t: number) {
    const mode = game.mode
    if (!mode?.warden) return
    const { cones, shards, cores, rings } = this
    const collectibles = gameplay.collectibles
    const pink = bright(collectibles.glow_color, collectibles.glow_intensity * 0.28)
    spin.setFromEuler(
      spinAngles.set(t * 0.3, t * T.MathUtils.degToRad(collectibles.spin_speed), 0.25),
    )
    const warden = resonance.warden,
      center = mode.warden,
      color = mode.vulnerable ? bright(warden.vulnerable_color) : cyan
    cores.put(
      center,
      coreScale.setScalar(warden.scale * warden.core_hit_radius_fraction),
      color,
      spin,
    )
    for (let i = 0; i < warden.shard_count; i++) {
      const angle = i * 2.4 + t * 0.13
      shardOffset.set(Math.sin(angle), Math.sin(i * 8 + t * 0.4) * 0.55, Math.cos(angle))
      shardPosition.copy(center).addScaledVector(shardOffset, warden.scale * warden.cluster_radius)
      // Every sixth shard carries the Warden's colour.
      shards.put(shardPosition, shardScale, i % 6 ? darkShard : color, spin)
    }
    for (const unit of mode.seekers) {
      rings.put(unit.p, ringScale, pink, ringTilt)
      aim.copy(unit.aim).sub(unit.p).normalize()
      cones.link(
        coneStart.copy(unit.p).addScaledVector(aim, seekerConeLength),
        unit.p,
        seekerConeRadius,
        red,
      )
    }
  }

  /** A reusable interpolated pose for `shuttle`, with door opening and seat occupancy. */
  private shuttlePose(shuttle: Shuttle, lag: number, foot: Game['street']['traffic']['foot']) {
    let pose = this.shuttlePoses.get(shuttle)
    if (!pose) {
      pose = { ...shuttle, p: shuttle.p.clone() }
      this.shuttlePoses.set(shuttle, pose)
    }
    pose.p.lerpVectors(shuttle.p, shuttle.prev, lag)
    pose.yaw = T.MathUtils.lerp(shuttle.yaw, shuttle.lastYaw, lag)
    pose.speed = shuttle.speed
    pose.phase = shuttle.phase
    pose.occupied = foot.seatMask(shuttle)
    // Signed opening selects the platform side after the return turn.
    pose.door = shuttle.at
      ? (shuttle.index ? -1 : 1) *
        T.MathUtils.smoothstep(
          Math.min(shuttle.clock, roadTraffic.dwell_seconds - shuttle.clock),
          0,
          scenery.fleet.door_seconds,
        )
      : 0
    return pose
  }
}
