/**
 * Instanced painted people: walkers (with weather variants and regulars' props), waiting
 * passengers with a distant platform impostor, cyclists and street cleaners. Callers fill the
 * batches each frame between `begin` and `flush`.
 */
import * as T from 'three'

import { WalkPose, stance, type WalkSurface } from './walk-pose.ts'
import type { Ragdoll } from '../core/ragdoll.ts'
import { poseDefines, RagdollPoses } from './ragdoll-poses.ts'
import ragdollSkin from './shaders/ragdoll.glsl?raw'
import { detailFraction, roadTraffic, scenery } from '../core/config.ts'
import { fraction, hash } from '../core/seed.ts'
import { pedestrianSize, regulars, walkingModel } from '../core/wardrobe.ts'
import { Batch, uploadInstances } from './batch.ts'
import {
  commuterKit,
  freeHands,
  isStreetLook,
  regularProp,
  teaHats,
  walkingOutfit,
  type Outfit,
} from './outfits.ts'
import { jacketLooks, commuterLooks } from './models/street-tailoring.ts'
import { promenadeGeometry } from './models/promenade.ts'
import { shadowShader } from './shadows.ts'
import type { CameraVolumes } from './visibility.ts'
import asset from './models/pedestrians.glb?url'
import crew from './models/street-crew.glb?url'
import fade from './shaders/detail-fade.glsl?raw'
import finish from './shaders/finish.glsl?raw'
import paintedPeople from './shaders/painted-people.glsl?raw'
import seatedPose from './shaders/seated.glsl?raw'

const unit = new T.Vector3(1, 1, 1)
const poseKeys = ['attention', 'leftFoot', 'rightFoot']
const capacity = 256 + roadTraffic.capacity * 4

/** Shared palette for jackets, canopies and caps, indexed by the instance variant. */
const coats = scenery.street.pedestrian_coats.map((color) => new T.Color(color))

/** Extra bounding radius in metres for a half-step beyond the measured rest pose. */
const STRIDE_PADDING = 0.55

/**
 * Shared vertex shader. Instance colour carries per-person state: walkers use (reach, lift,
 * variant), passengers (fade end, far weight, variant), cyclists (travel, far weight, variant)
 * and cleaners (sweep, fade end, 0).
 *
 * _rig identifies the torso (0), legs (1), free sleeve (2), umbrella hardware (3), alternating
 * canopy panels (4/5), piping (6) and the knitted cap (7). Regulars' props use 8 (torso) and
 * 9 (head).
 */
