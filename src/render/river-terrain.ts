// Streamed river islands and high bridge decks: one dynamic terrain mesh built
// from the collision triangles, plus instanced pines, grass, outcrops, trail
// lamps and deck piers around the current chunk.

import type { Lake } from '../core/lakes.ts'
import { LakeFurniture } from './lake-furniture.ts'
import { lakeGarden } from './models/lake-garden.ts'
import * as T from 'three'

import { core, scenery, worldgen } from '../core/config.ts'
import { foundations, riverSites, type Monument } from '../core/places.ts'
import { localLinks } from '../core/street-plan.ts'
import { gardenOffset, planter } from '../core/public-spaces.ts'
import { gradeAlong, streetElevation } from '../core/street-elevation.ts'
import { chunkSize } from '../core/roads.ts'
import { ridgeLookout, plantedOut, type Lookout } from '../core/ridge-lookout.ts'
import { drawLookout } from './models/ridge-lookout.ts'
import spillway from './shaders/spillway.glsl?raw'
import { upland, type Upland } from '../core/uplands.ts'
import { hash, Rng } from '../core/seed.ts'
import { landform, type Deck, type Landform } from '../core/terrain.ts'
import { crossingHalf, pairAt } from '../core/waterways.ts'
import { Batch } from './batch.ts'
import { ridgeStone } from './textures/ridge-stone.ts'
import { ridgeFern } from './models/ridge-fern.ts'
import { fernTexture } from './textures/fern.ts'
import ridgeShader from './shaders/ridge.glsl?raw'
import { silverleaf, silverleafTexture } from './models/silverleaf.ts'
import { incline, type Incline } from '../core/incline.ts'
import { Underpasses } from './models/underpass.ts'
import { cabin, gallery, guideway } from './models/ridge-lift.ts'
import { forestFloor, islandPlant, plantMaterial } from './island-flora.ts'
import { islandSurface, outcrop, scatterIsland } from './island-ground.ts'
import { dashConstants } from './pavement.ts'
import { StaticInstances, type CameraVolumes } from './visibility.ts'
import bridgeRoad from './shaders/bridge-road.glsl?raw'
import fade from './shaders/detail-fade.glsl?raw'
import terrainShader from './shaders/island.glsl?raw'

const graphics = core.graphics.waterways,
  roads = worldgen.roads

const [shortestTree, tallestTree] = graphics.island_tree_height
if (!(shortestTree > 0 && tallestTree >= shortestTree && graphics.island_path_glow >= 0))
  throw new RangeError('Invalid tree height range')

const V = T.Vector3
const up = new V(0, 1, 0)

/** Distance (metres) from the chunk centre within which landforms are streamed. */
const reach = graphics.bridge_structure_end + chunkSize + tallestTree

const steel = new T.Color(graphics.bridge_steel).multiplyScalar(0.55)
const light = new T.Color(graphics.quay_light).multiplyScalar(2)
const foliage = new T.Color(graphics.island_pine)
const rockTint = new T.Color(1, 1, 1)

/** Scratch values for instance placement; `Batch.put` copies them immediately. */
const scratchPosition = new V()
const scratchSize = new V()
const scratchTint = new T.Color()
const scratchRotation = new T.Quaternion()

/** Callback shape expected by `scatterIsland`. */
type Scatter = Parameters<typeof scatterIsland>[3]

