import * as T from 'three'
import { Batch, uploadInstances } from './batch.ts'
import { scenery, roadTraffic } from '../core/config.ts'
import { fraction, hash } from '../core/seed.ts'
import type { CameraVolumes } from './visibility.ts'
import { shadowShader } from './shadows.ts'
import paintedPeople from './shaders/painted-people.glsl?raw'
import finish from './shaders/finish.glsl?raw'
import fade from './shaders/detail-fade.glsl?raw'
import crew from './models/streetCrew.glb?url'
import asset from './models/pedestrians.glb?url'

// _rig identifies the torso (0), legs (1), free sleeve (2), umbrella
// hardware (3), alternating canopy panels (4/5) and piping (6).
const unit = new T.Vector3(1, 1, 1)
const vertex = `
varying vec3 P,N;
#ifdef WALKER
attribute vec2 attention;
#endif
flat out vec3 state;
#ifdef PLATFORM
varying vec3 albedo;
#else
attribute float _rig;
#ifdef CYCLIST
attribute vec4 tangent;
varying vec3 U,B;
#endif
varying vec3 local;
varying vec2 st;
flat out float part;
#endif
void main(){
 vec3 p=position,n=normal;
 state=instanceColor;
#ifdef PLATFORM
 albedo=color.rgb;
#else
 local=p;st=uv;part=_rig;
 #ifdef CLEANER
 // Weight is one on the broom and gloves, falling to zero at the shoulders.
 p.x+=_rig*state.r;
 #elif defined(CYCLIST)
 vec3 u=tangent.xyz;
 // _rig 3/4 identify the tyres and spokes, 5 the pedals, 6/7 the lamps.
 // The chain advances the wheels twice per crank revolution.
 if(_rig==3.||_rig==4.){
   vec2 axle=vec2(.383,sign(p.z)*.565);
   float angle=state.r/axle.x;
   mat2 roll=mat2(cos(angle),sin(angle),-sin(angle),cos(angle));
   p.yz=axle+roll*(p.yz-axle);
   n.yz=roll*n.yz;
   u.yz=roll*u.yz;
 }else if(_rig>0.&&(_rig<=1.||_rig==5.)){
   float angle=state.r/(2.*.383);
   vec2 stroke=sign(p.x)*vec2(cos(angle),sin(angle))*.125;
   float weight=min(1.,_rig);
   p.yz+=stroke*vec2(weight,weight*weight);
   p.z+=stroke.x*weight*(1.-weight);
 }
 #elif defined(WALKER)
 // The ankle travels between planted steps. Solve the knee halfway
 // between hip and ankle, with the bend perpendicular to their axis.
 // Distances in metres measured on the rest mesh. Keep the foot level.
 const float hipY=.90,ankleY=.08,bone=(hipY-ankleY)*.5;
 float reach=clamp(state.r,-bone*1.8,bone*1.8);
 float drop=2.*bone-sqrt(4.*bone*bone-reach*reach);
 p.y-=drop;
 if(_rig==1.){
   float side=sign(position.x);
   float lift=.078*pow(max(0.,side*state.g),1.5);
   vec2 ankle=vec2(lift+drop,side*reach);
   vec2 axis=ankle-vec2(2.*bone,0.);
   vec2 knee=.5*ankle+normalize(vec2(axis.y,-axis.x))*sqrt(max(0.,bone*bone-.25*dot(axis,axis)));
   vec2 down=vec2(-bone,0.);
   vec2 thigh=(down+knee)/bone,shin=(down+ankle-knee)/bone;
   vec2 dir=mix(shin,thigh,smoothstep(.43,.55,position.y));
   dir=normalize(mix(vec2(-1.,0.),dir,smoothstep(ankleY,.16,position.y)));
   mat2 bend=mat2(-dir.x,-dir.y,dir.y,-dir.x);
   vec2 centre=vec2(clamp(position.y,ankleY,hipY),0.);
   float t=(hipY-centre.x)/bone;
   p.yz=centre+bend*(position.yz-centre)+knee*(1.-abs(1.-t))+ankle*max(t-1.,0.);
   n.yz=bend*n.yz;
 }else if(_rig==2.){
   // Counter-swing the free sleeve. Keep the other hand fixed to the handle.
   float swing=-reach*.92*smoothstep(0.,.2,1.47-position.y);
   mat2 shoulder=mat2(cos(swing),-sin(swing),sin(swing),cos(swing));
   vec2 pivot=vec2(1.43,0.);
   p.yz=pivot+shoulder*(p.yz-pivot);
   n.yz=shoulder*n.yz;
 }
 // Transfer weight towards the planted leg. Twist shoulders and
 // umbrella together and let the head lead the body into the turn.
 float upper=smoothstep(.72,1.4,position.y);
 float head=_rig==0.?smoothstep(1.49,1.61,position.y):0.;
 float yaw=reach*.22*upper*(1.-head)+attention.x*head;
 mat2 turn=mat2(cos(yaw),-sin(yaw),sin(yaw),cos(yaw));
 p.xz=turn*p.xz;
 n.xz=turn*n.xz;
 p.x-=.032*state.g*smoothstep(.06,.91,position.y);
 p.y+=attention.y*upper;
 #endif
 #ifdef CYCLIST
 U=mat3(instanceMatrix)*u;
 B=cross(mat3(instanceMatrix)*n,U)*tangent.w;
 #endif
#endif
 N=mat3(instanceMatrix)*n;
 P=(instanceMatrix*vec4(p,1.)).xyz;
 gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
}`
const fragment = `
varying vec3 N;
flat in vec3 state;
#ifdef PLATFORM
varying vec3 albedo;
#else
uniform sampler2D paint;
#ifdef CYCLIST
uniform sampler2D relief, surface;
varying vec3 U,B;
#endif
varying vec3 local;
varying vec2 st;
flat in float part;
#endif
uniform float activityEnd;
void main(){
 #ifdef CLEANER
 fadeDetail(state.g);
 #elif defined(WALKER)
 fadeDetail(activityEnd);
 #else
 #if defined(CYCLIST)||defined(FARCYCLE)
 fadeDetail(${roadTraffic.fade_end.toFixed(2)});
 #else
 fadeDetail(state.r);
 #endif
 float threshold=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
 #ifdef PLATFORM
 if(threshold>=state.g)discard;
 #else
 if(threshold<state.g)discard;
 #endif
 #endif
 #ifdef PLATFORM
 vec3 col=albedo*ambientScale*(.29+.62*max(0.,normalize(N).y))*vec3(.75,.81,1.);
 #else
 vec3 base=texture2D(paint,st).rgb;
 vec3 n=normalize(N);
 float rough=.88;
 #ifdef CYCLIST
 n=normalize(mat3(U,B,N)*(texture2D(relief,st).xyz*2.-1.));
 rough=texture2D(surface,st).g;
 if(part>=3.){
   n=normalize(N);
   base=part==4.?vec3(.38,.41,.47):vec3(.022);
   rough=part==4.?.33:.77;
 }else if(local.y>1.&&local.y<1.52&&base.r>base.b*1.6){
   base=mix(base,base.bgr,state.b*.8);
 }
 #elif !defined(CLEANER)
 if(part>=3.){
   n=normalize(N)*(gl_FrontFacing?1.:-1.);
   rough=.43;
   vec3 cloth=mix(vec3(.22,.028,.044),vec3(.027,.085,.15),smoothstep(.35,.65,state.b));
   base=part==3.?vec3(.085):part==6.?vec3(.36,.27,.18):cloth*(part==4.?1.:.76);
 }else{
   // Keep skin and hair out of the fabric dye.
   float cloth=smoothstep(.5,.81,local.y)*(1.-smoothstep(1.34,1.51,local.y));
   cloth*=1.-smoothstep(.018,.08,base.r-base.g);
   base=mix(base,base.bgr,cloth*state.b);
 }
 #endif
 // Keep equipment materials on the canopy, hardware and bike frame.
 float person=1.;
 #ifdef CYCLIST
 person=part>=3.?0.:max(smoothstep(.94,1.06,local.y),step(.001,part));
 #elif defined(WALKER)
 person=part>=3.?0.:1.;
 #endif
 float face,head;
 vec3 pigment=paintFace(base,local,face,head);
 float cloth=1.-head;
 #ifdef PASSENGER
 float skin=smoothstep(.026,.115,base.r-base.b*.65);
 cloth=1.-max(head,skin*smoothstep(.11,.33,base.r));
 vec3 dye=mix(vec3(.026,.037,.075),vec3(.39,.087,.051),smoothstep(.025,.12,base.r-base.b));
 pigment=mix(pigment,dye,.4*cloth);
 pigment=mix(pigment,pigment*vec3(.89,1.,1.12)+vec3(.009,.014,.028),head*(1.-max(skin,face)));
 #elif defined(WALKER) || defined(CYCLIST)
 cloth*=1.-smoothstep(.075,.19,base.r-base.b)*smoothstep(.16,.35,base.r);
 #endif
 float stroke=brushStroke(local);
 pigment*=1.+cloth*(stroke-.5)*.27;
 base=mix(base,pigment,person);
 #ifdef CYCLIST
 n=normalize(mix(n,normalize(N),person));
 rough=mix(rough,.88,person);
 #endif
 vec3 eye=normalize(cameraPosition-P);
 float key=max(dot(n,normalize(vec3(-.37,.89,.47))),0.);
 vec3 light=(vec3(.32,.34,.46)+key*vec3(.72,.68,.6))*ambientScale;
 vec3 col=base*light*skyExposure(P,n)+base*flash*flashPower*.2;
 col+=lampLight(n,eye,base,max(.3,rough),.24);
 vec3 painted=mix(col,base*vec3(.74,.61,.62)*ambientScale,.32*face);
 painted+=paintedRim(n,eye,stroke*cloth);
 #if defined(WALKER)||defined(CYCLIST)
 col=mix(finishSurface(col,n,eye,faceMetres(local,normalize(N)),.06+.26*(1.-rough),1.),painted,person);
 #else
 col=painted;
 #endif
 #ifdef CYCLIST
 if(part==6.)col=vec3(3.4,3.1,2.8);
 if(part==7.)col=vec3(2.,.036,.012);
 #endif
 #endif
 gl_FragColor=vec4(fog(col),1.);
}`

