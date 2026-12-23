// Instance shared Blender fittings at the physical sockets of shops and transit halls.
import * as T from 'three'
import type { CameraVolumes } from './visibility.ts'
import { scenery } from '../core/config.ts'
import { courtKit, fanKit, winterGarden, type Court } from '../core/sky-courts.ts'
import { ArchitecturalModule } from './architectural-module.ts'
import type { FacadeParts } from './facade-parts.ts'
import type { ObjectLights } from './object-lights.ts'
import { rowLintels } from './models/lantern-row.ts'
import palmette from './models/palmette.glb?url'
import palmetteLight from './textures/palmette-light.webp'
import pendant from './models/opal-drop.glb?url'

type Fixture = { matrix: T.Matrix4; centre: T.Vector3 }

/** Mounting point at the soffit, with the centre of the ribbed glass below it. */
function fixture(x: number, y: number, z: number, scale: number): Fixture {
  return {
    matrix: new T.Matrix4().makeScale(scale, scale, scale).setPosition(x, y, z),
    centre: new T.Vector3(x, y - 0.61 * scale, z),
  }
}

function courtMounts(c: Court) {
  const lights: Fixture[] = []
  const { x, z, market, upper } = c
  const { radius, spring, frames, half } = winterGarden
  for (const sign of [-1, 1]) {
    // Under the conservatory's spring rail, between the paired arches.
    for (let j = 1; j < frames; j += 2) {
      lights.push(
        fixture(
          x + winterGarden.x + sign * radius,
          upper + spring - 0.48,
          z + half * ((2 * j - 1) / frames - 1),
          0.64,
        ),
      )
    }
    for (const side of [-1, 1]) {
      // The intermediate transom of the tram canopy and the ribbed Fan Vault soffit.
      lights.push(fixture(x + side * 4, market + 5.44, z + sign * (c.reach + 0.2), 0.78))
      lights.push(
        fixture(
          x + side * 6 * 0.722,
          market - 3.62,
          z + sign * (c.reach + (courtKit.half + fanKit.face) / 2),
          1.14,
        ),
      )
    }
  }
  for (const route of c.lines) {
    if (route.kind !== 'Incline') continue
    for (const end of [-1, 1])
      for (const side of [-1, 1]) {
        const height = route.y + (end > 0 ? route.rise : 0)
        lights.push(
          fixture(
            route.x + side * (courtKit.width / 2 + 0.98),
            height + 3.74,
            z + end * (route.run / 2 + 1.51),
            0.52,
          ),
        )
      }
  }
  return { lights, lintels: rowLintels(c) }
}

/** One draw per casting across the city. Mounts follow the lifetimes of the source parcels. */
export class CityCastings {
  private palmettes: ArchitecturalModule
  private drops: ArchitecturalModule
  private mounts = new WeakMap<Court, ReturnType<typeof courtMounts>>()
  constructor(scene: T.Scene, uniforms: Record<string, T.IUniform>) {
    this.palmettes = new ArchitecturalModule(scene, uniforms, palmette, palmetteLight)
    this.drops = new ArchitecturalModule(scene, uniforms, pendant)
  }
  /** Submit meshes and offer only visible lamps to the same nearby light pool as the stalls. */
  update(
    courts: readonly Court[],
    parts: FacadeParts,
    eye: T.Vector3,
    pool: ObjectLights,
    tint: T.Color,
  ) {
    this.palmettes.reset()
    this.drops.reset()
    for (const c of courts) {
      let mounts = this.mounts.get(c)
      if (!mounts) {
        mounts = courtMounts(c)
        this.mounts.set(c, mounts)
      }
      for (const matrix of mounts.lintels)
        this.palmettes.put(matrix, eye, scenery.visibility.trim_end, true)
      for (const { matrix, centre } of mounts.lights) {
        const weight = this.drops.put(matrix, eye, scenery.visibility.trim_end)
        if (weight) pool.add(centre, tint, weight * 9 * scenery.street.shop_spill, courtKit.teaBay)
      }
    }
    for (const matrix of parts.lintels)
      this.palmettes.put(matrix, eye, scenery.facades.frame_range_m, true)
    for (const matrix of parts.drops) this.drops.put(matrix, eye, scenery.facades.frame_range_m)
  }

  /** Upload the modules visible in the main view or its reflection. */
  filter(view: CameraVolumes) {
    this.palmettes.flush(view)
    this.drops.flush(view)
  }
}
