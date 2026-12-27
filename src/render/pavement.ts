// Instanced pavement tiles, curb extensions and the data textures the street shaders read:
// the per-tile street light grid, the wrapped junction table (crossings and slip-road mouths)
// and the bend table for angled pedestrian links. Also exports the shared GLSL constants.

import * as T from 'three'

import { core, worldgen } from '../core/config.ts'
import { crosswalkDirection, sidewalkTop } from '../core/crosswalks.ts'
import { networkNear } from '../core/motorways.ts'
import { streetStep } from '../core/street-elevation.ts'
import { clearance, chunkSize, roadsBetween, type Road } from '../core/roads.ts'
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
} from '../core/street-plan.ts'
import { deckProfile } from '../core/terrain.ts'
import { crossingHalf, pairAt } from '../core/waterways.ts'
import type { World } from '../core/world.ts'
import { uploadInstances } from './batch.ts'
import { MirrorCoverage } from './mirror-coverage.ts'
import { lampHead } from './lamp.ts'

export { crosswalkDirection as crossing, sidewalkTop }

const { roads, street_lights: lights, road_markings: paint } = worldgen

/** Side of one street light grid tile in metres. Mirrored as `tileSize` in GLSL. */
const lightTileSize = 16

/** Tiles per side of the light grid, covering every light that can reach a loaded chunk. */
const lightTiles =
  2 *
  Math.ceil(
    (lights.lod_light_distance + lights.lod_light_fade_length + lights.light_range + chunkSize) /
      lightTileSize,
  )

/**
 * Maximum lights per tile. Each tile stores a count texel followed by `lightsPerTile - 1`
 * light positions. Mirrored as `capacity` in GLSL.
 */
const lightsPerTile = 32

/**
 * Texels per side of the wrapped junction tables. Keeps every streamed centerline in a
 * distinct texel even at the wrap.
 */
const tableSize =
  2 * Math.ceil(((worldgen.chunks.load_radius + 2) * chunkSize) / roads.minor_spacing) + 2

/** Road grid pitch in metres used to index the junction tables. Mirrored as `grid` in GLSL. */
const gridSpacing = roads.minor_spacing
// Allow a partial cell at both ends of the widest gap between road edges.
export const pavementCuts =
  Math.ceil((gridSpacing + clearance - (roads.major_width + roads.minor_width) / 2) / streetStep) +
  1

/** Instance capacity of the pavement tile batch. */
const tileCapacity = 4096

/** Junction mask bits for the east-west and north-south approaches. */
const eastWest = west | east,
  northSouth = north | south

/**
 * Pavement tile kinds, encoded above the south edge bit in roadEdges.w.
 * The wing meshes separately use a negative north slot.
 */
const TileKind = {
  plain: 0,
  bridgeFootway: 1,
  zebraTable: 2,
  crossingRamp: 3,
  linkEastWest: 5,
  linkNorthSouth: 6,
} as const

/** Junction table texel flags for slip-road mouths, above the mask and crossing direction. */
const southMouthFlag = 64,
  northMouthFlag = 128

/** Wrapped table slot of a road centerline coordinate in metres. */
const tableSlot = (position: number) =>
  ((Math.round(position / gridSpacing) % tableSize) + tableSize) % tableSize

/** Seeded junction data for the intersection of `col` and `row`, cached in table slot `index`. */
function junctionNode(col: Road, row: Road, index: number) {
  const mask = junction(col, row)
  return {
    x: col.position,
    z: row.position,
    index,
    mask,
    closed: dryJunction(col, row) & ~mask,
    direction: crosswalkDirection(col, row),
    horizontal: bend(col, row, east),
    vertical: bend(col, row, south),
  }
}

type JunctionNode = ReturnType<typeof junctionNode>

/**
 * Curb extension mesh for one hand (+1 or -1) of an angled pedestrian link. Local X is a
 * fraction of the usable link. The two curb extensions are related by a half turn. Interpolate
 * the curb paint along each segment.
 */
