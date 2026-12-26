/**
 * Selectable looks. Builds the display-space grading pass and applies a
 * preset from data/presets.json to the renderer, city uniforms and bloom.
 */

import * as T from 'three'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'

import { core, presets, presetAtmospheres, worldgen } from '../core/config.ts'

import timeLens from './shaders/overclock.glsl?raw'
import fragmentShader from './shaders/preset.glsl?raw'
import type { View } from './view.ts'

// UV displacements at unit speed, shared with the display scissor calculation.
const speedFringe = 0.008
const speedSmear = 0.015

/** Maximum grading displacement as a fraction of each visible axis. */
export function gradeReach(grade: ShaderPass) {
  const { dilation, chromatic, speed } = grade.uniforms
  // Time dilation can move samples across the frame. Keep all overscan.
  if (
    grade.uniforms.wallMotion?.value.x ||
    grade.uniforms.wallMotion?.value.y ||
    grade.uniforms.wallMotion?.value.z ||
    grade.uniforms.lens?.value.z ||
    grade.uniforms.travel?.value.x ||
    grade.uniforms.travel?.value.y
  )
    return Infinity
  if (grade.uniforms.inkMode?.value || grade.uniforms.medium?.value) return Infinity
  if (dilation.value.x || dilation.value.y || dilation.value.z) return Infinity
  if (chromatic.value < 0) return 0

  // The radial shift has a unit direction and radius below one. The
  // green smear multiplies two offsets bounded by half a frame each.
  const motion = Math.abs(speed.value)
  return Math.max(chromatic.value + speedFringe * motion, 0.25 * speedSmear * motion * motion)
}

/** The final colour grading, vignette, grain and speed-line pass. */
export function gradingPass() {
  return new ShaderPass({
    defines: { SPEED_FRINGE: speedFringe, SPEED_SMEAR: speedSmear },
    uniforms: {
      crop: { value: new T.Vector2(1, 1) },
      tDiffuse: { value: null },
      time: { value: 0 },
      speed: { value: 0 },
      nightVision: { value: false },
      muzzleFlash: { value: 0 },
      dilation: { value: new T.Vector4() },
      optics: { value: new T.Vector2() },
      shadowTint: { value: new T.Color() },
      highlightTint: { value: new T.Color() },
      vignetteColor: { value: new T.Color() },
      grading: { value: 0 },
      mutedNeon: { value: 0 },
      inkMode: { value: false },
      medium: { value: 0 },
      strokes: { value: new T.Vector4() },
      steps: { value: 0 },
      balance: { value: new T.Vector2(0, 1) },
      paperStrength: { value: 0 },
      surfaceTint: { value: new T.Vector3() },
      sceneColor: { value: 0 },
      accentMix: { value: 0 },
      contrast: { value: 1 },
      saturation: { value: 1 },
      chromatic: { value: 0 },
      vignette: { value: 0 },
      softness: { value: 0 },
      filmGrain: { value: 0 },
    },
    vertexShader: 'varying vec2 vUv; void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: fragmentShader.replace('// TIME_LENS', timeLens),
  })
}

/**
 * Apply preset `index`. Fog, ambient light and bloom scale relative to
 * preset 0, the browser renderer's calibrated default.
 */