const vertex = `
#define ANCHORED_GRADE
#ifdef WAITING
#define WALKER
#endif
#ifdef RAGDOLL
${ragdollSkin}
#endif
varying vec3 P,N;
#ifdef SPECTRAL
uniform vec3 scanOrigin;
varying vec3 point,surface;
varying float distanceToEye,distanceToPulse;
#endif
#ifdef WALKER
attribute vec4 attention;
attribute vec3 leftFoot,rightFoot;
flat out float distantWeight;
#endif
flat out vec3 state;
#ifdef PLATFORM
varying vec3 albedo;
#ifndef FARCYCLE
varying vec3 local;
#endif
#else
attribute float _rig;
#ifdef CYCLIST
attribute vec4 tangent;
varying vec3 U,B;
#endif
varying vec3 local;
#ifdef KIT
varying vec3 fabricColor;
#endif
varying vec2 st;
flat out float part;
#endif
#ifdef WALKER
// Rest-mesh heights in metres. The forward knee lies on the perpendicular
// bisector of the hip-to-ankle segment, one bone length from either joint.
const float hipY=.90,ankleY=.08,bone=${stance.bone};
#ifdef STROLLER
${seatedPose}
#endif
vec2 kneeOffset(vec2 ankle){
 vec2 axis=ankle-vec2(2.*bone,0.);
 return .5*ankle+normalize(vec2(axis.y,-axis.x))*sqrt(max(0.,bone*bone-.25*dot(axis,axis)));
}
#endif
void main(){
 vec3 p=position,n=normal;
 state=instanceColor;
#ifdef WALKER
 // Negative values encode the local seat height.
 #ifdef RAGDOLL
 distantWeight=0.;
 #else
 distantWeight=max(0.,attention.w);
 #endif
#endif
#ifdef PLATFORM
 albedo=color.rgb;
 #ifndef FARCYCLE
 local=p;
 #endif
#else
 local=p;st=uv;part=_rig;
 #ifdef KIT
 fabricColor=color;
 #endif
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
 #elif defined(RAGDOLL)
 if(_rig==7. && fract(state.b*37.)<.5)p=vec3(0.,1.76,0.);
 skinPedestrian(p,n,_rig);
 #elif defined(WALKER)
 #ifdef WAITING
 state.rg=vec2(0.);
 #endif
 float reach=clamp(state.r,-bone*1.8,bone*1.8);
 // Each person keeps a gait through outfit changes. Vary swing and recovery
 // without changing the horizontal distance travelled by a planted foot.
 vec3 gait=fract(state.b*vec3(83.,103.,131.))-.5;
 float recovery=state.g*abs(state.g);

 float lift=(.078+.032*gait.x)*pow(abs(state.g),1.5);
 vec2 contact=vec2(leftFoot.x,rightFoot.x)+vec2(state.g<0.?lift:0.,state.g>0.?lift:0.);
 // Keep the sole tangent to the ground when rotating around the ankle.
 contact+=ankleY*(sqrt(1.+vec2(dot(leftFoot.yz,leftFoot.yz),dot(rightFoot.yz,rightFoot.yz)))-1.);
 // The lower foot limits hip height. Bend the uphill knee to absorb the rise.
 float drop=2.*bone-sqrt(4.*bone*bone-reach*reach)-min(contact.x,contact.y);
 p.y-=drop;
 #ifdef STROLLER
 if(attention.w<0.)sit(p,n,-attention.w,gait);
 else
 #endif
 #if defined(PASSENGER) && !defined(PROMENADE)
 // The commuter mesh has separate legs through the knees, joining at
 // the coat hem at .57 m. Widen the blend across the coat up to the hips.
 if(position.y<hipY){
 #else
 if(_rig==1.){
 #endif
   float side=position.x<0.?-1.:1.;
   vec2 ankle=vec2(drop+(side<0.?contact.x:contact.y),side*reach);
   vec2 knee=kneeOffset(ankle);
   vec2 down=vec2(-bone,0.);
   vec2 thigh=(down+knee)/bone,shin=(down+ankle-knee)/bone;
   vec2 dir=mix(shin,thigh,smoothstep(.43,.55,position.y));
   dir=normalize(mix(vec2(-1.,0.),dir,smoothstep(ankleY,.16,position.y)));
   mat2 bend=mat2(-dir.x,-dir.y,dir.y,-dir.x);
   vec2 centre=vec2(clamp(position.y,ankleY,hipY),0.);
   float t=(hipY-centre.x)/bone;
   p.yz=centre+bend*(position.yz-centre)+knee*(1.-abs(1.-t))+ankle*max(t-1.,0.);
   // The solve above is relative to the lowered hip. Restore its world
   // offset so the supporting sole stays on the pavement through contact.
   p.y-=drop;
   n.yz=bend*n.yz;
   #if defined(PASSENGER) && !defined(PROMENADE)
   const float halfStance=${stance.commuter};
   #else
   const float halfStance=${stance.walker};
   #endif
   vec2 slope=side<0.?leftFoot.yz:rightFoot.yz;
   vec3 soleUp=normalize(vec3(-slope.x,1.,-slope.y));
   vec3 soleRight=normalize(vec3(1.,slope.x,0.));
   mat3 shoe=mat3(soleRight,soleUp,cross(soleRight,soleUp));
   vec3 pivot=vec3(side*halfStance,ankleY+ankle.x-drop,ankle.y);
   float sole=1.-smoothstep(ankleY,.18,position.y);
   p=mix(p,pivot+shoe*(p-pivot),sole);
   n=mix(n,shoe*n,sole);
   #if defined(PASSENGER) && !defined(PROMENADE)
   if(position.y>.50){
     // Carry the fabric over both thighs. Interpolate the solved knee
     // shifts, never the ankle targets (which would buckle the centre).
     vec2 other=kneeOffset(vec2(drop+(side<0.?contact.y:contact.x),-side*reach));
     vec2 mid=.5*(knee+other),halfSpan=.5*(knee-other);
     float seam=mix(.065,.21,smoothstep(.54,.78,position.y));
     float across=smoothstep(0.,seam,abs(position.x));
     vec2 cloth=mid+halfSpan*across;
     // Spread the front and back panels around the moving thighs.
     float panel=clamp(position.z/.13,-1.,1.);
     cloth.y=mix(cloth.y,mid.y+abs(halfSpan.y)*panel,.25);
     float drape=smoothstep(.50,.58,position.y);
     p.yz=mix(p.yz,position.yz+cloth*t-vec2(drop,0.),drape);
     n.yz=mix(n.yz,normal.yz,drape);
   }
   #endif
 }else if(_rig==2.){
   // Counter-swing the free sleeve. Keep the other hand fixed to the handle.
   #ifdef PROMENADE
   const float shoulderY=1.32;
   #else
   const float shoulderY=1.43;
   #endif
   float swing=-sign(position.x)*(reach*(.92+.45*gait.y)+.034*recovery)*smoothstep(0.,.2,shoulderY+.04-position.y);
   // Lift one free sleeve towards the counter, independent of the planted feet.
   if(position.x>0.)swing+=attention.z*smoothstep(0.,.16,shoulderY+.04-position.y);
   mat2 shoulder=mat2(cos(swing),-sin(swing),sin(swing),cos(swing));
   vec2 pivot=vec2(shoulderY-drop,0.);
   p.yz=pivot+shoulder*(p.yz-pivot);
   n.yz=shoulder*n.yz;
 }
 #ifndef PASSENGER
 if(_rig==7. && (state.b>=2. || fract(state.b*37.)<.5))p=vec3(0.,1.76,0.);
 #endif
 // Vary jaw width per person. local keeps rest-space positions for the painted face.
 #ifdef PASSENGER
 float jaw=1.49;
 #else
 float jaw=1.63;
 #endif
 if(_rig<=0.){
   float shape=smoothstep(jaw-.07,jaw,position.y)*(1.-smoothstep(jaw+.01,jaw+.11,position.y));
   p.x*=1.+shape*(fract(state.b*43.)-.5)*.32;
 }
 // Transfer weight towards the planted leg. Twist shoulders and
 // umbrella together and let the head lead the body into the turn.
 float upper=smoothstep(.72,1.4,position.y);
 #ifdef PASSENGER
 float head=smoothstep(1.39,1.48,position.y);
 #ifndef KIT
 // Tuck the original hair inside the replacement crown, leaving the face untouched.
 if(state.b>=4.){
   float back=(1.-smoothstep(-.05,.035,position.z))*head;
   p.xz*=1.-.26*back;
 }
 #endif
 #ifdef PROMENADE
 // Lift the chin and all head-mounted accessories towards the street.
 mat2 glance=mat2(cos(.13),-sin(.13),sin(.13),cos(.13));
 vec2 neck=vec2(1.43-drop,0.);
 p.yz=mix(p.yz,neck+glance*(p.yz-neck),head);
 n.yz=mix(n.yz,glance*n.yz,head);
 #endif
 #else
 float head=(_rig==0.||_rig==7.||_rig==9.)?smoothstep(1.49,1.61,position.y):0.;
 #endif
 // Shape clothing and its fittings in the same rest frame. Taper the
 // changes at the throat, keeping face, headwear and feet at their size.
 vec2 build=fract(state.b*vec2(67.,97.))-.5;
 float waist=1.-smoothstep(.06,.41,abs(position.y-1.03));
 float chest=smoothstep(.98,1.35,position.y)*(1.-smoothstep(1.38,1.56,position.y));
 vec2 fit=vec2(1.)+vec2(.21,.32)*build.x*waist+vec2(.24,.16)*build.y*chest;
 if(_rig<3.||_rig>=8.){
   p.xz*=fit;
   n.xz/=fit;
 }
 float yaw=(reach*(.22+.13*gait.z)-.019*recovery)*upper*(1.-head)+attention.x*head;
 mat2 turn=mat2(cos(yaw),-sin(yaw),sin(yaw),cos(yaw));
 p.xz=turn*p.xz;
 n.xz=turn*n.xz;
 p.x-=(.032+.019*gait.z)*state.g*smoothstep(.06,.91,position.y);
 p.z+=upper*(.047*gait.x+.008*recovery);
 p.y+=upper*position.x*state.g*(.033+.02*gait.y);
 p.y+=attention.y*upper;
 #ifdef WAITING
 state.rg=instanceColor.rg;
 #endif
 #endif
 #ifdef CYCLIST
 U=mat3(instanceMatrix)*u;
 B=cross(mat3(instanceMatrix)*n,U)*tangent.w;
 #endif
#endif
 N=mat3(instanceMatrix)*n;
 P=(instanceMatrix*vec4(p,1.)).xyz;
 #ifdef SPECTRAL
 point=P;
 surface=N;
 distanceToEye=distance(P,cameraPosition);
 distanceToPulse=distance(P,scanOrigin);
 #endif
 gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
}`

