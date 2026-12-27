// Street and rooftop props loaded from GLB models: vending machines, kiosks,
// shelters, cooling plant, dishes, ducts and kerbside clutter. Each model is
// one instanced batch with a contact shadow, refilled near the eye.

import * as T from 'three'
import { RoofSet } from './rain-cover.ts'

import { streetElevation } from '../core/street-elevation.ts'
import { propBase, restOnPaving, standOnSlab } from './prop-support.ts'
import { modelEffects, scenery, worldgen } from '../core/config.ts'
import { lastStop } from '../core/last-stop.ts'
import { kerbProps } from '../core/obstacles.ts'
import { refuges } from '../core/refuges.ts'
import { chunkSize } from '../core/roads.ts'
import { sidewalkTop } from '../core/crosswalks.ts'
import { footways, clear, clearShelterAt, clearKioskAt } from '../core/reservations.ts'
import type { World } from '../core/world.ts'
import { uploadInstances } from './batch.ts'

import { addStreetHardware } from './models/street-hardware.ts'
import { streetPrint } from './textures/street-print.ts'
import hardware from './shaders/street-hardware.glsl?raw'
import { refineProp } from './refine-prop.ts'
import { type CityShadows, shadowShader } from './shadows.ts'
import { StaticInstances, type CameraVolumes } from './visibility.ts'
import detailFade from './shaders/detail-fade.glsl?raw'
import finish from './shaders/finish.glsl?raw'
import bin from './models/bin.glb?url'
import cabinet from './models/cabinet.glb?url'
import cooling from './models/cooling.glb?url'
import dish from './models/dish.glb?url'
import duct from './models/duct.glb?url'
import kiosk from './models/kiosk.glb?url'
import parcels from './models/parcels.glb?url'
import sacks from './models/sacks.glb?url'
import shelter from './models/shelter.glb?url'
import vending from './models/vending.glb?url'

const { visibility, hologram } = scenery

/** Name of a GLB prop. Also its batch name and its shader define, upper-cased. */
type PropModel = keyof typeof scenery.model_scale

// Fixed GLB-to-effect coordinates for the painted screens and footprint masks
// below. The scene scale cancels this transform at draw time. Deriving it from
// the saved settings would shift the masks after exporting and reloading.
const effectSpace = modelEffects.glb_to_effect_space

/** GLB URL of each prop. Key order sets the request order. */
const modelUrls: Record<PropModel, string> = {
  vending,
  cooling,
  shelter,
  kiosk,
  cabinet,
  dish,
  duct,
  bin,
  parcels,
  sacks,
}

const propNames = Object.keys(modelUrls) as PropModel[]

/** Instances per model batch. */
const batchCapacity = 128

const rooftop = new Set<PropModel>(['cooling', 'dish', 'duct'])
const loose = new Set<PropModel>(['parcels', 'sacks'])

/** Scratch for distance checks while refilling batches. */
const instancePosition = new T.Vector3()

// Scales the GLB by `scaleFactor` (scene scale over effect-space scale) and
// passes a tangent frame for the normal map.
const vertexShader = `
#define RIGID_GRADE
attribute vec4 tangent;
#ifdef STREET_HARDWARE
attribute float fitting;
flat out float fittingId;
#endif
uniform float scaleFactor;
varying vec3 P,N,U,B,local;
varying vec2 st;
varying float height;
void main(){
  #ifdef STREET_HARDWARE
  fittingId=fitting;
  #endif
  local=position;
  st=uv;
  height=position.y;
  P=(instanceMatrix*vec4(position*scaleFactor,1.)).xyz;
  N=mat3(instanceMatrix)*normal;
  U=mat3(instanceMatrix)*tangent.xyz;
  B=cross(N,U)*tangent.w;
  gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
}`

