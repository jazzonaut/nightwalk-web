// Shared shoreline and water mesh. Parent to the pavement to exclude feedback in the mirror.
import * as T from 'three'
import { bankEnd, lakeWalk, lakeFloor, lakeLevel, shoreRadius, type Lake } from '../core/lakes.ts'
import { worldgen, core } from '../core/config.ts'
import { sidewalkTop } from '../core/crosswalks.ts'
import fade from './shaders/detail-fade.glsl?raw'
import lakeShader from './shaders/lake.glsl?raw'

const segments = 144
/** Path lantern setback from the waterline in metres. */
export const shoreLampOffset = lakeWalk * 0.35

/** Angles in radians of the six path lamps. Keep the two bridge approaches clear. */
export function shoreLamps(l: Lake) {
  const lamps: number[] = []
  for (const side of [0, Math.PI])
    for (const offset of [-1.04, -0.19, 0.88]) {
      const angle = side + offset + 0.15 * Math.sin(l.phase + side + offset * 7)
      if (Math.abs(Math.cos(angle) * (shoreRadius(l, angle) + shoreLampOffset)) > lakeWalk * 0.7)
        lamps.push(angle)
    }
  return lamps
}
const bands = [
  -1,
  -0.8,
  -0.6,
  -0.4,
  -0.2,
  0,
  lakeWalk * 0.25,
  lakeWalk * 0.5,
  lakeWalk,
  lakeWalk * 1.5,
  lakeWalk * 1.8,
  (bankEnd + lakeWalk * 1.8) / 2,
  bankEnd,
]

/** A single reusable buffer for all streamed basins, in street-relative metres. */
export class LakeSurface {
  private loaded: Lake[] = []
  private mesh: T.Mesh<T.BufferGeometry, T.ShaderMaterial>
  constructor(parent: T.Object3D, atmosphere: string, uniforms: Record<string, T.IUniform>) {
    this.mesh = new T.Mesh(
      new T.BufferGeometry(),
      new T.ShaderMaterial({
        uniforms: { ...uniforms, lakeEnd: { value: core.graphics.waterways.bridge_structure_end } },
        side: T.DoubleSide,
        defines: {
          NATURAL_TERRAIN: 1,
          ROAD_HEIGHT: worldgen.roads.road_height.toFixed(5),
          LAMP_OFFSET: shoreLampOffset.toFixed(5),
          WALK: lakeWalk.toFixed(5),
          WALK_HALF: (lakeWalk / 2).toFixed(5),
        },
        vertexShader: `varying vec3 P;varying vec4 bank;attribute vec4 shore;
   void main(){P=position;bank=shore;gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);}`,
        fragmentShader: atmosphere + fade + lakeShader,
      }),
    )
    this.mesh.name = 'Park lakes and shore paths'
    this.mesh.frustumCulled = false
    this.mesh.visible = false
    parent.add(this.mesh)
  }

  /** Rebuild level water and bank contours only when the loaded plots change. */
  update(lakes: Lake[]) {
    if (lakes === this.loaded) return
    this.loaded = lakes
    this.mesh.visible = lakes.length > 0
    if (!lakes.length) return
    const n = lakes.length * (segments * (bands.length - 1) + 2 * 16) * 6
    if (
      !this.mesh.geometry.attributes.position ||
      this.mesh.geometry.attributes.position.count < n
    ) {
      this.mesh.geometry.dispose()
      const g = (this.mesh.geometry = new T.BufferGeometry())
      for (const key of ['position', 'shore']) {
        const itemSize = key === 'shore' ? 4 : 3
        g.setAttribute(
          key,
          new T.BufferAttribute(
            new Float32Array(T.MathUtils.ceilPowerOfTwo(n) * itemSize),
            itemSize,
          ),
        )
      }
    }
    const g = this.mesh.geometry
    const { position, shore } = g.attributes
    let count = 0
    for (const l of lakes) {
      // Shortest angular distance to a real lantern, shared by all radial bands.
      const lamps = shoreLamps(l)
      const arcs = new Float32Array(segments + 1)
      for (let k = 0; k <= segments; k++) {
        const angle = (k * 2 * Math.PI) / segments
        let nearest = Math.PI
        for (const lamp of lamps) nearest = Math.min(nearest, Math.acos(Math.cos(angle - lamp)))
        arcs[k] = nearest * (shoreRadius(l, angle) + shoreLampOffset)
      }
      const vertex = (k: number, t: number) => {
        const angle = (k * 2 * Math.PI) / segments
        const r = shoreRadius(l, angle)
        const offset = t < 0 ? r * t : t
        const x = l.x + (r + offset) * Math.cos(angle),
          z = l.z + (r + offset) * Math.sin(angle)
        // At the outer contour, rounding a polar coordinate must not drop a vertex below the sidewalk.
        const y = t <= 0 ? lakeLevel(l, x, z) : lakeFloor(l, x, z)
        position.setXYZ(count, x, y, z)
        shore.setXYZW(count++, offset, k * 0.5, arcs[k], x - l.x)
      }
      for (let k = 0; k < segments; k++)
        for (let j = 1; j < bands.length; j++) {
          const a = bands[j - 1],
            b = bands[j]
          vertex(k, a)
          vertex(k + 1, a)
          vertex(k, b)
          vertex(k, b)
          vertex(k + 1, a)
          vertex(k + 1, b)
        }
      // Stone approach slabs from the loop to the two street gates.
      for (const side of [-1, 1]) {
        const start = shoreRadius(l, (side * Math.PI) / 2) + lakeWalk
        const end = l.rz + worldgen.lakes.shore_setback_m
        const corner = (s: number, i: number) => {
          const x = l.x + (s * lakeWalk) / 2,
            z = l.z + side * T.MathUtils.lerp(start, end, i / 16)
          position.setXYZ(count, x, Math.max(sidewalkTop, lakeFloor(l, x, z)) + 0.028, z)
          shore.setXYZW(count++, lakeWalk * (1 + 0.49 * s), i * 0.5, 100, x - l.x)
        }
        for (let i = 0; i < 16; i++) {
          corner(-1, i)
          corner(1, i)
          corner(-1, i + 1)
          corner(-1, i + 1)
          corner(1, i)
          corner(1, i + 1)
        }
      }
    }
    g.setDrawRange(0, count)
    for (const attr of [position, shore]) {
      if (attr instanceof T.BufferAttribute) {
        attr.clearUpdateRanges()
        attr.addUpdateRange(0, count * attr.itemSize)
        attr.needsUpdate = true
      }
    }
  }
}
