// Draw the same temporary facade extensions in the city and its planar reflection.
import * as T from 'three'
import { tools } from '../core/config.ts'
import type { Game } from '../core/game.ts'
import { Batch } from './batch.ts'
import vertexShader from './shaders/ledge.vert.glsl?raw'
import fragmentShader from './shaders/ledge.frag.glsl?raw'

const cfg = tools.kinesis
const up = new T.Vector3(0, 1, 0)

/** One instance per ledge. The local positive Z axis follows the outward wall normal. */
export class KineticLedges {
  private centre = new T.Vector3()
  private rotation = new T.Quaternion()
  private scale = new T.Vector3(cfg.ledge_width_m, cfg.ledge_height_m, cfg.ledge_depth_m)
  private phase = new T.Color()
  private clockTime = { value: 0 }
  private batch: Batch

  constructor(scene: T.Scene) {
    this.batch = new Batch(
      scene,
      new T.BoxGeometry(),
      1,
      cfg.ledge_limit,
      new T.ShaderMaterial({
        vertexShader,
        fragmentShader,
        uniforms: { clockTime: this.clockTime },
      }),
    )
    this.batch.visible = false
  }

  update(game: Game, player: boolean) {
    const batch = this.batch
    batch.visible = player && !!game.world.ledges.length
    if (!batch.visible) return
    this.clockTime.value = game.time
    batch.count = 0
    for (const ledge of game.world.ledges) {
      this.rotation.setFromAxisAngle(up, Math.atan2(ledge.normal.x, ledge.normal.z))
      this.phase.r = Math.min(1, (game.time - ledge.start) / cfg.pulse_s)
      batch.put(ledge.box.getCenter(this.centre), this.scale, this.phase, this.rotation)
    }
    batch.flush()
  }
}