// Shared prop lighting. Each model's define adds its own emissive detail.
const fragmentShader = `
uniform sampler2D paint,relief,finish;
uniform float modelEnd;
uniform vec3 faultyMachine;
uniform float fanSpeed;
varying vec3 N,U,B,local;
varying vec2 st;
varying float height;
${hardware}
void main(){
  vec3 base=texture2D(paint,st).rgb;
  vec3 normal=normalize(mat3(U,B,N)*(texture2D(relief,st).xyz*2.-1.));
  vec2 metal=texture2D(finish,st).gb;
  fadeDetail(modelEnd);
  vec3 eye=-normalize(surfaceVector());
  #ifdef STREET_HARDWARE
  if(fittingId>0.){
    float wet=smoothstep(.0,.28,height);
    #ifdef SHELTER
    wet*=smoothstep(3.2,3.55,height);
    #endif
    gl_FragColor=vec4(fog(fittingSurface(normalize(N),eye,wet)),1.);
    return;
  }
  #endif
  vec3 key=normalize(vec3(-.5,.7,.4));
  float light=.16+.38*max(0.,dot(normal,key));
  float gloss=pow(max(0.,dot(normal,normalize(eye+key))),mix(80.,8.,metal.x));
  vec3 col=base*light*vec3(.67,.76,1.)*ambientScale;
  col+=gloss*mix(vec3(.06),base,metal.y)*.48;
  col*=skyExposure(P,normalize(N));
  col+=displayLight(normal)*(.34+base)+lampLight(normal,eye,base,metal.x,.5);
  col+=flashPower*flash*boltLight*base*.16;
  float exposure=smoothstep(.0,.28,height);
  #ifdef SHELTER
  exposure*=smoothstep(1.9,2.4,height);
  #endif
  col=finishSurface(col,normal,eye,faceMetres(P,normalize(N)),.13+.48*metal.y,exposure);
  col*=.35+.65*smoothstep(0.,.42,height);
  #ifdef VENDING
  // Light the cyan glass independently of the enamel and printed sides.
  float screen=smoothstep(.06,.32,min(base.g,base.b)-base.r);
  // The right tube at Last Stop has failed, leaving a little light from the left.
  float tube=distance(P.xz,faultyMachine.xz)<1.5 ? smoothstep(-.05,.14,-local.x) : 1.;
  // A shaded interior with two fluorescent shelf lights. Preserve the cans' printed colours.
  float inside=step(1.38,height)*step(height,2.9)*step(abs(local.x),.555)*step(-.345,local.z);
  float nearTube=exp(-6.*min(abs(height-2.84),abs(height-2.16)));
  vec3 face=mix(base,vec3(.41,.44,.416),screen*.91);
  vec3 caseLight=face*(.39+.74*nearTube)*(.19+.81*tube);
  col=mix(col+base*.083,caseLight+col*.15,inside);
  col+=inside*min(streetReflection(reflect(-eye,normalize(N)),2.),vec3(1.))*.14;
  #elif defined(KIOSK)
  float glass=smoothstep(.06,.28,min(base.g,base.b)-base.r);
  vec2 p=local.xy-vec2(0.,1.95);
  float ring=abs(length(p)-.26);
  float sweep=fract(height*.69-time*.35);
  float pattern=1.-smoothstep(.006,.018,min(ring,min(abs(p.x),abs(p.y))));
  col+=base*(.085+glass*(.08+.45*pattern+.16*pow(sweep,9.)));
  #elif defined(SHELTER)
  float canopy=smoothstep(3.11,3.31,height);
  col=mix(col,col*vec3(.56,.52,.57)+vec3(.018,.021,.022),canopy);
  col+=vec3(.093,.061,.031)*exp(-4.*abs(height-3.18));
  if(height<1.27)col*=.53;
  #elif defined(COOLING)
  // Twin fan centres in the cooling GLB's original effect space.
  vec2 deck=local.xz-vec2(.1,-.07);
  vec2 rotor=deck-sign(deck.x)*vec2(.47,.53);
  float radius=length(rotor);
  float edge=max(.01,fwidth(radius));
  if(height>1.86&&radius<.5){
    float theta=atan(rotor.y,rotor.x)+radius*1.5-time*fanSpeed*sign(deck.x)*2.2;
    float blades=smoothstep(-.12,.16,sin(6.*theta));
    vec3 fan=mix(vec3(.006,.01,.021),vec3(.061,.096,.16),blades);
    fan*=.58+.42*smoothstep(.006,.006+edge,abs(mod(rotor.x,.09)-.045));
    float mask=smoothstep(.08,.12,radius)*(1.-smoothstep(.39,.46,radius));
    col=mix(col,fan,mask*(1.-smoothstep(.035,.11,edge)));
    col+=vec3(.026,.24,.3)*(1.-smoothstep(.008,.008+edge,abs(radius-.46)));
  }
  float status=smoothstep(.3,.36,height)*(1.-smoothstep(.36,.4,height));
  col+=vec3(1.,.31,.055)*status*(.56+.4*sin(time*fanSpeed*1.7))*
    (1.-smoothstep(.12,.15,abs(abs(deck.x)-.86)))*step(1.1,abs(deck.y));
  #elif defined(SACKS)
  col+=base*.23+vec3(.035,.055,.094)*pow(1.-max(0.,dot(normal,eye)),2.);
  #elif defined(CABINET)
  col=mix(col,vec3(dot(col,vec3(.25,.62,.13))),.36)+base*.076;
  col.r+=smoothstep(.22,.45,base.r-base.g)*.31;
  #elif defined(BIN)
  col*=vec3(.88,.72,.76);
  #else
  // Remaining props (dish, duct, bin, parcels): a cool skylight rim on upward faces.
  col+=vec3(.022,.042,.08)*pow(1.-max(0.,dot(normal,eye)),3.)*max(normal.y,0.);
  #endif
  gl_FragColor=vec4(fog(col),1.);
}`