/** Ground, steel deck undersides and lit trail for the streamed terrain mesh. */
function groundMaterial(atmosphereShader: string, uniforms: Record<string, T.IUniform>) {
  return new T.ShaderMaterial({
    uniforms: {
      ...uniforms,
      bankEnd: { value: graphics.bridge_structure_end },
      litter: { value: forestFloor() },
      ridgeStone: { value: ridgeStone() },
      waterY: { value: roads.road_height - worldgen.waterways.water_drop_m },
      trailWidth: { value: scenery.islands.trail_width_m },
      rock: { value: new T.Color(graphics.island_rock) },
      moss: { value: new T.Color(graphics.island_moss) },
      steel: { value: steel },
      rim: { value: new T.Color(graphics.bridge_light) },
      bay: { value: graphics.bridge_bay_length },
      paint: { value: light },
      glow: { value: graphics.island_path_glow },
      stepSize: { value: worldgen.waterways.sample_step },
      lane: { value: new T.Vector2(roads.major_spacing, crossingHalf) },
    },
    // Surface code (-3 retaining face, -2 vault, -1 ridge, 0 island, 1 deck), lamp, signed trail metres, canopy.
    vertexShader: `
 varying vec3 P;
 varying float deck,lantern;
 varying vec3 slope;
 varying vec2 track;
 attribute vec4 surface;
 attribute vec3 terrainNormal;
 void main(){
 P=position;deck=surface.x;lantern=surface.y;slope=terrainNormal;track=surface.zw;
 gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
 }`,
    fragmentShader:
      atmosphereShader +
      fade +
      `
 ${terrainShader}
 ${ridgeShader}
 ${dashConstants}
 ${bridgeRoad}
 varying float deck,lantern;
 varying vec3 slope;
 varying vec2 track;
 uniform float trailWidth;
 uniform vec3 steel,paint,rim;
 uniform float bay;
 uniform float bankEnd;
 uniform vec2 lane;
 uniform float glow,stepSize;
 void main(){
 vec3 n=normalize(cross(dFdx(P),dFdy(P)));
 float grain=.6*noise(P.xz*.55+P.y*.38)+.4*noise(P.xz*2.3+P.y);
 float x=abs(P.x-lane.x*round(P.x/lane.x));
 float aa=max(.01,fwidth(x));
 fadeDetail(bankEnd);
 vec3 color;
 if(deck< -2.5){
   // Weathered rock between stepped concrete ties, with amber marker lights.
   vec3 face=normalize(slope);
   float along=dot(P.xz,vec2(face.z,-face.x));
   float course=abs(fract(P.y/bay)-.5)*bay;
   float pier=abs(fract(along/bay)-.5)*bay;
   float seam=min(course,pier);
   float frame=1.-smoothstep(.10,.18+aa,seam);
   color=mix(islandSurface(face,.35,0.,0.)*1.35,steel*(.65+.65*grain),frame);
   color+=rim*.08*(1.-smoothstep(.025,.055+aa,abs(seam-.08)));
   color+=paint*glow*.52*exp(-4.*length(vec2(course,pier)));
 }else if(deck< -1.5){
   // Narrow stone courses between the arch ribs. Lamps sit on the piers.
   vec2 joint=abs(fract(P.xz*vec2(1.,4.)/bay+.5)-.5)*vec2(bay,bay*.25);
   float gap=min(joint.x,joint.y);
   color=steel*(.18+.26*smoothstep(.015,.07+aa,gap)+.24*grain);
 }else if(deck>.5){

 float rib=abs(mod(P.z,bay)-.5*bay);
 float joint=smoothstep(.0,.08,rib);
 color=steel*(.62+.38*max(n.y,0.))*(.83+.17*joint);
 if(n.y<-.5){
   float track=abs(x-lane.y*.74);
   color*=.76+.24*smoothstep(.08,.28,rib);
   color+=rim*(.06*exp(-track)+.29*(1.-smoothstep(.04,.04+aa,track)));
   color+=paint*.3*exp(-2.*length(vec2(rib,track)));
 }
 // MSAA can shade an edge pixel outside the deck. Keep the rail
 // falloff decreasing on both sides, even at grazing angles.
 float railGlow=exp(-abs(x-lane.y)*.75);
 if(n.y>.5)color=bridgeRoad(x,P.z,aa,lane.y-${roads.bridge_footway_width.toFixed(3)},grain,paint*.825)*(.81+.19*joint)+rim*.045*railGlow;
 }else{
 float offset=abs(track.x)+.39*(noise(P.xz*4.)-.5);
 float path=(1.-smoothstep(.34*trailWidth,.64*trailWidth,offset))*smoothstep(.0,.42,lantern);
 color=islandSurface(normalize(slope),1.,path,clamp(track.y,0.,1.));
 float stepM=deck<-.5 ? ${worldgen.uplands.sample_m.toFixed(5)} : stepSize;
 float pool=abs(P.x-stepM*round(P.x/stepM));
 if(deck<-.5){
   // Wet exposed faces catch the skyline. Amber light follows the ridge trail.
   float crown=pow(1.-clamp(dot(normalize(slope),normalize(cameraPosition-P)),0.,1.),3.);
   float plank=abs(fract(P.x*2.+P.y*2.)-.5);
   float tread=smoothstep(.02,.07,plank);
   color=mix(color,vec3(.13,.092,.068)*(.6+grain)*(.6+.4*tread),path);
   color=ridgeFinish(color,normalize(slope),path,grain)*1.62;
   color+=vec3(.029,.086,.13)*(.25+.75*grain)*(.13+.64*crown);
   color+=paint*glow*(.06*path+.54*exp(-.65*length(vec2(pool,offset))));
 }
 float halo=exp(-.77*length(vec2(pool,offset)));
 color+=paint*glow*(.12*path+1.18*halo)*clamp(lantern,0.,1.);
 }
 gl_FragColor=vec4(fog(color),1.);
 }`,
  })
}

