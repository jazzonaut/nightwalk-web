import { networkNear } from '../core/motorways.ts'
import { lampHead } from './lamp.ts'
import {
  crossingDepth,
  bend,
  approachClearance,
  wingProfile,
  wingSteps,
  dryJunction,
  ramp,
  landings,
  junction,
  laneHalf,
  laneWidth,
  west,
  east,
  north,
  south,
} from '../core/streetPlan.ts'
import { crossingHalf, pairAt } from '../core/waterways.ts'
import { deckProfile } from '../core/terrain.ts'
import * as T from 'three'
import type { World } from '../core/world.ts'
import { chunkSize, roadsBetween, type Road } from '../core/roads.ts'
import { crossing, sidewalkTop } from '../core/crosswalks.ts'
export { crossing, sidewalkTop }
import { core, worldgen as cfg } from '../core/config.ts'
import { uploadInstances } from './batch.ts'

const { roads, street_lights: lights, road_markings: paint } = cfg
const tile = 16,
  span =
    2 *
    Math.ceil(
      (lights.lod_light_distance + lights.lod_light_fade_length + lights.light_range + chunkSize) /
        tile,
    )
const capacity = 32
// Keep every streamed centerline in a distinct texel even at the wrap.
const tableSize =
  2 * Math.ceil(((cfg.chunks.load_radius + 2) * chunkSize) / roads.minor_spacing) + 2
const grid = roads.minor_spacing
const idx = (v: number) => ((Math.round(v / grid) % tableSize) + tableSize) % tableSize