/** Shared fragment shader; defines select the walker, passenger, cyclist, kit or impostor path. */
const fragment = `
varying vec3 N;
flat in vec3 state;
#ifdef WALKER
flat in float distantWeight;
#endif
#ifdef PLATFORM
varying vec3 albedo;
#ifndef FARCYCLE
varying vec3 local;
#endif
#else
uniform sampler2D paint;
#ifdef PROMENADE
uniform sampler2D jacketPaint;
#endif
#ifdef CYCLIST
uniform sampler2D relief, surface;
varying vec3 U,B;
#endif
varying vec3 local;
#ifdef KIT
varying vec3 fabricColor;
#endif
varying vec2 st;
flat in float part;
#endif
#if defined(WALKER)||defined(PASSENGER)||defined(PLATFORM) && !defined(FARCYCLE)
uniform vec3 coats[${coats.length}];
vec3 fabric(float seed){
 return coats[int(fract(seed)*${coats.length}.)];
}
#endif
uniform float activityEnd;
void main(){
 // Complementary masks keep one model per pixel through the transition.
 float threshold=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
 #ifdef CLEANER
 fadeDetail(state.g);
 #elif defined(WALKER)
 // A negative wardrobe index reserves the range subject at optical distances.
 if(state.b>=0.)fadeDetail(activityEnd);
 if(threshold<distantWeight)discard;
 #else
 #if defined(CYCLIST)||defined(FARCYCLE)
 fadeDetail(${roadTraffic.fade_end.toFixed(2)});
 #else
 fadeDetail(state.r);
 #endif
 #ifdef PLATFORM
 if(threshold>=state.g)discard;
 #else
 if(threshold<state.g)discard;
 #endif
 #endif
 #ifdef KIT
 vec3 n=normalize(N),eye=normalize(cameraPosition-P);
 float key=max(dot(n,normalize(vec3(-.37,.89,.47))),0.);
 vec3 base=fabricColor*(.84+.32*brushStroke(local));
 vec3 col=base*(vec3(.32,.34,.46)+key*vec3(.72,.68,.6))*ambientScale*skyExposure(P,n);
 col+=lampLight(n,eye,base,.63,.24)+paintedRim(n,eye,.42);
 #elif defined(PLATFORM)
 vec3 clothColor=albedo;
 #ifndef FARCYCLE
 if(local.y>.56 && local.y<1.42 && albedo.r<.16)clothColor=fabric(state.b)*(.39+4.*albedo.g);
 #endif
 vec3 col=clothColor*ambientScale*(.29+.62*max(0.,normalize(N).y))*vec3(.75,.81,1.);
 #else
 vec3 base=texture2D(paint,st).rgb;
 #ifdef PROMENADE
 base=mix(base,texture2D(jacketPaint,st).rgb,step(0.,part));
 #endif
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
   vec3 canopy=fabric(state.b*13.);
   base=part==3.?vec3(.085):part==6.?vec3(.36,.27,.18):canopy*(part==4.?1.:.71);
 }
 #endif
 // Keep equipment materials on the canopy, hardware and bike frame.
 float person=1.;
 #ifdef CYCLIST
 person=part>=3.?0.:max(smoothstep(.94,1.06,local.y),step(.001,part));
 #elif defined(WALKER)
 person=part>=3.&&part<=6.?0.:1.;
 #endif
 float face,head;
 vec3 pigment=paintFace(base,local,face,head);
 float cloth=1.-head;
 #if defined(PASSENGER)||defined(WALKER)
 // Dye the weave by luminance while retaining folds and painted highlights.
 float skin=smoothstep(.055,.14,base.r-base.b)*smoothstep(.13,.25,base.r);
 float weave=dot(base,vec3(.25,.6,.15));
 vec3 dye=fabric(state.b);
 #ifdef PASSENGER
 float coat=smoothstep(.535,.58,local.y)*(1.-smoothstep(1.39,1.45,local.y));
 if(local.y>1.18&&base.r>base.b*1.23)dye=fabric(state.b*17.);
 #else
 float coat=smoothstep(.71,.78,local.y)*(1.-smoothstep(1.5,1.56,local.y));
 #endif
 cloth*=1.-skin;
 pigment=mix(pigment,dye*clamp(.14+weave*8.,.18,1.55),coat*cloth*.92);
 #ifdef WALKER
 // Cut patterns in rest space so checks and seams travel with the fabric.
 // Fade the threads before their projected spacing drops below two pixels.
 float cut=floor(fract(state.b*79.)*5.);
 vec2 tailor=vec2(local.x+.65*abs(local.z),local.y);
 vec2 repeatUV=tailor*vec2(12.,10.);
 vec2 footprint=fwidth(repeatUV);
 vec2 thread=(1.-smoothstep(vec2(.025),vec2(.055)+footprint,abs(fract(repeatUV)-.5)))
              *(1.-smoothstep(vec2(.17),vec2(.49),footprint));
 vec3 facingDye=fabric(state.b*13.+.41);
 vec3 garment=pigment;
 if(cut==1.){
   // Windowpane check and darker turn-back cuffs.
   garment+=max(thread.x,thread.y)*(.055+facingDye*.32);
   garment*=.58+.42*smoothstep(.86,.88,local.y);
 }else if(cut==2.){
   // Two-tone rain shell with a piped shoulder yoke.
   float line=local.y-1.25+.32*abs(local.x);
   garment=mix(garment,facingDye*(.28+weave*5.),smoothstep(-.012,.012,line));
   garment+=vec3(.39,.34,.23)*(1.-smoothstep(.004,.01+fwidth(line),abs(line)));
 }else if(cut==3.){
   // Belt on a wool coat, with a burnished rectangular buckle.
   vec2 belt=abs(local.xy-vec2(0.,1.02));
   float strap=1.-smoothstep(.033,.039,belt.y);
   float buckle=max(belt.x-.047,belt.y-.029);
   garment=mix(garment,vec3(.056,.026,.021)+vec3(.43,.23,.07)*step(.12,local.z)
     *(1.-smoothstep(.004,.008+fwidth(buckle),abs(buckle))),strap);
 }else if(cut==4.){
   // Pinstriped jacket over a contrasting waistcoat.
   garment+=thread.x*vec3(.113,.097,.076);
   float panel=abs(local.x)-.46*(local.y-1.03);
   garment=mix(garment,facingDye*(.26+weave*4.),step(.083,local.z)*(1.-smoothstep(-.01,.01,panel)));
 }
 pigment=mix(pigment,garment,coat*cloth);
 #endif
 if(local.y>.14) pigment=mix(pigment,fabric(state.b*29.)*(.06+weave*2.),(1.-coat)*cloth*.52);
 pigment*=mix(vec3(1.),vec3(.48,.33,.28),fract(state.b*23.)*max(face,skin));
 // Vary hair and stubble independently of skin tone and jacket colour.
 float silver=smoothstep(.74,.94,fract(state.b*53.));
 vec3 hair=mix(vec3(.068,.028,.016)*fract(state.b*59.),vec3(.21,.18,.16),silver);
 pigment+=hair*head*(1.-max(face,skin));
 #ifndef PASSENGER
 float beard=1.-smoothstep(1.61,1.625,local.y-.68*abs(local.x));
 if(state.b>=1.){
   // Softer stubble on the turned jaw and a shaded lip below the nose.
   float lip=length(vec2(local.x*32.,(local.y-1.632-2.*local.x*local.x)*126.));
   float mouth=(1.-smoothstep(.54,1.15,lip))*smoothstep(.089,.123,local.z);
   pigment=mix(pigment,vec3(.27,.064,.056),.61*mouth);
   beard*=.65*step(.69,fract(state.b*113.));
 }else beard*=step(.67,fract(state.b*47.));
 beard*=smoothstep(.023,.061,local.z);
 pigment=mix(pigment,hair+.014,beard*head*.82);
 #endif
 if(part==7.)pigment=fabric(state.b*7.)*(.48+.08*sin(local.x*940.));
 #elif defined(CYCLIST)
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
 col+=displayLight(n)*(.27+base)+lampLight(n,eye,base,max(.3,rough),.24);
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
 #ifdef WALKER
 if(state.b>=1.){
   vec3 amber=vec3(1.,.51,.21);
   if(state.b<3.||state.b>=5.){
     // Only the market receives bounce light from the amber counters.
     float sideLight=max(0.,-n.x+.22*n.y);
     col+=base*(amber*(.19+.57*sideLight)+vec3(.09,.17,.27)*max(0.,n.x));
     col+=amber*.092*pow(1.-abs(dot(n,eye)),3.)*sideLight;
   }
   #ifndef KIT
   // Two bound lapels and brass studs in rest space, above the coat fastening.
   vec2 coatUV=local.xy;
   float lapel=abs(coatUV.x)-.42*(coatUV.y-1.11);
   float trim=1.-smoothstep(.002,.006+fwidth(lapel),abs(lapel));
   float stud=length(vec2(abs(coatUV.x)-.047,mod(coatUV.y,.098)-.049));
   float metal=1.-smoothstep(.007,.012+fwidth(stud),stud);
   float facing=smoothstep(.04,.115,local.z)*smoothstep(.91,1.,coatUV.y)*(1.-smoothstep(1.39,1.44,coatUV.y));
   if(cut!=2.&&cut!=3.)
     col+=facing*amber*(.087*trim*step(1.11,coatUV.y)+.34*metal*step(coatUV.y,1.18));
   #endif
 }
 if(state.b<0.) {
 float jacket=smoothstep(.55,.6,local.y)*(1.-smoothstep(1.38,1.44,local.y));
 col=col*1.6+vec3(.96,.105,.025)*jacket*(.4+.4*max(0.,normalize(N).y));
 }
 #endif
 gl_FragColor=vec4(fog(col),1.);
}`

