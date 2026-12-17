import { TyreSpray } from './tyreSpray.ts'
import { GarageEffects } from './garageEffects.ts'
import lampShader from './shaders/vehicle-lamps.glsl?raw'
import type { Pedestrians } from './pedestrians.ts'
import { loadCourier } from './courier.ts'
import type { CameraVolumes } from './visibility.ts'
import * as T from 'three'
import passengers from './shaders/passengers.glsl?raw'
import glass from './shaders/vehicle-glass.glsl?raw'
import { core, roadTraffic as c, scenery, worldgen } from '../core/config.ts'
import { aspect, directions } from '../core/lanes.ts'
import { sidewalkTop } from '../core/crosswalks.ts'
import { laneHalf } from '../core/streetPlan.ts'
import { garage, type MotorTraffic, type Kind, type Motor } from '../core/motor.ts'
import { fraction } from '../core/seed.ts'
import { robots, robotAt } from '../core/cycles.ts'
import { timestep, type Game } from '../core/game.ts'
import { commuter, Model } from './nightModels.ts'
import { Batch, uploadInstances } from './batch.ts'
import {
  cyclist,
  stopSign,
  motorModel,
  bodyStyles,
  vehicleBody,
  signalModel,
  platformModel,
  bayMark,
  worksModel,
  robot,
} from './motorModels.ts'
import { shadowShader } from './shadows.ts'
import finish from './shaders/finish.glsl?raw'
import fade from './shaders/detail-fade.glsl?raw'
// Both courier LODs were authored in a 1.45 m envelope with the origin at tyre contact.
const bikeScale = c.fleet.bike[2] / 1.45
const bikeSize = new T.Vector3().setScalar(bikeScale)
const doorTravel = 0.49
const range = c.fade_end + Math.max(...Object.values(c.fleet).map(([l]) => l))
const V = T.Vector3,
  one = new V(1, 1, 1),
  white = new T.Color(1, 1, 1)
const cyan = new T.Color(0.06, 2.3, 3.3),
  gold = new T.Color(3.4, 1.22, 0.12)
