import { dashConstants } from './pavement.ts'
import bridgeRoad from './shaders/bridge-road.glsl?raw'
import * as T from 'three'
import { forestFloor, islandPlant, plantMaterial } from './islandFlora.ts'
import { islandSurface, outcrop, scatterIsland } from './islandGround.ts'
import terrainShader from './shaders/island.glsl?raw'
import { StaticInstances, type CameraVolumes } from './visibility.ts'
import { core, worldgen, scenery } from '../core/config.ts'
import { foundations, riverSites } from '../core/places.ts'
import { landform } from '../core/terrain.ts'
import { pairAt, crossingHalf } from '../core/waterways.ts'
import { chunkSize } from '../core/roads.ts'
import { hash, Rng } from '../core/seed.ts'
import fade from './shaders/detail-fade.glsl?raw'
import { Batch } from './batch.ts'

const look = core.graphics.waterways,
  road = worldgen.roads
const [short, tall] = look.island_tree_height
if (!(short > 0 && tall >= short && look.island_path_glow >= 0))
  throw new RangeError('Invalid tree height range')
const V = T.Vector3
const reach = look.bridge_structure_end + chunkSize + tall
const steel = new T.Color(look.bridge_steel).multiplyScalar(0.55)
const light = new T.Color(look.quay_light).multiplyScalar(2)
const foliage = new T.Color(look.island_pine)
// One streamed surface for rock and road. Use the collision triangles verbatim.
export class RiverTerrain {
  private mesh: T.Mesh
  private needles: Batch
  private rocks: Batch
  private grass: Batch
  private pineView: StaticInstances
  private rockView: StaticInstances
  private grassView: StaticInstances
  private solids: Batch
  private geometry = new T.BufferGeometry()
  constructor(scene: T.Scene, shared: string, uniforms: Record<string, T.IUniform>) {
    const material = new T.ShaderMaterial({
      uniforms: {
        ...uniforms,
        bankEnd: { value: look.bridge_structure_end },
        litter: { value: forestFloor() },
        waterY: { value: road.road_height - worldgen.waterways.water_drop_m },
        trailWidth: { value: scenery.islands.trail_width_m },
        rock: { value: new T.Color(look.island_rock) },
        moss: { value: new T.Color(look.island_moss) },
        steel: { value: steel },
        rim: { value: new T.Color(look.bridge_light) },
        bay: { value: look.bridge_bay_length },
        paint: { value: light },
        glow: { value: look.island_path_glow },
        stepSize: { value: worldgen.waterways.sample_step },
        lane: { value: new T.Vector2(road.major_spacing, crossingHalf) },
      },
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
        shared +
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
 if(n.y>.5)color=bridgeRoad(x,P.z,aa,lane.y-${road.bridge_footway_width.toFixed(3)},grain,paint*.825)*(.81+.19*joint)+rim*.045*railGlow;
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
    this.mesh = new T.Mesh(this.geometry, material)
    this.mesh.name = 'Islands and high roads'
    this.mesh.frustumCulled = false
    scene.add(this.mesh)
    const detail = new T.ShaderMaterial({
      uniforms: material.uniforms,
      vertexShader: `varying vec3 P,tint;
 void main(){
 P=(instanceMatrix*vec4(position,1.)).xyz;
 tint=instanceColor*(.8+.2*normal.y+.18*normal.x);
 gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
 }`,
      fragmentShader:
        shared +
        fade +
        `varying vec3 tint;uniform float bankEnd;
 void main(){fadeDetail(bankEnd);gl_FragColor=vec4(fog(tint),1.);}`,
    })
    this.needles = new Batch(
      scene,
      islandPlant(false),
      1,
      4096,
      plantMaterial(shared, uniforms, look.bridge_structure_end, false),
    )
    this.grass = new Batch(
      scene,
      islandPlant(true),
      1,
      32768,
      plantMaterial(shared, uniforms, scenery.visibility.model_end, true),
    )
    this.rocks = new Batch(
      scene,
      outcrop(),
      1,
      8192,
      new T.ShaderMaterial({
        uniforms: material.uniforms,
        vertexShader: `varying vec3 P,N,tint;
      void main(){
        P=(instanceMatrix*vec4(position,1.)).xyz;
        mat3 basis=mat3(instanceMatrix);
        N=normalize(basis*(normal/vec3(dot(basis[0],basis[0]),dot(basis[1],basis[1]),dot(basis[2],basis[2]))));
        tint=instanceColor;
        gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
      }`,
        fragmentShader:
          shared +
          fade +
          terrainShader +
          `
      varying vec3 N,tint;
      uniform float bankEnd;
      void main(){
        fadeDetail(bankEnd);
        gl_FragColor=vec4(fog(tint*islandSurface(normalize(N),.54,0.,0.)),1.);
      }`,
      }),
    )
    this.needles.name = 'Island pines'
    this.grass.name = 'Island grasses'
    this.rocks.name = 'Island outcrops'
    this.pineView = new StaticInstances(this.needles)
    this.grassView = new StaticInstances(this.grass)
    this.rockView = new StaticInstances(this.rocks)
    this.solids = new Batch(scene, new T.BoxGeometry(), 1, 4096, detail)
  }
  refresh() {
    const ground = this.mesh.material as T.ShaderMaterial
    const grass = this.grass.material as T.ShaderMaterial
    ground.uniforms.trailWidth.value = scenery.islands.trail_width_m
    grass.uniforms.plantEnd.value = scenery.visibility.model_end
  }
  filter(view: CameraVolumes, eye: T.Vector3) {
    this.pineView.filter(view, eye, look.bridge_structure_end)
    this.rockView.filter(view, eye, look.bridge_structure_end)
    this.grassView.filter(view, eye, scenery.visibility.model_end)
  }
  update(x: number, z: number) {
    const forms = []
    const sites = riverSites(x, z, reach + chunkSize)
    const spacing = road.major_spacing
    this.needles.count = this.grass.count = this.rocks.count = this.solids.count = 0
    const axis = new V(0, 1, 0),
      rot = new T.Quaternion(),
      size = new V(),
      pos = new V(),
      tint = new T.Color()
    const scatter =
      (batch: Batch, color: T.Color) =>
      (p: T.Vector3, w: number, h: number, d: number, yaw: number, brightness: number) => {
        pos.copy(p).y += road.road_height
        batch.put(
          pos,
          size.set(w, h, d),
          tint.copy(color).multiplyScalar(brightness),
          rot.setFromAxisAngle(axis, yaw),
        )
      }
    const stone = scatter(this.rocks, new T.Color(1, 1, 1))
    const herb = scatter(
      this.grass,
      new T.Color(look.island_moss).multiply(new T.Color(1.6, 1.1, 0.64)),
    )
    let vertices = 0
    for (let id = pairAt(z - reach); id <= pairAt(z + reach); id += 2) {
      for (
        let n = Math.floor((x - reach) / spacing);
        n <= Math.floor((x + reach + crossingHalf) / spacing);
        n++
      ) {
        const land = landform(id, n)
        if (land.bounds.isEmpty() || land.bounds.max.z < z - reach || land.bounds.min.z > z + reach)
          continue
        forms.push(land)
        if (!land.hill.isEmpty()) {
          const close =
            land.hill.distanceToPoint(pos.set(x, 0, z)) <
            scenery.visibility.model_end + chunkSize + 2
          scatterIsland(land, id, n, stone, close ? herb : () => {})
        }
        vertices += land.faces.length * 3
        const rng = new Rng(hash(worldgen.seed, id, n, 47))
        for (const [i, p] of land.trail.entries()) {
          const h = i === 0 || i === land.trail.length - 1 ? 3.2 : 1.05
          const lamp = (y: number, width: number, height: number, color: T.Color) => {
            this.solids.put(new V(p.x, p.y + y, p.z), new V(width, height, width), color)
          }
          lamp(h * 0.42, 0.16, h * 1.1, steel)
          lamp(0.06, 0.31, 0.16, steel)
          lamp(h - 0.17, 0.36, 0.065, steel)
          lamp(h, 0.29, 0.28, light)
          lamp(h + 0.17, 0.43, 0.065, steel)
          lamp(h + 0.23, 0.27, 0.065, steel)
        }
        for (const p of land.trees) {
          const h = rng.range(short, tall)
          const tint = foliage.clone().multiplyScalar(rng.range(0.65, 1.55))
          const rotation = new T.Quaternion().setFromAxisAngle(
            new V(0, 1, 0),
            rng.double() * Math.PI * 2,
          )
          // Consume the original tree draws before excluding the deck.
          if (
            sites.some((site) => {
              const [rx, rz] = foundations[site.kind]
              return ((p.x - site.x) / rx) ** 2 + ((p.z - site.z) / rz) ** 2 <= 1
            })
          )
            continue
          const width = h * (0.76 + 0.42 * Math.abs(rotation.y))
          this.needles.put(p, new V(width, h, width), tint, rotation)
        }
        if (land.deck) {
          for (const u of land.deck.knots.slice(1, -1)) {
            const h = land.deck.height(u)
            for (const sign of [-1, 1]) {
              const px = n * spacing + sign * (crossingHalf - 2)
              this.solids.put(
                new V(px, (h - worldgen.waterways.water_drop_m) * 0.5, u),
                new V(2.35, h + worldgen.waterways.water_drop_m, 3.6),
                steel,
              )
              this.solids.put(new V(px, h * 0.19, u), new V(3.25, 0.35, 4.5), light)
              this.solids.put(new V(px, h * 0.8, u), new V(3.7, h * 0.2, 5), steel)
            }
          }
        }
      }
    }
    this.pineView.capture()
    this.grassView.capture()
    this.rockView.capture()
    this.solids.flush()
    this.mesh.visible = vertices > 0
    if (!vertices) return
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
    const { position, terrainNormal, surface: kind } = this.geometry.attributes
    let i = 0
    for (const land of forms) {
      const { slopes, path, canopy, offset } = islandSurface(land)
      for (const [j, face] of land.faces.entries()) {
        for (const v of [face.a, face.b, face.c]) {
          position.setXYZ(i, v.x, v.y + road.road_height, v.z)
          const normal = slopes.get(v) ?? axis
          terrainNormal.setXYZ(i, normal.x, normal.y, normal.z)
          kind.setXYZW(
            i++,
            Number(j < land.deckFaces),
            Number(path.has(v.x)),
            offset(v),
            Number(canopy.has(v)),
          )
        }
      }
    }
    this.geometry.setDrawRange(0, vertices)
    for (const a of [position, kind, terrainNormal]) {
      if (a instanceof T.BufferAttribute) {
        a.clearUpdateRanges()
        a.addUpdateRange(0, vertices * a.itemSize)
        a.needsUpdate = true
      }
    }
  }
}
