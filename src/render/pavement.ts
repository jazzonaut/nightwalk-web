import * as T from 'three'
import type { World } from '../core/world.ts'
import { chunkSize, roadsBetween } from '../core/roads.ts'
import { systemRandom } from '../core/seed.ts'
import { core, worldgen as cfg } from '../core/config.ts'
import { uploadInstances } from './batch.ts'

const { roads, street_lights: lights, road_markings: paint } = cfg
export const sidewalkTop = roads.sidewalk_height + roads.curb_height
const tile = 16,
  span =
    2 *
    Math.ceil(
      (lights.lod_light_distance + lights.lod_light_fade_length + lights.light_range + chunkSize) /
        tile,
    )
const capacity = 32
const tableSize = 32
const grid = 48
export function crossing(x: number, z: number) {
  const rng = systemRandom(Math.round(x / grid) + 10000 * Math.round(z / grid))
  return rng() < paint.crosswalk_chance ? (rng() > 0.5 ? 1 : 2) : 0
}

// Each tile lists every light whose radius touches it, independent of camera order.
export class Pavement {
  private lamps = new T.DataTexture(
    new Float32Array(span * span * capacity * 2),
    span * capacity,
    span,
    T.RGFormat,
    T.FloatType,
  )
  private stripes = new T.DataTexture(
    new Uint8Array(tableSize ** 2),
    tableSize,
    tableSize,
    T.RedFormat,
  )
  private origin = new T.Vector2()
  private edges = new T.InstancedBufferAttribute(new Float32Array(4096 * 4), 4)
  plots: T.InstancedMesh
  constructor(scene: T.Scene, material: T.ShaderMaterial) {
    const noise = new T.TextureLoader().load('puddle.png')
    noise.wrapS = noise.wrapT = T.RepeatWrapping
    noise.flipY = false
    noise.anisotropy = 8
    Object.assign(material.uniforms, {
      puddleNoise: { value: noise },
      lampGrid: { value: this.lamps },
      tileOrigin: { value: this.origin },
      crossings: { value: this.stripes },
    })
    const geometry = new T.BoxGeometry()
    geometry.setAttribute('roadEdges', this.edges)
    this.plots = new T.InstancedMesh(geometry, material, this.edges.count)
    this.plots.frustumCulled = false
    scene.add(this.plots)
  }
  update(world: World, cx: number, cz: number) {
    const m = new T.Matrix4()
    let count = 0
    this.origin.set(cx - (span * tile) / 2, cz - (span * tile) / 2)
    const data = this.lamps.image.data as Float32Array
    data.fill(0)
    for (const cell of world.cells.values()) {
      for (const [x, z, X, Z] of cell.plots) {
        // A clipped plot boundary inside a block has no curb.
        this.edges.setXYZW(
          count,
          Number(x % chunkSize !== 0),
          Number(X % chunkSize !== 0),
          Number(z % chunkSize !== 0),
          Number(Z % chunkSize !== 0),
        )
        this.plots.setMatrixAt(
          count++,
          m
            .makeScale(X - x, sidewalkTop, Z - z)
            .setPosition((x + X) / 2, sidewalkTop / 2, (z + Z) / 2),
        )
      }
      for (const { x, z } of cell.street!.lamps) {
        const tx = (x - this.origin.x) / tile,
          tz = (z - this.origin.y) / tile,
          r = lights.light_range / tile
        for (let j = Math.max(0, Math.floor(tz - r)); j <= Math.min(span - 1, tz + r); j++)
          for (let i = Math.max(0, Math.floor(tx - r)); i <= Math.min(span - 1, tx + r); i++) {
            const start = (j * span + i) * capacity * 2
            const n = ++data[start]
            if (n >= capacity) throw Error('Street light tile capacity exceeded')
            data[start + 2 * n] = x
            data[start + 2 * n + 1] = z
          }
      }
    }
    this.lamps.needsUpdate = true
    this.plots.count = count
    uploadInstances(this.plots.instanceMatrix, count)
    uploadInstances(this.edges, count)
    const idx = (x: number) => ((Math.round(x / grid) % tableSize) + tableSize) % tableSize
    const lines = (center: number) =>
      roadsBetween(
        center - paint.lod_visibility_range - roads.major_spacing,
        center + paint.lod_visibility_range + roads.major_spacing,
      )
    const rows = lines(cz)
    for (const x of lines(cx))
      for (const z of rows)
        this.stripes.image.data![idx(z.position) * tableSize + idx(x.position)] = crossing(
          x.position,
          z.position,
        )
    this.stripes.needsUpdate = true
  }
}