/**
 * Soft contact shadow sharing the batch's instance transforms. Vending
 * machines and kiosks also cast a shallow pool of display light beyond the
 * front of the cabinet. Must be the batch's first child.
 */
function footprint(
  batch: T.InstancedMesh,
  name: PropModel,
  size: T.Vector3,
  uniforms: Record<string, T.IUniform>,
) {
  const litDisplay = name === 'vending' || name === 'kiosk'
  // Half extents of the fully dark core, in effect-space metres.
  const half = new T.Vector2(size.x, size.z).multiplyScalar(0.44)
  if (name === 'dish') half.multiplyScalar(0.6)
  if (name === 'shelter') half.set(1.25, 0.55)
  // The plane extends 0.5 m past the core for the soft edge, and lifts
  // 12 mm off the ground. The shelter shadow is centred 0.65 m behind its origin.
  const surface = new T.PlaneGeometry(
    litDisplay ? 3 : half.x * 2 + 1,
    litDisplay ? 3.6 : half.y * 2 + 1,
  )
    .rotateX(-Math.PI / 2)
    .translate(0, 0.012, litDisplay ? 1 : name === 'shelter' ? -0.65 : 0)
  const material = new T.ShaderMaterial({
    defines: {
      ...(litDisplay ? { DISPLAY: 1 } : {}),
      ...(rooftop.has(name) ? { RIGID_GRADE: 1 } : { NATURAL_TERRAIN: 1 }),
    },
    uniforms: {
      ...uniforms,
      extent: { value: half },
      offset: { value: name === 'shelter' ? -0.65 : 0 },
    },
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    vertexShader: `
      varying vec2 local;
      varying float coverage;
      uniform vec3 detailEye;
      uniform float scaleFactor,modelEnd,detailFadeStart;
      void main(){
        coverage=1.-smoothstep(modelEnd*detailFadeStart,modelEnd,distance(detailEye,instanceMatrix[3].xyz));
        local=position.xz;
        vec4 p=instanceMatrix*vec4(position*scaleFactor,1.);
        #ifndef RIGID_GRADE
        // Leave the soft shadow and display spill on the pavement under the slab.
        p.y=${sidewalkTop.toFixed(5)}+position.y*scaleFactor;
        #endif
        gl_Position=projectionMatrix*viewMatrix*p;
      }`,
    fragmentShader: `
      varying float coverage;
      uniform vec2 extent;
      uniform float offset;
      varying vec2 local;
      void main(){
        vec2 outside=max(abs(local-vec2(0.,offset))-extent,0.);
        #ifdef DISPLAY
        float glow=exp(-dot(local*vec2(1.55, .76),local*vec2(1.55,.76)))*smoothstep(.35,.91,local.y);
        #else

        float glow=0.;
        #endif
        float shadow=.77*(1.-smoothstep(.02,.42,length(outside)));
        gl_FragColor=vec4(vec3(.008,.15,.23)*glow,(shadow+.62*glow)*coverage);
      }`,
  })
  const plane = new T.InstancedMesh(surface, material, batch.instanceMatrix.count)
  plane.instanceMatrix = batch.instanceMatrix
  plane.frustumCulled = false
  batch.add(plane)
  return plane
}