/** Flat-tinted boxes for trail lamps and deck piers. Shares the ground uniforms. */
function solidMaterial(atmosphereShader: string, groundUniforms: Record<string, T.IUniform>) {
  return new T.ShaderMaterial({
    uniforms: groundUniforms,
    vertexShader: `varying vec3 P,tint;
 void main(){
 P=(instanceMatrix*vec4(position,1.)).xyz;
 tint=instanceColor*(.8+.2*normal.y+.18*normal.x);
 gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
 }`,
    fragmentShader:
      atmosphereShader +
      fade +
      `varying vec3 tint;uniform float bankEnd;
 void main(){fadeDetail(bankEnd);gl_FragColor=vec4(fog(tint),1.);}`,
  })
}

/** Instanced outcrops shaded with the island ground model. Shares the ground uniforms. */
function rockMaterial(atmosphereShader: string, groundUniforms: Record<string, T.IUniform>) {
  return new T.ShaderMaterial({
    defines: { NATURAL_TERRAIN: 1 },
    uniforms: { ...groundUniforms, plantEnd: { value: scenery.visibility.model_end } },
    vertexShader: `varying vec3 P,N,tint;
      void main(){
        P=(instanceMatrix*vec4(position,1.)).xyz;
        mat3 basis=mat3(instanceMatrix);
        N=normalize(basis*(normal/vec3(dot(basis[0],basis[0]),dot(basis[1],basis[1]),dot(basis[2],basis[2]))));
        tint=instanceColor;
        gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
      }`,
    fragmentShader:
      atmosphereShader +
      fade +
      terrainShader +
      ridgeShader +
      `
      varying vec3 N,tint;
      uniform float bankEnd,plantEnd;
      void main(){
        bool high=tint.r<0.;
        fadeDetail(tint.b<0.?plantEnd:bankEnd);
        vec3 n=normalize(N);
        vec3 stone=islandSurface(n,.54,0.,0.);
        if(high)stone=ridgeFinish(stone,n,0.,.39)*1.6+vec3(.012,.017,.024);
        gl_FragColor=vec4(fog(abs(tint)*stone),1.);
      }`,
  })
}

/** Whether a tree position falls inside the foundation ellipse of a river site. */
function onFoundation(p: T.Vector3, sites: Monument[]) {
  return sites.some((site) => {
    const [radiusX, radiusZ] = foundations[site.kind]
    return ((p.x - site.x) / radiusX) ** 2 + ((p.z - site.z) / radiusZ) ** 2 <= 1
  })
}

/**
 * One streamed surface for rock and road. Uses the collision triangles
 * verbatim, so what the player walks on is exactly what is drawn.
 */
