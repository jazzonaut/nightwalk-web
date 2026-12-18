import { refineProp } from './refineProp.ts'
import { sidewalkTop } from '../core/crosswalks.ts'
import { castCityShadow, shadowShader } from './shadows.ts'
import detailFade from './shaders/detail-fade.glsl?raw'
import finish from './shaders/finish.glsl?raw'
import * as T from 'three'
import type { World } from '../core/world.ts'

import { uploadInstances } from './batch.ts'
import { StaticInstances, type CameraVolumes } from './visibility.ts'
import vending from './models/vending.glb?url'
import cooling from './models/cooling.glb?url'
import shelter from './models/shelter.glb?url'
import { ceiling } from '../core/motorways.ts'
import kiosk from './models/kiosk.glb?url'
import cabinet from './models/cabinet.glb?url'
import dish from './models/dish.glb?url'
import duct from './models/duct.glb?url'
import bin from './models/bin.glb?url'
import parcels from './models/parcels.glb?url'
import sacks from './models/sacks.glb?url'
import { kerbProps } from '../core/obstacles.ts'
import { modelEffects, scenery } from '../core/config.ts'
import { chunkSize } from '../core/roads.ts'
import { refuges } from '../core/refuges.ts'
import { footways, clear } from '../core/reservations.ts'
import { shelterAt } from './places.ts'