/** Cast concrete support with a metal rim. The buried skirt reaches below the steepest crossfall. */
function slab(
  batch: T.InstancedMesh,
  base: T.Box3,
  uniforms: Record<string, T.IUniform>,
  lighting: string,
) {
  const size = base.getSize(new T.Vector3()),
    center = base.getCenter(new T.Vector3())
  const depth = (size.x + size.z) * worldgen.relief.max_grade + 0.02
  const geometry = new T.BoxGeometry(size.x, depth, size.z).translate(
    center.x,
    -depth / 2,
    center.z,
  )
  geometry.computeBoundingBox()
  const material = new T.ShaderMaterial({
    uniforms,
    vertexShader: `
   #define RIGID_GRADE
   uniform float scaleFactor;
   varying vec3 P;
   varying float drop;
   void main(){
     P=(instanceMatrix*vec4(position*scaleFactor,1.)).xyz;
     // Avoid coplanar faces where the whole base sits on level paving.
     if(abs(instanceMatrix[3].y-${sidewalkTop.toFixed(5)})<.0001) P.y-=.002;
     drop=-position.y*scaleFactor;
     gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
   }`,
    fragmentShader:
      lighting +
      `
    varying float drop;
    uniform float modelEnd;
    ${detailFade}
    void main(){
      fadeDetail(modelEnd);
      float rim=1.-smoothstep(.028,.035,drop);
      float grain=fract(sin(dot(floor(P.xy*72.+P.z*53.),vec2(12.9898,78.233)))*43758.5453);
      gl_FragColor=vec4(fog(vec3(.026,.032,.049)*(.65+.4*grain+rim)*ambientScale),1.);
    }`,
  })
  const mesh = new T.InstancedMesh(geometry, material, batch.instanceMatrix.count)
  mesh.instanceMatrix = batch.instanceMatrix
  mesh.frustumCulled = false
  batch.add(mesh)
}

/** A transparent latitude-longitude grid that spins and bobs above the kiosk projector. */
function globe(batch: T.InstancedMesh, uniforms: Record<string, T.IUniform>) {
  const material = new T.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    vertexShader: `
      uniform float time;
      #define RIGID_GRADE
      uniform vec4 orbMotion;
      uniform vec3 orbShape;
      uniform vec3 detailEye;
      varying vec2 grid;
      varying float fade;
      void main(){
        grid=uv*vec2(12.,7.)+vec2(time*orbMotion.x,0.);
        vec3 p=position*orbShape.x+vec3(0.,orbShape.y+orbShape.z*sin(time*orbMotion.y),0.);
        vec4 world=instanceMatrix*vec4(p,1.);
        fade=1.-smoothstep(orbMotion.z,orbMotion.w,distance(detailEye,world.xyz));
        gl_Position=projectionMatrix*viewMatrix*world;
      }`,
    fragmentShader: `
      varying vec2 grid;
      varying float fade;
      void main(){
        vec2 edge=abs(fract(grid+.5)-.5);
        vec2 line=1.-smoothstep(vec2(.012),vec2(.03)+fwidth(grid),edge);
        float strength=.018+max(line.x,line.y)*.48;
        gl_FragColor=vec4(.035,1.4,2.1,strength*fade);
      }`,
  })
  const orb = new T.InstancedMesh(
    new T.SphereGeometry(1, 28, 16),
    material,
    batch.instanceMatrix.count,
  )
  orb.instanceMatrix = batch.instanceMatrix
  orb.frustumCulled = false
  batch.add(orb)
  return orb
}

/**
 * Instanced GLB props placed around the player. Each GLB contains a single
 * indexed primitive with its front along +Z. Placements are rebuilt when the
 * world's cells change and batches refill whenever the eye moves `model_step`.
 */
export class Furnishings {
  readonly roofs = new RoofSet()
  /** World positions of each cooling unit's fan deck, where the mist plumes rise. */
  coolingOutlets: (T.Vector3 & { seedHeight: number })[] = []
  /** Optional hook to compile each batch before it joins the scene. */
  prepare?: (mesh: T.InstancedMesh) => Promise<unknown>
  /** Resolves once every model has loaded and joined the scene. */
  readonly ready: Promise<void[]>

