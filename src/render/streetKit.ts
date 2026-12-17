import { StaticInstances } from './visibility.ts'
import { shadowShader } from './shadows.ts'
import * as T from 'three'
import { Batch, uploadInstances } from './batch.ts'
import finish from './shaders/finish.glsl?raw'
import fade from './shaders/detail-fade.glsl?raw'
import { scenery } from '../core/config.ts'

// One ceiling light per structural truss. The shader uses the same UV subdivisions.
export const bridgeTrusses = 10
export const V = T.Vector3
export const iron = new T.Color('#34374a'),
  wood = new T.Color('#694334'),
  concrete = new T.Color('#535467'),
  amber = new T.Color(1.7, 0.76, 0.24),
  teal = new T.Color(0.08, 0.78, 0.91)
export const signJazz = 1,
  signCafe = 2,
  signPier = 3,
  net = 4,
  runoff = 5
// A single shared material handles all opaque parts. Per-instance data
// selects a stencil, a perforated mesh or a rain stream.
export class StreetKit extends Batch {
  readonly details: T.InstancedBufferAttribute
  range = scenery.visibility.facade_end
  private rounds: Batch
  readonly visibleRounds: StaticInstances
  private roundSpec: T.InstancedBufferAttribute
  private transformPart = new T.Matrix4()
  constructor(
    scene: T.Scene,
    shared: string,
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
 attribute vec2 spec;
 varying vec3 P,tint,local;
 centroid out vec3 worldNormal;
 varying vec2 metres;
 varying vec2 signUV;
 flat out vec2 tag;
 void main(){
 P=(instanceMatrix*vec4(position,1.)).xyz;
 tag=spec;local=position;
 signUV=uv;
 worldNormal=normalize(mat3(instanceMatrix)*normal);
 vec3 size=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
 metres=uv*(abs(normal.x)>.5?size.zy:abs(normal.y)>.5?size.xz:size.xy);
 tint=instanceColor;
 // Cull whole parts beyond their bounding sphere before rasterisation.
 vec3 delta=instanceMatrix[3].xyz-detailEye;
 float radius=.5*length(mat3(instanceMatrix)*vec3(1.));
 gl_Position=dot(delta,delta)>(spec.y+radius)*(spec.y+radius)?vec4(2.,2.,2.,1.):projectionMatrix*viewMatrix*vec4(P,1.);
 }`,
        fragmentShader:
          shared +
          shadowShader +
          finish +
          fade +
          `
 uniform sampler2D lettering,broadsides,wayfinding,boards;
 uniform float districtStrength,signBrightness;
 uniform vec3 refuge;
 uniform float waterFlow;
 varying vec3 tint,local;
 centroid in vec3 worldNormal;
 varying vec2 signUV;
 varying vec2 metres;
 flat in vec2 tag;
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
 vec3 N=normalize(worldNormal);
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
   c=finishSurface(c,N,eye,metres,timber?.13:.48,1.);
   if(timber)c+=vec3(.029,.012,.005)*max(0.,N.y);
   c*=skyExposure(P,N);
   c+=lampLight(N,eye,tint,timber?.62:.39,.4);
   c*=.61+.39*smoothstep(-.5,-.24,local.y+abs(N.y));
   c+=tint*flashPower*flash*boltLight*.25;
 }
 // Bridge lamp pools follow the same beam spacing as the fixtures.
 if(tag.x==24. && N.y>.5){
   float d=fract(signUV.y*${bridgeTrusses}.+.5)-.5;
   vec2 offset=vec2((signUV.x-.5)*3.,d*3.);
   c+=vec3(.06,.029,.012)*exp(-dot(offset,offset))*(.5+.5*noise(metres));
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
 }else if(tag.x>.5&&tag.x<3.5){
 // Box UVs read left-to-right on both broad faces. Never project the
 // stencil across the thin sides or sample the neighbouring atlas row.
 float ink=0.;
 if(abs(N.z)>.5){
   vec2 st=clamp(signUV,0.,1.);
   ink=max(panelFrame(st),texture2D(lettering,vec2(st.x,(3.-tag.x+st.y)*.25)).a);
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
 }else if(tag.x==5.){
 // Each filament breaks up at a different height as the water accelerates.
 float phase=P.x*83.+time*14.+P.y*(4.6+.46*P.y);
 float stream=.55+.3*sin(phase)+.15*sin(phase*2.7);
 if(waterFlow<.02||stream<.45-local.y*.51-waterFlow*.22)discard;
 c*=waterFlow*(.29+stream*stream);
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
  box(x: number, y: number, z: number, w: number, h: number, d: number, c: T.Color, kind = 0) {
    if (this.count >= this.details.count) throw RangeError('Street scenery capacity exceeded')
    this.details.setXY(this.count, c === wood && kind === 0 ? 6 : kind, this.range)
    this.transformPart.makeScale(w, h, d).setPosition(x, y, z)
    this.putMatrix(this.transformPart, c)
  }
  bar(a: T.Vector3, b: T.Vector3, r: number, c: T.Color) {
    if (this.count >= this.details.count) throw RangeError('Street scenery capacity exceeded')
    this.details.setXY(this.count, c === wood ? 6 : 0, this.range)
    this.link(a, b, r, c)
  }
  reset() {
    this.count = this.rounds.count = 0
  }
  cylinder(
    x: number,
    y: number,
    z: number,
    diameter: number,
    length: number,
    c: T.Color,
    axis: 'x' | 'y' | 'z' = 'y',
  ) {
    const m = this.transformPart
    if (axis === 'x') m.makeRotationZ(Math.PI / 2)
    else if (axis === 'z') m.makeRotationX(Math.PI / 2)
    else m.identity()
    m.scale(new V(diameter, length, diameter)).setPosition(x, y, z)
    if (this.rounds.count >= this.roundSpec.count)
      throw RangeError('Round fitting capacity exceeded')
    this.roundSpec.setXY(this.rounds.count, c === wood ? 6 : 0, this.range)
    this.rounds.putMatrix(m, c)
  }
  override flush() {
    this.visibleRounds.capture()
    super.flush()
    if (this.count) uploadInstances(this.details, this.count)
  }
}
