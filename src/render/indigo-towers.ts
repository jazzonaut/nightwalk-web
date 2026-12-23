// Stream the complete Indigo shell with its parcel, with a second batch for nearby garden trim.
import * as T from 'three'
import { scenery } from '../core/config.ts'
import type { Block } from '../core/buildings.ts'
import { atmosphereCore } from './city-shaders.ts'
import { castCityShadow } from './shadows.ts'
import { indigoGeometry } from './models/indigo-tower.ts'
import finish from './shaders/finish.glsl?raw'
import fade from './shaders/detail-fade.glsl?raw'
import fragment from './shaders/indigo.frag.glsl?raw'
import salon from './textures/indigo-salon.webp'
import garden from './textures/tea-garden.png'

const vertexShader = `
 attribute vec4 finish;
 varying vec3 P,surfaceNormal;
 varying vec4 style;
 void main(){
   P=position;
   surfaceNormal=normal;
   style=finish;
   gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
 }`
type Mesh = T.Mesh<T.BufferGeometry, T.ShaderMaterial>
type Tier = { shell: Mesh; detail?: Mesh; above?: Block; activated: T.IUniform<number> }

/** One cached mesh pair per loaded building section, shared across both camera passes. */
export class IndigoTowers {
  private tiers = new Map<Block, Tier>()
  private live = new Set<Block>()
  private atlas?: Record<string, T.IUniform>
  constructor(
    private scene: T.Scene,
    private uniforms: Record<string, T.IUniform>,
  ) {}
  private make(
    block: Block,
    above: Block | undefined,
    activated: T.IUniform<number>,
    near: boolean,
  ) {
    if (!this.atlas) {
      const loader = new T.TextureLoader()
      this.atlas = {
        indigoSalon: {
          value: Object.assign(loader.load(salon), { colorSpace: T.SRGBColorSpace, anisotropy: 8 }),
        },
        indigoGarden: {
          value: Object.assign(loader.load(garden), { premultiplyAlpha: true, anisotropy: 4 }),
        },
      }
    }
    const { glazes } = scenery.indigo_tower
    const geometry = indigoGeometry(block, above, near)
    const uniforms = {
      ...this.uniforms,
      ...this.atlas,
      glaze: { value: new T.Color(glazes[block.indigo!.seed % glazes.length]) },
      occupancy: { value: block.lit },
      activated,
      rangeEnd: { value: scenery.visibility.facade_end },
    }

    const material = new T.ShaderMaterial({
      uniforms,
      vertexShader,
      fragmentShader: atmosphereCore + finish + fade + fragment,
      side: T.DoubleSide,
      defines: near ? { NEAR_TRIM: 1 } : {},
    })
    const result = new T.Mesh(geometry, material)
    result.name = 'Indigo ' + block.id + (near ? ' garden' : ' shell')
    this.scene.add(result)
    if (!near) castCityShadow(result)
    return result
  }
  /** Called while rebuilding the wall list in stable parcel order. */
  retain(block: Block, above?: Block) {
    this.live.add(block)
    if (this.tiers.has(block)) return
    const activated = { value: 0 }
    this.tiers.set(block, { shell: this.make(block, above, activated, false), above, activated })
  }
  /** Drop GPU buffers only after their owner leaves the streamed cell set. */
  finish() {
    for (const [block, tier] of this.tiers)
      if (!this.live.has(block)) {
        for (const mesh of [tier.shell, tier.detail]) {
          if (!mesh) continue
          mesh.removeFromParent()
          mesh.geometry.dispose()
          mesh.material.dispose()
        }
        this.tiers.delete(block)
      }
    this.live.clear()
  }
  /** Evaluate from the physical eye, including the full garden bounds beyond the roof. */
  update(eye: T.Vector3, climbed: Set<string>) {
    for (const [block, tier] of this.tiers) {
      tier.activated.value = Number(climbed.has(block.id))
      // The first upload includes the cap tree canopy, even when approaching from above.
      const end = scenery.visibility.facade_end
      if (!tier.detail && block.box.distanceToPoint(eye) < end + 3)
        tier.detail = this.make(block, tier.above, tier.activated, true)
      if (tier.detail)
        tier.detail.visible = tier.detail.geometry.boundingSphere!.distanceToPoint(eye) < end
    }
  }
}