function servicePaint(kind: Kind) {
  if (kind === 'taxi' || kind === 'bus' || kind === 'rescue' || kind === 'sweeper')
    return scenery.fleet[`${kind}_paint`]
  const slot = garage.findIndex((entry) => entry === kind)
  if (slot >= 0) return scenery.fleet.paint[slot % scenery.fleet.paint.length]
}
function atlas() {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 1152
  const ctx = canvas.getContext('2d')!
  ctx.textAlign = 'center'
  ctx.font = 'bold 89px monospace'
  for (const [i, label] of ['N07 LINE', 'TAXI', 'NW 817', 'STOP', 'A02 AIR'].entries()) {
    ctx.fillStyle = i === 3 ? '#b32027' : i === 2 ? '#fde7c3' : '#100f1a'
    ctx.fillRect(0, i * 128, 512, 128)
    ctx.fillStyle = i === 4 ? '#65fff6' : i === 3 ? '#ffffff' : i === 2 ? '#1b1a26' : '#ffbc60'
    ctx.fillText(label, 256, 96 + i * 128)
  }
  // The lower square holds a backlit route guide for each night service.
  for (const i of [0, 1]) {
    ctx.save()
    ctx.translate(i * 256, 640)
    ctx.fillStyle = '#132133'
    ctx.fillRect(0, 0, 256, 512)
    const accent = i ? '#70f8fe' : '#ffbd63'
    ctx.fillStyle = accent
    ctx.font = 'bold 41px monospace'
    ctx.fillText(i ? 'A02 AIR' : 'N07 LINE', 128, 60)
    ctx.font = 'bold 19px monospace'
    ctx.fillText('NIGHT SERVICE', 128, 92)
    ctx.fillRect(36, 129, 6, 252)
    ctx.textAlign = 'left'
    ctx.font = 'bold 20px monospace'
    for (const [j, text] of (i
      ? ['TERMINAL', 'BOARDING', 'ASCENT', 'CRUISE', 'ARRIVALS']
      : ['NORTH', 'AVENUE', 'CENTRAL', 'AVENUE', 'SOUTH']
    ).entries()) {
      const y = 130 + j * 62
      ctx.fillStyle = j === 2 ? accent : '#dae9ed'
      ctx.beginPath()
      ctx.arc(39, y, j === 2 ? 14 : 10, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillText(text, 73, y + 7)
    }
    ctx.fillStyle = accent
    ctx.fillRect(20, 424, 216, 2)
    ctx.fillText('NIGHTWALK', 28, 472)
    ctx.restore()
  }
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  return map
}
const vertex = `
// state stores lamp mode, indicator side, wheel travel and door opening.
// Label carries atlas UV, wheel centre or glass coordinates according to the joint.
attribute float joint;
attribute vec2 label;
attribute vec4 state;
attribute float occupied;
flat out float seatsTaken;
attribute vec4 springs;
attribute vec4 dents;
attribute vec2 panel;
varying vec2 uvSign;
varying vec3 P,N,tint,local;
flat out float part;
uniform float motorTime, crushFraction;
void main(){
 seatsTaken=occupied;part=joint;local=position;uvSign=label;
 vec3 p=position, motorNormal=normal;
 tint=color;
 if(abs(joint)==8.)p.z+=sign(joint)*state.w*${doorTravel};
 if(abs(joint)==1.)tint*=instanceColor;
 if(joint==7.){
 float theta=state.z/label.x;
 mat2 spin=mat2(cos(theta),sin(theta),-sin(theta),cos(theta));
 p.yz=label+spin*(p.yz-label);
 motorNormal.yz=spin*motorNormal.yz;
   vec2 axle=label.y>0.?springs.zw:springs.xy;
   p.y+=p.x>0.?axle.y:axle.x;
 }else if(any(greaterThan(dents,vec4(0.)))){
   vec2 hit=vec2(panel.x>0.?dents.w:dents.z,panel.y>0.?dents.x:dents.y);
   vec2 crush=hit*smoothstep(vec2(.32),vec2(1.),abs(panel));
   float damage=max(crush.x,crush.y);
   p.xz*=1.-crush*crushFraction;
   p.y*=1.-damage*crushFraction*(.5+.5*sin(19.*p.x+13.*p.z));
   tint*=1.-damage*.65;
 }
 if(joint==3.)tint=state.x<0.?vec3(.082):vec3(2.9,3.3,3.8);
 if(joint==17.&&state.x==1.)tint=vec3(3.7,.064,.021);
 if(joint==16.)tint=state.x<0.?vec3(.05):vec3(1.1,1.44,1.78);
 if(joint==4.)tint=vec3(1.7,.027,.01)*(state.x<0.?.1:state.x==1.?2.8:1.);
 if(joint==5.){
 float side=-sign(p.x);
 float phase=fract(motorTime*${c.indicator_hz.toFixed(3)})-.3*abs(p.x);
 tint*=(state.y==side||state.y==2.)&&phase>0.&&phase<.52?.5+phase*2.:.022;
 }
 if(joint==9.)tint=state.x==2.?vec3(2.1,2.3,2.6):vec3(.12);
 if(joint==6.)tint*=step(0.,sin(motorTime*11.)*sign(p.x))+.08;
 if(joint>=20.)tint*=joint==state.x?1.:.012;
 P=(instanceMatrix*vec4(p,1.)).xyz;
 N=mat3(instanceMatrix)*motorNormal;
 gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
}`
const fragment = `
varying vec3 N,tint,local;
varying vec2 uvSign;
flat in float part;
uniform sampler2D plates;
void main(){
 fadeDetail(${c.fade_end.toFixed(2)});
 vec3 n=normalize(N),v=normalize(cameraPosition-P);
 vec3 color=tint*ambientScale*(vec3(.33,.33,.48)+max(dot(n,normalize(vec3(.4,.89,-.32))),0.)*.86)*skyExposure(P,n);
 if(part==18.){
   vec2 pane=local.zy;
   float wet=texture2D(aggregate,pane*vec2(3.1,.32)).r-.56;
   vec3 ray=reflect(-v,n);
   ray.y+=wet*.033;
   float dots=length(fract(pane*32.)-.5);
   float frost=(1.-smoothstep(.66,1.46,local.y))*(1.-smoothstep(.18,.31,dots))*(1.-smoothstep(.006,.027,fwidth(pane.y)));
   float line=abs(local.y-1.68);
   color=vec3(.008,.028,.044)+streetReflection(ray,1.55+frost*3.)*vec3(.46,.65,.78);
   color+=vec3(.06,.12,.15)*frost+vec3(.19,.068,.024)*exp(-line*13.);
   color+=vec3(.085,.044,.017)*smoothstep(2.,2.53,local.y);
   color=wetGlass(color,pane,max(fwidth(pane.x),fwidth(pane.y)));
 }else if(part==19.){
   vec2 grain=vec2(local.z,local.y+local.x);
   float fibre=noise(grain*vec2(2.,83.))+.4*noise(grain*vec2(6.,251.));
   color=finishSurface(tint*vec3(.69,.49,.31)*(.67+.47*fibre)*(.76+.42*n.y),n,v,grain,.24,.15);
 }else if(part==-2.){
   vec3 r=reflect(-v,n);
   color=vehicleGlass(color,n,v)+vec3(.08,.38,.5)*pow(1.-abs(dot(v,n)),3.);
   color+=vec3(.38,.72,.82)*exp(-32.*abs(r.y-.14));
 }else if(part==2.){
   float height=uvSign.y;
   // Shade the sill and roof seal in pane space. The bus ceiling strips
   // cast a little warm light into the top of the side windows.
   float cabin=smoothstep(0.,.68,height)*(1.-smoothstep(.76,1.,height));
   color=vehicleGlass(color*(.55+.66*cabin),n,v);
   color=wetGlass(color,vec2(local.x+local.z,local.y),length(fwidth(local)));
   if(uvSign.x>.5){
     // Soft seat backs interrupt the light behind the tinted bus windows.
     float row=abs(fract(local.z/.73)-.5);
     float seat=(1.-smoothstep(.13,.28,row))*(1.-smoothstep(.24,.34,height+.3*row));
     color+=vec3(.076,.048,.027)*smoothstep(.03,.98,height);
     color*=1.-seat*.52;
     // Nine rows in the passenger saloon, clear of the front step.
     float rowId=clamp(floor((local.z+3.96)/.78),0.,8.);
     color=passengers(color,rowId,local.x,vec2(local.z+3.57-.78*rowId,local.y-1.93));
   }else if(seatsTaken>0. && abs(local.x)>.5 && local.z<0.){
     color=passengers(color,0.,local.x,vec2(local.z+.58,(height-.54)*.73));
   }
 }else{
   vec3 worn=finishSurface(color,n,v,faceMetres(local,n),.47,1.);
   if(abs(part)==1.){
     // Road spray collects along the lower painted panels.
     color=mix(color,worn,mix(.21,.055,smoothstep(.23,.91,local.y)));
     vec3 r=reflect(-v,n);
     float edge=pow(1.-clamp(dot(n,v),0.,1.),3.);
     float spray=texture2D(aggregate,vec2(local.z+local.x,local.y)*vec2(2.4,1.1)).r;
     color*=1.+surfaceWear*(spray-.55)*mix(.86,.24,smoothstep(.22,.88,local.y));
     float band=pow(max(0.,1.-abs(r.y-.09)),9.);
     vec3 neon=mix(vec3(.84,.17,.23),vec3(.07,.57,.76),.5+.5*sin(7.*r.x+P.x*.19+P.z*.13));
     float panes=smoothstep(.32,.49,fract((r.x+r.z)*4.+P.x*.07+P.z*.16));
     color+=neon*(band*(.29+.71*panes)+.048+edge*.68)*.117;
     if(part<0.){
       // Clear coat on the curved garage panels picks up street lamps and shop windows.
       float line=exp(-28.*abs(r.y-.11));
       vec3 reflection=streetReflection(r,1.7);
       color+=reflection*(.12+.32*edge)+neon*line*(.12+.23*panes);
       color+=vec3(.18,.23,.31)*smoothstep(.4,.96,r.y)*(.22+edge);
     }
   }else color=worn;
 }
 color+=displayLight(n)*(.24+.55*tint);
 if(max(tint.r,max(tint.g,tint.b))>1.)color=tint;
 float facing=clamp(dot(n,v),0.,1.);
 // Domed signal glass keeps its sky reflection even when the lamp is off.
 if(part>=20.){
   float r=length(uvSign);
   vec2 dots=uvSign*8.;
   dots.x+=.5*mod(floor(dots.y),2.);
   float facet=1.-smoothstep(.27,.49,length(fract(dots)-.5));
   float resolved=1.-smoothstep(.18,.5,fwidth(uvSign.y)*8.);
   vec3 ray=reflect(-v,n);
   color=tint*(1.16-.66*smoothstep(.48,1.,r))*mix(1.,.48+facet,resolved)
     +streetReflection(ray,3.3)*.38+vec3(.14,.21,.33)*pow(max(0.,ray.y),6.);
 }
 if(part==15.)color=texture2D(plates,vec2((step(1.,tint.b)+uvSign.x)*.5,uvSign.y*4./9.)).rgb*1.32;
 if(part==3.)color=projector(tint,uvSign,facing);
 if(part==4.||part==5.||part==6.||part==9.||part==16.)color=ribbedLens(tint,uvSign,facing);
 if(part>=10.&&part<=14.)color=texture2D(plates,vec2(uvSign.x,(18.-part+uvSign.y)/9.)).rgb*(part>=12.&&part<14.?.9:2.7);
 gl_FragColor=vec4(fog(color),1.);
}`
export class Motors {
  pools = new Map<string, Batch>()
  private crush = { value: scenery.fleet.crush_fraction }
  private clock = { value: 0 }
  private beams: Batch
  private shine: Batch
  private shade: Batch
  private jets: Batch
  private garageFX: GarageEffects
  private spray: TyreSpray
  private links: Parameters<typeof robotAt>[0][] = []
  private center = new V(Infinity, 0, Infinity)
  constructor(
    private scene: T.Scene,
    air: { shader: string; uniforms: Record<string, T.IUniform> },
  ) {
    const mat = new T.ShaderMaterial({
      vertexColors: true,
      uniforms: {
        ...air.uniforms,
        detailFadeStart: { value: c.fade_start / c.fade_end },
        motorTime: this.clock,
        crushFraction: this.crush,
        plates: { value: atlas() },
      },
      vertexShader: vertex,
      fragmentShader:
        air.shader + shadowShader + finish + glass + lampShader + fade + passengers + fragment,
    })
    const add = (name: string, g: T.BufferGeometry) => {
      const size = c.capacity * 4
      for (const key of ['state', 'springs', 'dents'])
        g.setAttribute(key, new T.InstancedBufferAttribute(new Float32Array(size * 4), 4))
      g.setAttribute('occupied', new T.InstancedBufferAttribute(new Float32Array(size), 1))
      const pos = g.attributes.position
      const panel = new T.BufferAttribute(new Float32Array(pos.count * 2), 2)
      const dims =
        c.fleet[name as Kind] ??
        (name === 'market'
          ? c.fleet.van
          : bodyStyles.some((style) => style === name)
            ? c.fleet.coupe
            : undefined)
      if (dims)
        for (let i = 0; i < pos.count; i++)
          panel.setXY(i, (2 * pos.getX(i)) / dims[1], (2 * pos.getZ(i)) / dims[0])
      g.setAttribute('panel', panel)
      if (!g.attributes.label)
        g.setAttribute(
          'label',
          new T.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2),
        )
      g.computeBoundingSphere()
      const batch = new Batch(scene, g, 1, size, mat)
      batch.name = name
      this.pools.set(name, batch)
    }
    for (const k of Object.keys(c.fleet)) add(k, motorModel(k as Kind))
    for (const style of bodyStyles) add(style, motorModel(style))
    add('stopSign', stopSign())
    add('signal', signalModel())
    for (const air of [false, true]) {
      add(air ? 'skyStop' : 'busStop', platformModel(air))
      add(air ? 'skyMark' : 'busMark', bayMark(air))
    }
    add('works', worksModel())
    add('rider', commuter(false))
    add('robot', robot())
    add('cycle', cyclist())
    const shape = (g: T.BufferGeometry) => {
      const m = new Model()
      m.joint = 1
      m.part(g, white, 0, 0, 0)
      return g
    }
    add('parcel', shape(new T.OctahedronGeometry(0.42)))
    add('gate', shape(new T.TorusGeometry(2.35, 0.065, 6, 40)))
    const patch = (dark: boolean, beam = false) =>
      new Batch(
        scene,
        new T.PlaneGeometry().rotateX(-Math.PI / 2),
        1,
        c.capacity * 8,
        new T.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          side: T.DoubleSide,
          blending: dark ? T.NormalBlending : T.AdditiveBlending,
          vertexShader: `varying vec2 q; varying vec3 tint;void main(){q=uv*2.-1.; tint=instanceColor;gl_Position=projectionMatrix*viewMatrix*instanceMatrix*vec4(position,1.);}`,
          fragmentShader: beam
            ? `varying vec2 q; varying vec3 tint;
          void main(){
            // +Z points ahead, towards decreasing plane V. The paired
            // beams start at the bumper and overlap further up the road.
            float travel=.5-.5*q.y;
            float spread=.24+.76*travel;
            float lateral=abs(q.x)/spread;
            float focus=1.-smoothstep(.08,1.,lateral);
            float falloff=smoothstep(0.,.13,travel)*(1.-smoothstep(.16,1.,travel));
            gl_FragColor=vec4(tint,.135*focus*falloff);
          }`
            : `varying vec2 q; varying vec3 tint;void main(){float a=1.-smoothstep(.15,1.,dot(q,q));gl_FragColor=vec4(tint,a*${dark ? '.74' : '.088'});}`,
        }),
      )
    this.beams = patch(false, true)
    this.spray = new TyreSpray(scene, air.uniforms)
    this.garageFX = new GarageEffects(scene)
    this.shine = patch(false)
    this.shade = patch(true)
    // Two camera-facing ribbons share the player's interpolated chassis transform.
    this.jets = new Batch(
      scene,
      new T.PlaneGeometry(),
      1,
      2,
      new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: T.DoubleSide,
        forceSinglePass: true,
        blending: T.AdditiveBlending,
        uniforms: { motorTime: this.clock },
        vertexShader: `
        varying vec2 plume;
        varying float energy,rocket;
        void main(){
          vec3 nozzle=instanceMatrix[3].xyz, axis=-instanceMatrix[2].xyz;
          vec3 side=cross(cameraPosition-nozzle,axis);
          side/=max(.0001,length(side));
          vec3 p=nozzle+axis*uv.y+side*position.x*length(instanceMatrix[0].xyz);
          plume=vec2(uv.x*2.-1.,uv.y);
          energy=instanceColor.r;
          rocket=instanceColor.g;
          gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
        }`,
        fragmentShader: `
        varying vec2 plume;
        varying float energy,rocket;
        uniform float motorTime;
        void main(){
          float y=plume.y, t=motorTime;
          float wave=sin(23.*y-35.*t)+.5*sin(45.*y-53.*t);
          float x=plume.x+.05*y*wave;
          float radius=abs(x)/(.52+.48*(1.-y)+.08*wave);
          float flame=1.-smoothstep(.05,1.,y+radius*.47);
          float core=exp(-36.*radius*radius)*flame;
          float halo=exp(-5.*x*x)*(1.-y);
          vec3 tint=mix(vec3(.005,.85,1.),vec3(.38,.018,1.),smoothstep(.22,.72,y+abs(x)));
          vec3 light=tint*(halo*.32+exp(-10.*radius*radius)*flame*3.);
          light+=vec3(1.6,3.,5.)*core*core;
          if(rocket>0.){
            // Repeating compression diamonds in the nozzle plume.
            float shock=.5+.5*cos(31.*y-1.4*sin(23.*t));
            float beam=exp(-x*x*(14.+64.*shock))*(1.-smoothstep(.08,1.,y));
            light+=rocket*beam*mix(vec3(.45,.07,1.7),vec3(1.45,2.,3.),shock*shock);
          }
          // Short streaks diverge from the jet as they cool.
          for(int i=0;i<6;i++){
            float seed=float(i)*.618;
            float age=fract(t*(2.6+seed*.23)+seed);
            float spread=(.34+.48*fract(seed*2.3))*(mod(float(i),2.)*2.-1.);
            vec2 delta=vec2(plume.x-spread*(.25+.75*y), y-age);
            delta*=vec2(45.,13.);
            light+=vec3(.22,.72,1.)*exp(-dot(delta,delta))*sin(age*3.14159);
          }
          gl_FragColor=vec4(light*energy,1.);
        }`,
      }),
    )
  }
  // Keep the procedural bike live until the textured replacement is ready.
  async loadCourier(lighting: string, prepare: (mesh: T.Object3D) => Promise<unknown>) {
    const batch = this.pools.get('bike')!
    const base = batch.material as T.ShaderMaterial
    const [near, far] = await loadCourier(
      this.scene,
      lighting,
      base.uniforms,
      batch.instanceMatrix.count,
      prepare,
    )
    this.scene.remove(batch)
    batch.geometry.dispose()
    batch.dispose()
    this.pools.set('bike', near)
    this.pools.set('distant', far)
  }
  private workerRotation = new T.Quaternion()
  update(
    t: MotorTraffic,
    eye: T.Vector3,
    g: Game,
    lag: number,
    view: CameraVolumes,
    people?: Pedestrians,
  ) {
    const bounds = new T.Sphere(),
      position = new V()
    this.crush.value = scenery.fleet.crush_fraction
    const time = (this.clock.value = t.time)
    this.garageFX.begin(g.street.seat?.car)
    for (const b of this.pools.values()) b.count = 0
    this.spray.count = this.jets.count = this.beams.count = this.shine.count = this.shade.count = 0
    const { headlight_throw_m: throwLength, headlight_width_m: beamWidth } = scenery.fleet
    const rot = new T.Quaternion(),
      angles = new T.Euler(),
      loc = new V(),
      size = new V(),
      paint = new T.Color()
    const orient = (yaw: number, pitch = 0) => rot.setFromEuler(angles.set(pitch, yaw, 0, 'YXZ'))
    const emit = (
      key: string,
      p: T.Vector3,
      color = white,
      a = 0,
      b = 0,
      d = 0,
      e = 0,
      car?: Motor,
    ) => {
      const batch = this.pools.get(key)!
      if (batch.count >= batch.instanceMatrix.count) return
      const scale = key === 'bike' || key === 'distant' ? bikeSize : one
      bounds.copy(batch.geometry.boundingSphere!)
      bounds.center.multiply(scale)
      bounds.radius *= scale.x
      bounds.center.applyQuaternion(rot).add(p)
      bounds.radius += doorTravel + (car?.free ? c.driving.travel_m : 0)
      if (!view.intersects(bounds) || bounds.distanceToPoint(eye) > c.fade_end) return
      batch.geometry.attributes.occupied?.setX(batch.count, car ? t.foot.seatMask(car) : 0)
      batch.geometry.attributes.state.setXYZW(batch.count, a, b, d / scale.x, e)
      if (car && key !== 'bike' && key !== 'distant') {
        const wheels = car.free?.wheels,
          dents = car.dents
        batch.geometry.attributes.springs.setXYZW(
          batch.count,
          wheels?.[0] ?? 0,
          wheels?.[1] ?? 0,
          wheels?.[2] ?? 0,
          wheels?.[3] ?? 0,
        )
        batch.geometry.attributes.dents.setXYZW(batch.count, dents[0], dents[1], dents[2], dents[3])
      }
      batch.put(p, scale, color, rot)
    }

    // Use the same seed at the kerb and throughout the boarding animation.
    const rider = (p: T.Vector3, laneSeed: number) => {
      if (people) people.wait(p, rot, c.fade_end, fraction(laneSeed, 965))
      else emit('rider', p)
    }
    const put = (
      key: string,
      p: T.Vector3,
      color = white,
      a = 0,
      b = 0,
      d = 0,
      e = 0,
      car?: Motor,
    ) => {
      if (key === 'bike' && this.pools.has('distant')) {
        const { model_end, fade_start_fraction } = scenery.visibility
        // Use one weight for the entire bike, including the mirrors and wheels.
        const blend = T.MathUtils.smoothstep(
          eye.distanceTo(p),
          model_end * fade_start_fraction,
          model_end,
        )
        if (blend < 1) emit(key, p, color, a, b, d, blend)
        if (blend > 0) emit('distant', p, color, a, b, d, blend)
      } else emit(key, p, color, a, b, d, e, car)
    }
    for (const group of [t.cars, t.express.cars, t.parked])
      for (const v of group) {
        const dist = eye.distanceTo(v.p)
        if (dist > range) continue
        const pos = position.lerpVectors(v.p, v.prev, lag)
        const yaw =
          v.yaw + Math.atan2(Math.sin(v.lastYaw - v.yaw), Math.cos(v.lastYaw - v.yaw)) * lag
        const suspension = v.free
        if (suspension) {
          rot.copy(suspension.orientation).slerp(suspension.previousOrientation, lag)
          // Model origins are at tyre level. Rotate about the chassis centre.
          pos.y += v.height / 2
          pos.add(loc.set(0, -v.height / 2, 0).applyQuaternion(rot))
        } else orient(yaw, v.pitch)
        const point = (x: number, y: number, z: number) =>
          loc.set(x, y, z).applyQuaternion(rot).add(pos)
        const indicator =
          v.changingAt !== undefined ? (v.inner ? 1 : -1) : v.indicator === 3 ? -1 : v.indicator
        const door =
          v.kind === 'coupe'
            ? 0
            : Math.min(1, Math.min(v.dwell, v.stopDuration - v.dwell) / scenery.fleet.door_seconds)
        put(
          vehicleBody(v.kind, v.id),
          pos,
          paint.set(
            servicePaint(v.kind) ??
              scenery.fleet.paint[Math.abs(v.id) % scenery.fleet.paint.length],
          ),
          v.parked ? -1 : v.step < 0 ? 2 : +v.brake,
          v.parked
            ? t.bays.some((b) => b.lane === v.lane && b.kind === 'fault')
              ? 2
              : 0
            : v.dwell
              ? 2
              : indicator,
          v.distance,
          door,
          v,
        )
        const fade = 1 - T.MathUtils.smoothstep(dist, c.fade_start, c.fade_end)
        if (v === g.street.seat?.car)
          this.garageFX.draw(v, pos, rot, time - lag * timestep, fade, this.shine, lag)
        const boost = v === g.street.seat?.car ? g.street.nitro : 0
        const energy = boost > 0 ? fade * scenery.fleet.nitro_glow * Math.sqrt(boost) : 0
        const rocket =
          v.kind === 'rocket' && core.graphics.speed_effects ? scenery.fleet.garage_glow : 0
        const jetLength = scenery.fleet.nitro_length_m * (0.3 + 0.7 * boost) * (1 + rocket * boost)
        const rear = -v.length * 0.5 * (1 - v.dents[1] * this.crush.value)
        if (energy > 0) {
          for (const side of [-1, 1]) {
            const pulse = 1 + 0.08 * Math.sin(41 * time + side)
            this.jets.put(
              point(side * v.width * 0.3, v.kind === 'rocket' ? 0.82 : 0.32, rear),
              size.set(scenery.fleet.nitro_width_m * pulse, 1, jetLength * pulse),
              paint.setRGB(energy, rocket, 0),
              rot,
            )
          }
        }
        if (suspension) {
          orient(yaw)
          pos.lerpVectors(v.p, v.prev, lag)
          pos.y = suspension.surface
        }
        if (energy > 0)
          this.shine.put(
            point(0, 0.05, rear - jetLength / 2),
            size.set(v.width + 2 * scenery.fleet.nitro_width_m, 1, 2 * jetLength),
            paint.setRGB(0.25, 0.9, 3.2).multiplyScalar(energy),
            rot,
          )
        if (fade > 0) {
          this.shade.put(
            point(0, 0.037, 0),
            size.set(v.width * 1.52 * fade, 1, v.length * 1.32 * fade),
            paint.set(0x030312),
            rot,
          )
          const bike = v.singleTrack
          if (bike) {
            for (const z of [-0.574, 0.674])
              this.shade.put(
                point(0, 0.039, z * bikeScale),
                size.set(0.34 * fade * bikeScale, 1, 0.68 * fade * bikeScale),
                paint.set(0x030312),
                rot,
              )
          }
          const sprayEnd = scenery.visibility.model_end
          if (
            !v.parked &&
            v.speed > 0 &&
            (t.rain > 0 || suspension?.slipping) &&
            dist < sprayEnd &&
            (!suspension || suspension.grounded > 0)
          ) {
            const wet =
              (suspension?.slipping ? 1 : t.rain) *
              (1 -
                T.MathUtils.smoothstep(
                  dist,
                  sprayEnd * scenery.visibility.fade_start_fraction,
                  sprayEnd,
                ))
            for (const side of bike ? [0] : [-1, 1]) {
              const axle =
                (v.step < 0 ? 1 : -1) *
                (bike ? 0.78 * bikeScale : v.length * 0.5 * c.wheelbase_fraction)
              this.spray.wheel(
                point(side * (v.width * 0.5 - 0.125), 0, axle),
                rot,
                side,
                v.id,
                v.speed,
                wet,
                v.brake,
                v.step < 0,
                suspension?.slipping,
              )
            }
          }
          if (!v.parked && (!suspension || suspension.grounded > 0))
            for (const side of bike ? [0] : [-1, 1]) {
              this.beams.put(
                point(side * v.width * 0.305, 0.044, (v.length + throwLength) * 0.5),
                size.set(bike ? (beamWidth * 2) / 3 : beamWidth, 1, throwLength),
                (bike
                  ? paint.setRGB(0.86, 0.69, 0.5)
                  : paint.setRGB(0.45, 0.63, 0.85)
                ).multiplyScalar(fade),
                rot,
              )
              this.shine.put(
                point(side * v.width * 0.3, 0.048, -v.length * 0.5 - 0.5),
                size.set(1.7, 1, 3.1),
                paint.setRGB(v.brake ? 1.75 : 0.69, 0.016, 0.004).multiplyScalar(fade),
                rot,
              )
            }
        }
        if (v.kind === 'van' && v.dwell > 0 && v.pull > 0) {
          // A courier steps out behind the van, sets down the parcel and returns.
          const f = 1 - v.dwell / c.dwell_seconds
          const travel = Math.min(1, f * 3, (1 - f) * 3)
          const x = -c.parking_clearance - 0.45 - travel
          const z = -v.length / 2 - 0.55
          const y = worldgen.roads.curb_height
          const worker = point(x, y, z)
          const phase = travel * Math.PI * 2
          if (people)
            people.walk(
              worker,
              this.workerRotation.setFromEuler(
                angles.set(0, yaw + ((f < 0.5 ? -1 : 1) * Math.PI) / 2, 0, 'YXZ'),
              ),
              0.17 * Math.sin(phase),
              travel === 1 ? 0 : Math.cos(phase),
              fraction(v.id, 965),
              0,
              time,
              true,
              travel,
            )
          else rider(worker, v.id)
          const lower = T.MathUtils.smoothstep(f, 1 / 3, 0.5)
          put(
            'parcel',
            point(
              Math.min(x, -c.parking_clearance - 0.45) - (f > 0.5 ? 1 - travel : 0),
              y + 1.05 - 0.8 * lower,
              z - 0.4,
            ),
            gold,
          )
        }
        if (v.cargo && (core.ui.parcel_markers || g.street.courier === v)) {
          orient(time * 1.6)
          put(
            'parcel',
            loc
              .copy(pos)
              .add(
                new V(
                  0,
                  v.height + 1 + 0.15 * Math.sin(time * scenery.fleet.marker_radians_per_second),
                  0,
                ),
              ),
            gold,
          )
        }
      }
    for (const l of t.stops) {
      const p = l.point(l.length, loc, 1)
      if (eye.distanceTo(p) > range) continue
      orient(Math.atan2(-l.X, -l.Z))
      p.x -= (c.parking_clearance + 0.42) * l.Z
      p.z += (c.parking_clearance + 0.42) * l.X
      put('stopSign', p)
    }
    for (const n of t.signals) {
      if (Math.hypot(n.x - eye.x, n.z - eye.z) > range) continue
      for (let d = 0; d < 4; d++) {
        if (!(n.mask & directions[d])) continue
        const x = [1, 0, -1, 0][d],
          z = [0, 1, 0, -1][d]
        const half = n.col.half === worldgen.roads.major_width / 2 ? laneHalf : n.col.half
        const p = new V(
          n.x + (x + z) * (half + 0.44),
          worldgen.roads.road_height,
          n.z + (z - x) * (n.row.half + 0.44),
        )
        orient(Math.atan2(x, z))
        const light = aspect(n, d, time)
        put('signal', p, white, light === 'red' ? 20 : light === 'amber' ? 21 : 22)
        const amount = 1 - T.MathUtils.smoothstep(eye.distanceTo(p), c.fade_start, c.fade_end)
        if (amount > 0)
          this.shine.put(
            p.add(new V(-x * 1.6, 0.053, -z * 1.6)),
            size.set(4, 1, 6),
            paint
              .set(light === 'red' ? 0xf81914 : light === 'green' ? 0x17f7ae : 0xffaa14)
              .multiplyScalar(amount * 0.54),
            rot,
          )
      }
    }
    const guided = t === g.street.traffic ? g.street.guide(g.p) : undefined
    for (const stop of t.transit.platforms) {
      if (eye.distanceTo(stop.p) > range) continue
      const air = stop.line === 'A02'
      orient(Math.atan2(stop.lane.X, stop.lane.Z))
      put(air ? 'skyMark' : 'busMark', stop.p)
      put(air ? 'skyStop' : 'busStop', stop.kerb)
      const shuttle = air ? t.transit.shuttles.find((s) => s.at?.id === stop.id) : undefined
      const bus =
        !air && t.cars.find((v) => v.kind === 'bus' && v.dwell > 0 && v.lane.key === stop.lane.key)
      if (!bus && !shuttle && !t.foot.queues.has(stop.id)) {
        const pos = loc.set(0.09, 0, 1.38).applyQuaternion(rot).add(stop.kerb)
        orient(Math.atan2(stop.lane.Z, -stop.lane.X))
        rider(pos, stop.lane.seed)
      }
      if (guided?.id === stop.id) {
        orient(time)
        put(
          'parcel',
          loc
            .copy(stop.kerb)
            .add(
              new V(0, 4.3 + 0.12 * Math.sin(time * scenery.fleet.marker_radians_per_second), 0),
            ),
          air ? cyan : gold,
        )
      }
    }
    for (const { lane, kind, p } of t.bays) {
      if (eye.distanceTo(p) > range) continue
      orient(Math.atan2(lane.X, lane.Z))

      if (kind === 'works')
        for (const z of [-3, 3]) put('works', loc.set(0, 0, z).applyQuaternion(rot).add(p))
      if (kind === 'loading') {
        // Keep both feet on the sidewalk during the hand-off.
        const x = -c.parking_clearance - 0.72 - 0.47 * Math.sin(time * 0.75)
        const z = -3.84
        rider(loc.set(x, worldgen.roads.curb_height, z).applyQuaternion(rot).add(p), lane.seed)
        put(
          'parcel',
          loc
            .set(
              x,
              worldgen.roads.curb_height + 1.17 * scenery.street.pedestrian_scale,
              z + 0.4 * scenery.street.pedestrian_scale,
            )
            .applyQuaternion(rot)
            .add(p),
          paint.set(0xc18f5c),
        )
      }
    }
    if (Math.hypot(eye.x - this.center.x, eye.z - this.center.z) > worldgen.chunks.size / 2) {
      this.center.copy(eye)
      this.links = [...robots(eye.x, eye.z, c.radius)]
    }
    const shadow = () => {
      const fade = 1 - T.MathUtils.smoothstep(eye.distanceTo(loc), c.fade_start, c.fade_end)
      if (fade > 0)
        this.shade.put(
          loc.setY(sidewalkTop + 0.015),
          size.set(0.8 * fade, 1, 2.3 * fade),
          paint.set(0x030312),
          rot,
        )
    }
    for (const link of this.links) {
      const robot = robotAt(link, time)
      orient(robot.yaw)
      loc.set(robot.x, sidewalkTop, robot.z)
      put('robot', loc)
      shadow()
    }
    for (const rider of t.cycles.riders) {
      rot.setFromEuler(angles.set(0, rider.yaw, rider.lean, 'YXZ'))
      loc.set(rider.x, sidewalkTop, rider.z)
      if (people) people.ride(loc, rot, rider.wheelDistance, rider.variant)
      else put('cycle', loc)
      orient(rider.yaw)
      shadow()
    }
    if (t === g.street.traffic && g.street.goal) {
      const p = g.street.goal
      orient(Math.atan2(eye.x - p.x, eye.z - p.z))
      put(
        'gate',
        loc.copy(p).add(new V(0, g.street.courier ? 4.8 : 2.4, 0)),
        g.street.courier ? gold : cyan,
      )
    }
    for (const b of this.pools.values()) {
      b.flush()
      for (const key of ['state', 'springs', 'dents', 'occupied'])
        if (b.geometry.attributes[key])
          uploadInstances(b.geometry.attributes[key] as T.BufferAttribute, b.count)
    }
    this.beams.flush()
    this.shine.flush()
    this.shade.flush()
    this.jets.flush()
    this.garageFX.flush()
    this.spray.flush()
  }
}