/** Which mesh in the GLB a batch draws: kits reuse a body, commuters share the passenger. */
function sourceMesh(name: string, kit?: Outfit) {
  if (name === 'ragdoll') return 'stroller'
  if (kit) return commuterKit(kit) ? 'passenger' : 'stroller'
  return name === 'commuter' || name === 'promenade' ? 'passenger' : name
}

/** Owns every pedestrian batch and its per-frame instance upload. */
export class Pedestrians {
  /** Global pedestrian scale from config, refreshed in `begin`. */
  private scale = new T.Vector3()
  /** Scratch instance colour carrying per-person shader state. */
  private instanceState = new T.Color()
  /** Scratch culling sphere. */
  private bounds = new T.Sphere()
  private eye = new T.Vector3()
  private view!: CameraVolumes
  /** Shared instance poses for the spectral silhouette pass. */
  readonly batches: Batch[]
  /** Rain strength (0-1) that decides umbrella use this frame. */
  private rain = 0
  private modelEnd = 0
  /** Batches with the walking rig and an `attention` instance attribute. */
  private walking: Batch[]
  /** Scratch per-person body scale. */
  private readonly groundPose = new WalkPose()
  private bodyScale = new T.Vector3()
  private seatOrigin = new T.Vector3()

  private constructor(
    readonly walker: Batch,
    readonly stroller: Batch,
    readonly commuter: Batch,
    readonly promenade: Batch,
    readonly passenger: Batch,
    readonly platform: Batch,
    readonly cyclist: Batch,
    readonly farCycle: Batch,
    readonly cleaner: Batch,
    private fallen: Batch,
    readonly poses: RagdollPoses,
    private kits: Map<Outfit, Batch>,
    /** Shared `activityEnd` uniform: walker draw distance in metres. */
    private activityEnd: T.IUniform<number>,
  ) {
    this.walking = [passenger, walker, stroller, commuter, promenade, ...kits.values()]
    this.batches = [...this.walking, platform, cyclist, farCycle, cleaner, fallen]
  }

