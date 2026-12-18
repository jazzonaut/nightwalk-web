// HDR searchlight input. Reuse city shadow casters and the resolved main camera depth.
import * as T from 'three'
import { blueHour } from '../core/config.ts'
import { beamSlope } from '../core/search-drone.ts'
import type { Deployment } from '../core/deployment.ts'
import type { CityShadows } from './shadows.ts'
import beam from './shaders/searchlight.glsl?raw'
import noise from './shaders/noise.glsl?raw'

const cfg = blueHour.drone

/** One lamp camera and depth map per renderer, allocated on first deployment. */
export class Searchlight {
  private readonly lamp = new T.PerspectiveCamera(
    T.MathUtils.radToDeg(2 * cfg.half_angle_rad),
    1,
    0.1,
    cfg.range_m,
  )
  private readonly aim = new T.Vector3()
  private readonly target: T.WebGLRenderTarget
  readonly shader = `
    #define SEARCHLIGHT
    const float lampNear=${this.lamp.near.toFixed(5)};
    const int beamSteps=${cfg.beam_samples};
    const float slopeM=${beamSlope.toFixed(9)},reachM=${cfg.range_m.toFixed(5)},coreRadius=${cfg.core_fraction.toFixed(6)};
    const float scatterPower=${cfg.shaft_power.toFixed(5)},spillPower=${cfg.spill_power.toFixed(5)};
    ${noise}
    ${beam}
  `
  readonly uniforms = {
    beamDepth: { value: new T.DepthTexture(cfg.shadow_size, cfg.shadow_size, T.UnsignedIntType) },
    beamVP: { value: new T.Matrix4() },
    beamEye: { value: new T.Vector3() },
    beamWorld: { value: new T.Matrix4() },
    beamSource: { value: new T.Vector3() },
    beamAxis: { value: new T.Vector3() },
    beamColor: { value: new T.Color(cfg.tint) },
    beamTime: { value: 0 },
    beamRain: { value: 0 },
  }

  constructor() {
    const depthTexture = this.uniforms.beamDepth.value
    depthTexture.minFilter = depthTexture.magFilter = T.LinearFilter
    depthTexture.compareFunction = T.LessEqualCompare
    this.target = new T.WebGLRenderTarget(cfg.shadow_size, cfg.shadow_size, {
      depthTexture,
      format: T.RedFormat,
    })
  }

  /** Project the current simulation cone before the main pass, in world metres. */
  update(
    renderer: T.WebGLRenderer,
    scene: T.Scene,
    camera: T.PerspectiveCamera,
    shadows: CityShadows,
    rain: number,
    run: Deployment,
  ) {
    if (!run.drone) return
    const { origin, direction } = run.drone
    const lamp = this.lamp
    lamp.position.copy(origin)
    lamp.lookAt(this.aim.copy(origin).add(direction))
    lamp.updateMatrixWorld()
    shadows.project(renderer, scene, lamp, this.target)
    camera.updateMatrixWorld()
    const u = this.uniforms
    u.beamRain.value = rain
    u.beamVP.value.multiplyMatrices(lamp.projectionMatrix, lamp.matrixWorldInverse)
    u.beamWorld.value
      .copy(camera.matrixWorld)
      .setPosition(0, 0, 0)
      .multiply(camera.projectionMatrixInverse)
    u.beamEye.value.copy(camera.position)
    u.beamSource.value.copy(origin)
    u.beamAxis.value.copy(direction)
    u.beamTime.value = run.watch.elapsed
  }
}
