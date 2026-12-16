import * as T from 'three'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { core, presets } from '../core/config.ts'
import fragmentShader from './shaders/preset.glsl?raw'
import type { View } from './view.ts'

export function gradingPass() {
  return new ShaderPass({
    uniforms: {
      crop: { value: new T.Vector2(1, 1) },
      tDiffuse: { value: null },
      time: { value: 0 },
      speed: { value: 0 },
      shadowTint: { value: new T.Color() },
      highlightTint: { value: new T.Color() },
      vignetteColor: { value: new T.Color() },
      grading: { value: 0 },
      mutedNeon: { value: 0 },
      contrast: { value: 1 },
      saturation: { value: 1 },
      chromatic: { value: 0 },
      vignette: { value: 0 },
      softness: { value: 0 },
      filmGrain: { value: 0 },
    },
    vertexShader: 'varying vec2 vUv; void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader,
  })
}

export function setPreset(view: View, index: number) {
  const p = presets[index],
    base = presets[0],
    gfx = core.graphics
  view.renderer.toneMappingExposure = gfx.tonemap_exposure * (p.exposure_scale ?? 1)
  const u = view.grade.uniforms
  u.shadowTint.value.fromArray(p.shadow_tint)
  u.highlightTint.value.fromArray(p.highlight_tint)
  u.mutedNeon.value = view.city.uniforms.mutedNeon.value = T.MathUtils.clamp(
    p.muted_neon_strength ?? gfx.muted_neon_strength,
    0,
    1,
  )
  u.grading.value = gfx.color_grading_enabled ? p.color_grading_strength : 0
  u.contrast.value = gfx.color_grading_enabled ? p.contrast : 1
  u.saturation.value = gfx.color_grading_enabled ? p.saturation : 1
  u.chromatic.value = gfx.chromatic_aberration_enabled ? p.chromatic_strength : -1
  u.vignetteColor.value.fromArray(p.vignette_color)
  u.softness.value = p.vignette_softness
  u.vignette.value = gfx.vignette_enabled ? p.vignette_intensity : 0
  u.filmGrain.value = gfx.film_grain_enabled ? p.film_grain_intensity : 0
  // Scale relative to the browser renderer's calibrated default lighting.
  const env = view.city.uniforms
  env.fogTint.value.fromArray(p.fog_color).convertSRGBToLinear()
  view.climate.fog = (gfx.fog_density * p.fog_density) / base.fog_density
  view.climate.volume =
    (gfx.volumetric_fog_density * p.volumetric_fog_density) / base.volumetric_fog_density
  env.ambientScale.value
    .fromArray(p.ambient_color)
    .divide(new T.Vector3().fromArray(base.ambient_color))
    .multiplyScalar(p.ambient_energy / base.ambient_energy)
  view.bloom.threshold = p.bloom_threshold
  view.bloom.strength = (gfx.bloom_strength * p.bloom_intensity) / base.bloom_intensity
  view.effects.rain.setIntensity(index === 0 ? core.weather.rain_intensity : p.rain_intensity)
  view.aa.reset()
}