export class RiverTerrain {
  private mesh: T.Mesh
  private geometry = new T.BufferGeometry()
  private needles: Batch
  private grass: Batch
  private rocks: Batch
  private leaves: Batch
  private leafView: StaticInstances
  private ferns: Batch
  private fernView: StaticInstances
  private decks: Batch
  private tunnels: Underpasses
  private cabins: Batch
  private pools: Batch
  private waterTime = { value: 0 }
  private lines: Incline[] = []
  private gardens: LakeFurniture
  private solids: Batch
  private pineView: StaticInstances
  private grassView: StaticInstances
  private rockView: StaticInstances

  constructor(scene: T.Scene, atmosphereShader: string, uniforms: Record<string, T.IUniform>) {
    // Creation order sets scene order, which sets draw order. Keep it stable.
    const material = groundMaterial(atmosphereShader, uniforms)
    material.defines.NATURAL_TERRAIN = 1
    this.mesh = new T.Mesh(this.geometry, material)
    this.mesh.name = 'Islands and high roads'
    this.mesh.frustumCulled = false
    scene.add(this.mesh)

    const detail = solidMaterial(atmosphereShader, material.uniforms)
    this.needles = new Batch(
      scene,
      islandPlant(false),
      1,
      4096,
      plantMaterial(atmosphereShader, uniforms, graphics.bridge_structure_end, false),
    )
    this.grass = new Batch(
      scene,
      islandPlant(true),
      1,
      32768,
      plantMaterial(atmosphereShader, uniforms, scenery.visibility.model_end, true),
    )
    this.rocks = new Batch(
      scene,
      outcrop(),
      1,
      8192,
      rockMaterial(atmosphereShader, material.uniforms),
    )
    this.needles.name = 'Island pines'
    this.grass.name = 'Island grasses'
    this.rocks.name = 'Island outcrops'

    this.leaves = new Batch(
      scene,
      silverleaf(),
      1,
      8192,
      plantMaterial(
        atmosphereShader,
        uniforms,
        scenery.visibility.model_end,
        true,
        silverleafTexture(),
      ),
    )
    this.ferns = new Batch(
      scene,
      ridgeFern(),
      1,
      8192,
      plantMaterial(atmosphereShader, uniforms, scenery.visibility.model_end, true, fernTexture()),
    )
    this.ferns.name = 'Hillside ferns'
    this.fernView = new StaticInstances(this.ferns)
    this.leafView = new StaticInstances(this.leaves)
    this.pineView = new StaticInstances(this.needles)
    this.grassView = new StaticInstances(this.grass)
    this.rockView = new StaticInstances(this.rocks)
    this.solids = new Batch(scene, new T.BoxGeometry(), 1, 32768, detail)
    this.gardens = new LakeFurniture(
      scene,
      atmosphereShader,
      material.uniforms,
      this.solids.instanceMatrix.count,
    )
    this.tunnels = new Underpasses(
      scene,
      atmosphereShader,
      material.uniforms,
      detail,
      this.solids.instanceMatrix.count,
    )
    this.pools = new Batch(
      scene,
      this.solids.geometry,
      1,
      1024,
      new T.ShaderMaterial({
        uniforms: { ...material.uniforms, waterTime: this.waterTime },
        defines: { NATURAL_TERRAIN: 1 },
        vertexShader: `varying vec3 P,flow;
     void main(){
       P=(instanceMatrix*vec4(position,1.)).xyz;
       flow=vec3(instanceColor.r,normal.y,0.);
       gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
     }`,
        fragmentShader: atmosphereShader + fade + spillway,
      }),
    )
    this.pools.name = 'Hillside spillways'
    // Each cabin and each observation deck moves as one rigid assembly.
    const rigid = solidMaterial(atmosphereShader, material.uniforms)
    rigid.defines.RIGID_GRADE = 1
    this.decks = new Batch(scene, this.solids.geometry, 1, this.solids.instanceMatrix.count, rigid)
    this.cabins = new Batch(scene, this.solids.geometry, 1, 2048, rigid)
  }

  /** Animate occupied and empty cars on the same simulation clock in seconds. */
  moveCabins(time: number) {
    this.waterTime.value = time
    this.cabins.count = 0
    for (const line of this.lines) cabin(this.cabins, line, time)
    this.cabins.flush()
  }