  /** Load the pedestrian models, build every batch and compile it with `prepare`. */
  static async load(
    scene: T.Scene,
    lighting: string,
    uniforms: Record<string, T.IUniform>,
    prepare: (mesh: T.Object3D) => Promise<unknown>,
  ) {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js')
    const loader = new GLTFLoader()
    const [glb, workers] = await Promise.all([loader.loadAsync(asset), loader.loadAsync(crew)])
    const activityEnd = { value: 0 }
    const poses = new RagdollPoses(capacity)

    const jacket = glb.scene.getObjectByName('stroller') as T.Mesh<
      T.BufferGeometry,
      T.MeshStandardMaterial
    >
    const createBatch = (name: string, kit?: Outfit) => {
      const ragdoll = name === 'ragdoll'
      const promenade = name === 'promenade'
      const moving = !!kit || promenade || ['walker', 'stroller', 'commuter'].includes(name)
      const source = sourceMesh(name, kit)
      const { geometry: original, material } = (glb.scene.getObjectByName(source) ??
        workers.scene.getObjectByName(name)) as T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>

      // Walking and waiting passengers share vertex buffers, never instance data.
      const geometry = kit
        ? regularProp(kit)
        : promenade
          ? promenadeGeometry(jacket.geometry, original)
          : name === 'commuter'
            ? new T.BufferGeometry()
            : original
      if (name === 'commuter') {
        for (const [key, attribute] of Object.entries(original.attributes))
          geometry.setAttribute(key, attribute)
        geometry.setIndex(original.index)
      }
      const distant = name === 'platform' || name === 'farCycle'
      if (name === 'cyclist') geometry.computeTangents()
      geometry.computeBoundingSphere()

      const shader = new T.ShaderMaterial({
        side: name === 'walker' ? T.DoubleSide : T.FrontSide,
        vertexColors: distant || !!kit,
        defines: {
          [source.toUpperCase()]: 1,
          ...(promenade || freeHands(kit) ? { PROMENADE: 1 } : {}),
          ...(kit ? { KIT: 1 } : {}),
          ...(name === 'passenger' ? { WAITING: 1 } : {}),
          ...(moving || ragdoll ? { WALKER: 1 } : {}),
          ...(ragdoll ? poseDefines : {}),
          ...(distant ? { PLATFORM: 1 } : {}),
        },
        uniforms: {
          ...uniforms,
          activityEnd,
          ...(ragdoll ? { jointFrames: { value: poses.texture } } : {}),
          coats: { value: coats },
          paint: { value: material.map },
          ...(promenade ? { jacketPaint: { value: jacket.material.map } } : {}),
          relief: { value: material.normalMap },
          surface: { value: material.roughnessMap },
        },
        vertexShader: vertex,
        fragmentShader: lighting + shadowShader + finish + paintedPeople + fade + fragment,
      })

      const batch = new Batch(scene, geometry, 1, capacity, shader)
      if (moving || name === 'passenger')
        for (const key of poseKeys) {
          const size = key === 'attention' ? 4 : 3
          geometry.setAttribute(
            key,
            new T.InstancedBufferAttribute(
              new Float32Array(batch.instanceMatrix.count * size),
              size,
            ),
          )
        }
      batch.name = name
      batch.setColorAt(0, new T.Color())
      return batch
    }

    // Construction order fixes batch (and so draw) order.
    const people = new Pedestrians(
      createBatch('walker'),
      createBatch('stroller'),
      createBatch('commuter'),
      createBatch('promenade'),
      createBatch('passenger'),
      createBatch('platform'),
      createBatch('cyclist'),
      createBatch('farCycle'),
      createBatch('cleaner'),
      createBatch('ragdoll'),
      poses,
      new Map(
        [...regulars, ...teaHats, ...jacketLooks, ...commuterLooks].map((name) => [
          name,
          createBatch(name, name),
        ]),
      ),
      activityEnd,
    )
    for (const batch of people.batches) await prepare(batch)
    return people
  }