function curbWings(hand: number) {
  const positions: number[] = [],
    edges: number[] = []
  for (const side of [-1, 1]) {
    const point = (t: number, depth: number, height = sidewalkTop) =>
      new T.Vector3(side === 1 ? t : 1 - t, height, side * hand * (depth - roads.minor_width / 2))
    const triangle = (p: T.Vector3, q: T.Vector3, r: T.Vector3) => {
      for (const vertex of hand === 1 ? [p, q, r] : [p, r, q]) {
        positions.push(vertex.x, vertex.y, vertex.z)
        const depth =
          Math.abs(vertex.z) === roads.minor_width / 2
            ? wingProfile(side === 1 ? vertex.x : 1 - vertex.x) * roads.curb_extension
            : 0
        // A north slot of -4 tells the vertex shader this is a curb wing.
        edges.push(depth, 0, -4, 0)
      }
    }
    for (let i = 0; i < wingSteps * 0.75; i++) {
      const t = i / wingSteps,
        u = (i + 1) / wingSteps
      const depthT = wingProfile(t) * roads.curb_extension,
        depthU = wingProfile(u) * roads.curb_extension
      const topT = point(t, depthT),
        topU = point(u, depthU),
        kerbT = point(t, 0),
        kerbU = point(u, 0)
      // Top surface, then the vertical curb face down to the road.
      if (depthT) triangle(kerbT, topT, kerbU)
      if (depthU) triangle(kerbU, topT, topU)
      const lowT = point(t, depthT, 0),
        lowU = point(u, depthU, 0)
      triangle(topT, lowT, topU)
      triangle(topU, lowT, lowU)
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('roadEdges', new T.Float32BufferAttribute(edges, 4))
  geometry.computeVertexNormals()
  return geometry
}

/**
 * Slip-road mouths near the streaming centre, keyed `"x,z/d"` by junction and direction
 * (0 south, 2 north). Values are the x coordinate in metres where the slip meets the street.
 */
function slipMouths(cx: number, cz: number, extent: number) {
  const mouths = new Map<string, number>()
  for (const region of networkNear(cx, cz, extent + roads.major_spacing))
    for (const { street, streetS } of region.edges) {
      if (!street) continue
      const start = street.point(streetS).x
      mouths.set(street.a.key + '/' + street.direction, start)
    }
  return mouths
}

/**
 * Streamed pavement. Each junction node owns its intersection, the two outgoing links (east and
 * south) and the southeast block. Closed links become contiguous pedestrian paving.
 */
export class Pavement {
  /**
   * Cached junction nodes in their wrapped texture slots. Verify both coordinates because
   * teleports can replace the entire table.
   */
  private nodes: JunctionNode[] = []

  /**
   * Street light grid: per tile, a light count in the first texel and then up to
   * `lightsPerTile - 1` XZ positions. Each tile lists every light whose radius touches it,
   * independent of camera order.
   */
  private lamps = new T.DataTexture(
    new Float32Array(lightTiles * lightTiles * lightsPerTile * 2),
    lightTiles * lightsPerTile,
    lightTiles,
    T.RGFormat,
    T.FloatType,
  )

  /** Per-junction bend spans (west, east, north, south) in metres for angled links. */
  private angles = new T.DataTexture(
    new Float32Array(tableSize ** 2 * 4),
    tableSize,
    tableSize,
    T.RGBAFormat,
    T.FloatType,
  )

  /** Curb extension batches for each hand of an angled link. */
  private wings: T.InstancedMesh[]

  /** Per-junction byte: mask * 4 + crossing direction, plus the slip-road mouth flags. */
  private stripes = new T.DataTexture(
    new Uint8Array(tableSize ** 2),
    tableSize,
    tableSize,
    T.RedFormat,
  )

  /** World XZ of the light grid's first tile corner. */
  private origin = new T.Vector2()

  /** Per-tile curb edge flags and tile kind, read by `pavementVertex`. */
  private edges = new T.InstancedBufferAttribute(new Float32Array(tileCapacity * 4), 4)

  readonly mirrorCoverage = new MirrorCoverage()
  private tileCount = 0
  private transform = new T.Matrix4()
  private wingScale = new T.Vector3()

  /** Pavement tile batch. The curb wing batches are its children. */
  tiles: T.InstancedMesh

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
    // Split long pavement edges so the kerb follows changes of grade.
    const cuts = pavementCuts
    const geometry = new T.BoxGeometry(1, 1, 1, cuts, 1, cuts)
    geometry.setAttribute('roadEdges', this.edges)
    this.tiles = new T.InstancedMesh(geometry, material, this.edges.count)
    this.tiles.frustumCulled = false
    this.wings = [-1, 1].map((hand) => {
      const mesh = new T.InstancedMesh(curbWings(hand), material, 2 * tableSize ** 2)
      mesh.frustumCulled = false
      this.tiles.add(mesh)
      return mesh
    })
    scene.add(this.tiles)
  }

  /** Junction node for `col` x `row`, recomputing it and its bend texel when the slot is stale. */
  private node(col: Road, row: Road) {
    const index = tableSlot(row.position) * tableSize + tableSlot(col.position)
    let node = this.nodes[index]
    if (!node || node.x !== col.position || node.z !== row.position) {
      node = this.nodes[index] = junctionNode(col, row, index)
      this.angles.image.data!.set(
        [bend(col, row, west), node.horizontal, bend(col, row, north), node.vertical],
        index * 4,
      )
    }
    return node
  }

  /** Refill the street light grid for every lamp head in the loaded cells. */
  private fillLampGrid(world: World) {
    const data = this.lamps.image.data as Float32Array
    data.fill(0)
    const reach = lights.light_range / lightTileSize
    for (const cell of world.cells.values()) {
      for (const pole of cell.street!.lamps) {
        const { x, z } = lampHead(pole.x, pole.z)
        const tileX = (x - this.origin.x) / lightTileSize,
          tileZ = (z - this.origin.y) / lightTileSize
        for (
          let j = Math.max(0, Math.floor(tileZ - reach));
          j <= Math.min(lightTiles - 1, tileZ + reach);
          j++
        )
          for (
            let i = Math.max(0, Math.floor(tileX - reach));
            i <= Math.min(lightTiles - 1, tileX + reach);
            i++
          ) {
            // Reject the corners of the search square outside the lamp's
            // reach. The closest point in XZ bounds every height in the tile.
            const dx = Math.max(i - tileX, 0, tileX - i - 1)
            const dz = Math.max(j - tileZ, 0, tileZ - j - 1)
            if (dx * dx + dz * dz > reach * reach) continue
            const start = (j * lightTiles + i) * lightsPerTile * 2
            const n = ++data[start]
            if (n >= lightsPerTile) throw Error('Street light tile capacity exceeded')
            data[start + 2 * n] = x
            data[start + 2 * n + 1] = z
          }
      }
    }
  }

  /**
   * Place one curb wing pair for an angled link of signed `span` metres starting at `(x, z)`.
   * `across` is true for east-west links.
   */
  private addWing(x: number, z: number, span: number, across: boolean) {
    if (!span) return
    // Rotating +X to +Z also reverses the cross-street axis.
    const hand = across ? span : -span
    const mesh = this.wings[hand > 0 ? 1 : 0]
    const matrix = this.transform
    matrix.makeRotationY(across ? 0 : -Math.PI / 2)
    matrix.scale(this.wingScale.set(Math.abs(span), 1, 1))
    matrix.setPosition(x, 0, z)
    mesh.setMatrixAt(mesh.count++, matrix)
  }

  /**
   * Add a pavement tile over `[x, X] x [z, Z]` metres with curbs on the `edges` mask sides.
   * `startRise` and `endRise` (metres) shear the top along Z to follow a deck or ramp.
   */
  private addTile(
    x: number,
    z: number,
    X: number,
    Z: number,
    edges: number,
    kind: number = TileKind.plain,
    startRise = 0,
    endRise = 0,
  ) {
    if (this.tileCount >= this.edges.count) throw Error('Pavement capacity exceeded')
    this.mirrorCoverage.tile(x, z, X, Z, startRise, endRise)
    this.edges.setXYZW(
      this.tileCount,
      edges & west ? 1 : 0,
      edges & east ? 1 : 0,
      edges & north ? 1 : 0,
      (edges & south ? 1 : 0) + kind * 2,
    )
    const matrix = this.transform
    matrix.makeScale(X - x, sidewalkTop, Z - z)
    matrix.elements[9] = endRise - startRise
    matrix.setPosition((x + X) / 2, (sidewalkTop + startRise + endRise) / 2, (z + Z) / 2)
    this.tiles.setMatrixAt(this.tileCount++, matrix)
  }

  /** Rebuild tiles, curb wings and the street data textures around the streaming centre. */
  update(world: World, cx: number, cz: number) {
    this.mirrorCoverage.reset()
    this.tileCount = 0
    for (const mesh of this.wings) mesh.count = 0
    this.origin.set(cx - (lightTiles * lightTileSize) / 2, cz - (lightTiles * lightTileSize) / 2)
    this.fillLampGrid(world)

    const extent = chunkSize * (worldgen.chunks.load_radius + 1)
    // The wet road plane extends under the pavement. Withdraw the kerb
    // only on the block containing the at-grade turn into a slip lane.
    const mouths = slipMouths(cx, cz, extent)
    const lines = (center: number) => roadsBetween(center - extent, center + extent)
    const cols = lines(cx),
      rows = lines(cz)
    const { slip_width_m: slipWidth, surface_turn_m: surfaceTurn } = worldgen.motorway.network

    for (const [i, col] of cols.entries()) {
      const x = col.position,
        nextCol = cols[i + 1]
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
            const near = z - crossingDepth / 2,
              far = z + crossingDepth / 2
            this.addTile(x - half, near - ramp, x + half, near, 0, TileKind.crossingRamp, down, 0)
            this.addTile(x - half, near, x + half, far, 0, TileKind.zebraTable)
            this.addTile(x - half, far, x + half, far + ramp, 0, TileKind.crossingRamp, 0, down)
          }
        }
      }

      for (const [j, row] of rows.entries()) {
        const z = row.position,
          nextRow = rows[j + 1],
          top = z - row.half,
          bottom = z + row.half
        const { mask, direction, index, horizontal, vertical, closed } = this.node(col, row)
        const access = mouths.has(x + ',' + z + '/0')
        this.stripes.image.data![index] =
          mask * 4 +
          direction +
          (access ? southMouthFlag : 0) +
          (mouths.has(x + ',' + z + '/2') ? northMouthFlag : 0)
        if (!nextCol || !nextRow) continue

        this.addWing(right + approachClearance, z, horizontal, true)
        this.addWing(x, bottom + approachClearance, vertical, false)

        // The southeast block, with curbs where the neighbouring approaches are open.
        const far = nextCol.position - nextCol.half,
          end = nextRow.position - nextRow.half
        const eastMask = this.node(nextCol, row).mask,
          southMask = this.node(col, nextRow).mask
        const corner =
          (mask & south && !major ? west : 0) |
          (eastMask & south && nextCol.half !== crossingHalf ? east : 0) |
          (mask & east ? north : 0) |
          (southMask & east ? south : 0)
        const bayDepth = slipWidth + roads.sidewalk_width
        const southMouth = mouths.get(x + ',' + z + '/0')
        const northMouth = mouths.get(nextCol.position + ',' + nextRow.position + '/2')
        // Return the kerb on both sides of each throat. Leave the rest
        // of the pavement at its normal width along the avenue.
        const apron = (start: number, a: number, b: number) => {
          const foot = start + Math.sign((right + far) / 2 - start) * surfaceTurn
          const low = Math.min(foot, start) - slipWidth,
            high = Math.max(foot, start) + slipWidth
          if (low > right) this.addTile(right, a, low, b, north | south | east | west)
          if (high < far) this.addTile(high, a, far, b, north | south | east | west)
        }
        if (southMouth !== undefined) apron(southMouth, bottom, bottom + bayDepth)
        if (northMouth !== undefined) apron(northMouth, end - bayDepth, end)
        this.addTile(
          right,
          bottom + (southMouth !== undefined ? bayDepth : 0),
          far,
          end - (northMouth !== undefined ? bayDepth : 0),
          corner,
        )

        // Closed links and pedestrian-only approaches become paving.
        if (!(mask & east))
          this.addTile(
            right,
            top,
            far,
            bottom,
            (mask & northSouth ? west : 0) | (eastMask & northSouth ? east : 0),
            closed & east ? TileKind.linkEastWest : TileKind.plain,
          )
        if (!(mask & south))
          this.addTile(
            left,
            bottom,
            right,
            end,
            (mask & eastWest ? north : 0) | (southMask & eastWest ? south : 0),
            closed & south ? TileKind.linkNorthSouth : TileKind.plain,
          )
        // A junction with at most one open approach is paved over.
        if (!(mask & (mask - 1))) this.addTile(left, top, right, bottom, mask)
        if (!major) continue

        // Split both footways at the same grade changes as the physical deck.
        const deck = deckProfile(pairAt((top + end) / 2), x / roads.major_spacing)
        for (const sign of [-1, 1]) {
          const approach = sign < 0 ? west : east
          const start = mask & approach ? bottom : top
          const cuts = [start, ...(deck?.knots.filter((k) => k > start && k < end) ?? []), end]
          for (let k = 1; k < cuts.length; k++) {
            const a = cuts[k - 1],
              b = cuts[k]
            this.addTile(
              sign < 0 ? left : x + half,
              a,
              sign < 0 ? x - half : right,
              b,
              (sign < 0 ? east : west) |
                (a === bottom && mask & approach ? north : 0) |
                (b === end && southMask & approach ? south : 0),
              TileKind.bridgeFootway,
              deck?.height(a),
              deck?.height(b),
            )
          }
        }
      }
    }

    this.lamps.needsUpdate = true
    this.tiles.count = this.tileCount
    uploadInstances(this.tiles.instanceMatrix, this.tileCount)
    uploadInstances(this.edges, this.tileCount)
    this.angles.needsUpdate = true
    for (const mesh of this.wings) uploadInstances(mesh.instanceMatrix, mesh.count)
    this.stripes.needsUpdate = true
  }
}

