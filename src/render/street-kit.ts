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

/**
 * Batch of street scenery with a per-instance `spec` attribute: x is the detail tag and y the
 * fade range in metres. Tags read by the shader:
 * - 0 plain lit surface; 6 timber; 24 timber bridge deck with lamp pools; 28 covered walk soffit
 * - 1-2 and 29-34 lettered panels (`cafeTags`); 3 sign pier stencil; 4 perforated net
 * - 7-10 broadsides; 11 curtain and 25 planter (both sway in the wind); 12 blinking lamp
 * - 13-20, 26-27 wayfinding rows; 21-23 board rows
 */
export class StreetKit extends Batch {
  /** Per-box `spec` (tag, fade range). */
  readonly details: T.InstancedBufferAttribute

  /** Fade range in metres stamped on every part added from now on. */
  range = scenery.visibility.facade_end

  /** Cylinders, tubes and other round fittings, sharing this batch's material. */
  readonly rounds: Batch

  readonly visibleRounds: StaticInstances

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
    const details = new T.InstancedBufferAttribute(new Float32Array(capacity * 2), 2)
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
 attribute vec2 spec;
 varying vec3 P,tint,local;
 centroid out vec3 worldNormal;
 varying vec2 metres;
 varying vec2 signUV;
 flat out vec2 tag;
 flat out vec3 halfSize;
 void main(){
 P=(instanceMatrix*vec4(position,1.)).xyz;
 tag=spec;local=position;
 // Keep curtain rods and planter roots fixed.
 if(spec.x==11.||spec.x==25.){
    float phase=time*2.1+dot(P.xz,vec2(1.36,.68));
    float flex=spec.x==11.?.5-position.y:.5+position.y;
    P.xz+=cityWind*flex*(.019*sin(phase)+.011*sin(phase*2.73));
 }
 signUV=uv;
 worldNormal=normalize(mat3(instanceMatrix)*normal);
 vec3 size=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
 // Cylinders and rotated bars already have their own world-space normals.
 halfSize=dot(position,position)>.74 && instanceMatrix[0].x==size.x && instanceMatrix[1].y==size.y ? .5*size : vec3(0.);
 metres=uv*(abs(normal.x)>.5?size.zy:abs(normal.y)>.5?size.xz:size.xy);
 tint=instanceColor;
 // Cull whole parts whose bounding sphere lies beyond the fade range spec.y.
 vec3 delta=instanceMatrix[3].xyz-detailEye;
 float radius=.5*length(mat3(instanceMatrix)*vec3(1.))+((spec.x==11.||spec.x==25.)?.03*length(cityWind):0.);
 gl_Position=dot(delta,delta)>(spec.y+radius)*(spec.y+radius)?vec4(2.,2.,2.,1.):projectionMatrix*viewMatrix*vec4(P,1.);
 }`,
        fragmentShader:
          atmosphereShader +
          shadowShader +
          finish +
          bevelShader +
          fade +
          `
 uniform sampler2D lettering,broadsides,wayfinding,boards;
 uniform float districtStrength,signBrightness;
 uniform vec3 refuge;

 varying vec3 tint,local;
 centroid in vec3 worldNormal;
 varying vec2 signUV;
 varying vec2 metres;
 flat in vec2 tag;
 flat in vec3 halfSize;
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
 if(tag.x==25.){
   vec4 plant=texture2D(boards,vec2(signUV.x,(1.+clamp(signUV.y,.02,.98))*.125));
   if(plant.a<.48||abs(N.z)<.5)discard;
   c=plant.rgb*.32*skyExposure(P,N);
 }else if(tag.x>=21.&&tag.x<24.){
   c=texture2D(boards,vec2(signUV.x,(28.-tag.x+clamp(signUV.y,.02,.98))*.125)).rgb*(.65+.65*districtStrength);
 }else if((tag.x>=13.&&tag.x<21.)||tag.x==26.||tag.x==27.){
 vec2 uv=clamp(signUV,.01,.99);
 float row=tag.x>=26.?tag.x-18.:tag.x-13.;
 c=texture2D(wayfinding,vec2(uv.x,(9.-row+uv.y)/10.)).rgb*(.6+.28*signBrightness);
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
    this.details = details
    const drum = new T.CylinderGeometry(0.5, 0.5, 1, 12)
    this.roundSpec = new T.InstancedBufferAttribute(new Float32Array(capacity * 2), 2)
    drum.setAttribute('spec', this.roundSpec)
    this.rounds = new Batch(scene, drum, 1, capacity, this.material as T.ShaderMaterial)
    this.visibleRounds = new StaticInstances(this.rounds, this.roundSpec)
    this.rounds.name = 'Round fittings'
  }

  /** Stamp the next box slot with `tag` and the current range. */
  private tagBox(tag: number) {
    if (this.count >= this.details.count) throw RangeError('Street scenery capacity exceeded')
    this.details.setXY(this.count, tag, this.range)
  }

  /** Stamp the next round fitting slot, using the timber tag for `wood`. */
  private tagRound(color: T.Color) {
    if (this.rounds.count >= this.roundSpec.count)
      throw RangeError('Round fitting capacity exceeded')
    this.roundSpec.setXY(this.rounds.count, color === wood ? timberTag : 0, this.range)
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
      drops = this.drops?.count ?? 0
    build()
    const appendBoxes = captureRun(this, boxes, this.details)
    const appendRounds = captureRun(this.rounds, rounds, this.roundSpec)
    const appendDrops = this.drops && captureRun(this.drops, drops)
    return () => {
      appendBoxes?.()
      appendRounds?.()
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
  ) {
    const matrix = this.transformPart
    if (axis === 'x') matrix.makeRotationZ(Math.PI / 2)
    else if (axis === 'z') matrix.makeRotationX(Math.PI / 2)
    else matrix.identity()
    matrix.scale(this.partScale.set(diameter, length, diameter)).setPosition(x, y, z)
    this.tagRound(color)
    this.rounds.putMatrix(matrix, color)
  }

  override flush() {
    this.drops?.flush()
    this.visibleRounds.capture()
    super.flush()
    if (this.count) uploadInstances(this.details, this.count)
  }
}
