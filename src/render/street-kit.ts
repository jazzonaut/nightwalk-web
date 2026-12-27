// Shared instanced kit for opaque street scenery: boxes and bars in one batch, round fittings
// in a second batch and optional gutter runoff. Per-instance tags select a stencil, texture or
// perforated finish in one shared shader.

import * as T from 'three'

import { scenery } from '../core/config.ts'
import { Batch, captureRun, uploadInstances } from './batch.ts'
import { Runoff } from './runoff.ts'
import { shadowShader } from './shadows.ts'
import { StaticInstances } from './visibility.ts'
import bevelShader from './shaders/bevel.glsl?raw'
import { cafeShader } from './night-owl-light.ts'
import stockShader from './shaders/stock.glsl?raw'
import finish from './shaders/finish.glsl?raw'
import fade from './shaders/detail-fade.glsl?raw'

/** One ceiling light per structural truss. The shader uses the same UV subdivisions. */
export const bridgeTrusses = 10

export const V = T.Vector3

/** Shared palette. The kit compares by identity: `wood` switches untagged parts to timber. */
export const iron = new T.Color('#34374a'),
  wood = new T.Color('#694334'),
  concrete = new T.Color('#535467'),
  amber = new T.Color(1.7, 0.76, 0.24),
  teal = new T.Color(0.08, 0.78, 0.91)

/** Preserve the original Blue Hour and Kissa tags. Later signs follow the other street details. */
export const cafeTags = [1, 2, 29, 30, 31, 32, 33, 34] as const

/** Detail tags for a sign pier stencil and a perforated net. */
export const signPier = 3,
  net = 4

/** Detail tag for plain timber. Applied automatically to untagged `wood` parts. */
const timberTag = 6

// Metres of displacement per unit of wind at the loose end of a curtain or plant.
const sway = [0.019, 0.011] as const
const maxSway = sway[0] + sway[1]

/**
 * Batch of street scenery with a per-instance `spec` attribute: x is the detail tag and y the
 * fade range in metres. Tags read by the shader:
 * - 0 plain lit surface; 6 timber; 24 timber bridge deck with lamp pools; 28 covered walk soffit
 * - 1-2 and 29-34 lettered panels (`cafeTags`); 3 sign pier stencil; 4 perforated net
 * - 7-10 broadsides; 11 curtain and 25 planter (both sway in the wind); 12 blinking lamp
 * - 13-20, 26-27 wayfinding rows; 21-23 board rows
 */
export class StreetKit extends Batch {
  /** Absolute base in metres for a rigid assembly. Negative selects the ordinary grade. */
  datum = -1

  /** Per-box `spec` (tag, fade range, assembly base). */
  readonly details: T.InstancedBufferAttribute

  /** Fade range in metres stamped on every part added from now on. */
  range = scenery.visibility.facade_end

  /** Cylinders, tubes and other round fittings, sharing this batch's material. */
  readonly rounds: Batch

  /** Maximum displacement in metres for conservative camera bounds. */
  private readonly windReach: number

  readonly visibleRounds: StaticInstances

  // The finer mesh is allocated only by kits that actually build shop windows.
  private merchandise?: { mesh: Batch; spec: T.InstancedBufferAttribute; visible: StaticInstances }
  private roundSpec: T.InstancedBufferAttribute
  private transformPart = new T.Matrix4()
  private partScale = new T.Vector3()
  private drops?: Runoff