/** GLSL to align tileUV with the street triangles and keep both outer edges. */
export const snapPaving = `   const float grid=${streetStep.toFixed(5)},cuts=${pavementCuts.toFixed(1)};
   vec2 lower=instanceMatrix[3].xz-.5*size;
   vec2 knot=round(tileUV*cuts);
   vec2 snapped=clamp((floor(lower/grid)+knot)*grid,lower,lower+size);
   snapped=mix(snapped,lower+size,step(vec2(cuts),knot));
`

/** Vertex shader shared by the road plane, pavement tiles, curb wings and quays (`QUAY`). */
export const pavementVertex = `
#define PAVEMENT_GRADE
varying vec3 P, surfaceNormal;
uniform mat4 mirrorVP;
uniform float waterDrop;
varying vec3 mirrorClip;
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
 vec2 tileUV=position.xz+.5;
 #ifndef QUAY
 // Match the elevation lattice, preserving ramp shear and exact tile boundaries.
 if(roadEdges.z!=-4.){
   ${snapPaving}
   P.y+=(snapped.y-P.z)*instanceMatrix[2].y/size.y;
   P.xz=snapped;
   tileUV=(snapped-lower)/size;
 }
 #endif
 edgeDistance=mix(vec4(100.),vec4(tileUV.x,1.-tileUV.x,tileUV.y,1.-tileUV.y)*size.xxyy,max(vec4(0.),vec4(roadEdges.xyz,mod(roadEdges.w,2.))));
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
 // Interpolate homogeneous coordinates. Divide only after interpolation,
 // including on the long triangles at the horizon.
 #ifdef WATER
 mirrorClip=(mirrorVP*vec4(P+vec3(0.,2.*waterDrop,0.),1.)).xyw;
 #else
 mirrorClip=(mirrorVP*vec4(P,1.)).xyw;
 #endif
 gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
}`