  /** Start a frame: clear every batch and capture the camera, view volumes and rain (0-1). */
  begin(eye: T.Vector3, view: CameraVolumes, rain: number) {
    this.rain = rain
    this.modelEnd = scenery.visibility.model_end * detailFraction()
    this.eye.copy(eye)
    this.view = view
    this.activityEnd.value = Math.min(scenery.visibility.model_end, scenery.blocks.activity_range)
    this.scale.setScalar(scenery.street.pedestrian_scale)
    for (const batch of this.batches) batch.count = 0
  }

  /** Weight of the distant model at the physical eye distance, shared by both passes. */
  private distantWeight(p: T.Vector3) {
    return T.MathUtils.smoothstep(
      this.eye.distanceTo(p),
      this.modelEnd * scenery.visibility.fade_start_fraction,
      this.modelEnd,
    )
  }

  /** Whether a scaled instance is within `end` metres of the eye and inside the view volumes. */
  private isVisible(
    batch: Batch,
    p: T.Vector3,
    rotation: T.Quaternion,
    end: number,
    scale = this.scale,
  ) {
    const sphere = this.bounds.copy(batch.geometry.boundingSphere!)
    sphere.center.multiply(scale).applyQuaternion(rotation).add(p)
    // Include a half-step beyond the measured rest pose at either end.
    sphere.radius =
      sphere.radius * Math.max(scale.x, scale.y) +
      (this.walking.includes(batch) ? STRIDE_PADDING : 0)
    return sphere.distanceToPoint(this.eye) <= end && this.view.intersects(sphere)
  }