  constructor(
    private readonly scene: T.Scene,
    atmosphereShader: string,
    uniforms: Record<string, T.IUniform>,
    capacity: number,
  ) {
    const geometry = new T.BoxGeometry()
    const details = new T.InstancedBufferAttribute(new Float32Array(capacity * 3), 3)
    geometry.setAttribute('spec', details)
    super(
      scene,
      geometry,
      1,
      capacity,
      new T.ShaderMaterial({
        uniforms,
        vertexShader: `
 uniform vec3 detailEye;
 uniform float time;
 uniform vec2 cityWind;
 #define FITTING_GRADE
 attribute vec3 spec;
 varying vec3 P,tint,local;
 centroid out vec3 worldNormal;
 varying vec2 metres;
 varying vec2 signUV;
 flat out vec2 tag;
 flat out vec3 halfSize;
 void main(){
 vec3 shape=position;
 // Narrow the shoulder to the bottle neck without changing the shared cylinder.
 if(spec.x==141.)shape.xz*=mix(1.,.1/.247,position.y+.5);
 P=(instanceMatrix*vec4(shape,1.)).xyz;
 tag=spec.xy;local=position;
 // Keep curtain rods and planter roots fixed.
 if(spec.x==11.||spec.x==25.||(spec.x>=142.&&spec.x<146.)){
    float phase=time*2.1+dot(P.xz,vec2(1.36,.68));
    float flex=spec.x==11.?.5-position.y:.5+position.y;
    P.xz+=cityWind*flex*(${sway[0]}*sin(phase)+${sway[1]}*sin(phase*2.73));
 }
 signUV=uv;
 worldNormal=normalize(mat3(instanceMatrix)*normal);
 vec3 size=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
 // Cylinders and rotated bars already have their own world-space normals.
 halfSize=dot(position,position)>.74 && instanceMatrix[0].x==size.x && instanceMatrix[1].y==size.y ? .5*size : vec3(0.);
 metres=uv*(abs(normal.x)>.5?size.zy:abs(normal.y)>.5?size.xz:size.xy);
 // Keep longitudinal grain running the length of long seat slats on either axis.
 if(spec.x==6.&&abs(normal.y)>.5&&size.z>size.x)metres=metres.yx;
 tint=instanceColor;
 // Cull whole parts whose bounding sphere lies beyond the fade range spec.y.
 vec3 delta=instanceMatrix[3].xyz-detailEye;
 float radius=.5*length(mat3(instanceMatrix)*vec3(1.))+((spec.x==11.||spec.x==25.||(spec.x>=142.&&spec.x<146.))?${maxSway}*length(cityWind):0.);
 gl_Position=dot(delta,delta)>(spec.y+radius)*(spec.y+radius)?vec4(2.,2.,2.,1.):projectionMatrix*viewMatrix*vec4(P,1.);
 }`,
        fragmentShader:
          atmosphereShader +
          cafeShader +
          shadowShader +
          finish +
          bevelShader +
          fade +
          `
 uniform sampler2D lanesArtwork,lettering,broadsides,wayfinding,boards;
 uniform float districtStrength,signBrightness;
 uniform vec3 refuge;

 varying vec3 tint,local;
 centroid in vec3 worldNormal;
 varying vec2 signUV;
 varying vec2 metres;
 flat in vec2 tag;
 flat in vec3 halfSize;
 ${stockShader}
 // The original stencil has a five-texel stroke inset by 28 and 18 texels.
 // Integrate the box edge over a pixel, sharing energy between neighbouring
 // pixels even when the physical stroke is narrower than a pixel.
 float panelFrame(vec2 st){
   vec2 size=vec2(1024.,256.);
   vec2 pixel=max(fwidth(st)*size,vec2(.001));
   vec2 margin=vec2(28.,18.)/pixel;
   // Keep both shoulders of the filtered stroke inside the panel.
   vec2 edge=min(st,1.-st)*size/pixel-max(margin,vec2(1.8));
   // Keep a legible core while there is room between the trim and
   // the lettering. Fade it on edge-on and distant panels.
   vec2 halfStroke=max(vec2(.82),2.5/pixel);
   vec2 outer=smoothstep(vec2(-1.3),vec2(1.3),edge+halfStroke);
   vec2 inner=smoothstep(vec2(-1.3),vec2(1.3),edge-halfStroke);
   float inset=min(margin.x,margin.y);
   return (outer.x*outer.y-inner.x*inner.y)*smoothstep(.3,1.75,inset);
 }
 void main(){
 // Sample thin curved parts inside the covered triangle under MSAA.
 vec3 face=normalize(worldNormal);
 vec3 N=halfSize.x>0.?rolledNormal(face,local*2.*halfSize,halfSize):face;
 vec3 c=tint;
 if((tag.x==0.||tag.x==6.||tag.x==24.) && max(tint.r,max(tint.g,tint.b))<.5){
   vec3 eye=normalize(cameraPosition-P);
   bool timber=tag.x==6.||tag.x==24.;
   float key=max(0.,dot(N,normalize(vec3(-.45,.85,.3))));
   c*=vec3(.64,.76,.98)*(.43+.64*key)*ambientScale;
   if(timber){
     float knot=noise(metres*vec2(.82,6.));
     c*=.66+.56*knot+.14*sin(metres.y*96.+knot*12.)*(1.-smoothstep(.01,.055,fwidth(metres.y)));
   }
   c=finishSurface(c,N,eye,metres,timber?.13:.48,1.)+edgeLight(face,N);
   if(timber && face.y>.5){
     // Stagger the board ends and keep a narrow dark joint at each edge.
     vec2 plank=metres*vec2(.46,5.2);
     plank.x+=hash(vec2(floor(plank.y),2.));
     vec2 gap=abs(fract(plank)-.5);
     vec2 aa=max(fwidth(metres)*vec2(.46,5.2),vec2(.0001));
     vec2 seam=smoothstep(vec2(.5)-aa-vec2(.002,.018),vec2(.5)+aa,gap)
       *(1.-smoothstep(vec2(.12),vec2(.49),aa));
     float shade=hash(floor(plank));
     c+=vec3(.052,.022,.008)*(.48+shade)*max(0.,N.y);
     c*=1.-.7*max(seam.x,seam.y);
   }
   c*=skyExposure(P,N);
   c+=cafeSpill(N)*(.24+tint);
   c+=lampLight(N,eye,tint,timber?.62:.39,.4);
   c*=.61+.39*smoothstep(-.5,-.24,local.y+abs(N.y));
   c+=tint*flashPower*flash*boltLight*.25;
 }
 // The covered walks have a ribbed soffit and warm spill from the tubes.
 if(tag.x==28.){
   vec3 eye=normalize(cameraPosition-P);
   c=finishSurface(tint*vec3(.29,.32,.48),N,eye,metres,.32,.2);
   if(face.y<-.5){
     float pitch=metres.x*6.;
     float aa=max(.001,fwidth(pitch));
     float seam=1.-smoothstep(.014,.043+aa,abs(fract(pitch)-.5));
     c*=1.-.68*seam*(1.-smoothstep(.15,.58,aa));
     float d=fract(signUV.y*${bridgeTrusses}.+.5)-.5;
     vec2 offset=vec2(max(0.,abs(local.x)-.22)*8.,d*7.);
     c+=vec3(.36,.174,.061)*exp(-dot(offset,offset));
   }
 }
 // Bridge lamp pools follow the same beam spacing as the fixtures.
 if(tag.x==24. && face.y>.5){
   float d=fract(signUV.y*${bridgeTrusses}.+.5)-.5;
   vec2 offset=vec2((signUV.x-.5)*3.,d*3.);
   c+=vec3(.13,.061,.024)*exp(-dot(offset,offset))*(.5+.5*noise(metres));
   c+=vec3(.095,.033,.014)*exp(-abs(.5-abs(local.x))*18.);
 }
 // Ribbed silk transmits more light through its centre than its lacquer collars.
 if(tag.x==35.){
   float rib=signUV.y*14.;
   float wire=(1.-smoothstep(.025,.065+fwidth(rib),abs(fract(rib)-.5)))*(1.-smoothstep(.12,.65,fwidth(rib)));
   float facing=max(0.,dot(normalize(cameraPosition-P),N));
   // MSAA can shade a thin rim with the pixel centre outside the cylinder.
   // Keep the silk profile on the physical shade before squaring its glow.
   float height=clamp(local.y,-.5,.5);
   float glow=(1.-3.5*height*height)*(.48+.52*facing);
   c=(tint*(.25+.75*glow)+vec3(.66,.28,.08)*glow*glow)*(1.-.43*wire);
 }
 if(tag.x==148.){
   vec2 page=signUV;
   float margin=max(abs(page.x-.5),abs(page.y-.5));
   float line=smoothstep(.38,.41,fract(page.y*14.))*step(fract(page.y*14.),.59);
   float seal=1.-smoothstep(.087,.097,length((page-vec2(.5,.815))*vec2(.69,1.)));
   float ink=line*step(.17,page.y)*step(page.y,.67)*step(.13,page.x)*step(page.x,.87);
   c=mix(vec3(.55,.386,.211),vec3(.056,.021,.015),ink);
   c=mix(c,vec3(.45,.036,.012),max(seal,step(.42,margin)*step(margin,.455)));
 }else if(tag.x==147.){
   float pitch=metres.x*13.;
   float flute=smoothstep(.34,.5,abs(fract(pitch)-.5));
   c=tint*(.51-.35*flute)+foundryBrass(metres,N,normalize(cameraPosition-P))*flute*.38;
 }else if(tag.x==146.){
   float groove=abs(fract(signUV.x*18.)-.5);
   float ridge=(1.-smoothstep(.055,.15+fwidth(signUV.x)*18.,groove))*step(.24,signUV.y)*step(signUV.y,.73);
   c=finishSurface(tint,N,normalize(cameraPosition-P),metres,.62,1.)+vec3(.17,.105,.058)*ridge;
 }else if(tag.x>=142.){
   if(abs(face.y)>.5)discard;
   vec2 coord=(vec2(3.,145.-tag.x)+clamp(signUV,.008,.992))*.125;
   vec4 frond=texture2D(lanesArtwork,coord);
   if(frond.a<.5)discard;
   c=frond.rgb*(.21+.45*signUV.y)*mix(vec3(.55,.79,1.),vec3(1.,.93,.62),step(144.,tag.x));
   c+=lampLight(N,normalize(cameraPosition-P),frond.rgb,.56,.23);
 }else if(tag.x==140.||tag.x==141.){
   // Glazed pots and bottles pick up long highlights from the cabinet strip lights.
   vec3 eye=normalize(cameraPosition-P);
   vec3 radial=normalize(vec3(local.x,tag.x==141.?.63:.0001,local.z));
   vec3 glassNormal=abs(face.y)>.5?face:radial;
   float facing=max(0.,dot(eye,glassNormal));
   float stripe=pow(max(0.,1.-abs(facing-.81)),39.);
   c=finishSurface(tint*(.13+.29*facing),glassNormal,eye,metres,.81,.35)+vec3(.27,.21,.16)*stripe;
 }else if(tag.x==139.){
   // Woven bamboo bands on the steamer baskets.
   float stitch=sin(signUV.x*182.)*sin(signUV.y*14.);
   c=tint*(.5+.27*stitch+.29*max(0.,dot(N,normalize(cameraPosition-P))));
 }else if(tag.x==138.){
   // Copper wire wound around the spindle.
   vec2 q=local.xz;
   float turn=length(q)*65.;
   float ridge=sin(turn)*.5+.5;
   c=vec3(.51,.19,.055)*(.54+.45*ridge)+vec3(.09,.048,.015)*sin(atan(q.x,q.y+.0001)*64.);
 }else if(tag.x>=74.){
   c=stockFinish(tag.x-74.,N,normalize(cameraPosition-P));
 }else if(tag.x>=42.){
   float index=tag.x-42.;
   vec2 st=(vec2(mod(index,4.),15.-floor(index/4.))+clamp(signUV,.009,.991))*vec2(.25,.0625);
   c=texture2D(lanesArtwork,st).rgb*(1.18+.64*signBrightness);
 }
 if(tag.x==25.){
   vec4 plant=texture2D(boards,vec2(signUV.x,(1.+clamp(signUV.y,.02,.98))*.125));
   if(plant.a<.48||abs(N.y)>.5)discard;
   c=plant.rgb*.32*skyExposure(P,N);
 }else if(tag.x>=21.&&tag.x<24.){
   c=texture2D(boards,vec2(signUV.x,(28.-tag.x+clamp(signUV.y,.02,.98))*.125)).rgb*(.65+.65*districtStrength);
 }else if((tag.x>=13.&&tag.x<21.)||tag.x==26.||tag.x==27.||(tag.x>=36.&&tag.x<42.)){
 vec2 uv=clamp(signUV,.01,.99);
 float row=tag.x>=36.?tag.x-26.:tag.x>=26.?tag.x-18.:tag.x-13.;
 c=texture2D(wayfinding,vec2(uv.x,(15.-row+uv.y)/16.)).rgb*(.6+.28*signBrightness);
 }else if(tag.x>=7.&&tag.x<11.){
 float id=tag.x-7.;
 vec2 offset=vec2(mod(id,2.),1.-floor(id*.5));
 vec3 art=texture2D(broadsides,(offset+clamp(signUV,.006,.994))*.5).rgb;
 c=art*vec3(.54,.41,.34)*(.64+.46*signUV.y);
 }else if(tag.x==11.){
 float fold=.65+.35*cos(signUV.x*16.);
 c=tint*vec3(.64,.46,.42)*fold;
 if(abs(signUV.y-.13)<.027)c+=vec3(.24,.14,.055);
 }else if(tag.x==12.){
 c*=.22+.78*step(.68,fract(time*.76+P.x));
 }else if((tag.x>.5 && tag.x<3.5) || (tag.x>=${cafeTags[2]}.0 && tag.x<=${cafeTags[7]}.0)){
 // Box UVs read left-to-right on both broad faces. Never project the
 // stencil across the thin sides or sample the neighbouring atlas row.
 float ink=0.;
 if(abs(N.z)>.5){
   vec2 st=clamp(signUV,0.,1.);
   vec2 atlas=vec2(st.x,st.y*.25);
   if(tag.x!=3.){
     float id=tag.x<3.?tag.x-1.:tag.x-${cafeTags[2]}.0+2.;
     atlas=(vec2(mod(id,2.),5.-floor(id*.5))+st)*vec2(.5,.125);
   }
   ink=max(panelFrame(st),texture2D(lettering,atlas).a);
 }
 c*=.035+ink*1.35;
 }else if(tag.x==4.){
 // Average unresolved threads to their area coverage to prevent moire.
 vec2 st=local.xy*vec2(80.,44.);
 vec2 pixel=max(fwidth(st),vec2(.001));
 vec2 thread=1.-smoothstep(.14-.5*pixel,.14+.5*pixel,abs(fract(st)-.5));
 thread=mix(thread,vec2(.28),smoothstep(vec2(.32),vec2(1.),pixel));
 float opacity=1.-.72*(1.-thread.x)*(1.-thread.y);
 if(fract(dot(floor(gl_FragCoord.xy),vec2(.75488,.56984)))>opacity)discard;
 float seam=smoothstep(.451,.49,max(abs(local.x),abs(local.y)));
 c*=.48+.37*abs(cos(local.x*45.+local.y*3.))+.41*seam;

 }
 vec3 room=P-refuge;
 if(abs(room.x)<4.3&&abs(room.z)<1.5&&abs(room.y)<3.45&&tag.x<7.){
 vec3 light=vec3(abs(room.x)-2.1,room.y-2.46,room.z);
 c+=(1.-smoothstep(5.,11.,distance(refuge,detailEye)))*vec3(.24,.086,.026)*max(.0,.44+dot(N,-light))/(1.+dot(light,light));
 }
 fadeDetail(tag.y);
 gl_FragColor=vec4(fog(c),1.);
 }`,
      }),
    )
    this.windReach = maxSway * uniforms.cityWind.value.length()
    this.details = details
    const drum = new T.CylinderGeometry(0.5, 0.5, 1, 12)
    this.roundSpec = new T.InstancedBufferAttribute(new Float32Array(capacity * 3), 3)
    drum.setAttribute('spec', this.roundSpec)
    this.rounds = new Batch(scene, drum, 1, capacity, this.material as T.ShaderMaterial)
    this.visibleRounds = new StaticInstances(this.rounds, this.roundSpec)
    this.rounds.name = 'Round fittings'
  }