  /** Re-read live scenery settings (trail width, grass fade distance). */
  refresh() {
    const ground = this.mesh.material as T.ShaderMaterial
    const grass = this.grass.material as T.ShaderMaterial
    ground.uniforms.trailWidth.value = scenery.islands.trail_width_m
    grass.uniforms.plantEnd.value = scenery.visibility.model_end
    const rocks = this.rocks.material as T.ShaderMaterial
    rocks.uniforms.plantEnd.value = scenery.visibility.model_end
    const ferns = this.ferns.material as T.ShaderMaterial
    ferns.uniforms.plantEnd.value = scenery.visibility.model_end
    const leaves = this.leaves.material as T.ShaderMaterial
    leaves.uniforms.plantEnd.value = scenery.visibility.model_end
  }

  /** Cull captured plant and rock instances to the camera volumes. */
  filter(view: CameraVolumes, eye: T.Vector3) {
    this.gardens.visibleParts.filter(view, eye)
    this.fernView.filter(view, eye, scenery.visibility.model_end)
    this.leafView.filter(view, eye, scenery.visibility.model_end)
    this.pineView.filter(view, eye, graphics.bridge_structure_end)
    this.rockView.filter(view, eye, graphics.bridge_structure_end)
    this.grassView.filter(view, eye, scenery.visibility.model_end)
  }