  /**
   * Draw a walker at foot position `p`. `reach` is the signed ankle offset along the stride in
   * metres, `lift` the foot lift (-1 to 1 by side), `variant` a stable fraction in [0, 1),
   * `look` the head yaw in radians, `time` seconds for breathing bob, and `gesture` the free
   * sleeve lift in radians. Regulars also draw their prop batch.
   */
  walk(
    p: T.Vector3,
    rotation: T.Quaternion,
    reach: number,
    lift: number,
    variant: number,
    look = 0,
    time = 0,
    sheltered = false,
    gesture = 0,
    setting?: 'tea',
    surface?: WalkSurface,
  ) {
    const scale = pedestrianSize(variant, this.bodyScale)
    const teaMarket = setting === 'tea'
    const role = walkingOutfit(variant, teaMarket)
    const model = freeHands(role)
      ? this.promenade
      : this[walkingModel(variant, sheltered ? 0 : this.rain)]
    const kit = role ? this.kits.get(role) : undefined
    const end = this.activityEnd.value
    if (
      !this.isVisible(model, p, rotation, end, scale) &&
      !(kit && this.isVisible(kit, p, rotation, end, scale))
    )
      return
    // Reuse the distant passenger silhouette, keeping the same simulated position and coat.
    const weight = this.modelEnd >= scenery.visibility.model_end ? 0 : this.distantWeight(p)
    if (weight > 0)
      this.platform.put(p, scale, this.instanceState.setRGB(end, weight, variant), rotation)
    if (weight === 1) return
    // Keep the palette in the fraction. Codes 2–5 hide the built-in cap,
    // and only the market codes (1, 2, 5) receive the counter lighting.
    let style = teaMarket ? 1 : 0
    if (role === 'fedora' || role === 'cloche') style = teaMarket ? 2 : 3
    else if (role && isStreetLook(role)) style = teaMarket ? 5 : 4
    const wardrobe = variant + style
    this.groundPose.sample(
      p,
      rotation,
      scale,
      reach,
      surface,
      model === this.commuter ? stance.commuter : stance.walker,
    )
    this.putWalker(model, p, rotation, scale, reach, lift, wardrobe, look, time, gesture, weight)
    if (kit)
      this.putWalker(kit, p, rotation, scale, reach, lift, wardrobe, look, time, gesture, weight)
  }

  /** Bare-handed actor. Seat height and distance to the front edge are in metres from p on the floor. */
  resident(
    p: T.Vector3,
    rotation: T.Quaternion,
    variant: number,
    look: number,
    time: number,
    gesture: number,
    seatHeight = 0,
    seatFront = 0.3,
  ) {
    const scale = pedestrianSize(variant, this.bodyScale)
    if (seatHeight > 0) {
      // The knee is .41 m forward on the rest rig. Allow for the calf and
      // slightly turned occupants without pushing larger bodies into the backrest.
      const shift = Math.max(0, seatFront - 0.29 * scale.z)
      p = this.seatOrigin.set(0, 0, shift).applyQuaternion(rotation).add(p)
    }
    if (!this.isVisible(this.stroller, p, rotation, this.activityEnd.value, scale)) return
    this.groundPose.sample(p, rotation, scale, 0)
    this.putWalker(
      this.stroller,
      p,
      rotation,
      scale,
      0,
      0,
      variant,
      look,
      time,
      gesture,
      -seatHeight / scale.y,
    )
  }