  /** Stamp the next box slot with `tag` and the current range. */
  private tagBox(tag: number) {
    if (this.count >= this.details.count) throw RangeError('Street scenery capacity exceeded')
    this.details.setXYZ(this.count, tag, this.range, this.datum)
  }

  /** Stamp the next round fitting slot, using the timber tag for `wood`. */
  private tagRound(color: T.Color, finish = 0) {
    if (this.rounds.count >= this.roundSpec.count)
      throw RangeError('Round fitting capacity exceeded')
    this.roundSpec.setXYZ(
      this.rounds.count,
      color === wood ? timberTag : finish,
      this.range,
      this.datum,
    )
  }

  /**
   * Add an axis-aligned box centred at `(x, y, z)` with size `w x h x d` metres. `riseZ` shears
   * the box so its +z end sits `riseZ` metres higher than its -z end.
   */
  box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: T.Color,
    kind = 0,
    riseZ = 0,
  ) {
    this.tagBox(color === wood && kind === 0 ? timberTag : kind)
    this.transformPart.makeScale(w, h, d).setPosition(x, y, z)
    // A sheared gangway joins level platforms with vertical end faces.
    this.transformPart.elements[9] = riseZ
    this.putMatrix(this.transformPart, color)
  }

  /** Add a round tube of `diameter` metres from `a` to `b`. */
  tube(a: T.Vector3, b: T.Vector3, diameter: number, color: T.Color) {
    this.tagRound(color)
    this.rounds.link(a, b, diameter, color)
  }

  /** Add a square bar of width `width` metres from `a` to `b`. */
  bar(a: T.Vector3, b: T.Vector3, width: number, color: T.Color) {
    this.tagBox(color === wood ? timberTag : 0)
    this.link(a, b, width, color)
  }

  /**
   * Run `build` and return a function that re-appends exactly the parts it added. Capture
   * before flush, while the round fittings still contain the full set, including those outside
   * both cameras.
   */
  record(build: () => void) {
    const boxes = this.count,
      rounds = this.rounds.count,
      stock = this.merchandise?.mesh.count ?? 0,
      drops = this.drops?.count ?? 0
    build()
    const appendBoxes = captureRun(this, boxes, this.details)
    const appendRounds = captureRun(this.rounds, rounds, this.roundSpec)
    const appendStock =
      this.merchandise && captureRun(this.merchandise.mesh, stock, this.merchandise.spec)
    const appendDrops = this.drops && captureRun(this.drops, drops)
    return () => {
      appendBoxes?.()
      appendRounds?.()
      appendStock?.()
      appendDrops?.()
    }
  }

  /** Add a gutter outlet at `(x, z)` dripping from `top` down to `base` metres. */
  spout(x: number, top: number, z: number, base: number) {
    if (top <= base) return
    const drops = (this.drops ??= new Runoff(
      this.scene,
      (this.material as T.ShaderMaterial).uniforms,
      this.instanceMatrix.count,
    ))
    if (drops.count >= drops.instanceMatrix.count) throw RangeError('Gutter capacity exceeded')
    drops.setMatrixAt(
      drops.count++,
      this.transformPart.makeScale(top - base, this.range, 1).setPosition(x, top, z),
    )
  }

  /** Empty every batch before a rebuild. */
  reset() {
    if (this.drops) this.drops.count = 0
    if (this.merchandise) this.merchandise.mesh.count = 0
    this.count = this.rounds.count = 0
  }

  /** Add a cylinder centred at `(x, y, z)` with its `length` (metres) along `axis`. */
  cylinder(
    x: number,
    y: number,
    z: number,
    diameter: number,
    length: number,
    color: T.Color,
    axis: 'x' | 'y' | 'z' = 'y',
    finish = 0,
    merchandise = false,
  ) {
    const matrix = this.transformPart
    if (axis === 'x') matrix.makeRotationZ(Math.PI / 2)
    else if (axis === 'z') matrix.makeRotationX(Math.PI / 2)
    else matrix.identity()
    matrix.scale(this.partScale.set(diameter, length, diameter)).setPosition(x, y, z)
    if (merchandise) {
      const { mesh, spec } = (this.merchandise ??= this.makeStockBatch())
      if (mesh.count >= spec.count) throw RangeError('Display fitting capacity exceeded')
      spec.setXYZ(mesh.count, color === wood ? timberTag : finish, this.range, this.datum)
      mesh.putMatrix(matrix, color)
      return
    }
    this.tagRound(color, finish)
    this.rounds.putMatrix(matrix, color)
  }

  private makeStockBatch() {
    const geometry = new T.CylinderGeometry(0.5, 0.5, 1, 32)
    const capacity = this.roundSpec.count
    const spec = new T.InstancedBufferAttribute(new Float32Array(capacity * 3), 3)
    geometry.setAttribute('spec', spec)
    const mesh = new Batch(this.scene, geometry, 1, capacity, this.material as T.ShaderMaterial)
    mesh.name = 'Turned shop fittings'
    return { mesh, spec, visible: new StaticInstances(mesh, spec) }
  }

  /** Camera culling for the two cylinder meshes, including the reflection frustum. */
  filterFittings(view: import('./visibility.ts').CameraVolumes, eye: T.Vector3) {
    this.visibleRounds.filter(view, eye)
    this.merchandise?.visible.filter(view, eye)
  }

  /** Snapshot static boxes for later filtering or upload the whole moving batch. */
  override flush(boxes?: StaticInstances) {
    this.merchandise?.visible.capture()
    this.drops?.flush()
    this.visibleRounds.capture()
    if (boxes) {
      boxes.capture(undefined, this.windReach)
      return
    }
    super.flush()
    if (this.count) uploadInstances(this.details, this.count)
  }
}