  private bases = new Map<PropModel, T.Box3>()
  private placements = new Map(propNames.map((name) => [name, [] as T.Matrix4[]]))
  private batches = new Map<PropModel, T.InstancedMesh<T.BufferGeometry, T.ShaderMaterial>>()
  private selection = new Map<PropModel, { visible: StaticInstances; bounds: T.Box3 }>()
  /** Models that have been drawn at least once, so their textures are on the GPU. */
  private drawn = new Set<PropModel>()
  /**
   * Largest reach of any model from its origin, in metres. Pads the refill
   * radius so the furthest vertex still draws when its base is outside the fade.
   */
  private modelRadius = 0
  /** Bounding box diagonal of each model in effect-space metres. */
  private sizes = new Map<PropModel, number>()
  /** Uniforms refreshed from the scenery settings. */
  private live = {
    faultyMachine: { value: new T.Vector3(1e6, 0, 1e6) },
    modelEnd: { value: visibility.model_end },
    orbShape: { value: new T.Vector3() },
    orbMotion: { value: new T.Vector4() },
  }
  /** Eye at the last refill. x = Infinity forces the next refill. */
  private lastEye = new T.Vector3(Infinity, 0, 0)
  /** Cell map the placements were built from. */
  private cells?: World['cells']
  private reservedRoofs?: ReadonlySet<string>

  constructor(
    scene: T.Scene,
    uniforms: Record<string, T.IUniform>,
    lighting: string,
    texturesReady: Promise<void>,
    shadows: CityShadows,
  ) {
    this.ready = this.loadModels(scene, uniforms, lighting, texturesReady, shadows)
    this.ready.catch((error) => console.warn('City model unavailable', error))
  }

  /** Force texture uploads and a refill after the WebGL context is restored. */
  restoreGraphics() {
    this.drawn.clear()
    this.lastEye.x = Infinity
  }

  /** Apply model scales and hologram settings, then rebuild placements. */
  refreshScenery() {
    this.live.modelEnd.value = visibility.model_end
    this.live.orbShape.value.set(hologram.radius, hologram.height, hologram.bob_amplitude)
    this.live.orbMotion.value.set(
      hologram.grid_cells_per_second,
      hologram.bob_radians_per_second,
      hologram.fade_start,
      hologram.fade_end,
    )
    this.modelRadius = 0
    for (const [name, batch] of this.batches) {
      const ratio = scenery.model_scale[name] / effectSpace[name]
      batch.material.uniforms.scaleFactor.value = ratio
      // The footprint and hologram share the model's instance stream.
      // Include their shader transforms in the local culling bounds.
      const { bounds } = this.selection.get(name)!
      const plane = (batch.children[0] as T.Mesh).geometry
      if (!plane.boundingBox) plane.computeBoundingBox()
      bounds.copy(batch.geometry.boundingBox!).union(plane.boundingBox!)
      if (this.bases.has(name)) {
        const pad = batch.children.at(-1) as T.Mesh
        bounds.union(pad.geometry.boundingBox!)
      }
      bounds.min.multiplyScalar(ratio)
      bounds.max.multiplyScalar(ratio)
      if (name === 'kiosk') {
        const reach = hologram.radius + Math.abs(hologram.bob_amplitude)
        bounds.expandByPoint(
          new T.Vector3(-hologram.radius, hologram.height - reach, -hologram.radius),
        )
        bounds.expandByPoint(
          new T.Vector3(hologram.radius, hologram.height + reach, hologram.radius),
        )
        this.modelRadius = Math.max(this.modelRadius, Math.abs(hologram.height) + reach)
      }
      this.modelRadius = Math.max(this.modelRadius, this.sizes.get(name)! * ratio)
    }
    this.lastEye.x = Infinity
    this.cells = undefined
  }