  /** Submit a solved body, including every outstretched limb in both camera volumes. */
  ragdoll(rig: Ragdoll, variant: number) {
    const batch = this.fallen
    if (batch.count >= batch.instanceMatrix.count) return
    this.bounds.center.copy(rig.centre)
    this.bounds.radius = 0
    for (const j of rig.joints)
      this.bounds.radius = Math.max(this.bounds.radius, j.p.distanceTo(rig.centre) + j.radius)
    if (
      this.bounds.distanceToPoint(this.eye) > this.activityEnd.value ||
      !this.view.intersects(this.bounds)
    )
      return
    this.poses.put(batch.count, rig)
    batch.put(rig.centre, unit, this.instanceState.setRGB(0, 0, variant))
  }

  private putFeet(model: Batch) {
    const { left, right } = this.groundPose
    model.geometry.attributes.leftFoot.setXYZ(model.count, left.x, left.y, left.z)
    model.geometry.attributes.rightFoot.setXYZ(model.count, right.x, right.y, right.z)
  }

  /** Append a walker with gaze, bob, gesture and distant weight (negative for local seat height in metres). */
  private putWalker(
    model: Batch,
    p: T.Vector3,
    rotation: T.Quaternion,
    scale: T.Vector3,
    reach: number,
    lift: number,
    variant: number,
    look: number,
    time: number,
    gesture: number,
    weight = 0,
  ) {
    const seed = variant % 1
    const breath = time * (1.45 + seed * 0.6) + seed * 31
    const glance = Math.sin(breath * 0.53) * Math.max(0, Math.sin(breath * 0.27 + seed * 17)) ** 4
    this.putFeet(model)
    model.geometry.attributes.attention.setXYZW(
      model.count,
      look + 0.105 * glance * Math.max(0, 1 - Math.abs(look) * 2),
      0.005 * Math.sin(breath) + 0.002 * Math.sin(breath * 2.13),
      gesture,
      weight,
    )
    model.put(p, scale, this.instanceState.setRGB(reach / scale.z, lift, variant), rotation)
  }

  /**
   * Draw a standing passenger, cross-fading to the distant platform impostor near the model
   * draw distance. `end` is the fade-out distance in metres.
   */
  wait(
    p: T.Vector3,
    rotation: T.Quaternion,
    end = this.activityEnd.value,
    variant = fraction(hash(p.x, p.z), 31),
  ) {
    const scale = pedestrianSize(variant, this.bodyScale)
    if (!this.isVisible(this.passenger, p, rotation, end, scale)) return
    const weight = this.distantWeight(p)
    this.instanceState.setRGB(end, weight, variant)
    if (weight < 1) {
      this.groundPose.sample(p, rotation, scale, 0, 'street', stance.commuter)
      this.putFeet(this.passenger)
      this.passenger.put(p, scale, this.instanceState, rotation)
    }
    if (weight > 0) this.platform.put(p, scale, this.instanceState, rotation)
  }

  /** Draw a street cleaner. `sweep` is the broom offset in metres along local x. */
  clean(p: T.Vector3, rotation: T.Quaternion, sweep: number) {
    const end = scenery.visibility.facade_end
    if (this.isVisible(this.cleaner, p, rotation, end))
      this.cleaner.put(p, this.scale, this.instanceState.setRGB(sweep, end, 0), rotation)
  }

  /**
   * Draw a cyclist, cross-fading to the far impostor. `travel` is distance ridden in metres and
   * drives wheel and crank rotation.
   */
  ride(p: T.Vector3, rotation: T.Quaternion, travel: number, variant: number) {
    const weight = this.distantWeight(p)
    const bounds = this.bounds.copy(this.cyclist.geometry.boundingSphere!)
    bounds.center.applyQuaternion(rotation).add(p)
    if (!this.view.intersects(bounds) || bounds.distanceToPoint(this.eye) > roadTraffic.fade_end)
      return
    this.instanceState.setRGB(travel, weight, variant)
    if (weight < 1) this.cyclist.put(p, unit, this.instanceState, rotation)
    if (weight > 0) this.farCycle.put(p, unit, this.instanceState, rotation)
  }

  /** Upload this frame's instances and attention attributes. */
  flush() {
    for (const model of this.walking)
      for (const key of poseKeys)
        uploadInstances(model.geometry.attributes[key] as T.InstancedBufferAttribute, model.count)
    for (const batch of this.batches) batch.flush()
  }
}