export function setPreset(
  view: View,
  index: number,
  bypassAtmosphere = false,
  atmosphere = presetAtmospheres[index],
) {
  const preset = presets[index],
    base = presets[0],
    graphics = core.graphics
  view.renderer.toneMappingExposure = graphics.tonemap_exposure * (preset.exposure_scale ?? 1)

  const grade = view.grade.uniforms
  grade.shadowTint.value.fromArray(preset.shadow_tint)
  grade.highlightTint.value.fromArray(preset.highlight_tint)
  grade.mutedNeon.value = view.city.uniforms.mutedNeon.value = T.MathUtils.clamp(
    preset.muted_neon_strength ?? graphics.muted_neon_strength,
    0,
    1,
  )
  grade.grading.value = graphics.color_grading_enabled ? preset.color_grading_strength : 0
  grade.contrast.value = graphics.color_grading_enabled ? preset.contrast : 1
  grade.saturation.value = graphics.color_grading_enabled ? preset.saturation : 1
  // A negative strength disables the chromatic aberration branch in the shader.
  grade.chromatic.value = graphics.chromatic_aberration_enabled ? preset.chromatic_strength : -1
  grade.vignetteColor.value.fromArray(preset.vignette_color)
  grade.softness.value = preset.vignette_softness
  grade.vignette.value = graphics.vignette_enabled ? preset.vignette_intensity : 0
  grade.filmGrain.value = graphics.film_grain_enabled ? preset.film_grain_intensity : 0

  // Scale relative to the browser renderer's calibrated default lighting.
  const city = view.city.uniforms
  const ink = preset.ink
  grade.inkMode.value = !!ink
  city.inkWeight.value = ink?.weight ?? 0
  grade.paperStrength.value = ink?.paper_strength ?? 0
  if (ink) {
    // Surface RGB scales luminance and can exceed one. The two mixes are unit fractions.
    grade.surfaceTint.value.fromArray(ink.surface_tint)
    grade.sceneColor.value = ink.scene_color
    grade.accentMix.value = ink.accent_mix
    city.inkRooms.value.set(
      ink.dark_floor_fraction,
      ink.occupied_fraction,
      ink.warm_fraction,
      ink.window_gain,
    )
    city.inkFacade.value.set(ink.trim_fraction, ink.hall_floors, ink.fade_start_m, ink.fade_end_m)
  }
  city.fogTint.value.fromArray(preset.fog_color).convertSRGBToLinear()
  view.climate.fog = (graphics.fog_density * preset.fog_density) / base.fog_density
  view.climate.volume =
    (graphics.volumetric_fog_density * preset.volumetric_fog_density) / base.volumetric_fog_density
  city.ambientScale.value
    .fromArray(preset.ambient_color)
    .divide(new T.Vector3().fromArray(base.ambient_color))
    .multiplyScalar(preset.ambient_energy / base.ambient_energy)
  view.bloom.threshold = preset.bloom_threshold
  view.bloom.strength = (graphics.bloom_strength * preset.bloom_intensity) / base.bloom_intensity
  // Start from the selected preset every time, including on a slider drag.
  const a = atmosphere
  city.windowEmission.value = worldgen.windows.emission_strength
  city.volumeLight.value
    .set(graphics.volumetric_fog_emission)
    .multiplyScalar(graphics.volumetric_fog_emission_energy)
  city.skylineSoftness.value = bypassAtmosphere ? 0 : a.skyline_softness
  view.climate.mist = 1
  grade.medium.value = 0
  grade.balance.value.set(0, 1)
  if (!bypassAtmosphere) {
    grade.medium.value = a.mix_strength > 0 ? a.medium : 0
    grade.strokes.value.set(a.mix_strength, a.stroke_size_px, a.line_weight, a.paper_grain)
    grade.steps.value = a.tone_steps
    grade.balance.value.set(a.warmth, a.color_gain)
    view.renderer.toneMappingExposure *= a.exposure_gain
    city.ambientScale.value.multiplyScalar(a.ambient_gain)
    city.windowEmission.value *= a.window_gain
    view.bloom.strength *= a.bloom_gain
    view.climate.fog *= a.fog_gain
    view.climate.volume *= a.volume_gain
    view.climate.mist = a.mist_gain
    const tint = new T.Color(a.fog_tint)
    city.fogTint.value.lerp(tint, a.tint_mix)
    city.volumeLight.value.lerp(
      tint.multiplyScalar(graphics.volumetric_fog_emission_energy),
      a.tint_mix,
    )
  }
  view.effects.rain.setIntensity(index === 0 ? core.weather.rain_intensity : preset.rain_intensity)
  view.antiAlias.reset()
}