  private async loadModels(
    scene: T.Scene,
    uniforms: Record<string, T.IUniform>,
    lighting: string,
    texturesReady: Promise<void>,
    shadows: CityShadows,
  ) {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js')
    // Give the surface textures the connection before requesting optional props.
    await texturesReady
    const loader = new GLTFLoader()
    const load = async (name: PropModel) => {
      const scale = effectSpace[name]
      const { scene: asset } = await loader.loadAsync(modelUrls[name])
      const mesh = asset.children[0] as T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>
      const { geometry: original, material } = mesh
      // Stand the model on y = 0 in effect space.
      original.computeBoundingBox()
      original.translate(0, -original.boundingBox!.min.y, 0)
      original.scale(scale, scale, scale)
      const size = original.boundingBox!.getSize(new T.Vector3())
      this.sizes.set(name, size.length())
      refineProp(original)
      const geometry = addStreetHardware(name, original)
      geometry.computeTangents()

      const shader = new T.ShaderMaterial({
        defines: {
          [name.toUpperCase()]: 1,
          ...(geometry === original ? {} : { STREET_HARDWARE: 1 }),
        },
        uniforms: {
          ...uniforms,
          ...this.live,
          scaleFactor: { value: 1 },
          streetPrint: { value: streetPrint() },
          paint: { value: material.map },
          relief: { value: material.normalMap },
          finish: { value: material.metalnessMap },
        },
        vertexShader,
        fragmentShader: lighting + shadowShader + finish + detailFade + fragmentShader,
      })
      const batch = new T.InstancedMesh(geometry, shader, batchCapacity)
      batch.count = 0
      batch.name = name
      batch.frustumCulled = false
      batch.onAfterRender = () => {
        if (batch.count) this.drawn.add(name)
      }
      footprint(batch, name, size, shader.uniforms)
      if (name === 'kiosk') globe(batch, shader.uniforms)
      if (!rooftop.has(name) && !loose.has(name)) {
        const base = propBase(geometry)
        this.bases.set(name, base)
        slab(batch, base, shader.uniforms, lighting)
      }
      if (this.prepare) await this.prepare(batch)

      this.batches.set(name, batch)
      const visible = new StaticInstances(batch)
      this.selection.set(name, { visible, bounds: new T.Box3() })
      scene.add(batch)
      shadows.addCasters(scene, batch, visible)
      this.refreshScenery()
    }
    return Promise.all(propNames.map(load))
  }

  /**
   * Rebuild placements when the world's cells change, then refill each
   * batch with the placements within reach once the eye has moved far enough.
   */
  update(world: World, eye: T.Vector3, reservedRoofs?: ReadonlySet<string>) {
    const { model_end: modelEnd, model_step: modelStep } = visibility
    if (this.cells !== world.cells || this.reservedRoofs !== reservedRoofs) {
      this.reservedRoofs = reservedRoofs
      this.cells = world.cells
      const site = lastStop(world)
      if (site) this.live.faultyMachine.value.copy(site.vending)
      else this.live.faultyMachine.value.setScalar(1e6)
      this.placeModels(world)
      this.lastEye.x = Infinity
    }
    if (this.lastEye.distanceToSquared(eye) < modelStep ** 2) return
    this.lastEye.copy(eye)
    this.refill(eye, (modelEnd + modelStep + this.modelRadius) ** 2)
  }