function intersection(col: Road, row: Road, index: number) {
  const mask = junction(col, row)
  return {
    x: col.position,
    z: row.position,
    index,
    mask,
    closed: dryJunction(col, row) & ~mask,
    direction: crossing(col, row),
    horizontal: bend(col, row, east),
    vertical: bend(col, row, south),
  }
}
// Local X is a fraction of the usable link. The two curb extensions are
// related by a half turn. Interpolate the curb paint along each segment.
function curbWings(hand: number) {
  const positions: number[] = [],
    edges: number[] = []
  for (const side of [-1, 1]) {
    const point = (t: number, d: number, h = sidewalkTop) =>
      new T.Vector3(side === 1 ? t : 1 - t, h, side * hand * (d - roads.minor_width / 2))
    const triangle = (p: T.Vector3, q: T.Vector3, r: T.Vector3) => {
      for (const v of hand === 1 ? [p, q, r] : [p, r, q]) {
        positions.push(v.x, v.y, v.z)
        const depth =
          Math.abs(v.z) === roads.minor_width / 2
            ? wingProfile(side === 1 ? v.x : 1 - v.x) * roads.curb_extension
            : 0
        edges.push(depth, 0, -4, 0)
      }
    }
    for (let i = 0; i < wingSteps * 0.75; i++) {
      const t = i / wingSteps,
        u = (i + 1) / wingSteps
      const d = wingProfile(t) * roads.curb_extension,
        e = wingProfile(u) * roads.curb_extension
      const p = point(t, d),
        q = point(u, e),
        a = point(t, 0),
        b = point(u, 0)
      if (d) triangle(a, p, b)
      if (e) triangle(b, p, q)
      const low = point(t, d, 0),
        end = point(u, e, 0)
      triangle(p, low, q)
      triangle(q, low, end)
    }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  g.setAttribute('roadEdges', new T.Float32BufferAttribute(edges, 4))
  g.computeVertexNormals()
  return g
}

// Each tile lists every light whose radius touches it, independent of camera order.
export class Pavement {
  // Cache the seeded intersection in its wrapped texture slot. Verify
  // both coordinates because teleports can replace the entire table.
  private nodes: ReturnType<typeof intersection>[] = []
  private node(col: Road, row: Road) {
    const index = idx(row.position) * tableSize + idx(col.position)
    let node = this.nodes[index]
    if (!node || node.x !== col.position || node.z !== row.position) {
      node = this.nodes[index] = intersection(col, row, index)
      this.angles.image.data!.set(
        [bend(col, row, west), node.horizontal, bend(col, row, north), node.vertical],
        index * 4,
      )
    }
    return node
  }
  private lamps = new T.DataTexture(
    new Float32Array(span * span * capacity * 2),
    span * capacity,
    span,
    T.RGFormat,
    T.FloatType,
  )
  private angles = new T.DataTexture(
    new Float32Array(tableSize ** 2 * 4),
    tableSize,
    tableSize,
    T.RGBAFormat,
    T.FloatType,
  )
  private wings: T.InstancedMesh[]
  private stripes = new T.DataTexture(
    new Uint8Array(tableSize ** 2),
    tableSize,
    tableSize,
    T.RedFormat,
  )
  private origin = new T.Vector2()
  private edges = new T.InstancedBufferAttribute(new Float32Array(4096 * 4), 4)
  plots: T.InstancedMesh
  constructor(scene: T.Scene, material: T.ShaderMaterial, textures: T.TextureLoader) {
    const noise = textures.load('puddle.png')
    noise.wrapS = noise.wrapT = T.RepeatWrapping
    noise.flipY = false
    noise.anisotropy = 8
    Object.assign(material.uniforms, {
      puddleNoise: { value: noise },
      lampGrid: { value: this.lamps },
      tileOrigin: { value: this.origin },
      crossings: { value: this.stripes },
      streetBends: { value: this.angles },
    })
    const geometry = new T.BoxGeometry()
    geometry.setAttribute('roadEdges', this.edges)
    this.plots = new T.InstancedMesh(geometry, material, this.edges.count)
    this.plots.frustumCulled = false
    this.wings = [-1, 1].map((hand) => {
      const mesh = new T.InstancedMesh(curbWings(hand), material, 2 * tableSize ** 2)
      mesh.frustumCulled = false
      this.plots.add(mesh)
      return mesh
    })
    scene.add(this.plots)
  }
  update(world: World, cx: number, cz: number) {
    const m = new T.Matrix4()
    let count = 0
    for (const mesh of this.wings) mesh.count = 0
    const angled = (x: number, z: number, span: number, across: boolean) => {
      if (!span) return
      // Rotating +X to +Z also reverses the cross-street axis.
      const hand = across ? span : -span
      const mesh = this.wings[hand > 0 ? 1 : 0]
      m.makeRotationY(across ? 0 : -Math.PI / 2)
      m.scale(new T.Vector3(Math.abs(span), 1, 1))
      m.setPosition(x, 0, z)
      mesh.setMatrixAt(mesh.count++, m)
    }
    this.origin.set(cx - (span * tile) / 2, cz - (span * tile) / 2)
    const data = this.lamps.image.data as Float32Array
    data.fill(0)
    for (const cell of world.cells.values()) {
      for (const pole of cell.street!.lamps) {
        const { x, z } = lampHead(pole.x, pole.z)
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

    // Each node owns its intersection, the two outgoing links and the
    // southeast block. Closed links become contiguous pedestrian paving.
    const extent = chunkSize * (cfg.chunks.load_radius + 1)
    // The wet road plane extends under the pavement. Withdraw the kerb
    // only on the block containing the at-grade turn into a slip lane.
    const mouths = new Map<string, number>()
    for (const region of networkNear(cx, cz, extent + roads.major_spacing))
      for (const { street, streetS } of region.edges) {
        if (!street) continue
        const start = street.point(streetS).x
        mouths.set(street.a.key + '/' + street.d, start)
      }
    const lines = (center: number) => roadsBetween(center - extent, center + extent)
    const cols = lines(cx),
      rows = lines(cz)
    const tileAt = (
      x: number,
      z: number,
      X: number,
      Z: number,
      edges: number,
      kind = 0,
      a = 0,
      b = 0,
    ) => {
      if (count >= this.edges.count) throw Error('Pavement capacity exceeded')
      // 1–3 occupy the north slot on bridges. Pedestrian links use
      // 5 (east–west) or 6 (north–south) above the south edge bit.
      this.edges.setXYZW(
        count,
        edges & west ? 1 : 0,
        edges & east ? 1 : 0,
        kind && kind <= 3 ? -kind : edges & north ? 1 : 0,
        (edges & south ? 1 : 0) + (kind >= 5 ? kind * 2 : 0),
      )
      m.makeScale(X - x, sidewalkTop, Z - z)
      m.elements[9] = b - a

      m.setPosition((x + X) / 2, (sidewalkTop + a + b) / 2, (z + Z) / 2)
      this.plots.setMatrixAt(count++, m)
    }
    for (const [i, col] of cols.entries()) {
      const x = col.position,
        X = cols[i + 1]
      const major = col.half === crossingHalf
      const half = major ? laneHalf : col.half
      const left = x - col.half,
        right = x + col.half
      if (major && paint.enabled) {
        // The north curb slot is unused on longitudinal walks. Negative
        // values distinguish the walk, zebra table and approach ramps.
        const down = roads.road_height - sidewalkTop
        for (let id = pairAt(cz - extent); id <= pairAt(cz + extent) + 1; id++) {
          for (const z of landings(col, id)) {
            if (Math.abs(z - cz) > extent) continue
            const a = z - crossingDepth / 2,
              b = z + crossingDepth / 2
            tileAt(x - half, a - ramp, x + half, a, 0, 3, down, 0)
            tileAt(x - half, a, x + half, b, 0, 2)
            tileAt(x - half, b, x + half, b + ramp, 0, 3, 0, down)
          }
        }
      }
      for (const [j, row] of rows.entries()) {
        const z = row.position,
          Z = rows[j + 1],
          top = z - row.half,
          bottom = z + row.half
        const { mask, direction, index, horizontal, vertical, closed } = this.node(col, row)
        const access = mouths.has(x + ',' + z + '/0')
        this.stripes.image.data![index] =
          mask * 4 + direction + (access ? 64 : 0) + (mouths.has(x + ',' + z + '/2') ? 128 : 0)
        if (!X || !Z) continue
        angled(right + approachClearance, z, horizontal, true)
        angled(x, bottom + approachClearance, vertical, false)
        const far = X.position - X.half,
          end = Z.position - Z.half
        const next = this.node(X, row).mask,
          below = this.node(col, Z).mask
        const corner =
          (mask & south ? west : 0) |
          (next & south ? east : 0) |
          (mask & east ? north : 0) |
          (below & east ? south : 0)
        const bayDepth = cfg.motorway.network.slip_width_m + roads.sidewalk_width
        const southMouth = mouths.get(x + ',' + z + '/0')
        const northMouth = mouths.get(X.position + ',' + Z.position + '/2')
        // Return the kerb on both sides of each throat. Leave the rest
        // of the pavement at its normal width along the avenue.
        const apron = (start: number, a: number, b: number) => {
          const foot =
            start + Math.sign((right + far) / 2 - start) * cfg.motorway.network.surface_turn_m
          const margin = cfg.motorway.network.slip_width_m
          const low = Math.min(foot, start) - margin,
            high = Math.max(foot, start) + margin
          if (low > right) tileAt(right, a, low, b, north | south | east | west)
          if (high < far) tileAt(high, a, far, b, north | south | east | west)
        }
        if (southMouth !== undefined) apron(southMouth, bottom, bottom + bayDepth)
        if (northMouth !== undefined) apron(northMouth, end - bayDepth, end)
        tileAt(
          right,
          bottom + (southMouth !== undefined ? bayDepth : 0),
          far,
          end - (northMouth !== undefined ? bayDepth : 0),
          corner,
        )
        if (!(mask & east))
          tileAt(
            right,
            top,
            far,
            bottom,
            (mask & 12 ? west : 0) | (next & 12 ? east : 0),
            closed & east ? 5 : 0,
          )
        if (!(mask & south))
          tileAt(
            left,
            bottom,
            right,
            end,
            (mask & 3 ? north : 0) | (below & 3 ? south : 0),
            closed & south ? 6 : 0,
          )
        if (!(mask & (mask - 1))) tileAt(left, top, right, bottom, mask)
        if (!major) continue
        // Split both footways at the same grade changes as the physical deck.
        const deck = deckProfile(pairAt((top + end) / 2), x / roads.major_spacing)
        for (const sign of [-1, 1]) {
          const start = mask & (sign < 0 ? west : east) ? bottom : top
          const cuts = [start, ...(deck?.knots.filter((k) => k > start && k < end) ?? []), end]
          for (let k = 1; k < cuts.length; k++) {
            const a = cuts[k - 1],
              b = cuts[k]
            tileAt(
              sign < 0 ? left : x + half,
              a,
              sign < 0 ? x - half : right,
              b,
              sign < 0 ? east : west,
              1,
              deck?.height(a),
              deck?.height(b),
            )
          }
        }
      }
    }
    this.lamps.needsUpdate = true
    this.plots.count = count
    uploadInstances(this.plots.instanceMatrix, count)
    uploadInstances(this.edges, count)
    this.angles.needsUpdate = true
    for (const mesh of this.wings) uploadInstances(mesh.instanceMatrix, mesh.count)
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
varying float footway;
varying float elevated;
#endif
#endif
void main(){
 #ifdef SIDEWALK
 P=(instanceMatrix*vec4(position,1.)).xyz;
 surfaceNormal=normal;
 #ifndef QUAY
 footway=max(floor(roadEdges.w*.5),-roadEdges.z);
 elevated=step(.0001,instanceMatrix[3].y-${(sidewalkTop / 2).toFixed(4)});
 surfaceNormal=normalize(vec3(normal.xy,normal.z-normal.y*instanceMatrix[2].y/instanceMatrix[2].z));
 #endif
 #ifdef QUAY
 surfaceNormal=normalize(vec3(normal.x-normal.z*instanceMatrix[0].z/instanceMatrix[0].x,normal.yz));
 #endif
 vec2 size=vec2(instanceMatrix[0].x,instanceMatrix[2].z);
 edgeDistance=mix(vec4(100.),(vec4(.5)+position.xxzz*vec4(1.,-1.,1.,-1.))*size.xxyy,max(vec4(0.),vec4(roadEdges.xyz,mod(roadEdges.w,2.))));
 #ifndef QUAY
 if(roadEdges.z==-4.){
   surfaceNormal=normalize(mat3(instanceMatrix)*(normal/vec3(dot(instanceMatrix[0].xyz,instanceMatrix[0].xyz),1.,1.)));
   edgeDistance=vec4(roadEdges.x,100.,100.,100.);
 }
 #endif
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
export const dashConstants = `const float dash=${paint.dash_length.toFixed(3)},cycle=dash+${paint.dash_gap.toFixed(3)};`
export const pavementConstants = `
const float laneHalf=${laneHalf.toFixed(3)};
const float minorHalf=${(roads.minor_width / 2).toFixed(3)};
const float laneWidth=${laneWidth.toFixed(5)};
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
const float approachClearance=${approachClearance.toFixed(4)},curbInset=${roads.curb_extension.toFixed(4)};
const float grid=${grid.toFixed(3)},tableSize=${tableSize}.;
${dashConstants}
const float halfLine=${(paint.center_line_width * 0.75).toFixed(3)};
const float stripe=${paint.crosswalk_stripe_width.toFixed(3)},period=stripe+${paint.crosswalk_stripe_gap.toFixed(3)};
const float crossingDepth=period*${paint.crosswalk_stripe_count}. - (period-stripe);
const float markingRange=${(paint.enabled ? paint.lod_visibility_range : 0).toFixed(3)},markingMargin=${paint.lod_visibility_margin.toFixed(3)};
`
