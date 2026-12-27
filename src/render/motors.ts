// Street traffic renderer: instanced pools for every vehicle body, kerbside fixture and
// delivery robot, plus the ground patches (headlight beams, glows, contact shadows), nitro
// jets, tyre spray and garage effects drawn around them. Rebuilt from simulation state each frame.

import * as T from 'three'

import { alignToRoad, axlesFor } from './road-pose.ts'
import motorDetail from './shaders/motor-detail.glsl?raw'
import { firstPanel, paintFleet, panelHeight } from './textures/fleet.ts'

import { core, roadTraffic, scenery, worldgen } from '../core/config.ts'
import { coaches } from '../core/crosstown.ts'
import { sidewalkTop } from '../core/crosswalks.ts'
import { robots, robotAt } from '../core/cycles.ts'
import { timestep, type Game } from '../core/game.ts'
import { corner } from '../core/skyway-layout.ts'
import { wayKit } from '../core/skyway.ts'
import { signalAspect, directions } from '../core/lanes.ts'
import { garage, type MotorTraffic, type Kind, type Motor } from '../core/motor.ts'
import { fraction } from '../core/seed.ts'
import { laneHalf } from '../core/street-plan.ts'
import { Batch, uploadInstances } from './batch.ts'
import { loadCourier } from './courier.ts'
import { GarageEffects } from './garage-effects.ts'
import {
  cyclist,
  stopSign,
  motorModel,
  bodyStyles,
  vehicleBody,
  signalModel,
  platformModel,
  platformHeight,
  platformPaving,
  bayMark,
  worksModel,
  robot,
} from './motor-models.ts'
import { commuter, Model } from './night-models.ts'
import type { Pedestrians } from './pedestrians.ts'
import { shadowShader } from './shadows.ts'
import fade from './shaders/detail-fade.glsl?raw'
import finish from './shaders/finish.glsl?raw'
import passengers from './shaders/passengers.glsl?raw'
import glass from './shaders/vehicle-glass.glsl?raw'
import lampShader from './shaders/vehicle-lamps.glsl?raw'
import { TyreSpray } from './tyre-spray.ts'
import type { CameraVolumes } from './visibility.ts'

const V = T.Vector3
const contacts = Object.fromEntries(
  Object.entries(roadTraffic.fleet).map(([kind, [length]]) => [
    kind,
    axlesFor(kind as Kind, length),
  ]),
)

// Both courier LODs were authored in a 1.45 m envelope with the origin at tyre contact.
const bikeScale = roadTraffic.fleet.bike[2] / 1.45
const bikeSize = new T.Vector3().setScalar(bikeScale)

/** How far a sliding door moves back along the body when fully open, metres. */
const doorTravel = 0.49

/** Draw distance for anything placed relative to a vehicle origin: fade end plus the longest body. */
const drawRange =
  roadTraffic.fade_end + Math.max(...Object.values(roadTraffic.fleet).map(([length]) => length))

const unitScale = new V(1, 1, 1),
  white = new T.Color(1, 1, 1)

/** HDR marker tints: cyan for the air line and plain goals, gold for parcels, courier goals and the bus line. */
const cyan = new T.Color(0.06, 2.3, 3.3),
  gold = new T.Color(3.4, 1.22, 0.12)

/** Near-black tint of the soft contact shadows under vehicles and robots. */
const shadowTint = 0x030312

/** Signal lamp joint ids in the vehicle shader (`joint >= 20`). */
const signalLamp = { red: 20, amber: 21, green: 22 } as const

// Kerb-side offsets of the four approaches to a signalled junction, indexed like `directions`.
const approachX = [1, 0, -1, 0],
  approachZ = [0, 1, 0, -1]

const bothSides = [-1, 1],
  centreOnly = [0]

/** Fore and aft offsets of the two small shadows under a single-track vehicle, unscaled metres. */
const bikeShadowZ = [-0.574, 0.674]

// Per-frame scratch shared by the update helpers. Batches copy values immediately.
const rotation = new T.Quaternion()
const euler = new T.Euler()
const vehiclePosition = new V()
const scratchPoint = new V()
const scratchSize = new V()
const scratchOffset = new V()
const signalPosition = new V()
const paint = new T.Color()
const bounds = new T.Sphere()

/** Set the shared rotation from a heading and optional pitch, radians. */
const orient = (yaw: number, pitch = 0) => rotation.setFromEuler(euler.set(pitch, yaw, 0, 'YXZ'))

/** Body-space point (metres) moved into world space by the current vehicle pose. */
const onVehicle = (x: number, y: number, z: number) =>
  scratchPoint.set(x, y, z).applyQuaternion(rotation).add(vehiclePosition)

/** Livery for service vehicles and garage models; undefined means pick by vehicle id. */
function servicePaint(kind: Kind) {
  if (kind === 'taxi' || kind === 'bus' || kind === 'rescue' || kind === 'sweeper')
    return scenery.fleet[`${kind}_paint`]
  const slot = garage.findIndex((entry) => entry === kind)
  if (slot >= 0) return scenery.fleet.paint[slot % scenery.fleet.paint.length]
}

/**
 * Paint the sign atlas: five 128 px label strips (bus line, taxi, plate, stop, air line) on
 * top, then two 256 x 512 backlit route guides for the night services below.
 */
