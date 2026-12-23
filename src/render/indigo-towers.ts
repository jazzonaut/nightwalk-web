// Stream the complete Indigo shell with its parcel, with a second batch for nearby garden trim.
import * as T from 'three'
import type { CameraVolumes } from './visibility.ts'
import { scenery } from '../core/config.ts'
import type { Block } from '../core/buildings.ts'
import { atmosphereCore } from './city-shaders.ts'
import { castCityShadow } from './shadows.ts'
import { indigoGeometry, podiumHeight, type IndigoSockets } from './models/indigo-tower.ts'
import { ArchitecturalModule } from './architectural-module.ts'
import surface from './shaders/architectural-finish.glsl?raw'
import portico from './models/indigo-salon.glb?url'
import myrtle from './models/indigo-myrtle.glb?url'
import sash from './models/indigo-sash.glb?url'
import light from './textures/indigo-light.webp'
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
type Tier = {
  shell: Mesh
  detail?: Mesh
  above?: Block
  activated: T.IUniform<number>
  sockets: IndigoSockets
}

/** One cached mesh pair per loaded building section, shared across both camera passes. */
export class IndigoTowers {
  private tiers = new Map<Block, Tier>()
  private live = new Set<Block>()
  private atlas?: Record<string, T.IUniform>
  private salonModule?: ArchitecturalModule
  private treeModule?: ArchitecturalModule
  private sashModule?: ArchitecturalModule
  constructor(
    private scene: T.Scene,
    private uniforms: Record<string, T.IUniform>,
  ) {}
  private make(
    block: Block,
    above: Block | undefined,
    activated: T.IUniform<number>,
    near: boolean,
    sockets: IndigoSockets,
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
      const inputs = this.uniforms
      this.salonModule = new ArchitecturalModule(this.scene, inputs, portico, light, true)
      this.treeModule = new ArchitecturalModule(this.scene, inputs, myrtle)
      this.sashModule = new ArchitecturalModule(this.scene, inputs, sash)
    }
    const { glazes } = scenery.indigo_tower
    const geometry = indigoGeometry(block, above, near, sockets)
    geometry.computeBoundingBox()
    const uniforms = {
      ...this.uniforms,
      ...this.atlas,
      glaze: { value: new T.Color(glazes[block.indigo!.seed % glazes.length]) },
      occupancy: { value: block.lit },
      activated,
      treeWeight: { value: 0 },
      salonSpill: { value: scenery.indigo_tower.salon_spill },
      stoneBrightness: { value: scenery.indigo_tower.stone_brightness },
      tierBase: { value: block.box.min.y || podiumHeight },
      moduleWeight: { value: 0 },
      salonPosition: { value: new T.Vector4() },
      terracePosition: { value: new T.Vector4() },
      rangeEnd: { value: scenery.visibility.facade_end },
    }

    const material = new T.ShaderMaterial({
      uniforms,
      vertexShader,
      fragmentShader: atmosphereCore + finish + fade + surface + fragment,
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
    const sockets: IndigoSockets = { sashes: [], trees: [] }
    this.tiers.set(block, {
      shell: this.make(block, above, activated, false, sockets),
      above,
      activated,
      sockets,
    })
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
    this.salonModule?.reset()
    this.sashModule?.reset()
    this.treeModule?.reset()
    for (const [block, tier] of this.tiers) {
      tier.activated.value = Number(climbed.has(block.id))
      // The first upload includes the cap tree canopy, even when approaching from above.
      const end = scenery.visibility.facade_end
      if (!tier.detail && block.box.distanceToPoint(eye) < end + 3)
        tier.detail = this.make(block, tier.above, tier.activated, true, tier.sockets)
      if (tier.detail)
        tier.detail.visible = tier.detail.geometry.boundingSphere!.distanceToPoint(eye) < end
      const salon = tier.sockets.salon
      if (salon)
        tier.shell.material.uniforms.moduleWeight.value = this.salonModule!.put(
          salon,
          eye,
          scenery.visibility.trim_end,
        )
      const next =
        tier.above?.id === block.id ? this.tiers.get(tier.above)?.sockets.salon : undefined
      this.light(tier.shell, salon, next)
      if (tier.detail?.visible) {
        this.light(tier.detail, salon, next)
        tier.detail.material.uniforms.treeWeight.value = this.treeModule!.putGroup(
          tier.sockets.trees,
          eye,
          scenery.facades.frame_range_m,
        )
        for (const matrix of tier.sockets.sashes)
          this.sashModule!.put(matrix, eye, scenery.facades.frame_range_m, true)
      }
    }
  }

  /** Upload the modules visible in the main view or its reflection. */
  filter(view: CameraVolumes) {
    // Positions are already in world metres. Keep offscreen shells on the
    // shadow layer even when both colour cameras miss them.
    for (const { shell, detail } of this.tiers.values()) {
      if (view.intersectsBox(shell.geometry.boundingBox!)) shell.layers.enable(0)
      else shell.layers.disable(0)
      if (detail?.visible) detail.visible = view.intersectsBox(detail.geometry.boundingBox!)
    }
    this.salonModule?.flush(view)
    this.sashModule?.flush(view)
    this.treeModule?.flush(view)
  }

  private light(mesh: Mesh, salon?: T.Matrix4, next?: T.Matrix4) {
    const { salonPosition, terracePosition } = mesh.material.uniforms
    if (salon) salonPosition.value.fromArray(salon.elements, 12)
    if (next) terracePosition.value.fromArray(next.elements, 12)
  }
}