export class Pedestrians {
  private scale = new T.Vector3()
  private state = new T.Color()
  private bounds = new T.Sphere()
  private eye = new T.Vector3()
  private view!: CameraVolumes
  private batches: Batch[]
  private attention: T.InstancedBufferAttribute
  private constructor(
    readonly walker: Batch,
    readonly passenger: Batch,
    readonly platform: Batch,
    readonly cyclist: Batch,
    readonly farCycle: Batch,
    readonly cleaner: Batch,
    private end: T.IUniform<number>,
  ) {
    this.attention = walker.geometry.getAttribute('attention') as T.InstancedBufferAttribute
    this.batches = [walker, passenger, platform, cyclist, farCycle, cleaner]
  }
  static async load(
    scene: T.Scene,
    lighting: string,
    uniforms: Record<string, T.IUniform>,
    prepare: (mesh: T.Object3D) => Promise<unknown>,
  ) {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js')
    const loader = new GLTFLoader()
    const [glb, workers] = await Promise.all([loader.loadAsync(asset), loader.loadAsync(crew)])
    const end = { value: 0 }
    const make = (name: string) => {
      const { geometry, material } = (glb.scene.getObjectByName(name) ??
        workers.scene.getObjectByName(name)) as T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>
      const distant = name === 'platform' || name === 'farCycle'
      if (name === 'cyclist') geometry.computeTangents()
      geometry.computeBoundingSphere()
      const shader = new T.ShaderMaterial({
        side: name === 'walker' ? T.DoubleSide : T.FrontSide,
        vertexColors: distant,
        defines: { [name.toUpperCase()]: 1, ...(distant ? { PLATFORM: 1 } : {}) },
        uniforms: {
          ...uniforms,
          activityEnd: end,
          paint: { value: material.map },
          relief: { value: material.normalMap },
          surface: { value: material.roughnessMap },
        },
        vertexShader: vertex,
        fragmentShader: lighting + shadowShader + finish + paintedPeople + fade + fragment,
      })
      const batch = new Batch(scene, geometry, 1, 256 + roadTraffic.capacity * 4, shader)
      if (name === 'walker')
        geometry.setAttribute(
          'attention',
          new T.InstancedBufferAttribute(new Float32Array(batch.instanceMatrix.count * 2), 2),
        )
      batch.name = name
      batch.setColorAt(0, new T.Color())
      return batch
    }
    const people = new Pedestrians(
      make('walker'),
      make('passenger'),
      make('platform'),
      make('cyclist'),
      make('farCycle'),
      make('cleaner'),
      end,
    )
    for (const b of people.batches) await prepare(b)
    return people
  }