function atlas() {
  const canvas = document.createElement('canvas')
  canvas.width = 512 * coaches.length
  canvas.height = 1152 + panelHeight
  const ctx = canvas.getContext('2d')!
  paintFleet(ctx)
  ctx.translate(0, panelHeight)
  for (const [column, line] of coaches.entries()) {
    ctx.save()
    ctx.translate(512 * column, 0)
    ctx.textAlign = 'center'
    ctx.font = 'bold 89px monospace'
    for (const [i, label] of [line + ' LINE', 'TAXI', '', 'STOP', 'A02 AIR'].entries()) {
      ctx.fillStyle = i === 3 ? '#b32027' : i === 2 ? '#fde7c3' : '#100f1a'
      ctx.fillRect(0, i * 128, 512, 128)
      ctx.fillStyle = i === 4 ? '#65fff6' : i === 3 ? '#ffffff' : i === 2 ? '#1b1a26' : '#ffbc60'
      if (i === 2) {
        // The first column holds the plate frame, the other three store four glyphs each.
        ctx.font = 'bold 91px monospace'
        if (column === 0) {
          ctx.lineWidth = 6
          ctx.strokeStyle = '#4b382f'
          ctx.strokeRect(7, 7, 498, 114)
          ctx.fillText('NW', 102, 96 + i * 128)
          for (const x of [26, 486]) ctx.fillRect(x - 5, i * 128 + 59, 10, 10)
        } else {
          for (let k = 0; k < 4; k++)
            ctx.fillText(String(((column - 1) * 4 + k) % 10), 64 + 128 * k, 96 + i * 128)
        }
        ctx.font = 'bold 89px monospace'
      } else ctx.fillText(label, 256, 96 + i * 128)
    }

    // The lower square holds a backlit route guide for each night service.
    for (const air of [0, 1]) {
      ctx.save()
      ctx.translate(air * 256, 640)
      ctx.fillStyle = '#132133'
      ctx.fillRect(0, 0, 256, 512)
      const accent = air ? '#70f8fe' : '#ffbd63'
      ctx.fillStyle = accent
      ctx.font = 'bold 41px monospace'
      ctx.fillText(air ? 'A02 AIR' : line + ' LINE', 128, 60)
      ctx.font = 'bold 19px monospace'
      ctx.fillText('NIGHT SERVICE', 128, 92)
      ctx.fillRect(36, 129, 6, 252)
      ctx.textAlign = 'left'
      ctx.font = 'bold 20px monospace'
      const stops = air
        ? ['TERMINAL', 'BOARDING', 'ASCENT', 'CRUISE', 'ARRIVALS']
        : line === 'N07'
          ? ['NORTH', 'AVENUE', 'CENTRAL', 'AVENUE', 'SOUTH']
          : line === 'C01'
            ? ['LOCAL', 'WEST', 'NORTH', 'EAST', 'SOUTH']
            : line === 'M05'
              ? ['MARKET', 'LOCAL', 'EAST / WEST', 'ALL STOPS', 'MARKET']
              : ['RAIL', 'EXPRESS', 'EAST / WEST', 'EXPRESS', 'RAIL']
      for (const [j, text] of stops.entries()) {
        const y = 130 + j * 62
        // The middle stop is the current one.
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

    ctx.restore()
  }
  const map = new T.CanvasTexture(canvas)
  map.anisotropy = 4
  map.colorSpace = T.SRGBColorSpace
  return map
}

/**
 * Vehicle vertex shader. Per-instance `state` holds lamp mode, indicator side, wheel travel
 * and door opening. `joint` tags each part: 1 painted body (-1 clear-coated), 7 wheels,
 * 8 sliding doors (sign gives the direction), 20 and up signal lamps; the other ids select
 * lamp, glass and shelter finishes. Wheels spin and ride the springs; bodies crumple under dents.
 */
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
varying vec2 bodyUV;
varying vec2 uvSign;
varying vec3 P,N,tint,local;
flat out float part;
flat out float routeIndex;
uniform float motorTime, crushFraction;
void main(){
 // Four indicators per route and four routes per registration number.
 float group=floor((state.y+1.)*.25);
 float indicator=state.y-group*4.;
 routeIndex=joint==12.?floor(group*.25):mod(group,4.);
 bodyUV=panel;seatsTaken=occupied;part=joint;local=position;uvSign=label;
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
 float phase=fract(motorTime*${roadTraffic.indicator_hz.toFixed(3)})-.3*abs(p.x);
 tint*=(indicator==side||indicator==2.)&&phase>0.&&phase<.52?.5+phase*2.:.022;
 }
 if(joint==9.)tint=state.x==2.?vec3(2.1,2.3,2.6):vec3(.12);
 if(joint==6.)tint*=step(0.,sin(motorTime*11.)*sign(p.x))+.08;
 if(joint>=20.)tint*=joint==state.x?1.:.012;
 P=(instanceMatrix*vec4(p,1.)).xyz;
 N=mat3(instanceMatrix)*motorNormal;
 gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
}`
/** Vehicle fragment shader: paint, glass, lamps, sign atlas and passengers by part. */
const fragment = `
varying vec3 N,tint,local;
varying vec2 uvSign;
flat in float part;
flat in float routeIndex;
varying vec2 bodyUV;
uniform sampler2D plates;
${motorDetail}
const float guideShare=1152./${(1152 + panelHeight).toFixed(1)};

void main(){
 fadeDetail(${roadTraffic.fade_end.toFixed(2)});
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
   float footprint=length(fwidth(local));
   if(uvSign.x>.5){
     // Soft seat backs interrupt the light behind the tinted bus windows.
     float row=abs(fract(local.z/.73)-.5);
     float seat=(1.-smoothstep(.13,.28,row))*(1.-smoothstep(.24,.34,height+.3*row));
     color+=vec3(.076,.048,.027)*smoothstep(.03,.98,height);
     color*=1.-seat*.52;
     color=saloon(color,height);
     // Nine rows in the passenger saloon, clear of the front step.
     float rowId=clamp(floor((local.z+3.96)/.78),0.,8.);
     color=passengers(color,rowId,local.x,vec2(local.z+3.57-.78*rowId,local.y-1.93),footprint);
   }else{
     color=cabinTrim(color,bodyUV,height);
     if(seatsTaken>0. && abs(local.x)>.5 && local.z<0.){
       color=passengers(color,0.,local.x,vec2(local.z+.58,(height-.54)*.73),footprint);
     }
   }
   color=wetGlass(color,vec2(local.x+local.z,local.y),footprint);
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
     // A shallow shoulder line catches the skyline even on the stamped steel bodies.
     if(part>0.)color+=streetReflection(r,2.65)*(.095+edge*.19)+vec3(.10,.136,.162)*exp(-28.*abs(r.y-.16));
   }else if(part==7.)color=wheelFinish(worn);
   else color=worn;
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
 if(part<=${firstPanel}.){
   float id=${firstPanel}.-part;
   vec2 st=clamp(uvSign,.006,.994);
   vec2 tile=(vec2(mod(id,4.),3.-floor(id/4.))+st)*.25;
   vec3 ink=texture2D(plates,vec2(tile.x,guideShare+tile.y*(1.-guideShare))).rgb;
   color=finishSurface(ink*(id>=10.&&id<14.?1.08:.73),n,v,local.xy+local.zy,.44,.8);
 }
 if(part==15.)color=texture2D(plates,vec2((routeIndex+(step(1.,tint.b)+uvSign.x)*.5)*.25,uvSign.y*4./9.*guideShare)).rgb*1.32;
 if(part==3.)color=projector(tint,uvSign,facing);
 if(part==4.||part==5.||part==6.||part==9.||part==16.)color=ribbedLens(tint,uvSign,facing);
 if(part==12.){
   // NW and three persistent fleet digits. Use a common mip footprint across character boundaries.
   float digitX=(uvSign.x-.344)*5.2;
   float x=uvSign.x*.25;
   if(digitX>=0.&&digitX<3.){
     float place=floor(digitX);
     float divisor=place<.5?100.:place<1.5?10.:1.;
     float digit=mod(floor(routeIndex/divisor),10.);
     x=.25+(digit+fract(digitX))/16.;
   }
   vec2 st=vec2(x,(6.+uvSign.y)/9.*guideShare);
   vec2 footprint=uvSign*vec2(.25,guideShare/9.);
   color=textureGrad(plates,st,dFdx(footprint),dFdy(footprint)).rgb*.91;
 }else if(part>=10.&&part<=14.)color=texture2D(plates,vec2((routeIndex+uvSign.x)*.25,(18.-part+uvSign.y)/9.*guideShare)).rgb*(part>=12.&&part<14.?.9:2.7);
 // Reduce bloom when a pixel spans the width of the trim or LED lettering (1–4 cm).
 float footprintMetres=length(fwidth(local));
 if((part==0.&&max(tint.r,max(tint.g,tint.b))>1.)||part==10.||part==15.)
   color*=1.-.5*smoothstep(.01,.04,footprintMetres);
 gl_FragColor=vec4(fog(color),1.);
}`

/**
 * Flat ground patch batch (unit plane lying in XZ). `dark` patches blend normally as contact
 * shadows; the others are additive glows, and `beam` gives them a headlight cone falloff.
 */
function groundPatches(scene: T.Scene, dark: boolean, beam = false) {
  return new Batch(
    scene,
    new T.PlaneGeometry().rotateX(-Math.PI / 2),
    1,
    roadTraffic.capacity * 8,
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
}

/**
 * Two camera-facing nitro ribbons sharing the player's interpolated chassis transform.
 * Instance colour: red is energy, green is the rocket shock-diamond strength.
 */
function jetRibbons(scene: T.Scene, timeUniform: T.IUniform<number>) {
  return new Batch(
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
      uniforms: { motorTime: timeUniform },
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

/** Give a plain geometry the vehicle shader's attributes as a single painted body part. */
function paintedShape(geometry: T.BufferGeometry) {
  const model = new Model()
  model.joint = 1
  model.part(geometry, white, 0, 0, 0)
  return geometry
}

/**
 * Renders street traffic and its kerbside furniture from `MotorTraffic` state. One instanced
 * pool per model key (vehicle bodies, signs, signals, stops, robots, markers) shares a single
 * vehicle shader whose per-instance `state`, `springs`, `dents` and `occupied` attributes
 * drive lamps, doors, wheels, suspension, crash damage and passengers.
 */
export class Motors {
  /** Instanced batch per model key. Browser tests read this. */
  pools = new Map<string, Batch>()

  private crushUniform = { value: scenery.fleet.crush_fraction }
  private timeUniform = { value: 0 }
  private headlightBeams: Batch
  private glowPatches: Batch
  private shadowPatches: Batch
  /** Nitro jet ribbons. Browser tests read this. */
  private jets: Batch
  /** Browser tests read this. */
  private garageFX: GarageEffects
  private tyreSpray: TyreSpray
  private robotRoutes: Parameters<typeof robotAt>[0][] = []
  /** Eye position when the robot routes were last gathered; Infinity forces the first fetch. */
  private robotCentre = new V(Infinity, 0, Infinity)
  private workerRotation = new T.Quaternion()

  // Inputs of the update in progress, kept as fields so helpers need no closures.
  private traffic!: MotorTraffic
  private eye!: T.Vector3
  private view!: CameraVolumes
  private people?: Pedestrians

  constructor(
    private scene: T.Scene,
    air: { shader: string; uniforms: Record<string, T.IUniform> },
  ) {
    const material = new T.ShaderMaterial({
      defines: { RIGID_GRADE: 1, MOTOR_GRADE: 1 },
      vertexColors: true,
      uniforms: {
        ...air.uniforms,
        detailFadeStart: { value: roadTraffic.fade_start / roadTraffic.fade_end },
        motorTime: this.timeUniform,
        crushFraction: this.crushUniform,
        plates: { value: atlas() },
      },
      vertexShader: vertex,
      fragmentShader:
        air.shader + shadowShader + finish + glass + lampShader + fade + passengers + fragment,
    })

    // Pool creation order sets the scene draw order; keep it stable.
    for (const kind of Object.keys(roadTraffic.fleet))
      this.addPool(material, kind, motorModel(kind as Kind))
    for (const style of bodyStyles) this.addPool(material, style, motorModel(style))
    this.addPool(material, 'stopSign', stopSign())
    this.addPool(material, 'signal', signalModel())
    const marking = new T.ShaderMaterial({
      vertexColors: true,
      uniforms: material.uniforms,
      vertexShader: vertex,
      fragmentShader: material.fragmentShader,
    })
    for (const airborne of [false, true]) {
      this.addPool(material, airborne ? 'skyStop' : 'busStop', platformModel(airborne))
      this.addPool(marking, airborne ? 'skyPaving' : 'busPaving', platformPaving(airborne))
      this.addPool(marking, airborne ? 'skyMark' : 'busMark', bayMark(airborne))
    }
    this.addPool(material, 'works', worksModel())
    this.addPool(material, 'rider', commuter(false))
    this.addPool(material, 'robot', robot())
    this.addPool(material, 'cycle', cyclist())
    this.addPool(material, 'parcel', paintedShape(new T.OctahedronGeometry(0.42)))
    this.addPool(material, 'gate', paintedShape(new T.TorusGeometry(2.35, 0.065, 6, 40)))

    this.headlightBeams = groundPatches(scene, false, true)
    this.tyreSpray = new TyreSpray(scene, air.uniforms)
    this.garageFX = new GarageEffects(scene)
    this.glowPatches = groundPatches(scene, false)
    this.shadowPatches = groundPatches(scene, true)
    this.jets = jetRibbons(scene, this.timeUniform)
  }

  /**
   * Add the per-instance shader attributes to `geometry` and register it as pool `name`.
   * `panel` holds each vertex's position as a fraction of the half-width and half-length
   * (-1 to 1) for crash dents; it stays zero for models that are not fleet bodies.
   */
  private addPool(material: T.ShaderMaterial, name: string, geometry: T.BufferGeometry) {
    const size = roadTraffic.capacity * 4
    for (const key of ['state', 'springs', 'dents'])
      geometry.setAttribute(key, new T.InstancedBufferAttribute(new Float32Array(size * 4), 4))
    geometry.setAttribute('occupied', new T.InstancedBufferAttribute(new Float32Array(size), 1))

    const position = geometry.attributes.position
    const panel = new T.BufferAttribute(new Float32Array(position.count * 2), 2)
    const dimensions =
      roadTraffic.fleet[name as Kind] ??
      (name === 'market'
        ? roadTraffic.fleet.van
        : bodyStyles.some((style) => style === name)
          ? roadTraffic.fleet.coupe
          : undefined)
    if (dimensions) {
      const [length, width] = dimensions
      for (let i = 0; i < position.count; i++)
        panel.setXY(i, (2 * position.getX(i)) / width, (2 * position.getZ(i)) / length)
    }
    geometry.setAttribute('panel', panel)
    if (!geometry.attributes.label)
      geometry.setAttribute(
        'label',
        new T.BufferAttribute(new Float32Array(geometry.attributes.position.count * 2), 2),
      )
    geometry.computeBoundingSphere()

    const batch = new Batch(this.scene, geometry, 1, size, material)
    batch.name = name
    this.pools.set(name, batch)
  }

  /** Swap the procedural bike for the textured courier LODs once loaded; the procedural bike stays live until then. */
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

  /**
   * Rebuild every pool from `traffic` for this frame. `lag` (0 to 1) interpolates each vehicle
   * back towards its previous step; `view` culls instances. With `people`, riders, couriers
   * and cyclists are drawn as pedestrians instead of the simple fallback models.
   */
  update(
    traffic: MotorTraffic,
    eye: T.Vector3,
    game: Game,
    lag: number,
    view: CameraVolumes,
    people?: Pedestrians,
  ) {
    this.traffic = traffic
    this.eye = eye
    this.view = view
    this.people = people
    this.crushUniform.value = scenery.fleet.crush_fraction
    const time = (this.timeUniform.value = traffic.time)

    this.garageFX.begin(game.street.seat?.car)
    for (const batch of this.pools.values()) batch.count = 0
    this.tyreSpray.count =
      this.jets.count =
      this.headlightBeams.count =
      this.glowPatches.count =
      this.shadowPatches.count =
        0

    for (const car of traffic.cars) this.drawVehicle(car, game, lag, time)
    for (const car of traffic.express.cars) this.drawVehicle(car, game, lag, time)
    for (const car of traffic.parked) this.drawVehicle(car, game, lag, time)
    this.drawStopSigns()
    this.drawSignals(time)
    for (const b of game.world.ways) {
      if (!b.crossing || Math.hypot(b.x - eye.x, b.z - eye.z) > drawRange) continue
      for (let d = 0; d < 4; d++) {
        const x = approachX[d],
          z = approachZ[d]
        const wing = wayKit.edge + 0.5
        signalPosition.set(
          b.x + x * (corner - 0.5) - z * wing,
          worldgen.motorway.height_m,
          b.z + z * (corner - 0.5) + x * wing,
        )
        orient(Math.atan2(x, z))
        const aspect = signalAspect({ x: b.x, z: b.z, signal: true }, d, time)
        this.put('signal', signalPosition, white, signalLamp[aspect])
      }
    }
    this.drawPlatforms(game, time)
    this.drawBays(time)
    this.drawRobots(time)
    this.drawCyclists()
    this.drawGoal(game)

    for (const batch of this.pools.values()) {
      batch.flush()
      for (const key of ['state', 'springs', 'dents', 'occupied'])
        if (batch.geometry.attributes[key])
          uploadInstances(batch.geometry.attributes[key] as T.BufferAttribute, batch.count)
    }
    this.headlightBeams.flush()
    this.glowPatches.flush()
    this.shadowPatches.flush()
    this.jets.flush()
    this.garageFX.flush()
    this.tyreSpray.flush()
  }

  /**
   * Add one instance to pool `key` at `position` with the shared rotation, unless it is
   * culled. The four state values feed the vehicle shader: lamp mode, indicator side, wheel
   * travel in metres (rescaled to model units) and door opening, or LOD weight for bikes.
   * `car` supplies seat occupancy, suspension travel and dents.
   */
  private emit(
    key: string,
    position: T.Vector3,
    color = white,
    lampMode = 0,
    indicatorSide = 0,
    wheelTravel = 0,
    doorOrFade = 0,
    car?: Motor,
  ) {
    const batch = this.pools.get(key)!
    if (batch.count >= batch.instanceMatrix.count) return
    const scale = key === 'bike' || key === 'distant' ? bikeSize : unitScale

    // Cull against the posed bounds, padded for open doors and free suspension travel.
    bounds.copy(batch.geometry.boundingSphere!)
    bounds.center.multiply(scale)
    bounds.radius *= scale.x
    bounds.center.applyQuaternion(rotation).add(position)
    bounds.radius += doorTravel + (car?.free ? roadTraffic.driving.travel_m : 0)
    if (!this.view.intersects(bounds) || bounds.distanceToPoint(this.eye) > roadTraffic.fade_end)
      return

    const { attributes } = batch.geometry
    attributes.occupied?.setX(batch.count, car ? this.traffic.foot.seatMask(car) : 0)
    attributes.state.setXYZW(
      batch.count,
      lampMode,
      indicatorSide +
        (car?.kind === 'bus' ? 4 * coaches.indexOf(car.coach) : 0) +
        (car && key !== 'bike' && key !== 'distant'
          ? 16 * ((Math.imul(car.id, 0x9e3779b1) >>> 0) % 1000)
          : 0),
      wheelTravel / scale.x,
      doorOrFade,
    )
    if (car && key !== 'bike' && key !== 'distant') {
      const wheels = car.free?.wheels,
        dents = car.dents
      attributes.springs.setXYZW(
        batch.count,
        wheels?.[0] ?? 0,
        wheels?.[1] ?? 0,
        wheels?.[2] ?? 0,
        wheels?.[3] ?? 0,
      )
      attributes.dents.setXYZW(batch.count, dents[0], dents[1], dents[2], dents[3])
    } else if (!car && attributes.springs && attributes.dents) {
      // A court car may inherit a pool slot vacated by a damaged street car.
      attributes.springs.setXYZW(batch.count, 0, 0, 0, 0)
      attributes.dents.setXYZW(batch.count, 0, 0, 0, 0)
    }
    batch.put(position, scale, color, rotation)
  }

  /** Like `emit`, but cross-fades bikes between the near and distant courier LODs once loaded. */
  private put(
    key: string,
    position: T.Vector3,
    color = white,
    lampMode = 0,
    indicatorSide = 0,
    wheelTravel = 0,
    doorOrFade = 0,
    car?: Motor,
  ) {
    if (key === 'bike' && this.pools.has('distant')) {
      const { model_end, fade_start_fraction } = scenery.visibility
      // Use one weight for the entire bike, including the mirrors and wheels.
      const blend = T.MathUtils.smoothstep(
        this.eye.distanceTo(position),
        model_end * fade_start_fraction,
        model_end,
      )
      if (blend < 1) this.emit(key, position, color, lampMode, indicatorSide, wheelTravel, blend)
      if (blend > 0)
        this.emit('distant', position, color, lampMode, indicatorSide, wheelTravel, blend)
    } else this.emit(key, position, color, lampMode, indicatorSide, wheelTravel, doorOrFade, car)
  }

  /** A waiting passenger facing the shared rotation. Use the same seed at the kerb and throughout the boarding animation. */
  private placeRider(position: T.Vector3, laneSeed: number) {
    if (this.people)
      this.people.wait(position, rotation, roadTraffic.fade_end, fraction(laneSeed, 965))
    else this.emit('rider', position)
  }

  /** True when a fault bay occupies `car`'s lane; parked cars there show hazard lights. */
  private hasFaultBay(car: Motor) {
    for (const bay of this.traffic.bays)
      if (bay.lane === car.lane && bay.kind === 'fault') return true
    return false
  }

  /** Body, lamps, ground patches, spray, jets and delivery extras for one vehicle. */
  private drawVehicle(car: Motor, game: Game, lag: number, time: number) {
    const { eye } = this
    const distance = eye.distanceTo(car.p)
    if (distance > drawRange) return

    // Interpolated pose: physics vehicles carry a full orientation, lane vehicles yaw and pitch.
    const position = vehiclePosition.lerpVectors(car.p, car.prev, lag)
    const yaw =
      car.yaw + Math.atan2(Math.sin(car.lastYaw - car.yaw), Math.cos(car.lastYaw - car.yaw)) * lag
    const suspension = car.free
    if (suspension) {
      rotation.copy(suspension.orientation).slerp(suspension.previousOrientation, lag)
      // Model origins are at tyre level. Rotate about the chassis centre.
      position.y += car.height / 2
      position.add(scratchPoint.set(0, -car.height / 2, 0).applyQuaternion(rotation))
    } else orient(yaw, car.pitch)

    const axles = contacts[car.kind]
    position.y += alignToRoad(
      position,
      yaw,
      rotation,
      axles[0],
      axles[axles.length - 1],
      this.view.fold?.courts,
    )

    // Lamp mode: -1 parked (off), 2 reversing, else 1 when braking. Indicator: -1 or 1 for a
    // side, 2 for hazards; a lane change signals towards the inner lane.
    const indicator =
      car.changingAt !== undefined ? (car.inner ? 1 : -1) : car.indicator === 3 ? -1 : car.indicator
    const door =
      car.kind === 'coupe'
        ? 0
        : Math.min(
            1,
            Math.min(car.dwell, car.stopDuration - car.dwell) / scenery.fleet.door_seconds,
          )
    this.put(
      vehicleBody(car.kind, car.id),
      position,
      paint.set(
        servicePaint(car.kind) ??
          scenery.fleet.paint[Math.abs(car.id) % scenery.fleet.paint.length],
      ),
      car.parked ? -1 : car.step < 0 ? 2 : +car.brake,
      car.alarm > 0 || car.damage >= 1
        ? 2
        : car.parked
          ? this.hasFaultBay(car)
            ? 2
            : 0
          : car.dwell
            ? 2
            : indicator,
      car.distance,
      door,
      car,
    )

    const fade = 1 - T.MathUtils.smoothstep(distance, roadTraffic.fade_start, roadTraffic.fade_end)
    const player = car === game.street.seat?.car
    if (player)
      this.garageFX.draw(
        car,
        position,
        rotation,
        time - lag * timestep,
        fade,
        this.glowPatches,
        lag,
      )

    // Nitro jets leave the rear bumper, which moves forward as the rear is crushed.
    const boost = player ? game.street.nitro : 0
    const energy = boost > 0 ? fade * scenery.fleet.nitro_glow * Math.sqrt(boost) : 0
    const rocket =
      car.kind === 'rocket' && core.graphics.speed_effects ? scenery.fleet.garage_glow : 0
    const jetLength = scenery.fleet.nitro_length_m * (0.3 + 0.7 * boost) * (1 + rocket * boost)
    const rear = -car.length * 0.5 * (1 - car.dents[1] * this.crushUniform.value)
    if (energy > 0) {
      for (const side of bothSides) {
        const pulse = 1 + 0.08 * Math.sin(41 * time + side)
        this.jets.put(
          onVehicle(side * car.width * 0.3, car.kind === 'rocket' ? 0.82 : 0.32, rear),
          scratchSize.set(scenery.fleet.nitro_width_m * pulse, 1, jetLength * pulse),
          paint.setRGB(energy, rocket, 0),
          rotation,
        )
      }
    }

    // Ground patches lie flat on the road surface under a tilted physics vehicle.
    orient(yaw)
    position.lerpVectors(car.p, car.prev, lag)
    if (suspension) position.y = suspension.surface
    if (energy > 0)
      this.glowPatches.put(
        onVehicle(0, 0.05, rear - jetLength / 2),
        scratchSize.set(car.width + 2 * scenery.fleet.nitro_width_m, 1, 2 * jetLength),
        paint.setRGB(0.25, 0.9, 3.2).multiplyScalar(energy),
        rotation,
      )
    if (fade > 0) this.drawGroundEffects(car, distance, fade)
    if (car.kind === 'van' && car.dwell > 0 && car.pull > 0) this.drawDelivery(car, yaw, time)

    if (car.cargo && (core.ui.parcel_markers || game.street.courier === car)) {
      orient(time * 1.6)
      const bob = 0.15 * Math.sin(time * scenery.fleet.marker_radians_per_second)
      this.put(
        'parcel',
        scratchPoint.copy(position).add(scratchOffset.set(0, car.height + 1 + bob, 0)),
        gold,
      )
    }
  }

  /** Contact shadows, tyre spray, headlight beams and tail-light glow for a nearby vehicle. */
  private drawGroundEffects(car: Motor, distance: number, fade: number) {
    const suspension = car.free
    const { headlight_throw_m: throwLength, headlight_width_m: beamWidth } = scenery.fleet

    this.shadowPatches.put(
      onVehicle(0, 0.037, 0),
      scratchSize.set(car.width * 1.52 * fade, 1, car.length * 1.32 * fade),
      paint.set(shadowTint),
      rotation,
    )
    const bike = car.singleTrack
    if (bike) {
      for (const z of bikeShadowZ)
        this.shadowPatches.put(
          onVehicle(0, 0.039, z * bikeScale),
          scratchSize.set(0.34 * fade * bikeScale, 1, 0.68 * fade * bikeScale),
          paint.set(shadowTint),
          rotation,
        )
    }

    // Spray from the driven wheels in rain, or tyre smoke while sliding.
    const sprayEnd = scenery.visibility.model_end
    if (
      !car.parked &&
      car.speed > 0 &&
      (this.traffic.rain > 0 || suspension?.slipping) &&
      distance < sprayEnd &&
      (!suspension || suspension.grounded > 0)
    ) {
      const wet =
        (suspension?.slipping ? 1 : this.traffic.rain) *
        (1 -
          T.MathUtils.smoothstep(
            distance,
            sprayEnd * scenery.visibility.fade_start_fraction,
            sprayEnd,
          ))
      for (const side of bike ? centreOnly : bothSides) {
        const axle =
          (car.step < 0 ? 1 : -1) *
          (bike ? 0.78 * bikeScale : car.length * 0.5 * roadTraffic.wheelbase_fraction)
        this.tyreSpray.wheel(
          onVehicle(side * (car.width * 0.5 - 0.125), 0, axle),
          rotation,
          side,
          car.id,
          car.speed,
          wet,
          car.brake,
          car.step < 0,
          suspension?.slipping,
        )
      }
    }

    if (!car.parked && (!suspension || suspension.grounded > 0))
      for (const side of bike ? centreOnly : bothSides) {
        this.headlightBeams.put(
          onVehicle(side * car.width * 0.305, 0.044, (car.length + throwLength) * 0.5),
          scratchSize.set(bike ? (beamWidth * 2) / 3 : beamWidth, 1, throwLength),
          (bike ? paint.setRGB(0.86, 0.69, 0.5) : paint.setRGB(0.45, 0.63, 0.85)).multiplyScalar(
            fade,
          ),
          rotation,
        )
        this.glowPatches.put(
          onVehicle(side * car.width * 0.3, 0.048, -car.length * 0.5 - 0.5),
          scratchSize.set(1.7, 1, 3.1),
          paint.setRGB(car.brake ? 1.75 : 0.69, 0.016, 0.004).multiplyScalar(fade),
          rotation,
        )
      }
  }

  /** A courier steps out behind a stopped van, sets down the parcel and returns. */
  private drawDelivery(van: Motor, yaw: number, time: number) {
    const progress = 1 - van.dwell / roadTraffic.dwell_seconds
    // 0 at the door, 1 at the kerb drop-off; out in the first third, back in the last.
    const travel = Math.min(1, progress * 3, (1 - progress) * 3)
    const x = -roadTraffic.parking_clearance - 0.45 - travel
    const z = -van.length / 2 - 0.55
    const y = worldgen.roads.curb_height
    const worker = onVehicle(x, y, z)
    const phase = travel * Math.PI * 2
    if (this.people)
      this.people.walk(
        worker,
        this.workerRotation.setFromEuler(
          euler.set(0, yaw + ((progress < 0.5 ? -1 : 1) * Math.PI) / 2, 0, 'YXZ'),
        ),
        0.17 * Math.sin(phase),
        travel === 1 ? 0 : Math.cos(phase),
        fraction(van.id, 965),
        0,
        time,
        true,
        travel,
        undefined,
        'street',
      )
    else this.placeRider(worker, van.id)

    const lower = T.MathUtils.smoothstep(progress, 1 / 3, 0.5)
    this.put(
      'parcel',
      onVehicle(
        Math.min(x, -roadTraffic.parking_clearance - 0.45) - (progress > 0.5 ? 1 - travel : 0),
        y + 1.05 - 0.8 * lower,
        z - 0.4,
      ),
      gold,
    )
  }

  /** Bus stop signs at the end of each stop lane, set back from the kerb. */
  private drawStopSigns() {
    for (const lane of this.traffic.stops) {
      const position = lane.point(lane.length, scratchPoint, 1)
      if (this.eye.distanceTo(position) > drawRange) continue
      orient(Math.atan2(-lane.X, -lane.Z))
      position.x -= (roadTraffic.parking_clearance + 0.42) * lane.Z
      position.z += (roadTraffic.parking_clearance + 0.42) * lane.X
      this.put('stopSign', position)
    }
  }

  /** Signal heads on each controlled approach, with a coloured glow on the road ahead. */
  private drawSignals(time: number) {
    const { eye } = this
    for (const node of this.traffic.signals) {
      if (Math.hypot(node.x - eye.x, node.z - eye.z) > drawRange) continue
      for (let d = 0; d < 4; d++) {
        if (!(node.mask & directions[d])) continue
        const x = approachX[d],
          z = approachZ[d]
        const half = node.col.half === worldgen.roads.major_width / 2 ? laneHalf : node.col.half
        const position = signalPosition.set(
          node.x + (x + z) * (half + 0.44),
          worldgen.roads.road_height,
          node.z + (z - x) * (node.row.half + 0.44),
        )
        orient(Math.atan2(x, z))
        const light = signalAspect(node, d, time)
        this.put('signal', position, white, signalLamp[light])
        const amount =
          1 -
          T.MathUtils.smoothstep(
            eye.distanceTo(position),
            roadTraffic.fade_start,
            roadTraffic.fade_end,
          )
        if (amount > 0)
          this.glowPatches.put(
            position.add(scratchOffset.set(-x * 1.6, 0.053, -z * 1.6)),
            scratchSize.set(4, 1, 6),
            paint
              .set(light === 'red' ? 0xf81914 : light === 'green' ? 0x17f7ae : 0xffaa14)
              .multiplyScalar(amount * 0.54),
            rotation,
          )
      }
    }
  }

  /** Bus and air-shuttle platforms, waiting riders and the guidance marker on the next stop. */
  private drawPlatforms(game: Game, time: number) {
    const { traffic } = this
    const guided = traffic === game.street.traffic ? game.street.guide(game.position) : undefined
    for (const stop of traffic.transit.platforms) {
      if (this.eye.distanceTo(stop.p) > drawRange) continue
      const air = stop.line === 'A02'
      orient(Math.atan2(stop.lane.X, stop.lane.Z))
      this.put(air ? 'skyMark' : 'busMark', stop.p)
      this.put(air ? 'skyPaving' : 'busPaving', stop.kerb)
      // Raise the rigid shelter where the rear bench faces uphill. The
      // timetable, shell and seat move together, leaving paint at road height.
      const shelter = scratchPoint.copy(stop.kerb)
      shelter.y = platformHeight(stop)
      this.put(
        air ? 'skyStop' : 'busStop',
        shelter,
        white,
        0,
        stop.line === 'A02' ? 0 : coaches.indexOf(stop.line) * 4,
      )

      // A lone rider waits when nothing is boarding and no queue has formed.
      const shuttle = air ? traffic.transit.shuttles.find((s) => s.at?.id === stop.id) : undefined
      const bus =
        !air &&
        traffic.cars.find((v) => v.kind === 'bus' && v.dwell > 0 && v.lane.key === stop.lane.key)
      if (!bus && !shuttle && !traffic.foot.queues.has(stop.id)) {
        const position = scratchPoint.set(0.09, 0, 1.38).applyQuaternion(rotation).add(stop.kerb)
        orient(Math.atan2(stop.lane.Z, -stop.lane.X))
        this.placeRider(position, stop.lane.seed)
      }

      if (guided?.id === stop.id) {
        orient(time)
        const bob = 0.12 * Math.sin(time * scenery.fleet.marker_radians_per_second)
        this.put(
          'parcel',
          scratchPoint.copy(stop.kerb).add(scratchOffset.set(0, 4.3 + bob, 0)),
          air ? cyan : gold,
        )
      }
    }
  }

  /** Road-works barriers and loading-bay hand-offs. */
  private drawBays(time: number) {
    for (const { lane, kind, p } of this.traffic.bays) {
      if (this.eye.distanceTo(p) > drawRange) continue
      orient(Math.atan2(lane.X, lane.Z))

      if (kind === 'works')
        for (const z of [-3, 3])
          this.put('works', scratchPoint.set(0, 0, z).applyQuaternion(rotation).add(p))
      if (kind === 'loading') {
        // Keep both feet on the sidewalk during the hand-off.
        const x = -roadTraffic.parking_clearance - 0.72 - 0.47 * Math.sin(time * 0.75)
        const z = -3.84
        this.placeRider(
          scratchPoint.set(x, worldgen.roads.curb_height, z).applyQuaternion(rotation).add(p),
          lane.seed,
        )
        this.put(
          'parcel',
          scratchPoint
            .set(
              x,
              worldgen.roads.curb_height + 1.17 * scenery.street.pedestrian_scale,
              z + 0.4 * scenery.street.pedestrian_scale,
            )
            .applyQuaternion(rotation)
            .add(p),
          paint.set(0xc18f5c),
        )
      }
    }
  }

  /** Soft shadow under a sidewalk robot or cyclist at `scratchPoint`, using the shared rotation. */
  private sidewalkShadow() {
    const fade =
      1 -
      T.MathUtils.smoothstep(
        this.eye.distanceTo(scratchPoint),
        roadTraffic.fade_start,
        roadTraffic.fade_end,
      )
    if (fade > 0)
      this.shadowPatches.put(
        scratchPoint.setY(sidewalkTop + 0.015),
        scratchSize.set(0.8 * fade, 1, 2.3 * fade),
        paint.set(shadowTint),
        rotation,
      )
  }

  /** Delivery robots on sidewalk routes, re-gathered after the eye moves half a chunk. */
  private drawRobots(time: number) {
    const { eye } = this
    if (
      Math.hypot(eye.x - this.robotCentre.x, eye.z - this.robotCentre.z) >
      worldgen.chunks.size / 2
    ) {
      this.robotCentre.copy(eye)
      this.robotRoutes = [...robots(eye.x, eye.z, roadTraffic.radius)]
    }
    for (const route of this.robotRoutes) {
      const pose = robotAt(route, time)
      orient(pose.yaw)
      scratchPoint.set(pose.x, sidewalkTop, pose.z)
      this.put('robot', scratchPoint)
      this.sidewalkShadow()
    }
  }

  /** Sidewalk cyclists, leaning into turns. */
  private drawCyclists() {
    for (const rider of this.traffic.cycles.riders) {
      rotation.setFromEuler(euler.set(0, rider.yaw, rider.lean, 'YXZ'))
      scratchPoint.set(rider.x, sidewalkTop, rider.z)
      scratchPoint.y += alignToRoad(scratchPoint, rider.yaw, rotation, -0.55, 0.55)
      if (this.people) this.people.ride(scratchPoint, rotation, rider.wheelDistance, rider.variant)
      else this.put('cycle', scratchPoint)
      orient(rider.yaw)
      this.sidewalkShadow()
    }
  }

  /** Floating ring over the current street goal, turned to face the eye. */
  private drawGoal(game: Game) {
    const { street } = game
    if (this.traffic !== street.traffic || !street.goal) return
    const goal = street.goal
    orient(Math.atan2(this.eye.x - goal.x, this.eye.z - goal.z))
    this.put(
      'gate',
      scratchPoint.copy(goal).add(scratchOffset.set(0, street.courier ? 4.8 : 2.4, 0)),
      street.courier ? gold : cyan,
    )
  }
}