  /**
   * Rebuild everything around the chunk centre (x, z) in metres: scatter
   * decoration per landform in pair then road order, then upload the
   * terrain triangles. Called when the eye crosses a chunk boundary.
   */
  update(x: number, z: number, lakes: Lake[] = []) {
    this.gardens.count = this.ferns.count = this.leaves.count = 0
    this.tunnels.reset()
    this.decks.count = this.pools.count = 0
    this.lines.length = 0
    const forms: Landform[] = []
    const sites = riverSites(x, z, reach + chunkSize)
    const spacing = roads.major_spacing
    this.needles.count = this.grass.count = this.rocks.count = this.solids.count = 0

    const frond = this.scatterInto(this.leaves, new T.Color(graphics.ridge_silverleaf))
    const fern = this.scatterInto(
      this.ferns,
      new T.Color(graphics.island_moss).multiply(new T.Color(3.2, 2.1, 1.1)),
    )
    const stone = this.scatterInto(this.rocks, rockTint)
    // Signed channels identify ridge stone (red) and near-only scree (blue)
    // without another geometry batch. The shader restores the absolute tint.
    const ridgeRock = this.scatterInto(this.rocks, new T.Color(-1, 1, 1))
    const scree = this.scatterInto(this.rocks, new T.Color(-1, 1, -1))
    const herb = this.scatterInto(
      this.grass,
      new T.Color(graphics.island_moss).multiply(new T.Color(1.6, 1.1, 0.64)),
    )
    const noGrass: Scatter = () => {}

    let vertices = 0
    for (let pairId = pairAt(z - reach); pairId <= pairAt(z + reach); pairId += 2) {
      for (
        let roadIndex = Math.floor((x - reach) / spacing);
        roadIndex <= Math.floor((x + reach + crossingHalf) / spacing);
        roadIndex++
      ) {
        const land = landform(pairId, roadIndex)
        if (land.bounds.isEmpty() || land.bounds.max.z < z - reach || land.bounds.min.z > z + reach)
          continue
        forms.push(land)
        if (!land.hill.isEmpty()) {
          // Grass only near the eye; stones are scattered regardless.
          const close =
            land.hill.distanceToPoint(scratchPosition.set(x, 0, z)) <
            scenery.visibility.model_end + chunkSize + 2
          scatterIsland(land, pairId, roadIndex, stone, close ? herb : noGrass)
        }
        vertices += land.faces.length * 3
        this.placeTrailLamps(land)
        this.placePines(land, new Rng(hash(worldgen.seed, pairId, roadIndex, 47)), sites)
        if (land.deck) this.placePiers(land.deck, roadIndex * spacing)
      }
    }

    const tree = this.scatterInto(this.needles, foliage)
    for (const lake of lakes)
      if (Math.hypot(lake.x - x, lake.z - z) < reach + Math.max(lake.rx, lake.rz))
        lakeGarden(lake, this.gardens, tree, herb, fern, ridgeRock, frond)

    // Continue the native planting down through the sloping pedestrian streets.
    // Reuse the planter seats' exact locations, leaving the walking strip clear.
    for (const link of localLinks(x, z, scenery.visibility.model_end + chunkSize)) {
      if (link.span) continue
      for (const sign of [-1, 1]) {
        const seat = planter(link, sign)
        if (!seat) continue
        const cross = link.axis + gardenOffset(sign)
        const grade = link.across
          ? gradeAlong(seat.u, cross, 1, 0)
          : gradeAlong(cross, seat.u, 0, 1)
        if (Math.abs(grade) < worldgen.relief.intersection_grade) continue
        for (const offset of [-1.25, 0, 1.25]) {
          const u = seat.u + offset
          const p = new V(
            link.across ? u : cross,
            roads.curb_height + 0.79,
            link.across ? cross : u,
          )
          frond(p, 0.77, offset ? 1 : 1.55, 0.77, u, 0.87)
        }
      }
    }

    // Reserve the existing island batches first, then add inland neighbourhoods.
    for (let i = Math.floor((x - reach) / spacing); i <= Math.floor((x + reach) / spacing); i++) {
      for (let j = Math.floor((z - reach) / spacing); j <= Math.floor((z + reach) / spacing); j++) {
        const ridge = upland(i, j)
        if (!ridge) continue
        const distance = ridge.bounds.distanceToPoint(
          scratchPosition.set(x, worldgen.uplands.clearance_m, z),
        )
        if (distance > reach) continue
        forms.push(ridge)
        vertices += ridge.faces.length * 3
        const deck = ridgeLookout(ridge)
        if (deck) {
          const first = this.decks.count
          drawLookout(this.decks, this.pools, ridge, deck, this.solids)
          // Compensate each part's anchor so the scope, planks and cables all
          // inherit the same elevation as the trail entrance.
          const base = streetElevation(deck.x, deck.z)
          const matrices = this.decks.instanceMatrix.array
          for (let k = first; k < this.decks.count; k++) {
            const origin = 16 * k + 12
            matrices[origin + 1] += base - streetElevation(matrices[origin], matrices[origin + 2])
          }
        }
        this.placeTrailLamps(ridge, deck)
        const outside = (put: Scatter): Scatter =>
          deck
            ? (p, w, h, d, yaw, brightness) => {
                if (!plantedOut(deck, p, Math.max(w, d) * 0.78)) put(p, w, h, d, yaw, brightness)
              }
            : put
        const line = incline(ridge)
        this.lines.push(line)
        guideway(this.solids, line, ridge)
        gallery(this.solids, ridge)
        this.tunnels.add(ridge)
        this.placePines(ridge, new Rng(hash(worldgen.seed, i, j, 981)), sites, deck)
        if (distance < scenery.visibility.model_end + chunkSize) {
          this.understory(
            ridge,
            new Rng(hash(worldgen.seed, i, j, 976)),
            outside(fern),
            outside(frond),
            outside(herb),
            outside(scree),
          )
        }
        scatterIsland(
          ridge,
          i,
          j,
          outside(ridgeRock),
          distance < scenery.visibility.model_end + chunkSize ? outside(herb) : noGrass,
          ridge.topCount,
        )
      }
    }

    this.gardens.visibleParts.capture()
    this.fernView.capture()
    this.leafView.capture()
    this.pineView.capture()
    this.grassView.capture()
    this.rockView.capture()
    this.solids.flush()
    this.tunnels.flush()
    this.decks.flush()
    this.pools.flush()
    this.mesh.visible = vertices > 0
    if (vertices) this.uploadSurface(forms, vertices)
  }