/** GLSL vec3 literal for a CSS colour, converted to linear working space. */
const color = (hex: string) => 'vec3(' + new T.Color(hex).toArray().join(',') + ')'

/** GLSL constants for the street light grid and lamp response. */
export const lampConstants = `
const float tileSize=${lightTileSize}.;
const int capacity=${lightsPerTile};
const float lampHeight=${lights.light_height.toFixed(3)}, lampRange=${lights.light_range.toFixed(3)};
const float anisotropy=${core.graphics.volumetric_fog_anisotropy.toFixed(3)};
const float diffuseAndFogGain=${lights.diffuse_and_fog_gain.toFixed(3)};
const float attenuation=${lights.omni_attenuation.toFixed(3)};
const vec3 lampPower=${color(lights.light_color)}*${lights.light_energy.toFixed(3)};
const float fadeStart=${lights.lod_light_distance.toFixed(3)},fadeLength=${lights.lod_light_fade_length.toFixed(3)};
`

/** GLSL constants for dashed lane lines, in metres. */
export const dashConstants = `const float dash=${paint.dash_length.toFixed(3)},cycle=dash+${paint.dash_gap.toFixed(3)};`

/** GLSL constants for road and sidewalk materials, markings and the junction tables. */
export const pavementConstants = `
const float laneHalf=${laneHalf.toFixed(3)};
const float minorHalf=${(roads.minor_width / 2).toFixed(3)};
const float laneWidth=${laneWidth.toFixed(5)};
const float curbWidth=${worldgen.materials.curb.width.toFixed(3)};
const vec3 curbColor=${color(worldgen.materials.curb.color)},paintColor=${color(worldgen.materials.road_marking.color)};
const float curbRoughness=${worldgen.materials.curb.roughness.toFixed(3)},paintRoughness=${worldgen.materials.road_marking.roughness.toFixed(3)};
#ifdef SIDEWALK
const float ambientScaleRoad=1.;
const vec3 albedo=${color(worldgen.materials.sidewalk.color)};
const float dryRoughness=${worldgen.materials.sidewalk.roughness.toFixed(3)};
#else
const float ambientScaleRoad=${worldgen.materials.road.ambient_scale.toFixed(3)};
const vec3 albedo=${color(worldgen.materials.road.color)};
const float dryRoughness=${worldgen.materials.road.roughness.toFixed(3)};
#endif
const float approachClearance=${approachClearance.toFixed(4)},curbInset=${roads.curb_extension.toFixed(4)},wingSteps=${wingSteps}.;
const float grid=${gridSpacing.toFixed(3)},tableSize=${tableSize}.;
${dashConstants}
const float halfLine=${(paint.center_line_width * 0.75).toFixed(3)};
const float stripe=${paint.crosswalk_stripe_width.toFixed(3)},period=stripe+${paint.crosswalk_stripe_gap.toFixed(3)};
const float crossingDepth=period*${paint.crosswalk_stripe_count}. - (period-stripe);
const float markingRange=${(paint.enabled ? paint.lod_visibility_range : 0).toFixed(3)},markingMargin=${paint.lod_visibility_margin.toFixed(3)};
`