const { visibility, hologram } = scenery
type Model = keyof typeof scenery.model_scale
// Fixed GLB-to-effect coordinates for the painted screens and footprint masks
// below. The scene scale cancels this transform at draw time. Deriving it from
// the saved settings would shift the masks after exporting and reloading.
const effectSpace = modelEffects.glb_to_effect_space
const models: Record<Model, string> = {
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
const names = Object.keys(models) as Model[]

const vertexShader = `
attribute vec4 tangent;
uniform float scaleFactor;
varying vec3 P,N,U,B,local;
varying vec2 st;
varying float height;
void main(){
  local=position;
  st=uv;
  height=position.y;
  P=(instanceMatrix*vec4(position*scaleFactor,1.)).xyz;
  N=mat3(instanceMatrix)*normal;
  U=mat3(instanceMatrix)*tangent.xyz;
  B=cross(N,U)*tangent.w;
  gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
}`

const fragment = `
uniform sampler2D paint,relief,finish;
uniform float modelEnd;
uniform float fanSpeed;
varying vec3 N,U,B,local;
varying vec2 st;
varying float height;
void main(){
  vec3 base=texture2D(paint,st).rgb;
  vec3 normal=normalize(mat3(U,B,N)*(texture2D(relief,st).xyz*2.-1.));
  vec2 metal=texture2D(finish,st).gb;
  fadeDetail(modelEnd);
  vec3 eye=normalize(cameraPosition-P);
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
  col+=base*(.14+screen*.87);
  #elif defined(KIOSK)
  float glass=smoothstep(.06,.28,min(base.g,base.b)-base.r);
  vec2 p=local.xy-vec2(0.,1.95);
  float ring=abs(length(p)-.26);
  float sweep=fract(height*.69-time*.35);
  float pattern=1.-smoothstep(.006,.018,min(ring,min(abs(p.x),abs(p.y))));
  col+=base*(.22+glass*(.13+1.9*pattern+.56*pow(sweep,9.)));
  #elif defined(SHELTER)
  float map=smoothstep(.19,.5,min(base.r,base.g));
  col+=base*(.17+map*1.55);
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
  col+=base*.22;
  col.r+=smoothstep(.22,.45,base.r-base.g)*.58;
  #else
  // Cool skylight catches the rims of the fan shrouds and exposed pipes.
  col+=vec3(.022,.042,.08)*pow(1.-max(0.,dot(normal,eye)),3.)*max(normal.y,0.);
  #endif
  gl_FragColor=vec4(fog(col),1.);
}`

// Share the model transforms with a soft contact shadow. On the sidewalk
// the lit display also casts a shallow pool beyond the front of the cabinet.
function footprint(
  batch: T.InstancedMesh,
  name: Model,
  size: T.Vector3,
  uniforms: Record<string, T.IUniform>,
) {
  const litDisplay = name === 'vending' || name === 'kiosk'
  const half = new T.Vector2(size.x, size.z).multiplyScalar(0.44)
  if (name === 'dish') half.multiplyScalar(0.6)
  if (name === 'shelter') half.set(1.25, 0.55)
  const surface = new T.PlaneGeometry(
    litDisplay ? 3 : half.x * 2 + 1,
    litDisplay ? 3.6 : half.y * 2 + 1,
  )
    .rotateX(-Math.PI / 2)
    .translate(0, 0.012, litDisplay ? 1 : name === 'shelter' ? -0.65 : 0)
  const material = new T.ShaderMaterial({
    defines: litDisplay ? { DISPLAY: 1 } : {},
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
        gl_Position=projectionMatrix*viewMatrix*instanceMatrix*vec4(position*scaleFactor,1.);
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

// A transparent latitude grid rotates above the projector, sharing its transforms.
function globe(batch: T.InstancedMesh, uniforms: Record<string, T.IUniform>) {
  const material = new T.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    vertexShader: `
      uniform float time;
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
        float strength=.055+max(line.x,line.y)*.82;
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

// Each GLB contains a single indexed primitive with its front along +Z.
export class Furnishings {
  coolingOutlets: T.Vector3[] = []
  private placements = new Map(names.map((name) => [name, [] as T.Matrix4[]]))
  private batches = new Map<Model, T.InstancedMesh<T.BufferGeometry, T.ShaderMaterial>>()
  private selection = new Map<
    Model,
    { visible: StaticInstances; shadow: T.InstancedMesh; bounds: T.Box3 }
  >()
  private drawn = new Set<Model>()
  restoreGraphics() {
    this.drawn.clear()
    this.lastEye.x = Infinity
  }
  // Include the furthest model vertex even when its base is outside the fade.
  private modelRadius = 0
  private sizes = new Map<Model, number>()
  private live = {
    modelEnd: { value: visibility.model_end },
    orbShape: { value: new T.Vector3() },
    orbMotion: { value: new T.Vector4() },
  }
  refreshScenery() {
    const h = hologram
    this.live.modelEnd.value = visibility.model_end
    this.live.orbShape.value.set(h.radius, h.height, h.bob_amplitude)
    this.live.orbMotion.value.set(
      h.grid_cells_per_second,
      h.bob_radians_per_second,
      h.fade_start,
      h.fade_end,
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
      bounds.min.multiplyScalar(ratio)
      bounds.max.multiplyScalar(ratio)
      if (name === 'kiosk') {
        const reach = h.radius + Math.abs(h.bob_amplitude)
        bounds.expandByPoint(new T.Vector3(-h.radius, h.height - reach, -h.radius))
        bounds.expandByPoint(new T.Vector3(h.radius, h.height + reach, h.radius))
        this.modelRadius = Math.max(this.modelRadius, Math.abs(h.height) + reach)
      }
      this.modelRadius = Math.max(this.modelRadius, this.sizes.get(name)! * ratio)
    }
    this.lastEye.x = Infinity
    this.cells = undefined
  }
  private lastEye = new T.Vector3(Infinity, 0, 0)
  private cells?: World['cells']
  prepare?: (mesh: T.InstancedMesh) => Promise<unknown>
  readonly ready: Promise<void[]>
  constructor(
    scene: T.Scene,
    uniforms: Record<string, T.IUniform>,
    lighting: string,
    texturesReady: Promise<void>,
  ) {
    this.ready = this.loadModels(scene, uniforms, lighting, texturesReady)
    this.ready.catch((error) => console.warn('City model unavailable', error))
  }
  private async loadModels(
    scene: T.Scene,
    uniforms: Record<string, T.IUniform>,
    lighting: string,
    texturesReady: Promise<void>,
  ) {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js')
    // Give the surface textures the connection before requesting optional props.
    await texturesReady
    const loader = new GLTFLoader()
    const load = async (name: Model) => {
      const url = models[name],
        scale = effectSpace[name]
      const { scene: asset } = await loader.loadAsync(url)
      const mesh = asset.children[0] as T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>
      const { geometry, material } = mesh
      geometry.computeBoundingBox()
      geometry.translate(0, -geometry.boundingBox!.min.y, 0)
      geometry.scale(scale, scale, scale)
      const size = geometry.boundingBox!.getSize(new T.Vector3())
      this.sizes.set(name, size.length())
      refineProp(geometry)
      geometry.computeTangents()
      const shader = new T.ShaderMaterial({
        defines: { [name.toUpperCase()]: 1 },
        uniforms: {
          ...uniforms,
          ...this.live,
          scaleFactor: { value: 1 },
          paint: { value: material.map },
          relief: { value: material.normalMap },
          finish: { value: material.metalnessMap },
        },
        vertexShader,
        fragmentShader: lighting + shadowShader + finish + detailFade + fragment,
      })
      const batch = new T.InstancedMesh(geometry, shader, 128)
      batch.count = 0
      batch.name = name
      batch.frustumCulled = false
      batch.onAfterRender = () => {
        if (batch.count) this.drawn.add(name)
      }
      // The sun can see objects behind both cameras.
      const shadow = new T.InstancedMesh(geometry, shader, batch.instanceMatrix.count)
      shadow.layers.disable(0)
      castCityShadow(shadow)
      shadow.frustumCulled = false
      shadow.count = 0
      footprint(batch, name, size, shader.uniforms)
      if (name === 'kiosk') globe(batch, shader.uniforms)
      if (this.prepare) await this.prepare(batch)
      this.batches.set(name, batch)
      this.selection.set(name, {
        visible: new StaticInstances(batch),
        shadow,
        bounds: new T.Box3(),
      })
      scene.add(batch, shadow)
      this.refreshScenery()
    }
    return Promise.all(names.map(load))
  }
  update(world: World, eye: T.Vector3) {
    const { model_end: modelEnd, model_step: modelStep } = visibility
    if (this.cells !== world.cells) {
      this.cells = world.cells
      this.coolingOutlets = []
      for (const list of this.placements.values()) list.length = 0
      let occupied: ReturnType<typeof footways>
      const put = (name: Model, x: number, y: number, z: number, angle: number) => {
        const matrix = new T.Matrix4().makeRotationY(angle).setPosition(x, y, z)
        const box = this.batches.get(name)?.geometry.boundingBox
        if (y === sidewalkTop && box) {
          const bounds = box.clone()
          bounds.min.multiplyScalar(scenery.model_scale[name] / effectSpace[name])
          bounds.max.multiplyScalar(scenery.model_scale[name] / effectSpace[name])
          bounds.applyMatrix4(matrix)
          const orb = name === 'kiosk' ? hologram.radius : 0
          const w = Math.max(orb, bounds.max.x - x, x - bounds.min.x),
            d = Math.max(orb, bounds.max.z - z, z - bounds.min.z)
          if (name !== 'shelter' && !clear(occupied, x, z, w, d)) return
          occupied.push({ x, z, w, d })
        }
        this.placements.get(name)!.push(matrix)
        if (name === 'cooling' && box) {
          const scale = scenery.model_scale.cooling / effectSpace.cooling
          this.coolingOutlets.push(
            new T.Vector3(0.1, box.max.y, -0.07).multiplyScalar(scale).applyMatrix4(matrix),
          )
        }
      }
      const cells = Math.ceil((modelEnd + modelStep + this.modelRadius) / chunkSize) + 1
      for (const cell of world.cells.values()) {
        if (Math.abs(cell.i - world.center.x) > cells || Math.abs(cell.j - world.center.z) > cells)
          continue
        occupied = footways(cell).slice()
        // Only true roadside plot edges have a pavement. Chunk seams do not.
        for (const [x, z, X, Z] of cell.plots) {
          const w = X - x,
            d = Z - z
          const shelter = shelterAt(x, z, X, Z, cell)
          if (shelter) put('shelter', shelter.x, shelter.y, shelter.z, -Math.PI / 2)
          if (
            z % chunkSize !== 0 &&
            d >= 10 &&
            w >= 16 &&
            cell.chunkSeed % 4 < 2 &&
            ceiling(cell.corridor, x, z, X, z + 3) > 5
          )
            put('kiosk', x + w * 0.71, sidewalkTop, z + 1.15, Math.PI)
        }
        for (const [i, { seed, box, id }] of cell.blocks.entries()) {
          const { min, max } = box
          const w = max.x - min.x,
            d = max.z - min.z
          kerbProps(cell.blocks[i], put)
          // Sections are contiguous. Only the top one has an unobstructed roof.
          if (cell.blocks[i + 1]?.id === id || Math.min(w, d) < 9) continue
          const yaw = ((seed % 4) * Math.PI) / 2
          // Leave the pavilion's benches and front opening clear of plant.
          const terrace = refuges(cell).some((r) => r.roof && r.seed === seed)
          if (!terrace || w > 17) put('cooling', max.x - 2, max.y, max.z - 2, yaw)
          if (w > (terrace ? 24 : 15) && seed % 2 === 0)
            put('cooling', max.x - 5.25, max.y, max.z - 2, yaw)
          if ((!terrace || w > 17) && seed % 3 === 1) put('dish', min.x + 2, max.y, max.z - 2, -0.5)
          if (seed % 5 >= 2) put('duct', max.x - 2, max.y, min.z + 2, Math.PI / 2)
        }
      }
      this.lastEye.x = Infinity
    }
    if (this.lastEye.distanceToSquared(eye) < modelStep ** 2) return
    this.lastEye.copy(eye)
    const p = new T.Vector3()
    for (const [name, batch] of this.batches) {
      const placements = this.placements.get(name)!
      const hidden = batch.count > 0 && !batch.visible
      batch.count = 0
      for (const matrix of placements) {
        if (
          p.setFromMatrixPosition(matrix).distanceToSquared(eye) >
          (modelEnd + modelStep + this.modelRadius) ** 2
        )
          continue
        batch.setMatrixAt(batch.count++, matrix)
        if (batch.count === batch.instanceMatrix.count) break
      }
      const { visible, shadow, bounds } = this.selection.get(name)!
      batch.visible = !hidden && batch.count > 0
      shadow.count = batch.count
      shadow.visible = batch.count > 0
      shadow.instanceMatrix.array.set(batch.instanceMatrix.array.subarray(0, batch.count * 16))
      uploadInstances(shadow.instanceMatrix, shadow.count)
      visible.capture(bounds)
      // compileAsync alone does not upload all GLB textures. Submit each
      // nonempty batch once before culling, so a turn cannot trigger its
      // first GPU upload long after the rest of the street is ready.
      if (!this.drawn.has(name)) uploadInstances(batch.instanceMatrix, batch.count)
    }
  }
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
