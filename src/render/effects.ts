import type { ObjectLights } from './objectLights.ts'
import { SkycraftRenderer } from './skycraft.ts'
import { Aliveness } from './aliveness.ts'
import { Rain } from './rain.ts'
import * as T from 'three'
import type { Game } from '../core/game.ts'
import { Traffic } from '../core/traffic.ts'
import { Batch } from './batch.ts'
import { Objects } from './objects.ts'
import { gameplay, resonance } from '../core/config.ts'
const V = T.Vector3
const bright = (color: string, power = 3) => new T.Color(color.slice(0, 7)).multiplyScalar(power)
export class Effects {
  objects: Objects
  traffic = new Traffic()
  fleet: SkycraftRenderer
  activity: Aliveness
  private session?: Game
  batches: Batch[]
  rain = new Rain()
  constructor(scene: T.Scene, lights: ObjectLights) {
    this.fleet = new SkycraftRenderer(scene)
    this.activity = new Aliveness(scene)
    this.objects = new Objects(scene, lights)
    this.batches = [
      new Batch(scene, new T.CylinderGeometry(1, 1, 1, 8)),
      new Batch(scene, new T.ConeGeometry(1, 1, 20), 0.16),
      new Batch(scene, new T.TetrahedronGeometry()),
      new Batch(scene, new T.OctahedronGeometry()),
      new Batch(scene, new T.TorusGeometry(1, 0.07, 6, 24)),
    ]
    // Preserve the faceted shading on the Warden, anchors and tool tips.
    for (const mesh of this.batches.slice(1, 4)) {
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
  draw(g: Game, camera: T.Camera, t: number, dt: number, playing: boolean, flash: number) {
    for (const b of this.batches) b.count = 0
    const [rod, cone, shard, core, ring] = this.batches
    const c = gameplay.collectibles,
      cyan = bright('#00faff'),
      red = bright('#ff2244'),
      pink = bright(c.glow_color, c.glow_intensity * 0.28)
    const rot = new T.Quaternion().setFromEuler(
      new T.Euler(t * 0.3, t * T.MathUtils.degToRad(c.spin_speed), 0.25),
    )
    this.objects.draw(g, camera, t, playing)
    const path = (points: T.Vector3[], r: number, col: T.Color) =>
      points.forEach((p, i) => {
        if (
          i &&
          new T.Line3(points[i - 1], p)
            .closestPointToPoint(camera.position, true, new V())
            .distanceTo(camera.position) >
            r * 4
        )
          rod.link(points[i - 1], p, r, col)
      })
    for (const line of g.lines) {
      path(line, 0.055, cyan)
      for (const p of [line[0], line.at(-1)!]) shard.put(p, new V().setScalar(0.45), cyan)
    }
    if (playing && !g.bird && !g.flyby && (g.tool === 1 || g.tool === 3)) {
      const { point, valid, path: preview } = g.preview()
      const color = valid ? bright('#00ff88') : red
      shard.put(point, new V().setScalar(0.22), color, rot)
      path(preview, 0.04, color)
    }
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
    if (this.session !== g) {
      this.session = g
      this.traffic = new Traffic()
    }
    this.traffic.update(camera.position, dt, g.world)
    this.fleet.update(this.traffic.pool, camera.position, flash)
    this.activity.update(g, t)
    for (const b of this.batches) b.flush()
  }
}