  // Establish colonies on the shoulders, with small offsets from a shared
  // parent. Each root is projected back onto the actual walkable triangle.
  private understory(
    land: Upland,
    rng: Rng,
    fern: Scatter,
    leaf: Scatter,
    herb: Scatter,
    stone: Scatter,
  ) {
    const root = new V()
    const { min, max } = land.hill
    const width = max.x - min.x
    const count = Math.floor(width * (max.z - min.z) * scenery.islands.grass_patches_per_m2 * 0.55)
    for (const shrub of land.shrubs) {
      const size = rng.range(0.66, 2.1)
      const plant = rng.double() < 0.34 ? leaf : fern
      plant(
        shrub,
        size,
        size * rng.range(0.64, 1.25),
        size,
        rng.double() * Math.PI * 2,
        rng.range(0.24, 0.79),
      )
    }
    for (let i = 0; i < count; i++) {
      const x = rng.range(min.x, max.x)
      const z = rng.range(min.z, max.z)
      const lush = 0.5 + 0.3 * Math.sin(x * 0.43 + z * 0.41) + 0.2 * Math.sin(z * 1.6 - x * 0.12)
      const n = 1 + Math.floor(6 * lush)
      for (let j = 0; j < n; j++) {
        const px = x + rng.range(-0.84, 0.84),
          pz = z + rng.range(-0.6, 0.6)
        if (!land.contains(px, pz)) continue
        root.set(px, land.height(px, pz), pz)
        const clear = Math.abs(pz - land.pathZ)
        if (clear < scenery.islands.trail_width_m * 0.65 + 0.95) continue
        const size = rng.range(0.38, 1.21) * (0.65 + lush * 0.65)
        const yaw = rng.double() * Math.PI * 2
        if (!j && lush < 0.51) {
          const outcrop = clear > 3.7 ? 1.85 : 1
          stone(
            root,
            size * 0.91 * outcrop,
            size * 0.58 * outcrop,
            size * 0.64 * outcrop,
            yaw,
            1.35,
          )
        } else if (j === 1 && lush > 0.68 && clear > 2.65) {
          leaf(root, size, size * 1.22, size, yaw, rng.range(0.29, 0.64))
        } else {
          const plant = rng.double() < 0.72 ? fern : herb
          plant(root, size, size * rng.range(0.54, 1.13), size, yaw, rng.range(0.47, 1.18))
        }
      }
    }
  }

  /** Scatter callback that lifts landform positions to world height and tints by brightness. */
  private scatterInto(batch: Batch, color: T.Color): Scatter {
    return (p, width, height, depth, yaw, brightness) => {
      scratchPosition.copy(p).y += roads.road_height
      batch.put(
        scratchPosition,
        scratchSize.set(width, height, depth),
        scratchTint.copy(color).multiplyScalar(brightness),
        scratchRotation.setFromAxisAngle(up, yaw),
      )
    }
  }

  /** Stacked boxes forming a lamp post at each trail point; the ends are taller. */
  private placeTrailLamps(land: Landform, deck?: Lookout | null) {
    for (const [i, p] of land.trail.entries()) {
      if (deck && Math.abs(p.x - deck.x) < 1.5) continue
      const height = i === 0 || i === land.trail.length - 1 ? 3.2 : 1.05
      this.lampPart(p, height * 0.42, 0.16, height * 1.1, steel) // post
      this.lampPart(p, 0.06, 0.31, 0.16, steel) // foot
      this.lampPart(p, height - 0.17, 0.36, 0.065, steel) // lower collar
      this.lampPart(p, height, 0.29, 0.28, light) // lantern
      this.lampPart(p, height + 0.17, 0.43, 0.065, steel) // cap
      this.lampPart(p, height + 0.23, 0.27, 0.065, steel) // finial
    }
  }

  private lampPart(base: T.Vector3, y: number, width: number, height: number, color: T.Color) {
    this.solids.put(
      scratchPosition.set(base.x, base.y + y, base.z),
      scratchSize.set(width, height, width),
      color,
    )
  }