  begin(eye: T.Vector3, view: CameraVolumes) {
    this.eye.copy(eye)
    this.view = view
    this.end.value = Math.min(scenery.visibility.model_end, scenery.blocks.activity_range)
    this.scale.setScalar(scenery.street.pedestrian_scale)
    for (const b of this.batches) b.count = 0
  }
  private visible(batch: Batch, p: T.Vector3, rotation: T.Quaternion, end: number) {
    const sphere = this.bounds.copy(batch.geometry.boundingSphere!)
    sphere.center.multiply(this.scale).applyQuaternion(rotation).add(p)
    // Include a half-step beyond the measured rest pose at either end.
    sphere.radius = sphere.radius * this.scale.x + (batch === this.walker ? 0.55 : 0)
    return sphere.distanceToPoint(this.eye) <= end && this.view.intersects(sphere)
  }
  walk(
    p: T.Vector3,
    rotation: T.Quaternion,
    reach: number,
    lift: number,
    variant: number,
    look = 0,
    time = 0,
  ) {
    if (this.visible(this.walker, p, rotation, this.end.value)) {
      this.attention.setXY(
        this.walker.count,
        look,
        0.006 * Math.sin(time * (1.45 + variant * 0.6) + variant * 31),
      )
      this.walker.put(
        p,
        this.scale,
        this.state.setRGB(reach / this.scale.x, lift, variant),
        rotation,
      )
    }
  }
  wait(
    p: T.Vector3,
    rotation: T.Quaternion,
    end = this.end.value,
    variant = fraction(hash(p.x, p.z), 31),
  ) {
    if (!this.visible(this.passenger, p, rotation, end)) return
    const { model_end, fade_start_fraction } = scenery.visibility
    const weight = T.MathUtils.smoothstep(
      this.eye.distanceTo(p),
      model_end * fade_start_fraction,
      model_end,
    )
    this.state.setRGB(end, weight, variant)
    if (weight < 1) this.passenger.put(p, this.scale, this.state, rotation)
    if (weight > 0) this.platform.put(p, this.scale, this.state, rotation)
  }
  clean(p: T.Vector3, rotation: T.Quaternion, sweep: number) {
    const end = scenery.visibility.facade_end
    if (this.visible(this.cleaner, p, rotation, end))
      this.cleaner.put(p, this.scale, this.state.setRGB(sweep, end, 0), rotation)
  }
  ride(p: T.Vector3, rotation: T.Quaternion, travel: number, variant: number) {
    const { model_end, fade_start_fraction } = scenery.visibility
    const weight = T.MathUtils.smoothstep(
      this.eye.distanceTo(p),
      model_end * fade_start_fraction,
      model_end,
    )
    const bounds = this.bounds.copy(this.cyclist.geometry.boundingSphere!)
    bounds.center.applyQuaternion(rotation).add(p)
    if (!this.view.intersects(bounds) || bounds.distanceToPoint(this.eye) > roadTraffic.fade_end)
      return
    this.state.setRGB(travel, weight, variant)
    if (weight < 1) this.cyclist.put(p, unit, this.state, rotation)
    if (weight > 0) this.farCycle.put(p, unit, this.state, rotation)
  }
  flush() {
    uploadInstances(this.attention, this.walker.count)
    for (const b of this.batches) b.flush()
  }
}
