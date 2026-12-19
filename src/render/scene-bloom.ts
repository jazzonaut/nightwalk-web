// Render the linear bloom pyramid without clearing or blending full-screen targets.
import { Vector2, type WebGLRenderer, type WebGLRenderTarget } from 'three'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'

const horizontal = new Vector2(1, 0)
const vertical = new Vector2(0, 1)

/** Three's kernels and tint composite for the depth-free, unmasked HDR chain. */
export class SceneBloom extends UnrealBloomPass {
  private quad = new FullScreenQuad(this.materialHighPassFilter)

  // View disables automatic clears. Every draw fully overwrites its target.
  // Leave the composite in horizontal level zero for the display transform.
  override render(renderer: WebGLRenderer, _write: WebGLRenderTarget, source: WebGLRenderTarget) {
    const quad = this.quad
    const filter = this.materialHighPassFilter
    filter.uniforms.tDiffuse.value = source.texture
    filter.uniforms.luminosityThreshold.value = this.threshold
    quad.material = filter
    renderer.setRenderTarget(this.renderTargetBright)
    quad.render(renderer)

    let input = this.renderTargetBright
    for (let i = 0; i < this.nMips; i++) {
      const blur = this.separableBlurMaterials[i]
      quad.material = blur
      blur.uniforms.colorTexture.value = input.texture
      blur.uniforms.direction.value = horizontal
      renderer.setRenderTarget(this.renderTargetsHorizontal[i])
      quad.render(renderer)

      input = this.renderTargetsVertical[i]
      blur.uniforms.colorTexture.value = this.renderTargetsHorizontal[i].texture
      blur.uniforms.direction.value = vertical
      renderer.setRenderTarget(input)
      quad.render(renderer)
    }

    const composite = this.compositeMaterial
    composite.uniforms.bloomStrength.value = this.strength
    composite.uniforms.bloomRadius.value = this.radius
    composite.uniforms.bloomTintColors.value = this.bloomTintColors
    quad.material = composite
    renderer.setRenderTarget(this.renderTargetsHorizontal[0])
    quad.render(renderer)
  }
}
