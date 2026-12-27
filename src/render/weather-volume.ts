// Depth-limited aerial scattering between scene resolve and HDR composition.
import * as T from 'three'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import { core, worldgen } from '../core/config.ts'
import type { World } from '../core/world.ts'
import type { AntiAlias } from './antialias.ts'
import type { createCityUniforms } from './city-uniforms.ts'
import { cloudNoise } from './textures/cloud-noise.ts'
import { roofLookup } from './rain-cover.ts'
import { WeatherField } from './weather-field.ts'
import fragmentShader from './shaders/weather-volume.glsl?raw'

const settings = core.graphics.weather_volume

/** March in absolute metres and share the precipitation mask with both rain cameras. */
export class WeatherVolume {
  private field = new WeatherField()
  private texture = new T.DataTexture(
    this.field.pixels,
    this.field.width,
    this.field.width,
    T.RGBAFormat,
    T.FloatType,
  )
  private target = new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, depthBuffer: false })
  private visible = { value: false }
  private quad: FullScreenQuad
  private depth = { value: null as T.DepthTexture | null }
  private inverse = new T.Matrix4()
  private basis = new T.Matrix3()
  private eye = new T.Vector3()

  constructor(
    city: ReturnType<typeof createCityUniforms>,
    contact: T.ShaderMaterial,
    rain: T.ShaderMaterial,
  ) {
    const shelter = { weatherField: { value: this.texture }, fieldGrid: { value: this.field.grid } }
    Object.assign(rain.uniforms, shelter)
    contact.uniforms.weatherVisible = this.visible
    contact.uniforms.airMap = { value: this.target.texture }
    this.quad = new FullScreenQuad(
      new T.ShaderMaterial({
        depthTest: false,
        depthWrite: false,
        defines: { CLOUD_STEPS: settings.cloud_steps, FOG_STEPS: settings.fog_steps },
        uniforms: {
          ...city,
          ...shelter,
          cloudNoise: { value: cloudNoise() },
          sceneDepth: this.depth,
          inverseLens: { value: this.inverse },
          eyeBasis: { value: this.basis },
          physicalEye: { value: this.eye },
          optics: {
            value: new T.Vector4(
              settings.cloud_extinction_per_m,
              settings.fog_gain,
              core.graphics.volumetric_fog_anisotropy,
              worldgen.street_lights.light_height,
            ),
          },
        },
        vertexShader: 'varying vec2 vUv; void main(){vUv=uv; gl_Position=vec4(position.xy,0.,1.);}',
        fragmentShader: roofLookup + fragmentShader,
      }),
    )
  }

  /** Set the physical ground datum before reflection and direct rain draws. */
  update(world: World, datum: number) {
    if (this.field.update(world, datum)) this.texture.needsUpdate = true
  }

  /** Use the projection that wrote depth, including any temporal jitter. */
  render(renderer: T.WebGLRenderer, camera: T.PerspectiveCamera, aa: AntiAlias) {
    // The atmosphere belongs to the city layer, including when a camera isolates another layer.
    this.visible.value = camera.layers.isEnabled(0)
    if (!this.visible.value) return
    const { width, height } = aa.resolved
    this.target.setSize(
      Math.ceil(width / settings.downsample),
      Math.ceil(height / settings.downsample),
    )
    this.eye.copy(camera.position)
    this.eye.y += this.field.grid.w
    this.basis.setFromMatrix4(camera.matrixWorld)
    this.inverse.copy(camera.projectionMatrixInverse)
    this.depth.value = aa.sceneDepth
    const previous = renderer.getRenderTarget()
    renderer.setRenderTarget(this.target)
    try {
      this.quad.render(renderer)
    } finally {
      renderer.setRenderTarget(previous)
    }
  }
}
