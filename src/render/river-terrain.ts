// Streamed river islands and high bridge decks: one dynamic terrain mesh built
// from the collision triangles, plus instanced pines, grass, outcrops, trail
// lamps and deck piers around the current chunk.

import * as T from 'three'

import { core, scenery, worldgen } from '../core/config.ts'
import { foundations, riverSites, type Monument } from '../core/places.ts'
import { chunkSize } from '../core/roads.ts'
import { hash, Rng } from '../core/seed.ts'
import { landform, type Deck, type Landform } from '../core/terrain.ts'
import { crossingHalf, pairAt } from '../core/waterways.ts'
import { Batch } from './batch.ts'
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
    // surface = (is deck, lamp column, signed trail offset in metres, under canopy).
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
 if(deck>.5){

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
 float pool=abs(P.x-stepSize*round(P.x/stepSize));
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
    uniforms: groundUniforms,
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
      `
      varying vec3 N,tint;
      uniform float bankEnd;
      void main(){
        fadeDetail(bankEnd);
        gl_FragColor=vec4(fog(tint*islandSurface(normalize(N),.54,0.,0.)),1.);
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
  private solids: Batch
  private pineView: StaticInstances
  private grassView: StaticInstances
  private rockView: StaticInstances

  constructor(scene: T.Scene, atmosphereShader: string, uniforms: Record<string, T.IUniform>) {
    // Creation order sets scene order, which sets draw order. Keep it stable.
    const material = groundMaterial(atmosphereShader, uniforms)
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

    this.pineView = new StaticInstances(this.needles)
    this.grassView = new StaticInstances(this.grass)
    this.rockView = new StaticInstances(this.rocks)
    this.solids = new Batch(scene, new T.BoxGeometry(), 1, 4096, detail)
  }

  /** Re-read live scenery settings (trail width, grass fade distance). */
  refresh() {
    const ground = this.mesh.material as T.ShaderMaterial
    const grass = this.grass.material as T.ShaderMaterial
    ground.uniforms.trailWidth.value = scenery.islands.trail_width_m
    grass.uniforms.plantEnd.value = scenery.visibility.model_end
  }

  /** Cull captured plant and rock instances to the camera volumes. */
  filter(view: CameraVolumes, eye: T.Vector3) {
    this.pineView.filter(view, eye, graphics.bridge_structure_end)
    this.rockView.filter(view, eye, graphics.bridge_structure_end)
    this.grassView.filter(view, eye, scenery.visibility.model_end)
  }

  /**
   * Rebuild everything around the chunk centre (x, z) in metres: scatter
   * decoration per landform in pair then road order, then upload the
   * terrain triangles. Called when the eye crosses a chunk boundary.
   */
  update(x: number, z: number) {
    const forms: Landform[] = []
    const sites = riverSites(x, z, reach + chunkSize)
    const spacing = roads.major_spacing
    this.needles.count = this.grass.count = this.rocks.count = this.solids.count = 0

    const stone = this.scatterInto(this.rocks, rockTint)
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

    this.pineView.capture()
    this.grassView.capture()
    this.rockView.capture()
    this.solids.flush()
    this.mesh.visible = vertices > 0
    if (vertices) this.uploadSurface(forms, vertices)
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
  private placeTrailLamps(land: Landform) {
    for (const [i, p] of land.trail.entries()) {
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
  private placePines(land: Landform, rng: Rng, sites: Monument[]) {
    for (const p of land.trees) {
      const height = rng.range(shortestTree, tallestTree)
      const tint = scratchTint.copy(foliage).multiplyScalar(rng.range(0.65, 1.55))
      const rotation = scratchRotation.setFromAxisAngle(up, rng.double() * Math.PI * 2)
      if (onFoundation(p, sites)) continue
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
        for (const vertex of [face.a, face.b, face.c]) {
          position.setXYZ(i, vertex.x, vertex.y + roads.road_height, vertex.z)
          const normal = slopes.get(vertex) ?? up
          terrainNormal.setXYZ(i, normal.x, normal.y, normal.z)
          surface.setXYZW(
            i++,
            Number(j < land.deckFaces),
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