export const pavementVertex = `
varying vec3 P, surfaceNormal;
varying vec4 edgeDistance;
#ifdef SIDEWALK
#ifdef QUAY
const vec4 roadEdges=vec4(0.,0.,1.,1.);
#else
attribute vec4 roadEdges;
#endif
#endif
void main(){
 #ifdef SIDEWALK
 P=(instanceMatrix*vec4(position,1.)).xyz;
 surfaceNormal=normal;
 #ifdef QUAY
 surfaceNormal=normalize(vec3(normal.x-normal.z*instanceMatrix[0].z/instanceMatrix[0].x,normal.yz));
 #endif
 vec2 size=vec2(instanceMatrix[0].x,instanceMatrix[2].z);
 edgeDistance=mix(vec4(100.),(vec4(.5)+position.xxzz*vec4(1.,-1.,1.,-1.))*size.xxyy,roadEdges);
 #else
 P=(modelMatrix*vec4(position,1.)).xyz;
 surfaceNormal=vec3(0.,1.,0.);
 edgeDistance=vec4(100.);
 #endif
 gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
}`
const color = (hex: string) => 'vec3(' + new T.Color(hex).toArray().join(',') + ')'
export const lampConstants = `
const float tileSize=${tile}.;
const int capacity=${capacity};
const float lampHeight=${lights.light_height.toFixed(3)}, lampRange=${lights.light_range.toFixed(3)};
const float anisotropy=${core.graphics.volumetric_fog_anisotropy.toFixed(3)};
const float diffuseAndFogGain=${lights.diffuse_and_fog_gain.toFixed(3)};
const float attenuation=${lights.omni_attenuation.toFixed(3)};
const vec3 lampPower=${color(lights.light_color)}*${lights.light_energy.toFixed(3)};
const float fadeStart=${lights.lod_light_distance.toFixed(3)},fadeLength=${lights.lod_light_fade_length.toFixed(3)};
`
export const pavementConstants = `
const float curbWidth=${cfg.materials.curb.width.toFixed(3)};
const vec3 curbColor=${color(cfg.materials.curb.color)},paintColor=${color(cfg.materials.road_marking.color)};
const float curbRoughness=${cfg.materials.curb.roughness.toFixed(3)},paintRoughness=${cfg.materials.road_marking.roughness.toFixed(3)};
#ifdef SIDEWALK
const float ambientScaleRoad=1.;
const vec3 albedo=${color(cfg.materials.sidewalk.color)};
const float dryRoughness=${cfg.materials.sidewalk.roughness.toFixed(3)};
#else
const float ambientScaleRoad=${cfg.materials.road.ambient_scale.toFixed(3)};
const vec3 albedo=${color(cfg.materials.road.color)};
const float dryRoughness=${cfg.materials.road.roughness.toFixed(3)};
#endif
const float grid=${grid}.,tableSize=${tableSize}.;
const float dash=${paint.dash_length.toFixed(3)},cycle=dash+${paint.dash_gap.toFixed(3)},halfLine=${(paint.center_line_width * 0.75).toFixed(3)};
const float stripe=${paint.crosswalk_stripe_width.toFixed(3)},period=stripe+${paint.crosswalk_stripe_gap.toFixed(3)};
const float crossingDepth=period*${paint.crosswalk_stripe_count}. - (period-stripe);
const float markingRange=${(paint.enabled ? paint.lod_visibility_range : 0).toFixed(3)},markingMargin=${paint.lod_visibility_margin.toFixed(3)};
`
