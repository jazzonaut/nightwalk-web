import type { City } from './city.ts'
import { SkycraftRenderer } from './skycraft.ts'
import { Aliveness } from './aliveness.ts'
import { Rain } from './rain.ts'
import * as T from 'three'
import type { Shuttle } from '../core/transit.ts'
import type { Game } from '../core/game.ts'
import { Traffic, type Flight } from '../core/traffic.ts'
import { Batch } from './batch.ts'
import { Objects } from './objects.ts'
import { gameplay, resonance, roadTraffic, scenery } from '../core/config.ts'
const V = T.Vector3
const bright = (color: string, power = 3) => new T.Color(color.slice(0, 7)).multiplyScalar(power)
export class Effects {
  objects: Objects
  traffic = new Traffic()
  flights: Flight[] = []
  private riddenPoses = new WeakMap<Flight, Flight>()
  private shuttlePoses = new WeakMap<Shuttle, Flight & { occupied?: number }>()
  fleet: SkycraftRenderer
  activity: Aliveness
  private tourTraffic = new Traffic()
  batches: Batch[]
  rain = new Rain()
  constructor(scene: T.Scene, city: City) {
    this.fleet = new SkycraftRenderer(scene, city.atmosphere)
    this.activity = new Aliveness(scene)
    this.objects = new Objects(scene, city.objectLights)
    this.batches = [
      new Batch(scene, new T.ConeGeometry(1, 1, 20), 0.16),
      new Batch(scene, new T.TetrahedronGeometry()),
      new Batch(scene, new T.OctahedronGeometry()),
      new Batch(scene, new T.TorusGeometry(1, 0.07, 6, 24)),
    ]
    // Preserve the faceted shading on the Warden and its shards.
    for (const mesh of this.batches.slice(0, 3)) {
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
  draw(
    g: Game,
    camera: T.Camera,
    t: number,
    dt: number,
    playing: boolean,
    mirror?: T.Camera,
    shuttles: Shuttle[] = [],
    lag = 0,
    tour = false,
    foot = g.street.traffic.foot,
  ) {
    for (const b of this.batches) b.count = 0
    const [cone, shard, core, ring] = this.batches
    const c = gameplay.collectibles,
      cyan = bright('#00faff'),
      red = bright('#ff2244'),
      pink = bright(c.glow_color, c.glow_intensity * 0.28)
    const rot = new T.Quaternion().setFromEuler(
      new T.Euler(t * 0.3, t * T.MathUtils.degToRad(c.spin_speed), 0.25),
    )
    this.objects.draw(g, camera, t, playing)
    const mode = g.mode
    if (mode?.warden) {
      const w = resonance.warden,
        center = mode.warden,
        color = mode.vulnerable ? bright(w.vulnerable_color) : cyan
      core.put(center, new V().setScalar(w.scale * w.core_hit_radius_fraction), color, rot)
      for (let i = 0; i < w.shard_count; i++) {
        const a = i * 2.4 + t * 0.13
        const p = center
          .clone()
          .addScaledVector(
            new V(Math.sin(a), Math.sin(i * 8 + t * 0.4) * 0.55, Math.cos(a)),
            w.scale * w.cluster_radius,
          )
        shard.put(p, new V(20, 35, 19), i % 6 ? bright('#132038', 1) : color, rot)
      }
      for (const unit of mode.seekers) {
        ring.put(
          unit.p,
          new V().setScalar(2),
          pink,
          new T.Quaternion().setFromAxisAngle(new V(1, 0, 0), 1.57),
        )
        cone.link(
          unit.p.clone().addScaledVector(unit.aim.clone().sub(unit.p).normalize(), 30),
          unit.p,
          10,
          red,
        )
      }
    }
    this.traffic = tour ? this.tourTraffic : g.aircraft
    if (tour || g.flyby) this.traffic.update(camera.position, dt, g.world)
    // Keep the cabin, lamps and lift jets in step with the passenger camera
    // between simulation ticks. Leave timetable and boarding positions intact.
    this.flights.length = 0
    this.flights.push(...this.traffic.pool)
    const ridden = g.street.sky?.craft
    if (ridden && !tour && lag) {
      // Inherit live flight state, overriding only the interpolated transform.
      let pose = this.riddenPoses.get(ridden)
      if (!pose) {
        pose = Object.assign(Object.create(ridden), { p: new V() }) as Flight
        this.riddenPoses.set(ridden, pose)
      }
      pose.p.copy(ridden.p).addScaledVector(g.renderOffset, lag)
      const delta = ridden.lastYaw - ridden.yaw
      pose.yaw = ridden.yaw + Math.atan2(Math.sin(delta), Math.cos(delta)) * lag
      this.flights[this.flights.indexOf(ridden)] = pose
    }
    for (const s of shuttles) {
      let pose = this.shuttlePoses.get(s)
      if (!pose) {
        pose = { ...s, p: s.p.clone() }
        this.shuttlePoses.set(s, pose)
      }
      pose.p.lerpVectors(s.p, s.prev, lag)
      pose.yaw = T.MathUtils.lerp(s.yaw, s.lastYaw, lag)
      pose.speed = s.speed
      pose.phase = s.phase
      pose.occupied = foot.seatMask(s)
      // Signed opening selects the platform side after the return turn.
      pose.door = s.at
        ? (s.index ? -1 : 1) *
          T.MathUtils.smoothstep(
            Math.min(s.clock, roadTraffic.dwell_seconds - s.clock),
            0,
            scenery.fleet.door_seconds,
          )
        : 0
      this.flights.push(pose)
    }
    this.fleet.update(this.flights, camera, mirror, t)
    this.activity.update(g, t)
    for (const b of this.batches) b.flush()
  }
}