  /**
   * Seeded pines at the landform's tree sites. All draws for a tree happen
   * before the foundation test, so excluding a tree never shifts the next.
   */
  private placePines(land: Landform, rng: Rng, sites: Monument[], deck?: Lookout | null) {
    for (const p of land.trees) {
      const height = rng.range(shortestTree, tallestTree)
      const tint = scratchTint.copy(foliage).multiplyScalar(rng.range(0.65, 1.55))
      if ('topCount' in land) tint.multiplyScalar(2.4)
      const rotation = scratchRotation.setFromAxisAngle(up, rng.double() * Math.PI * 2)
      if (onFoundation(p, sites) || (deck && plantedOut(deck, p, height * 0.28))) continue
      // Vary crown width with the yaw quaternion for cheap per-tree variety.
      const width = height * (0.76 + 0.42 * Math.abs(rotation.y))
      this.needles.put(p, scratchSize.set(width, height, width), tint, rotation)
    }
  }

  /** Piers on both sides of a high deck at each interior knot, centred on road x. */
  private placePiers(deck: NonNullable<Deck>, roadX: number) {
    const drop = worldgen.waterways.water_drop_m
    for (const u of deck.knots.slice(1, -1)) {
      const height = deck.height(u)
      for (const sign of [-1, 1]) {
        const px = roadX + sign * (crossingHalf - 2)
        // Column from the water up to the deck, a lit band and a capital.
        this.solids.put(
          scratchPosition.set(px, (height - drop) * 0.5, u),
          scratchSize.set(2.35, height + drop, 3.6),
          steel,
        )
        this.solids.put(
          scratchPosition.set(px, height * 0.19, u),
          scratchSize.set(3.25, 0.35, 4.5),
          light,
        )
        this.solids.put(
          scratchPosition.set(px, height * 0.8, u),
          scratchSize.set(3.7, height * 0.2, 5),
          steel,
        )
      }
    }
  }

  /**
   * Write every landform triangle into the terrain buffers, growing them to
   * the next power of two when needed, and upload only the used range.
   */
  private uploadSurface(forms: Landform[], vertices: number) {
    if (!this.geometry.attributes.position || this.geometry.attributes.position.count < vertices) {
      this.geometry.dispose()
      this.geometry = new T.BufferGeometry()
      this.mesh.geometry = this.geometry
      const size = T.MathUtils.ceilPowerOfTwo(vertices)
      this.geometry.setAttribute('position', new T.BufferAttribute(new Float32Array(size * 3), 3))
      this.geometry.setAttribute('surface', new T.BufferAttribute(new Float32Array(size * 4), 4))
      this.geometry.setAttribute(
        'terrainNormal',
        new T.BufferAttribute(new Float32Array(size * 3), 3),
      )
    }

    const { position, terrainNormal, surface } = this.geometry.attributes
    let i = 0
    for (const land of forms) {
      const { slopes, path, canopy, offset } = islandSurface(land)
      for (const [j, face] of land.faces.entries()) {
        const surfaceCode =
          'vaultStart' in land &&
          typeof land.vaultStart === 'number' &&
          'topCount' in land &&
          typeof land.topCount === 'number'
            ? j >= land.vaultStart
              ? -2
              : j >= land.topCount
                ? -3
                : -1
            : Number(j < land.deckFaces)
        for (const vertex of [face.a, face.b, face.c]) {
          position.setXYZ(i, vertex.x, vertex.y + roads.road_height, vertex.z)
          const normal = slopes.get(vertex) ?? up
          terrainNormal.setXYZ(i, normal.x, normal.y, normal.z)
          surface.setXYZW(
            i++,
            surfaceCode,
            Number(path.has(vertex.x)),
            offset(vertex),
            Number(canopy.has(vertex)),
          )
        }
      }
    }

    this.geometry.setDrawRange(0, vertices)
    for (const attribute of [position, surface, terrainNormal]) {
      if (attribute instanceof T.BufferAttribute) {
        attribute.clearUpdateRanges()
        attribute.addUpdateRange(0, vertices * attribute.itemSize)
        attribute.needsUpdate = true
      }
    }
  }
}
