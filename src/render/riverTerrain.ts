import { dashConstants } from './pavement.ts'
import bridgeRoad from './shaders/bridge-road.glsl?raw'
import * as T from 'three'
import { core, worldgen } from '../core/config.ts'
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
const trunk = new T.Color(look.island_rock).multiplyScalar(0.32)

// Overlapping drooping skirts with a broken outline at the tips. Reuse one
// crown across the grove, rotating around the trunk for each tree.
function evergreen() {
  const random = new Rng(hash(worldgen.seed, 48))
  const points: number[] = []
  const spokes = 16
  for (let layer = 0; layer < 5; layer++) {
    const base = 0.17 + layer * 0.14
    const tips = []
    for (let j = 0; j < spokes; j++) {
      const angle = ((j + layer * 0.5) * 2 * Math.PI) / spokes
      const radius = (0.27 - 0.041 * layer) * random.range(0.82, 1.17) * (j % 2 ? 0.65 : 1)
      tips.push(
        new V(
          radius * Math.cos(angle),
          base + random.range(-0.04, 0.04) + (j % 2 ? 0.09 : 0),
          radius * Math.sin(angle),
        ),
      )
    }
    for (let j = 0; j < spokes; j++) {
      const a = tips[j],
        b = tips[(j + 1) % spokes]
      points.push(
        0,
        base + 0.39 - 0.029 * layer,
        0,
        b.x,
        b.y,
        b.z,
        a.x,
        a.y,
        a.z,
        0,
        base + 0.03,
        0,
        a.x,
        a.y,
        a.z,
        b.x,
        b.y,
        b.z,
      )
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  geometry.computeVertexNormals()
  return geometry
}
// One streamed surface for rock and road. Use the collision triangles verbatim.
// Trunks, conifers and illuminated bridge piers share instanced geometry.
export class RiverTerrain {
  private mesh: T.Mesh
  private needles: Batch
  private solids: Batch
  private geometry = new T.BufferGeometry()
  constructor(scene: T.Scene, shared: string, uniforms: Record<string, T.IUniform>) {
    const material = new T.ShaderMaterial({
      uniforms: {
        ...uniforms,
        bankEnd: { value: look.bridge_structure_end },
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
 attribute vec2 surface;
 void main(){
 P=position;deck=surface.x;lantern=surface.y;
 gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
 }`,
      fragmentShader:
        shared +
        fade +
        `
 ${dashConstants}
 ${bridgeRoad}
 varying float deck,lantern;
 uniform vec3 rock,moss,steel,paint,rim;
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
 float growth=smoothstep(.72,.99,n.y+grain*.15)*smoothstep(.6,3.,P.y+grain);
 color=mix(rock,moss,growth)*(.45+.64*grain)*(.51+.49*n.y+.32*n.x);
 float pool=abs(P.x-stepSize*round(P.x/stepSize));
 color+=paint*glow*(.3+.7*exp(-pool))*pow(clamp(lantern,0.,1.),2.5);
 color+=vec3(.015,.095,.12)*exp(-max(0.,P.y)*3.);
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
    this.needles = new Batch(scene, evergreen(), 1, 4096, detail)
    this.solids = new Batch(scene, new T.BoxGeometry(), 1, 4096, detail)
  }
  update(x: number, z: number) {
    const forms = []
    const sites = riverSites(x, z, reach + chunkSize)
    const spacing = road.major_spacing
    this.needles.count = this.solids.count = 0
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
        vertices += land.faces.length * 3
        const rng = new Rng(hash(worldgen.seed, id, n, 47))
        for (const [i, p] of land.trail.entries()) {
          const h = i === 0 || i === land.trail.length - 1 ? 3.2 : 1.05
          this.solids.put(new V(p.x, p.y + h * 0.4, p.z), new V(0.23, h * 1.2, 0.23), steel)
          this.solids.put(new V(p.x, p.y + h, p.z), new V(0.34, h * 0.16, 0.34), light)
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
          this.solids.put(new V(p.x, p.y + h * 0.12, p.z), new V(0.32, h * 0.6, 0.32), trunk)
          this.needles.put(p, new V(h, h, h), tint, rotation)
        }
        if (land.deck) {
          for (const u of land.deck.knots.slice(1, -1)) {
            const h = land.deck.height(u)
            for (const sign of [-1, 1]) {
              const px = n * spacing + sign * (crossingHalf - 2)
              this.solids.put(new V(px, h * 0.5, u), new V(2.35, h, 3.6), steel)
              this.solids.put(new V(px, h * 0.19, u), new V(3.25, 0.35, 4.5), light)
              this.solids.put(new V(px, h * 0.8, u), new V(3.7, h * 0.2, 5), steel)
            }
          }
        }
      }
    }
    this.needles.flush()
    this.solids.flush()
    this.mesh.visible = vertices > 0
    if (!vertices) return
    if (!this.geometry.attributes.position || this.geometry.attributes.position.count < vertices) {
      this.geometry.dispose()
      this.geometry = new T.BufferGeometry()
      this.mesh.geometry = this.geometry
      const size = T.MathUtils.ceilPowerOfTwo(vertices)
      this.geometry.setAttribute('position', new T.BufferAttribute(new Float32Array(size * 3), 3))
      this.geometry.setAttribute('surface', new T.BufferAttribute(new Float32Array(size * 2), 2))
    }
    const { position, surface: kind } = this.geometry.attributes
    let i = 0
    for (const land of forms) {
      const lamps = new Set(land.trail)
      for (const [j, face] of land.faces.entries()) {
        for (const v of [face.a, face.b, face.c]) {
          position.setXYZ(i, v.x, v.y + road.road_height, v.z)
          kind.setXY(i++, Number(j < land.deckFaces), Number(lamps.has(v)))
        }
      }
    }
    this.geometry.setDrawRange(0, vertices)
    for (const a of [position, kind]) {
      if (a instanceof T.BufferAttribute) {
        a.clearUpdateRanges()
        a.addUpdateRange(0, vertices * a.itemSize)
        a.needsUpdate = true
      }
    }
  }
}
