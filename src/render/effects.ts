// Dynamic city effects, Blacklist impacts and interpolated air traffic.
import * as T from 'three'

import { blacklist, roadTraffic, scenery } from '../core/config.ts'
import type { RivalRifle } from '../core/rival-rifle.ts'
import type { Game } from '../core/game.ts'
import { AirTraffic, type RenderedFlight } from '../core/traffic.ts'
import type { Shuttle } from '../core/transit.ts'

import { Aliveness } from './aliveness.ts'
import { VehicleFire } from './vehicle-fire.ts'
import { ImpactSpray } from './impact-spray.ts'
import { Batch } from './batch.ts'
import type { City } from './city.ts'
import { Objects } from './objects.ts'
import { Rain } from './rain.ts'
import type { CameraVolumes } from './visibility.ts'
import { SkycraftRenderer } from './skycraft.ts'

const V = T.Vector3

/** An HDR colour: the first six hex digits of `color`, scaled by `power`. */
const bright = (color: string, power = 3) => new T.Color(color.slice(0, 7)).multiplyScalar(power)

const blood = new T.Color('#a00619')
const amber = bright('#ffaf45')
const red = bright('#ff2244')

const impactScale = new V()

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

  private readonly impacts: Batch
  private readonly fire: VehicleFire
  private readonly spray: ImpactSpray

  rain = new Rain()

  constructor(scene: T.Scene, city: City) {
    this.fleet = new SkycraftRenderer(scene, city.atmosphere)
    this.activity = new Aliveness(scene)
    this.objects = new Objects(scene, city.objectLights)
    this.fire = new VehicleFire(scene)
    this.spray = new ImpactSpray(scene)
    this.impacts = new Batch(scene, new T.OctahedronGeometry(), 1, 4)
    // One impact per rifle, with fixed-light faceted shading.
    const material = this.impacts.material as T.MeshBasicMaterial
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
    scene.add(this.rain)
  }

  private drawStrike(rifle: RivalRifle) {
    if (!rifle.strikeTime) return
    const radius = (blacklist.impact_radius_m * rifle.strikeTime) / blacklist.impact_s
    this.impacts.put(rifle.strike, impactScale.setScalar(radius), red)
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
    hullView?: CameraVolumes,
  ) {
    this.impacts.count = 0
    this.objects.draw(
      game,
      camera,
      t,
      playing && (!game.range || game.range.roaming || game.range.deployment?.phase === 'active'),
    )
    const duel = game.range?.duel
    const snipers = game.range?.deployment?.snipers
    if (snipers) for (const sniper of snipers) this.drawStrike(sniper)
    if (duel) this.drawStrike(duel)
    const guards = game.range?.deployment?.guards
    if (guards) for (const guard of guards) this.drawStrike(guard)
    this.fire.draw(game.street.traffic, camera.position, lag)
    this.spray.draw(game.range, game.time, game.street.traffic)
    if (game.range?.impactTime) {
      const radius = (blacklist.impact_radius_m * game.range.impactTime) / blacklist.impact_s
      this.impacts.put(
        game.range.impact,
        impactScale.setScalar(radius),
        game.range.streetHit || game.range.hit
          ? game.range.contactEffect?.kind === 'blood'
            ? blood
            : amber
          : red,
      )
    }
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

    this.fleet.update(this.flights, camera, mirror, t, hullView)
    this.activity.update(game, t)
    this.impacts.flush()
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