  /** Collect every prop placement in the cells within reach of the world centre. */
  private placeModels(world: World) {
    const { model_end: modelEnd, model_step: modelStep } = visibility
    this.coolingOutlets = []
    this.roofs.reset()
    for (const list of this.placements.values()) list.length = 0
    // Reserved pavement areas in the current cell, including props placed so far.
    let roofDatum = 0
    let occupied: ReturnType<typeof footways>
    const put = (name: PropModel, x: number, y: number, z: number, angle: number) => {
      const matrix = new T.Matrix4().makeRotationY(angle).setPosition(x, y, z)
      const box = this.batches.get(name)?.geometry.boundingBox
      if (y === sidewalkTop && box) {
        // Keep pavement props clear of each other and of reserved footways.
        const bounds = box.clone()
        bounds.min.multiplyScalar(scenery.model_scale[name] / effectSpace[name])
        bounds.max.multiplyScalar(scenery.model_scale[name] / effectSpace[name])
        bounds.applyMatrix4(matrix)
        const orb = name === 'kiosk' ? hologram.radius : 0
        const halfWidth = Math.max(orb, bounds.max.x - x, x - bounds.min.x),
          halfDepth = Math.max(orb, bounds.max.z - z, z - bounds.min.z)
        if (name !== 'shelter' && !clear(occupied, x, z, halfWidth, halfDepth)) return
        occupied.push({ x, z, w: halfWidth, d: halfDepth })
        const scale = scenery.model_scale[name] / effectSpace[name]
        const base = this.bases.get(name)
        if (base) standOnSlab(matrix, base, scale)
        if (name === 'shelter') this.roofs.model(box, matrix, scale)
        else if (loose.has(name)) restOnPaving(matrix, this.batches.get(name)!.geometry, scale)
      } else if (rooftop.has(name)) {
        matrix.elements[13] += roofDatum - streetElevation(x, z)
      }
      this.placements.get(name)!.push(matrix)
      if (name === 'cooling' && box) {
        // Fan deck centre in the cooling GLB's effect space (see the COOLING shader).
        const scale = scenery.model_scale.cooling / effectSpace.cooling
        const outlet = new T.Vector3(0.1, box.max.y, -0.07)
          .multiplyScalar(scale)
          .applyMatrix4(matrix)
        outlet.y += streetElevation(x, z) - streetElevation(outlet.x, outlet.z)
        this.coolingOutlets.push(Object.assign(outlet, { seedHeight: y + box.max.y * scale }))
      }
    }

    const reach = Math.ceil((modelEnd + modelStep + this.modelRadius) / chunkSize) + 1
    for (const cell of world.cells.values()) {
      if (Math.abs(cell.i - world.center.x) > reach || Math.abs(cell.j - world.center.z) > reach)
        continue
      occupied = footways(cell).slice()
      // Only true roadside plot edges have a pavement. Chunk seams do not.
      for (const [x, z, X, Z] of cell.plots) {
        const shelter = clearShelterAt(x, z, X, Z, cell)
        if (shelter) put('shelter', shelter.x, shelter.y, shelter.z, -Math.PI / 2)
        const kiosk = clearKioskAt(x, z, X, Z, cell)
        if (kiosk) put('kiosk', kiosk.x, kiosk.y, kiosk.z, Math.PI)
      }
      for (const [i, { seed, box, id }] of cell.blocks.entries()) {
        const { min, max } = box
        const width = max.x - min.x,
          depth = max.z - min.z
        if (min.y === 0) roofDatum = streetElevation((min.x + max.x) / 2, (min.z + max.z) / 2)
        kerbProps(cell.blocks[i], put)
        // Sections are contiguous. Only the top one has an unobstructed roof.
        if (
          this.reservedRoofs?.has(id) ||
          cell.blocks[i + 1]?.id === id ||
          Math.min(width, depth) < 9
        )
          continue
        const yaw = ((seed % 4) * Math.PI) / 2
        // Leave the pavilion's benches and front opening clear of plant.
        const terrace = refuges(cell).some((refuge) => refuge.roof && refuge.seed === seed)
        if (!terrace || width > 17) put('cooling', max.x - 2, max.y, max.z - 2, yaw)
        if (width > (terrace ? 24 : 15) && seed % 2 === 0)
          put('cooling', max.x - 5.25, max.y, max.z - 2, yaw)
        if ((!terrace || width > 17) && seed % 3 === 1)
          put('dish', min.x + 2, max.y, max.z - 2, -0.5)
        if (seed % 5 >= 2) put('duct', max.x - 2, max.y, min.z + 2, Math.PI / 2)
      }
    }
  }

  /** Copy placements within `reachSquared` of the eye into each shared snapshot. */
  private refill(eye: T.Vector3, reachSquared: number) {
    for (const [name, batch] of this.batches) {
      const placements = this.placements.get(name)!
      const hidden = batch.count > 0 && !batch.visible
      batch.count = 0
      for (const matrix of placements) {
        if (instancePosition.setFromMatrixPosition(matrix).distanceToSquared(eye) > reachSquared)
          continue
        batch.setMatrixAt(batch.count++, matrix)
        if (batch.count === batch.instanceMatrix.count) break
      }
      const { visible, bounds } = this.selection.get(name)!
      batch.visible = !hidden && batch.count > 0
      visible.capture(bounds)
      // compileAsync alone does not upload all GLB textures. Submit each
      // nonempty batch once before culling, so a turn cannot trigger its
      // first GPU upload long after the rest of the street is ready.
      if (!this.drawn.has(name)) uploadInstances(batch.instanceMatrix, batch.count)
    }
  }

  /** Cull each drawn batch against the camera volumes and sync its overlays' counts. */
  filter(view: CameraVolumes, eye: T.Vector3) {
    for (const [name, batch] of this.batches) {
      // Culling always sets count to zero. A populated batch can also
      // be explicitly hidden, independently of the camera.
      if (!batch.visible && batch.count > 0) continue
      const end =
        name === 'kiosk' ? Math.max(hologram.fade_end, visibility.model_end) : visibility.model_end
      if (this.drawn.has(name)) this.selection.get(name)!.visible.filter(view, eye, end)
      for (const overlay of batch.children as T.InstancedMesh[]) overlay.count = batch.count
    }
  }
}
