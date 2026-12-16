import * as T from 'three'
import { Batch } from './batch.ts'
import { scenery, roadTraffic } from '../core/config.ts'
import { fraction, hash } from '../core/seed.ts'
import type { CameraVolumes } from './visibility.ts'
import { shadowShader } from './shadows.ts'
import finish from './shaders/finish.glsl?raw'
import fade from './shaders/detail-fade.glsl?raw'
import asset from './models/pedestrians.glb?url'

// _rig identifies the torso (0), legs (1), free sleeve (2), umbrella
// hardware (3), alternating canopy panels (4/5) and piping (6).
const vertex = `
varying vec3 P,N;
flat out vec3 state;
#ifdef PLATFORM
varying vec3 albedo;
#else
attribute float _rig;
attribute vec4 tangent;
varying vec3 U,B,local;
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
 vec3 u=tangent.xyz;
 #ifdef WALKER
 // The ankle travels between planted steps. Solve the knee halfway
 // between hip and ankle, with the bend perpendicular to their axis.
 // Distances in metres measured on the rest mesh. Keep the foot level.
 const float hipY=.90,ankleY=.08,bone=(hipY-ankleY)*.5;
 float reach=clamp(state.r,-bone*1.8,bone*1.8);
 float drop=2.*bone-sqrt(4.*bone*bone-reach*reach);
 p.y-=drop;
 if(_rig==1.){
   float side=sign(position.x);
   float lift=.112*max(0.,side*state.g);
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
   u.yz=bend*u.yz;
 }else if(_rig==2.){
   // Counter-swing the free sleeve. Keep the other hand fixed to the handle.
   p.z-=reach*smoothstep(0.,.65,1.45-position.y)*.6;
 }
 #endif
 U=mat3(instanceMatrix)*u;
 B=cross(mat3(instanceMatrix)*n,U)*tangent.w;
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
uniform sampler2D paint, relief, surface;
varying vec3 U,B,local;
varying vec2 st;
flat in float part;
#endif
uniform float activityEnd;
void main(){
 #ifdef WALKER
 fadeDetail(activityEnd);
 #else
 fadeDetail(state.r);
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
 vec3 n=normalize(mat3(U,B,N)*(texture2D(relief,st).xyz*2.-1.));
 float rough=texture2D(surface,st).g;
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
 vec3 eye=normalize(cameraPosition-P);
 float key=max(dot(n,normalize(vec3(-.37,.89,.47))),0.);
 vec3 light=(vec3(.32,.34,.46)+key*vec3(.72,.68,.6))*ambientScale;
 vec3 col=base*light*skyExposure(P,n)+base*flash*flashPower*.2;
 col+=lampLight(n,eye,base,max(.3,rough),.24);
 col=finishSurface(col,n,eye,faceMetres(local,normalize(N)),.06+.26*(1.-rough),1.);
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
  private constructor(
    readonly walker: Batch,
    readonly passenger: Batch,
    readonly platform: Batch,
    private end: T.IUniform<number>,
  ) {
    this.batches = [walker, passenger, platform]
  }
  static async load(
    scene: T.Scene,
    lighting: string,
    uniforms: Record<string, T.IUniform>,
    prepare: (mesh: T.Object3D) => Promise<unknown>,
  ) {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js')
    const glb = await new GLTFLoader().loadAsync(asset)
    const end = { value: 0 }
    const make = (name: string) => {
      const { geometry, material } = glb.scene.getObjectByName(name) as T.Mesh<
        T.BufferGeometry,
        T.MeshStandardMaterial
      >
      const distant = name === 'platform'
      if (!distant) geometry.computeTangents()
      geometry.computeBoundingSphere()
      const shader = new T.ShaderMaterial({
        side: name === 'walker' ? T.DoubleSide : T.FrontSide,
        vertexColors: distant,
        defines: { [name.toUpperCase()]: 1 },
        uniforms: {
          ...uniforms,
          activityEnd: end,
          paint: { value: material.map },
          relief: { value: material.normalMap },
          surface: { value: material.roughnessMap },
        },
        vertexShader: vertex,
        fragmentShader: lighting + shadowShader + finish + fade + fragment,
      })
      const batch = new Batch(scene, geometry, 1, 256 + roadTraffic.capacity * 4, shader)
      batch.name = name
      batch.setColorAt(0, new T.Color())
      return batch
    }
    const people = new Pedestrians(make('walker'), make('passenger'), make('platform'), end)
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
  walk(p: T.Vector3, rotation: T.Quaternion, reach: number, lift: number, variant: number) {
    if (this.visible(this.walker, p, rotation, this.end.value))
      this.walker.put(
        p,
        this.scale,
        this.state.setRGB(reach / this.scale.x, lift, variant),
        rotation,
      )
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
  flush() {
    for (const b of this.batches) b.flush()
  }
}
