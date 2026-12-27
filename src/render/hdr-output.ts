// Resolve depth effects, bloom and the display transform without extra full-size HDR copies.
import type { LampShafts } from './lamp-shafts.ts'
import type { PerspectiveCamera, Vector2, WebGLRenderer, WebGLRenderTarget } from 'three'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import type { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'

import type { AntiAlias } from './antialias.ts'
import { gradeReach } from './presets.ts'
import type { SceneBloom } from './scene-bloom.ts'
import fragment from './shaders/hdr-output.glsl?raw'

/** First composer pass. Only the display transform swaps the composer buffers. */
export class HdrOutput extends OutputPass {
  private aa: AntiAlias
  private bloom: SceneBloom
  private grade: ShaderPass

  private shafts: LampShafts
  private camera: PerspectiveCamera

  constructor(
    aa: AntiAlias,
    bloom: SceneBloom,
    grade: ShaderPass,
    shafts: LampShafts,
    camera: PerspectiveCamera,
  ) {
    super()
    this.aa = aa
    this.bloom = bloom
    this.grade = grade
    this.shafts = shafts
    this.camera = camera

    // Three leaves the combined blur in horizontal mip zero. Add it during
    // tone mapping instead of blending into the full-resolution HDR source.
    this.uniforms.bloomTexture = { value: bloom.renderTargetsHorizontal[0].texture }
    this.uniforms.bloomEnabled = { value: false }
    this.material.fragmentShader = fragment
  }

  override setSize(width: number, height: number) {
    this.bloom.setSize(width, height)
  }

  override render(
    renderer: WebGLRenderer,
    write: WebGLRenderTarget,
    read: WebGLRenderTarget,
    dt: number,
    mask: boolean,
  ) {
    const { aa, bloom } = this
    // The composer swaps buffers. Contact shading and bloom need the full
    // padded image regardless of which target held FXAA last frame.
    read.scissorTest = write.scissorTest = false
    let source = aa.resolved
    if (
      aa.input.enabled ||
      this.shafts.visible ||
      aa.input.material.uniforms.weatherVisible?.value
    ) {
      aa.input.map = source.texture
      aa.input.render(renderer, write, read, dt, mask)
      if (this.shafts.visible && aa.sceneDepth)
        this.shafts.drawResolved(renderer, this.camera, aa.sceneDepth)
      source = read
    }

    this.uniforms.bloomEnabled.value = bloom.enabled
    if (bloom.enabled) bloom.render(renderer, write, source)

    // The viewport stays full size, preserving sampling positions at the edges.
    const reach = gradeReach(this.grade)
    const crop = this.grade.uniforms.crop.value
    if (aa.fxaa.enabled) {
      cropTarget(read, crop, reach, 0)
      // Three r187 FXAA samples up to 1 + 1.5 + 2 + 2 + 2 + 4 pixels
      // away. Its final distance estimate does not sample the texture.
      cropTarget(write, crop, reach, 13)
    } else {
      cropTarget(write, crop, reach, 0)
    }
    super.render(renderer, write, source, dt, mask)
  }
}

// Include the bilinear footprint and round outwards to whole texels.
function cropTarget(target: WebGLRenderTarget, crop: Vector2, reach: number, extra: number) {
  const { width, height } = target
  const x = inset(width, crop.x, reach, extra)
  const y = inset(height, crop.y, reach, extra)
  target.scissor.set(x, y, width - 2 * x, height - 2 * y)
  target.scissorTest = x > 0 || y > 0
}

function inset(size: number, crop: number, reach: number, extra: number) {
  const visible = Math.round(size * crop)
  return Math.max(0, Math.floor((size - visible) / 2) - Math.ceil(visible * reach) - extra - 1)
}
