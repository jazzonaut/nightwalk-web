import { closingTime, shopPower } from '../core/shopHours.ts'
import { platformRoof } from './motorModels.ts'
import { wayfinding } from './skywalks.ts'
import type { CameraVolumes } from './visibility.ts'
import { WindDebris } from './windDebris.ts'
import { castCityShadow, CityShadows, shadowShader } from './shadows.ts'
import { Landmarks, crownRange } from './landmarks.ts'
import { CityLife } from './cityLife.ts'
import masonry from './textures/masonry.webp'
import { lettering, recordBranch, recordPalettes } from './lettering.ts'
import bridgeRoad from './shaders/bridge-road.glsl?raw'
import { windowSizes, frameRange, fanProfiles, hoopRadius, leafWind } from './facadeModels.ts'
import { Architecture, shiftEdges } from './architecture.ts'
import { Nightlife } from './nightlife.ts'
import { Corridor } from './corridor.ts'
import { frontage } from '../core/frontage.ts'
import { localTint, streetAtlas, noticeAtlas } from './districts.ts'
import detailFade from './shaders/detail-fade.glsl?raw'
import { Furnishings } from './furnishings.ts'
import {
  sidewalkTop,
  Pavement,
  pavementVertex,
  pavementConstants,
  lampConstants,
} from './pavement.ts'
import { uploadInstances } from './batch.ts'
import {
  ObjectLights,
  objectLightShader,
  counterLightShader,
  displayLightShader,
} from './objectLights.ts'
import { CraftLights, craftLightShader } from './craftLights.ts'
import { SkyMap, distantCity } from './sky.ts'
import architecture from './shaders/architecture.glsl?raw'
import shopsUrl from './textures/shops.webp'
import roomsUrl from './textures/rooms.webp'
import retailUrl from './textures/retail.webp'
import bladesUrl from './textures/blades.webp'
import interiors from './shaders/interiors.glsl?raw'
import bevelShader from './shaders/bevel.glsl?raw'
import finish from './shaders/finish.glsl?raw'
import probeUrl from './textures/street-probe.webp'
import aggregateUrl from './textures/aggregate.webp'
import workshops from './textures/workshops.webp'
import broadsides from './textures/broadsides.webp'
import flyersUrl from './textures/flyers.webp'
import roadDecalsUrl from './textures/road-decals.webp'
import windowShader from './shaders/windows.glsl?raw'
import noise from './shaders/noise.glsl?raw'
import mistVolume from './textures/ground-mist.bin?url&inline'
import atmosphere from './shaders/atmosphere.glsl?raw'
import { hash } from '../core/seed.ts'
import streetLight from './shaders/street-light.glsl?raw'
import { Waterways, groundSpan } from './waterways.ts'
import waterShader from './shaders/waterways.glsl?raw'
import wetGlass from './shaders/wet-glass.glsl?raw'
import wetSurface from './shaders/wet.glsl?raw'
import { Street } from './street.ts'
import { Signage } from './signage.ts'
import * as T from 'three'
import { worldgen as cfg, scenery, core, tools, aliveness } from '../core/config.ts'
import { chunkSize, clearance } from '../core/roads.ts'
import type { Game } from '../core/game.ts'

const shared =
  `
uniform float time,flash,lightOn,rainFilm;
uniform float lampVariation,patina,eventCycle,outage;
uniform vec3 facing,ambientScale,torchOrigin,torchPower;
const float torchRange=${tools.spotlight.range.toFixed(2)},torchCutoff=${Math.cos(T.MathUtils.degToRad(tools.spotlight.spot_angle)).toFixed(6)},torchFalloff=${tools.spotlight.attenuation.toFixed(2)};
varying vec3 P;
${noise}
` +
  atmosphere +
  displayLightShader +
  wetGlass
export const litSurface = shared + lampConstants + streetLight
// Both walls and pavement sample the same world-scale wear map.
const surfaceShader = `
uniform sampler2D aggregate;
uniform float surfaceWear,curbGrime,decalStrength,textureSpan;
float weathering(vec2 position){
    // Subtract the measured mean so distant mip levels keep the base albedo.
    return texture2D(aggregate,position/textureSpan).r-143./255.;
}`
const variants = cfg.materials.building_variants
// Use the same position calculation in the depth and colour draws.
const wallPosition = `
P=(instanceMatrix*vec4(position,1.)).xyz;
gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);`
// Depth and colour must leave exactly the same opening for the room behind the facade.
const doorway = `
uniform vec4 portal;
uniform vec2 portalY;
uniform vec4 shopGlass;
uniform float glassFade;
void cutDoorway(vec3 p){
  if(portal.z<=0.) return;
  vec2 delta=p.xz-portal.xy;
  if(p.y>=portalY.x && p.y<portalY.y && all(lessThan(abs(delta),portal.zw)))discard;
  if(glassFade<=0. || p.y<shopGlass.z || p.y>shopGlass.w)return;
  vec2 wall=portal.z<portal.w?delta.yx:delta;
  if(abs(wall.y)>.018 || wall.x<shopGlass.x || wall.x>shopGlass.y)return;
  // Identical coverage in the prepass and colour pass during the transition.
  if(glassFade>=1. || fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))))<glassFade)discard;
}`
const wallVertex = `
invariant gl_Position;
attribute vec4 facade;
attribute vec4 panel0,panel1,panel2;
flat out vec4 blockers[3];
attribute vec3 tint0,tint1,tint2;
flat out vec3 spill[3];
flat out vec4 detail;
flat out uint towerSeed;
varying vec3 P,N,D,L,info;
void main(){
D=vec3(instanceMatrix[0].x,instanceMatrix[1].y,instanceMatrix[2].z);
L=(position+.5)*D;N=normal;info=instanceColor;
detail=facade;
spill[0]=tint0;spill[1]=tint1;spill[2]=tint2;
blockers[0]=panel0;blockers[1]=panel1;blockers[2]=panel2;
towerSeed=uint(facade.x)|(uint(facade.y)<<16u);
${wallPosition}}`
const silhouettes = aliveness.silhouettes
// The cabinet in vending.glb spans 1.819 local units from its feet to its top.
const vendingHeight = () => 1.819 * scenery.model_scale.vending
const windows = cfg.windows.variation
const blinds = windows.blinds_closed_chance + windows.blinds_half_chance
const wallFragment =
  bevelShader +
  shadowShader +
  litSurface +
  surfaceShader +
  craftLightShader +
  objectLightShader +
  windowShader +
  `
uniform float shopBayWidth, retailWidth, vendingHeight;
uniform vec3 areaTint[3],quarterTint[8];
uniform sampler2D masonryMap,lettering;
uniform float masonryDetail,mutedNeon,baseWetness;
uniform float residentialWarmth,detailFadeStart,frameEnd;
uniform float districtStrength,cladding,windowRecess,cornerTrim;
uniform vec2 shopBrightness;
const float shopBase=${sidewalkTop.toFixed(4)};
const float interiorRange=${silhouettes.visibility_range.toFixed(2)};
const float shopTop=${(cfg.facades.ground_floor_height + cfg.facades.floor_height - 0.1).toFixed(4)};
` +
  interiors +
  closingTime +
  `const vec4 shiftEdges=vec4(${shiftEdges.map((n) => n.toFixed(4)).join(',')});` +
  'vec3 recordTint(vec3 c,uint branch){' +
  recordPalettes.map((order, i) => 'if(branch==' + i + 'u)return c.' + order + ';').join('') +
  'return c;}\n' +
  architecture +
  `
uniform sampler2D windowMasks;
uniform vec4 wallMaterials[${variants.length}];
flat in vec4 detail;
flat in vec4 blockers[3];
flat in vec3 spill[3];
flat in uint towerSeed;
uint combine(uint a,uint b){return (a^b)*16777619u;}
uint maskHash(uint level,uint index){return combine(combine(combine(2166136261u,towerSeed),level),index);}
float unitFloat(uint value){return float(value)/4294967296.;}
const float spacingX=${cfg.facades.window_spacing.toFixed(3)};
const float floorHeight=${cfg.facades.floor_height.toFixed(3)};
const vec2 windowSize[4]=vec2[4](${windowSizes.map(([w, h]) => `vec2(${w.toFixed(6)},${h.toFixed(6)})`).join(',')});
const float darkChance=${cfg.windows.variation.dark_floor_chance.toFixed(4)};
const float fullChance=darkChance+${cfg.windows.variation.fully_lit_floor_chance.toFixed(4)};
const float checkerChance=fullChance+${cfg.windows.variation.checkerboard_floor_chance.toFixed(4)};
varying vec3 N,D,L,info;
${doorway}
void main(){
cutDoorway(P);
float seed=info.x;
float w=abs(N.x)>.5?D.z:D.x;
float u=abs(N.x)>.5?L.z:L.x;
if(N.x+N.z<0.)u=w-u;
vec2 uv=vec2(u,L.y);

float bottom=P.y-L.y;
float ground=bottom<.01?${cfg.facades.ground_floor_height.toFixed(3)}:0.;
float columns=max(0.,floor((w-2.)/spacingX));
float start=(w-columns*spacingX)*.5;
float columnX=abs(N.x)>.5?L.z:L.x;
vec2 grid=vec2((columnX-start)/spacingX,(L.y-ground)/floorHeight);
vec2 cell=floor(grid),q=fract(grid)-.5;
// The C# renderer numbers opposite faces in pairs, Z faces first.
uint level=uint(max(0.,floor((bottom+ground)/floorHeight)+cell.y));
uint index=2u*uint(max(0.,cell.x))+(N.x+N.z<0.?1u:0u);
if(abs(N.x)>.5)index+=2u*uint(max(0.,floor((D.x-2.)/spacingX)));
uint floorSeed=combine(combine(2166136261u,towerSeed),level);
float floorRand=unitFloat(combine(floorSeed,5u));
float r=unitFloat(combine(combine(floorSeed,index),6u));
float stain=noise(uv*vec2(4.,.2))*.4+noise(uv*.42)*.6;
vec3 c=mix(vec3(.001,.0016,.005),vec3(.009,.011,.025),seed*stain);
c*=ambientScale*(.32+.22*abs(N.x)+.25*step(.46,q.y));
c+=flashPower*flash*boltLight*.011*max(0.,dot(N,stormDirection));
vec2 a=max(fwidth(grid),vec2(.004));
// Integrate the window rectangle over the projected pixel footprint.
float style=mod(detail.x,4.);
vec2 pane=.5*windowSize[int(style)]/vec2(spacingX,floorHeight);
vec2 lo=max(q-.5*a,-pane), hi=min(q+.5*a,pane);
// The integer holds both the frontage district and the larger quarter.
int area=int(info.z)%3, ward=int(info.z)/3;
vec3 enamel=quarterTint[ward];
vec3 localTint=mix(areaTint[area],enamel,.59);
// Give a few towers a signature light. Their neighbours pick up the sky.
int flags=int(detail.w)/${variants.length};
bool apartmentBlock=(flags&2)!=0;
float hero=float(flags&1)*(1.-smoothstep(${crownRange.toFixed(1)}*detailFadeStart,${crownRange.toFixed(1)},distance(P,detailEye)));
float landmark=1.-step(${core.graphics.skyline_trim_fraction.toFixed(4)},windowHash(vec2(seed,17.)));
vec3 skyGlass=vec3(${new T.Color(core.graphics.skyline_glass_tint).toArray().join(',')});
vec3 accent=mix(trimColor(fract(info.z)),localTint,districtStrength*.85);
accent=mix(skyGlass,accent,.18+.68*landmark);
float trim=mix((.16+.68*landmark)*(apartmentBlock?.2:1.),1.,hero);
// Carry the enamel palette up to each landmark without recolouring the sky glass.
vec3 crownLight=mix(vec3(1.,.83,.68),localTint,districtStrength);
accent=mix(accent,crownLight,hero);
// Let landmark crowns and the street-level signage carry the district colour.
trim*=1.-mutedNeon*(1.-max(hero,landmark));
vec2 pixel=a*vec2(spacingX,floorHeight);
float edge=min(u,w-u);
float crown=D.y-L.y;
vec2 mask=clamp((hi-lo)/a,0.,1.);
vec4 material=wallMaterials[int(detail.w)%${variants.length}];
vec3 rolled=rolledNormal(N,L-.5*D,.5*D);
vec3 direct=displayLight(rolled)+edgeLight(N,rolled)+lampLight(rolled,normalize(cameraPosition-P),material.rgb*(.6+.8*stain),material.a,.5);
if(abs(N.y)>.5){
// Roofs share the tower's material. Ground grime fades over the first 60 m.
float grime=(1.-smoothstep(0.,60.,P.y))*noise(P.xz*.1)*.4;
c=material.rgb*ambientScale*vec3(.1,.12,.22)*(1.-grime);
vec2 joint=abs(fract(P.xz/3.)-.5)*3.;
vec2 footprint=max(fwidth(P.xz),vec2(.01));
c*=.65+.6*stain-.35*max(strip(joint.x,.025,footprint.x),strip(joint.y,.025,footprint.y));
float abrasion=weathering(P.xz);
c*=1.+surfaceWear*abrasion;
c+=vec3(.005,.008,.013)*surfaceWear*(.58+abrasion)*stain;
float roofSheen=1.-abs(dot(N,normalize(cameraPosition-P)));
c+=vec3(.03,.053,.093)*roofSheen*roofSheen*stain*baseWetness;
c*=skyExposure(P,N);
vec2 rim=min(L.xz,D.xz-L.xz);
c+=accent*trim*.48*strip(min(rim.x,rim.y)-.38,.055,max(footprint.x,footprint.y));
c+=flash*flashPower*boltLight*.012;}
else{
if(detail.z<0.){
    // Recessed louvres on rooftop equipment housings.
    float fins=strip(mod(L.y,.24)-.12,.04,pixel.y);
    float ribs=strip(mod(u,2.)-1.,.06,pixel.x);
    c+=vec3(.018,.03,.057)*(.22+.78*max(fins,ribs))*stain;
    c*=skyExposure(P,N);
    // At grazing angles MSAA can shade a covered sample with the pixel
    // centre beyond the roof. Use distance so the glow can only decay.
    c+=accent*trim*(strip(crown-.34,.065,pixel.y)+.06*exp(-abs(crown)));
    gl_FragColor=vec4(fog(c+direct+craftLight(N)+objectLight(N)),1.);return;}
if(ground>0.&&L.y<shopTop){
    int service=(flags>>2)&7;
    uint branches=uint(flags>>5);
    c+=shopfront(u,w,L.y,towerSeed,N,service,area,branches)*(apartmentBlock?.74:1.);
    // Diffuse spill from the district lamps at the bay divisions.
    int faceId=abs(N.x)>.5?(N.x>0.?1:2):(N.z>0.?3:4);
    if(faceId!=service){
      float bays=max(1.,floor(w/shopBayWidth+.5));
      float dx=abs(fract(u*bays/w+.5)-.5)*w/bays;
      vec2 d=vec2(dx,max(0.,abs(L.y-ground-floorHeight+1.59)-.36));
      float reach=1.-smoothstep(frameEnd*detailFadeStart,frameEnd,distance(P,detailEye));
      vec3 glow=area==0?vec3(.39,.078,.014):area==1?vec3(.021,.165,.32):vec3(.21,.125,.27);
      c+=glow*reach*exp(-dot(d,d)*2.65);
    }
    gl_FragColor=vec4(fog(c+direct+craftLight(N)+objectLight(N)),1.);
    return;
}
float seam=strip((.5-abs(q.x))*spacingX,.038,pixel.x);
float band=strip((.5-abs(q.y))*floorHeight,.12,pixel.y);
// Glazed tile at the market, satin panels along the tracks, and precast
// panels with paired tie holes in the courtyards. Fade subpixel detail.
float finish=cladding*(1.-smoothstep(.08,.38,max(pixel.x,pixel.y)));
if(finish>0.){
    vec2 pitch=area==0?vec2(.63,.31):area==1?vec2(spacingX,floorHeight*.5):vec2(2.,floorHeight*.5);
    vec2 panelUV=uv/pitch;
    if(area==1)panelUV.x=(columnX-start)/spacingX;
    vec2 panel=(fract(panelUV)-.5)*pitch;
    vec2 joint=pitch*.5-abs(panel);
    float grout=max(strip(joint.x,.012,pixel.x),strip(joint.y,.012,pixel.y));
    if(area==1)grout*=.46;
    float shine=area==1?.28+.12*windowHash(floor(panelUV)+seed):
        area==0?.28+.42*windowHash(floor(uv/pitch)):.48+.48*stain;
    float holes=area==2?strip(length(joint-.14),.038,max(pixel.x,pixel.y)):0.;
    // Curved enamel tile shoulders and standing seams catch the skyline.
    vec2 slope=sign(panel)*(1.-smoothstep(vec2(0.),vec2(.045)+pixel,joint));
    if(area==1)slope*=.32;
    vec3 tangent=abs(N.x)>.5?vec3(0.,0.,1.):vec3(1.,0.,0.);
    if(N.x+N.z<0.)tangent=-tangent;
    vec3 relief=normalize(N+.56*(tangent*slope.x+vec3(0.,slope.y,0.)));
    vec3 ray=reflect(-normalize(cameraPosition-P),relief);
    vec3 reflectedSky=streetReflection(ray,area==2?5.:3.7);
    c+=finish*shine*(vec3(.013,.019,.03)+.011*localTint+reflectedSky*(area==2?.08:.32));
    c*=1.+finish*(.46*slope.y-.18*slope.x);
    c*=1.-min(.85,finish*(grout*.48+holes*.36));
}
// The packed texture holds staggered brick relief, aggregate and mineral streaks.
float closeWall=1.-smoothstep(.055,.22,max(pixel.x,pixel.y));
bool brick=bottom<.01&&D.y<${cfg.buildings.heritage_max_height.toFixed(2)}&&(area!=1||ward==2||ward==6);
// Finer courses on brickwork. Match the sampling footprint to the UVs
// so distant walls resolve to the average clay colour.
vec2 materialUV=uv/(brick?vec2(3.6,3.2):vec2(5.76,5.12));
vec2 wallDx=dFdx(materialUV),wallDy=dFdy(materialUV);
bool painted=masonryDetail>0.&&towerSeed%4u==3u&&brick&&w>=10.&&N.z<0.&&cell.y==1.;
if(closeWall>0.){
 vec2 wallUV=materialUV+vec2(seed,0.);
 vec3 grain=textureGrad(masonryMap,wallUV,wallDx,wallDy).rgb;
 float leak=smoothstep(.51,.81,grain.b+.18*(stain-.5));
 float drip=exp(-abs(abs(q.x)-pane.x)*14.)*smoothstep(-.15,.31,q.y);
 float rust=leak*(.22+drip)+.22*drip;
 vec3 stone=vec3(.014,.019,.031)*(grain.g+.24);
 if(brick){
    vec3 kiln=mix(vec3(.068,.041,.041),vec3(.052,.043,.052),seed);
    stone=kiln*(.32+.34*(grain.r-.5));
    stone+=vec3(.023,.021,.032)*strip(q.y+pane.y+.04,.043,a.y);
    // Painted warehouse lettering survives in fragments above the shop fascias.
    vec2 ad=vec2(uv.x/w,q.y+.5);
    if(painted){
      float ink=texture2D(lettering,vec2(ad.x,.75+.25*ad.y)).r;
      stone+=vec3(.143,.106,.064)*ink*smoothstep(.26,.65,grain.g+.32*grain.r-.2*leak);
    }
 }
 c+=masonryDetail*closeWall*(stone+vec3(.025,.008,.002)*rust);
 c*=max(.36,1.+closeWall*masonryDetail*((brick?.2:.51)*(grain.g-.5)-.38*rust));
}
float bevel=1.-smoothstep(.02,.46,edge);
c+=cornerTrim*(vec3(.021,.036,.061)*bevel+accent*.095*strip(edge-.34,.024,pixel.x));
c+=vec3(.006,.012,.028)*(.4+stain)*(1.-seam)*(.25+.75*abs(N.x));
c*=1.-.55*band;
float rail=style==1.?mod(P.y+seed*14.,22.5)-.4:edge-.42;
float trace=style==1.?pixel.y:pixel.x;
float run=style==0.?0.:smoothstep(0.,.8,sin(P.y*.16+seed*53.)+.5);
float horizon=smoothstep(12.,165.,P.y);
float grazing=1.-abs(dot(N,normalize(cameraPosition-P)));
vec3 sheen=skyGlass*(.04+.16*horizon)*(.28+.72*grazing*grazing)*(.34+.66*stain);
c+=sheen;
if(closeWall>0.){
 float age=patina*closeWall*(.2+.8*float(towerSeed%17u)/16.);
 float streak=smoothstep(.46,.77,stain+.19*weathering(vec2(u*2.,P.y*.22)));
 float crust=streak*age*(.4+.6*smoothstep(.12,.48,abs(q.x)));
 c=mix(c,c*vec3(.48,.34,.27)+vec3(.033,.011,.003),crust);
}
// Ward-specific spandrels sit between the windows. Keep the surface
// relief broad so the pattern dies away before it turns into stripes.
if(closeWall>0.&&!painted){
 float weight=closeWall*districtStrength;
 float course=(.5-abs(q.y))*floorHeight;
 if(area==0){
   float lintel=strip(course-.29,.145,pixel.y);
   c=mix(c,c*vec3(1.38,.86,.65)+vec3(.025,.006,.002),weight*lintel);
   c+=weight*strip(course-.41,.024,pixel.y)*vec3(.061,.026,.007);
 }else if(area==1){
   float stile=strip((.5-abs(q.x))*spacingX,.115,pixel.x);
   c+=weight*stile*(vec3(.009,.042,.066)+sheen*1.8);
   c+=weight*band*localTint*.071;
 }else if(cell.x>=0.&&cell.x<columns){
   float arch=length(vec2(q.x*spacingX,max(0.,q.y*floorHeight-.58)));
   float archStone=strip(arch-.84,.093,max(pixel.x,pixel.y))*smoothstep(-.44,-.3,q.y);
   c+=weight*archStone*vec3(.039,.031,.056)*(.54+stain);
 }
}
// Exchange fins, lantern lintels, foundry ties, garden trellises,
// theatre chase lights, station bands, museum colonnades and marina rails.
if(closeWall>0.&&!painted){
 float vertical=(.5-abs(q.x))*spacingX;
 float sill=(.5-abs(q.y))*floorHeight;
 float motif=0.;
 if(ward==0)motif=strip(vertical-.11,.048,pixel.x);
 else if(ward==1)motif=strip(sill-.19,.067,pixel.y)*step(.0,q.y);
 else if(ward==2)motif=strip(abs(q.x)-abs(q.y),.046,max(a.x,a.y))*step(.31,abs(q.y));
 else if(ward==3)motif=strip(length(vec2(q.x,q.y*1.8))-.72,.035,max(a.x,a.y));
 else if(ward==4)motif=strip(sill-.12,.049,pixel.y)*(.95+.73*sin(time*1.6+cell.x*.61+cell.y)) * step(.16,abs(q.x));
 else if(ward==5)motif=band*step(.5,mod(cell.y,2.));
 else if(ward==6)motif=strip(vertical-.13,.11,pixel.x)*step(.5,mod(cell.x+step(0.,q.x),3.));
 else motif=strip(abs(sill-.34)-.12,.04,pixel.y)*step(q.y,0.);
 c+=motif*enamel*closeWall*districtStrength*(ward==4?.39:.088);
}
// Three-window bays and stone string courses give homes a smaller rhythm.
if(apartmentBlock){
    float pier=strip(mod(uv.x-start+spacingX*1.5,spacingX*3.)-spacingX*1.5,.24,pixel.x);
    float sill=strip((q.y+.39)*floorHeight,.14,pixel.y);
    vec3 clay=mix(vec3(.011,.021,.059),vec3(.04,.037,.073),residentialWarmth);
    c+=clay*(.24+.65*pier+.45*sill)*(.5+.5*stain);
    c*=1.-.52*strip((q.y+.31)*floorHeight,.095,pixel.y);
}
c*=skyExposure(P,N);
if(hero>0.){
    float flute=abs(edge-.92);
    c+=hero*accent*(.52*strip(flute,.085,pixel.x)+.036*exp(-flute));
}
c+=accent*trim*(run*(1.8*strip(rail,.065,trace)+.052*exp(-abs(rail)*2.))
    +1.6*strip(crown-.48,.09,pixel.y)+.065*exp(-abs(crown-.48)));
bool blocked=painted;
// Signs suppress whole overlapping windows, including the visible edges.
vec2 windowCenter=vec2((abs(N.x)>.5?P.z:P.x)-q.x*spacingX,P.y-q.y*floorHeight);
for(int i=0;i<3;i++){
    vec4 signBounds=blockers[i];
    if(signBounds.z==0.)break;
    if(sign(signBounds.z)!=N.x+N.z||sign(signBounds.w)!=(abs(N.x)>.5?-1.:1.))continue;
    vec2 overlap=abs(windowCenter-signBounds.xy)-abs(signBounds.zw)-pane*vec2(spacingX,floorHeight);
    blocked=blocked||(overlap.x<0.&&overlap.y<=0.);
    vec2 separation=max(abs(vec2(abs(N.x)>.5?P.z:P.x,P.y)-signBounds.xy)-abs(signBounds.zw),0.);
    float light=exp(-length(separation)*.72)*(1.-smoothstep(30.,55.,distance(P,cameraPosition)));
    c+=spill[i]*light;
}
float windowTop=ground+(cell.y+.5+pane.y)*floorHeight;
if(!blocked&&cell.x>=0.&&cell.x<columns&&cell.y>=0.&&windowTop<=D.y-1.){
float lit=floorRand<darkChance?float(r<.1):floorRand<fullChance?1.:
floorRand<checkerChance?float((level+index)%2u==0u):float(r<detail.z);
uint face=(abs(N.x)>.5?2u:0u)+(index&1u);
float variation=unitFloat(combine(maskHash(level,index),face));
vec3 col=windowLight(detail.x/65535.,variation,localTint,districtStrength);
if(apartmentBlock){
    // Shared curtains within a flat, independent brightness per room.
    float unit=windowHash(vec2(floor(cell.x/3.)+seed,float(level)));
    float shade=mix(.42,1.,unit);
    col=mix(col,windowWarm*vec3(1.,.84,.66)*max(col.r,max(col.g,col.b)),residentialWarmth)*shade;
    if(info.y<.5)lit=unit<.31?float(r<.43):float(r<.075);
    // Within occupied flats a resident crosses from one room to the next.
    if(info.y<.5&&unit<.13&&towerSeed%25u!=0u){
        float phase=fract(time/nightCycle+unit*6.);
        float move=smoothstep(.22,.23,phase)-smoothstep(.67,.68,phase);
        float room=mod(cell.x,3.);
        if(room<2.)lit=room<1.?1.-move:move;
    }
}
// A late shift at the foundry, the theatre rush and the office lights
// going out floor by floor use the same night as the occupied flats.
float phaseNight=fract(time/nightCycle);
if(ward==0&&phaseNight>floorRand*.71+.18&&r>.14)lit=0.;
if(ward==2&&floorRand<.21&&r<.55)lit=1.;
if(ward==4&&phaseNight<.68&&r<.42)lit=1.;
if(ward==3&&r>.29)lit=0.;
col=mix(col,col*(.64+.61*enamel),.52*districtStrength);
// Vacant shop houses retain only a few lit rooms on the upper floors.
if(info.y<.5&&towerSeed%25u==0u&&r>.04)lit=0.;
// Wet pavement resolves the overall light of the pane, not its furnishings.
bool reflected=cameraPosition.y<detailEye.y-.01;
if(!reflected&&lit>0.&&mask.x*mask.y>0.&&distance(P,detailEye)<interiorRange){
    vec2 paneUV=q/(2.*pane)+.5;
    if(N.x>0.||N.z<0.)paneUV.x=1.-paneUV.x;
    col=mix(col,apartment(col,paneUV,2.*pane*vec2(spacingX,floorHeight),pixel,N,windowHash(vec2(variation,seed))),smoothstep(.0,.5,lit));
}
// A building-wide rolling switch-off. Emergency windows stay on.
float switchTime=mod(time+float(towerSeed%997u)/997.*eventCycle,eventCycle);
float floorDelay=outage*.35*(1.-L.y/D.y);
float dim=smoothstep(floorDelay,floorDelay+.06*outage,switchTime)*(1.-smoothstep(.8*outage,outage,switchTime));
if(towerSeed%3u==0u&&variation>.08)lit*=1.-dim;
col*=windowEmission;
// Match SilhouetteState.Generate. Only cats can drift in the original atlas.
if(info.y>.5&&lit>.5&&distance(cameraPosition,P)<${silhouettes.visibility_range.toFixed(1)}&&
   unitFloat(combine(maskHash(level,index),100u))<${(silhouettes.enabled ? silhouettes.density : 0).toFixed(4)}){
 int kind=int(maskHash(level+100u,index)%15u);
 vec2 local=q/(2.*pane)+.5;
 if(kind>=4&&kind<=6&&unitFloat(maskHash(level+200u,index))<.5){
   float phase=time+unitFloat(maskHash(level+300u,index))*10.+unitFloat(maskHash(level+400u,index))*6.28;
   local+=vec2(.08*sin(phase*.942),-.03*cos(phase*.6));
 }
 const float blur[15]=float[15](.25,.25,.4,.3,.6,.6,.6,.7,.7,.7,.8,.9,1.2,.5,.6);
 vec2 atlas=(vec2(float(kind%4),float(3-kind/4))+clamp(local,.05,.95))*.25;
 float lod=log2(max(1.,128.*${silhouettes.blur_radius.toFixed(3)}*blur[kind]));
 float shadow=textureLod(windowMasks,atlas,lod).r;
 float fade=1.-smoothstep(${(silhouettes.visibility_range - silhouettes.visibility_margin).toFixed(1)},${silhouettes.visibility_range.toFixed(1)},distance(P,cameraPosition));
 col*=1.-shadow*fade*${silhouettes.opacity.toFixed(3)};
}
// Projecting sill, perimeter gasket and mineral trails under the corners.
vec2 opening=(abs(q)-pane)*vec2(spacingX,floorHeight);
float surround=max(opening.x,opening.y);
// Bounce a little room light onto the stone closest to the opening.
float rimLight=exp(-max(surround,0.)*5.)*lit*nearGlass();
c+=min(col,vec3(1.))*rimLight*.13;
float gasket=strip(surround-.027,.026,max(pixel.x,pixel.y));
float ledge=strip(opening.y-.078,.047,pixel.y)*step(q.y,0.)*step(opening.x,.13);
float runoff=exp(-abs(opening.x+.028)*14.)*step(q.y,0.)*smoothstep(.07,.21,opening.y);
float closeTrim=reflected?0.:1.-smoothstep(.035,.19,max(pixel.x,pixel.y));
c*=1.-closeTrim*(.53*gasket+.47*runoff*stain);
c+=closeTrim*ledge*vec3(.041,.059,.087)*(.44+stain);
float frame=strip(q.x,.015,a.x);
float transom=strip(q.y-pane.y*.5,.012,a.y);
float blinds=1.-.34*(.5+.5*cos(q.y*94.))*(1.-smoothstep(.015,.07,a.y))*step(.6,variation);
vec3 glass=vec3(.006,.012,.026)*(.58+.68*variation)*(.5+.5*grazing)+sheen*(.55+.7*floorRand)+mix(vec3(.002,.005,.014),accent*.014,.35+.3*stain);
// Clip the glass against the reveal in the direction of the view ray.
if(!reflected&&mask.x*mask.y>0.&&distance(P,detailEye)<interiorRange){
    vec2 slope=sightline(N);
    if(N.x>0.||N.z<0.)slope.x=-slope.x;
    vec2 inset=pane-abs(q+slope*windowRecess/vec2(spacingX,floorHeight));
    vec2 clear=clamp(.5+inset/a,0.,1.);
    float reveal=(1.-clear.x*clear.y)*smoothstep(0.,.04,windowRecess)*nearGlass();
    col=mix(col,col*.085+accent*.024,reveal);
    vec3 viewDir=normalize(cameraPosition-P);
    vec3 reflectedRay=reflect(-viewDir,N);
    reflectedRay.y+=.014*(stain-.5)+.006*(variation-.5);
    float rim=1.-clamp(dot(N,viewDir),0.,1.);
    vec3 city=streetReflection(reflectedRay,1.8+variation+2.*(1.-closeTrim));
    glass+=(city+reflectedDisplays(reflectedRay))*glassReflection*(.48+1.2*rim*rim)*nearGlass()*(1.-reveal);
    glass=mix(glass,vec3(.006,.01,.019)*(.5+stain),reveal);
    glass*=.44+.56*smoothstep(.01,.16,-surround);
    glass=wetGlass(glass,vec2(P.x+P.z,P.y),max(pixel.x,pixel.y));
}
col*=mix(vec3(1.),accent,style==3.?.32:.1);
c=mix(c,(col*lit*blinds*(.75+.38*q.y)+glass)*(1.-.82*max(frame,transom)),mask.x*mask.y);
}

}
gl_FragColor=vec4(fog(c+direct+craftLight(N)+objectLight(N)),1.);
}`
const skyFragment =
  shared +
  `
void main(){
vec3 v=normalize(P-cameraPosition);
gl_FragColor=vec4(backdrop(v,vec3(0.),0.),1.);}`
const groundFragment =
  shadowShader +
  litSurface +
  surfaceShader +
  craftLightShader +
  objectLightShader +
  counterLightShader +
  `
const float spacing=${cfg.roads.minor_spacing.toFixed(2)};
const float major=${cfg.roads.major_spacing.toFixed(2)};
const float clearance=${clearance.toFixed(2)};
// Return the closest valid centerline and its half width. A minor road
// that would crowd a major intersection is suppressed on the CPU too.
vec2 street(float x){
    vec2 found=vec2(round(x/major)*major,${(cfg.roads.major_width / 2).toFixed(2)});
    for(int i=0;i<2;i++){
        float candidate=(floor(x/spacing)+float(i))*spacing;
        if(abs(candidate-round(candidate/major)*major)>=clearance&&abs(candidate-x)<abs(found.x-x))
            found=vec2(candidate,${(cfg.roads.minor_width / 2).toFixed(2)});
    }
    return found;
}
uniform mat4 mirrorVP;
uniform sampler2D reflection;
uniform vec2 resolution;
uniform float wet;
const vec2 canopyHalf=vec2(${platformRoof.width / 2},${platformRoof.length / 2});
${pavementConstants}
float grain(vec2 uv);
#ifdef SIDEWALK
${detailFade}
#endif
#ifdef QUAY
uniform float bankEnd;
uniform vec3 quayStone,quayColor;
uniform float quayStep;
#endif
${bridgeRoad}
${waterShader}
const float shopWalkHeight=${sidewalkTop.toFixed(4)};
${wetSurface}`
const gfx = core.graphics,
  haze = gfx.street_haze_layer,
  horizonDistance = cfg.chunks.size * cfg.chunks.load_radius,
  storm = core.sky_effects
const surface = cfg.wet_surface
// R8 slices from the original RainSystem's NoiseTexture3D, in Z order.
function groundMistTexture() {
  const raw = atob(mistVolume.slice(mistVolume.indexOf(',') + 1))
  const voxels = Uint8Array.from(raw, (c) => c.charCodeAt(0))
  const texture = new T.Data3DTexture(voxels, 64, 16, 64)
  texture.wrapS = texture.wrapR = T.MirroredRepeatWrapping
  texture.format = T.RedFormat
  texture.generateMipmaps = true
  texture.minFilter = T.LinearMipmapLinearFilter
  texture.magFilter = T.LinearFilter
  texture.needsUpdate = true
  return texture
}
function interiorUniforms() {
  const s = scenery.interiors
  return {
    lamplight: s.lamplight,
    residentCycleSeconds: s.resident_cycle_seconds,
    cycleJitterSeconds: s.cycle_jitter_seconds,
    reachRadiansPerSecond: s.reach_radians_per_second,
    staffRadiansPerSecond: s.staff_radians_per_second,
    staffTravelFraction: s.staff_travel_fraction,
    staffHeight: s.staff_height,
    residentHeightFraction: s.resident_height_fraction,
    retreatStrength: s.retreat_strength,
    pendantsPerBay: s.pendants_per_bay,
    pendantHeightFraction: s.pendant_height_fraction,
    shadeRadius: s.shade_radius,

    roomDepth: s.room_depth,
    shopkeeperChance: s.shopkeeper_chance,
    residentChance: s.resident_chance,
    activitySpeed: s.activity_speed,
    shopDepth: s.shop_depth,
    glassReflection: s.glass_reflection,
    signBrightness: s.sign_brightness,
    signSpeed: s.sign_speed,
  }
}
function artwork(loader: T.TextureLoader, url: string) {
  return { value: Object.assign(loader.load(url), { colorSpace: T.SRGBColorSpace }) }
}
export class City {
  get atmosphere() {
    return { shader: shared, uniforms: this.uniforms }
  }
  wetness = cfg.wet_surface.wetness
  mirror = new T.WebGLRenderTarget(512, 288, {
    type: T.HalfFloatType,
    generateMipmaps: true,
    minFilter: T.LinearMipmapLinearFilter,
  })
  skyMap = new SkyMap()
  craftLights = new CraftLights()
  objectLights = new ObjectLights()
  private displays = new ObjectLights()
  private displayColors = [0xff8038, 0x50caff, 0xff3288, 0, 0x46ffd0].map((c) => new T.Color(c))
  private recordColors = recordPalettes.map((order) => {
    const c = this.displayColors[2]
    const [r, g, b] = Array.from(order, (key) => c[key as 'r' | 'g' | 'b'])
    return new T.Color(r, g, b)
  })
  private counters = new ObjectLights()
  private counterTint = new T.Color()
  private debris: WindDebris
  shadows = new CityShadows()
  readonly textureManager = new T.LoadingManager()
  readonly texturesReady = new Promise<void>((resolve) => {
    this.textureManager.onLoad = () => resolve()
  })
  private textures = new T.TextureLoader(this.textureManager)
  uniforms = {
    portal: { value: new T.Vector4() },
    portalY: { value: new T.Vector2() },
    shopGlass: { value: new T.Vector4() },
    glassFade: { value: 0 },
    wayfinding: { value: wayfinding() },
    ...this.shadows.uniforms,
    ...Object.fromEntries(
      Object.entries(interiorUniforms()).map(([key, value]) => [key, { value }]),
    ),
    lampVariation: { value: scenery.after_dark.lamp_variation },
    patina: { value: scenery.after_dark.patina },
    eventCycle: { value: scenery.after_dark.event_cycle_seconds },
    outage: { value: scenery.after_dark.outage_seconds },
    interiorStrength: { value: scenery.interiors.interior_strength },
    mutedNeon: { value: 0 },
    boatEnd: { value: core.graphics.waterways.detail_end },
    wakes: { value: Array.from({ length: 8 }, () => new T.Vector4()) },
    wakeCount: { value: 0 },
    stratus: {
      value: new T.Vector4(
        core.graphics.cloud_layer_m[0],
        core.graphics.cloud_layer_m[1],
        core.graphics.cloud_drift_mps,
        scenery.blocks.cloud_cover,
      ),
    },
    waterFlow: { value: 0 },
    masonryMap: {
      value: Object.assign(this.textures.load(masonry), {
        wrapS: T.RepeatWrapping,
        wrapT: T.RepeatWrapping,
        anisotropy: 8,
      }),
    },
    lettering: { value: lettering() },
    nightCycle: { value: scenery.blocks.night_cycle_seconds },
    masonryDetail: { value: scenery.blocks.masonry_detail },
    rooms: artwork(this.textures, roomsUrl),
    retail: artwork(this.textures, retailUrl),
    blades: artwork(this.textures, bladesUrl),
    streetProbe: {
      value: Object.assign(this.textures.load(probeUrl), { wrapS: T.RepeatWrapping }),
    },
    aggregate: {
      value: Object.assign(this.textures.load(aggregateUrl), {
        wrapS: T.MirroredRepeatWrapping,
        wrapT: T.MirroredRepeatWrapping,
        anisotropy: 4,
      }),
    },
    workshops: {
      value: Object.assign(this.textures.load(workshops), { colorSpace: T.SRGBColorSpace }),
    },
    broadsides: {
      value: Object.assign(this.textures.load(broadsides), { colorSpace: T.SRGBColorSpace }),
    },
    footfall: { value: new T.Vector4() },
    refuge: { value: new T.Vector3(0, -1000, 0) },
    flyers: {
      value: Object.assign(this.textures.load(flyersUrl), { colorSpace: T.SRGBColorSpace }),
    },
    roadDecals: {
      value: Object.assign(this.textures.load(roadDecalsUrl), {
        colorSpace: T.SRGBColorSpace,
        anisotropy: 4,
      }),
    },
    frameEnd: { value: frameRange() },
    bevelRadius: { value: scenery.street.bevel_radius_m },
    surfaceWear: { value: scenery.street.surface_wear },
    stopRoof: { value: new T.Vector4(0, 0, 1, 0) },
    rainFilm: { value: 0 },
    rainContact: { value: new T.Vector2() },
    boards: { value: streetAtlas() },
    notices: { value: noticeAtlas() },
    quarterTint: { value: scenery.blocks.quarter_colors.map((c) => new T.Color(c)) },
    areaTint: { value: [0, 1, 2].map(localTint) },
    residentialWarmth: { value: scenery.blocks.residential_warmth },
    squareLight: { value: scenery.blocks.square_lighting },
    wheelPeriod: { value: scenery.blocks.wheel_period_s },
    squareEnd: { value: scenery.visibility.facade_end },
    districtStrength: { value: scenery.blocks.district_strength },
    cladding: { value: scenery.blocks.cladding_strength },
    windowRecess: { value: scenery.blocks.window_recess },
    cornerTrim: { value: scenery.blocks.corner_trim },
    fanSpeed: { value: scenery.blocks.fan_speed },
    beamStrength: { value: scenery.blocks.beam_strength },
    curbGrime: { value: scenery.street.curb_grime },
    decalStrength: { value: scenery.street.decal_strength },
    streetSpacing: {
      value: new T.Vector2(scenery.street.litter_spacing, scenery.street.drain_spacing),
    },
    textureSpan: { value: scenery.street.texture_span },
    shopBayWidth: { value: scenery.shops.bay_width },
    vendingHeight: { value: vendingHeight() },
    retailWidth: { value: scenery.shops.min_retail_width },
    shopBrightness: {
      value: new T.Vector2(scenery.shops.min_brightness, scenery.shops.max_brightness),
    },
    detailFadeStart: { value: scenery.visibility.fade_start_fraction },
    detailEye: { value: new T.Vector3() },
    ...this.craftLights.uniforms,
    ...this.objectLights.uniforms,
    displayCount: this.displays.uniforms.objectCount,
    displayCenters: this.displays.uniforms.objectCenters,
    displayPower: this.displays.uniforms.objectPower,
    cityWind: { value: new T.Vector2(core.weather.wind_x, core.weather.wind_z) },
    lampShafts: { value: scenery.street.lamp_shafts },
    counterCount: this.counters.uniforms.objectCount,
    counterCenters: this.counters.uniforms.objectCenters,
    counterPower: this.counters.uniforms.objectPower,
    shops: {
      value: Object.assign(this.textures.load(shopsUrl), { colorSpace: T.SRGBColorSpace }),
    },
    wallMaterials: {
      value: variants.map(
        ({ color, roughness }) => new T.Vector4(...new T.Color(color).toArray(), roughness),
      ),
    },
    windowWarm: { value: new T.Color(windows.warm_color) },
    windowCool: { value: new T.Color(windows.cool_color) },
    accentPink: { value: new T.Color(windows.accent_magenta) },
    accentCyan: { value: new T.Color(windows.accent_cyan) },
    windowEmission: { value: cfg.windows.emission_strength },
    windowChances: {
      value: new T.Vector4(
        windows.blinds_closed_chance,
        blinds,
        blinds + windows.curtain_chance,
        windows.accent_chance,
      ),
    },
    windowMasks: { value: this.textures.load('window-masks.png') },
    skyMap: { value: this.skyMap.target.texture },
    skyTop: { value: new T.Color(gfx.sky_top_color).multiplyScalar(gfx.sky_energy) },
    skyHorizon: { value: new T.Color(gfx.sky_horizon_color).multiplyScalar(gfx.sky_energy) },
    groundHorizon: {
      value: new T.Color(gfx.sky_ground_horizon_color.slice(0, 7)).multiplyScalar(
        gfx.sky_ground_energy,
      ),
    },
    groundBottom: {
      value: new T.Color(gfx.sky_ground_color).multiplyScalar(gfx.sky_ground_energy),
    },
    skyCurve: { value: gfx.sky_curve },
    stormDirection: { value: new T.Vector3() },
    mistRadius: { value: core.weather.ground_mist_coverage_radius },
    horizonRange: {
      value: new T.Vector2(horizonDistance * haze.horizon_fade_start_fraction, horizonDistance),
    },
    hazeRange: {
      value: new T.Vector4(
        haze.start_distance,
        haze.full_distance,
        haze.fade_altitude,
        haze.end_altitude,
      ),
    },
    hazeOptics: {
      value: new T.Vector4(
        haze.density_per_metre,
        haze.max_depth,
        haze.district_bounce_strength,
        haze.steep_ray_reduction,
      ),
    },
    hazeScatter: { value: new T.Vector3().fromArray(haze.scatter_linear_rgb) },
    streetHaze: { value: scenery.street.street_haze },
    fogDensity: { value: gfx.fog_density },
    aerial: { value: gfx.fog_aerial_perspective },
    ambientScale: { value: new T.Vector3(1, 1, 1) },
    fogTint: { value: new T.Color(gfx.fog_color) },
    volumeDensity: { value: gfx.volumetric_fog_density },
    volumeRange: { value: gfx.volumetric_fog_length },
    volumeLight: {
      value: new T.Color(gfx.volumetric_fog_emission).multiplyScalar(
        gfx.volumetric_fog_emission_energy,
      ),
    },
    mistVolume: { value: groundMistTexture() },
    mistDensity: { value: gfx.ground_mist_density },
    mistFalloff: { value: gfx.ground_mist_height_falloff },
    mistAmbient: { value: gfx.ground_mist_ambient },
    mistEmission: { value: gfx.ground_mist_emission },
    mistHeight: { value: gfx.ground_mist_height },
    mistLight: { value: new T.Color(gfx.ground_mist_color) },
    boltLight: {
      value: new T.Color(storm.lightning_color).multiplyScalar(
        storm.lightning_volumetric_fog_energy,
      ),
    },
    flashPower: { value: storm.lightning_world_illumination },
    puddleSettings: {
      value: new T.Vector3(
        surface.puddles_enabled ? surface.puddle_scale : 0,
        surface.puddle_threshold,
        surface.puddle_edge_softness,
      ),
    },
    asphalt: {
      value: new T.Vector4(
        surface.texture_scale,
        surface.texture_variation,
        surface.wet_darkening,
        surface.wet_roughness,
      ),
    },
    wetNoise: { value: new T.Vector2(surface.wetness_noise_scale, surface.wetness_noise_strength) },
    time: { value: 0 },
    flash: { value: 0 },
    lightOn: { value: 0 },
    torchOrigin: { value: new T.Vector3() },
    torchPower: {
      value: new T.Color(tools.spotlight.color).multiplyScalar(tools.spotlight.energy),
    },
    facing: { value: new T.Vector3() },
    resolution: { value: new T.Vector2() },
    mirrorVP: { value: new T.Matrix4() },
    reflection: { value: this.mirror.texture },
    baseWetness: { value: surface.wetness },
    wet: { value: surface.wetness },
    mirrorFade: { value: 0 },
  }
  facade = new T.InstancedBufferAttribute(new Float32Array(6000 * 4), 4)
  panelTints = Array.from(
    { length: 3 },
    () => new T.InstancedBufferAttribute(new Float32Array(6000 * 3), 3),
  )
  blockers = Array.from(
    { length: 3 },
    () => new T.InstancedBufferAttribute(new Float32Array(6000 * 4), 4),
  )
  walls = new T.InstancedMesh(
    new T.BoxGeometry(),
    new T.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: wallVertex,
      fragmentShader: wallFragment,
    }),
    6000,
  )
  // One cheap depth draw rejects hidden facades before window and shop
  // shading. Share the full instance stream, without a second shadow draw.
  private wallDepth = new T.InstancedMesh(
    this.walls.geometry,
    new T.ShaderMaterial({
      colorWrite: false,
      uniforms: {
        portal: this.uniforms.portal,
        portalY: this.uniforms.portalY,
        shopGlass: this.uniforms.shopGlass,
        glassFade: this.uniforms.glassFade,
      },
      vertexShader: `invariant gl_Position; varying vec3 P; void main(){${wallPosition}}`,
      fragmentShader: `varying vec3 P; ${doorway}
        void main(){cutDoorway(P);gl_FragColor=vec4(0.);}`,
    }),
    0,
  )
  // Ledges and pipes share the facade's scattering, particularly during a flash.
  private architecture: Architecture
  corridor: Corridor
  nightlife: Nightlife
  get stalls() {
    return this.architecture.stalls
  }
  get records() {
    return this.architecture.records
  }
  get vents() {
    return this.architecture.vents
  }
  get props() {
    return this.architecture.mesh
  }
  private propMaterial = new T.ShaderMaterial({
    uniforms: this.uniforms,
    vertexShader: `
      attribute float fadeEnd;
      uniform float time;
      uniform vec2 cityWind;
      attribute vec2 bladeId;
      flat out float closure;
      flat out vec2 blade;
      varying vec2 signUV;
      flat out float endDistance;
      varying vec3 P,tint,N,offset;
      flat out vec3 halfSize;
      void main(){
        P=(instanceMatrix*vec4(position,1.)).xyz;
        N=normal;
        halfSize=.5*vec3(instanceMatrix[0].x,instanceMatrix[1].y,instanceMatrix[2].z);
        offset=position*2.*halfSize;
        tint=instanceColor;
        signUV=uv;
        bool side=instanceMatrix[0].x<instanceMatrix[2].z;
        blade=vec2((side?abs(normal.x):abs(normal.z))*bladeId.x,dot(instanceMatrix[3].xz,vec2(.37,.61)));
        endDistance=fadeEnd;closure=bladeId.y;
        // Projecting enamel signs pivot from their top clevis. Move both faces together.
        if(bladeId.x>=1.&&bladeId.x<=4.){
          float phase=time*1.72+blade.y;
          float gust=sin(phase)+.36*sin(phase*1.67);
          float deflection=(.5-position.y)*.065*gust;
          P.xz+=side?vec2(deflection*cityWind.x,0.):vec2(0.,deflection*cityWind.y);
        }
        gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
      }`,
    fragmentShader:
      litSurface +
      shadowShader +
      finish +
      bevelShader +
      detailFade +
      closingTime +
      `
      flat in float closure;
      flat in float endDistance;
      flat in vec2 blade;
      varying vec2 signUV;
      uniform sampler2D blades,boards;
      uniform float fanSpeed;
      uniform float districtStrength;
      uniform float signSpeed,signBrightness;
      varying vec3 tint,N,offset;
      flat in vec3 halfSize;
      void main(){
        // Measure the footprint before the distance fade discards adjacent pixels.
        vec2 footprint=fwidth(signUV)*vec2(textureSize(blades,0))*vec2(.25,1.);
        vec3 rolled=rolledNormal(N,offset,halfSize);
        fadeDetail(endDistance);
        if(blade.x<0.){
          vec2 st=signUV;
          if(blade.x==-6.)st.x+=sin(time*1.24+blade.y+st.x*6.)*.016*(1.-st.y);
          vec2 uv=vec2(st.x,(8.+blade.x+clamp(st.y,.02,.98))*.125);
          vec4 enamel=texture2D(boards,uv);
          if(enamel.a<.48)discard;
          float strength=blade.x==-8.?1.6:blade.x<=-6.?.32:blade.x==-5.?.36:blade.x==-4.?.74:1.35*districtStrength;
          gl_FragColor=vec4(fog(enamel.rgb*strength),1.);
          return;
        }
        // IDs 5–7 are opaque architectural inserts on the broad side.
        if(blade.x==5.||blade.x==6.){
          bool pair=blade.x==5.;
          vec2 p=signUV-.5;
          if(pair)p.x=abs(p.x)-${fanProfiles[0].offset};
          else p.x+=${fanProfiles[1].offset};
          p*=pair?vec2(${fanProfiles[0].axes.join(',')}):vec2(${fanProfiles[1].axes.join(',')});
          float radius=length(p);
          float aa=max(.002,fwidth(radius));
          float phi=atan(p.y,p.x+.00001)+radius*1.83-time*fanSpeed*2.6;
          float bladeMask=smoothstep(-.23,.17,cos(phi*7.))*(1.-smoothstep(.035,.135,aa));
          float cage=abs(fract(radius*14.)-.5);
          float hoop=(1.-smoothstep(.033,.033+aa*12.,cage))*(1.-smoothstep(.014,.05,aa));
          float rotor=bladeMask*.48+hoop*.48+1.-smoothstep(.07,.1,radius);
          vec3 caseColor=vec3(.043,.074,.079)*(.68+.34*signUV.y);
          float outer=smoothstep(.44-aa,.44+aa,radius);
          vec3 fan=mix(vec3(.005,.008,.018)+vec3(.086,.132,.17)*rotor,caseColor,outer);
          vec3 copper=foundryBrass(faceMetres(P,N),N,normalize(cameraPosition-P));
          fan+=copper*(1.-smoothstep(.014,.026+aa,abs(radius-${hoopRadius})));
          fan=mix(fan,copper,1.-smoothstep(.052,.074+aa,radius));
          float screw=length(abs(signUV-.5)-vec2(.434,.39));
          fan+=copper*(1.-smoothstep(.009,.014,screw));
          vec2 label=abs(signUV-vec2(.853,.21));
          if(label.x<.068&&label.y<.041)fan=vec3(.54,.21,.043)*(.7+.3*step(.5,fract(signUV.x*53.+signUV.y*18.)));
          fan*=.49+.51*smoothstep(.0,.145,min(signUV.y,1.-signUV.y));
          gl_FragColor=vec4(fog(fan*ambientScale+edgeLight(N,rolled)),1.);
          return;
        }
        if(blade.x==7.){
          vec2 q=abs(signUV-.5);
          // Stamped iron panels with a brass fan motif. Filter in panel units
          // and fade the fretwork when one period falls below a few pixels.
          vec2 p=vec2(fract(signUV.x*6.)-.5,signUV.y-.5);
          float aa=max(.001,fwidth(signUV.x)*6.+fwidth(signUV.y));
          float visible=1.-smoothstep(.09,.42,aa);
          float frame=1.-smoothstep(.016,.016+aa,.5-max(abs(p.x),q.y));
          vec2 fan=vec2(abs(p.x),p.y+.29);
          float arch=abs(length(fan)-.383);
          float spokes=abs(fan.x-.64*fan.y);
          float fret=min(arch,min(spokes,fan.x));
          float motif=(1.-smoothstep(.012,.012+aa,fret))*
            (1.-smoothstep(.39,.39+aa,length(fan)))*smoothstep(-.02,.02,fan.y);
          vec2 metres=faceMetres(P,N);
          vec3 eye=normalize(cameraPosition-P);
          vec3 c=finishSurface(vec3(.016,.039,.053),rolled,eye,metres,.64,1.);
          c+=vec3(.074,.106,.155)*frame*visible;
          c+=foundryBrass(metres,N,eye)*motif*visible*.69;
          // MSAA can extrapolate UVs far beyond a thin, edge-on panel.
          c+=vec3(.018,.079,.105)*pow(clamp(signUV.y,0.,1.),6.);
          gl_FragColor=vec4(fog(c),1.);
          return;
        }
        if(blade.x>0.){
          vec2 st=clamp(signUV,.015,.985);
          float t=time*signSpeed*(.9+.17*blade.x)+blade.y;
          if(blade.x==1.&&st.y>.88)
            st.x+=.02*sin(t*2.2+st.y*45.)*smoothstep(.88,.92,st.y)*(1.-smoothstep(.94,.98,st.y));
          float lod=clamp(log2(max(1.,max(footprint.x,footprint.y))),0.,5.);
          float inset=exp2(lod)*2./float(textureSize(blades,0).x);
          st.x=clamp(st.x,inset,1.-inset);
          vec3 ink=textureLod(blades,vec2((blade.x-1.+st.x)*.25,st.y),lod).rgb;
          float sweep=.5+.5*cos(st.y*6.283-t);
          float gain=.76+.52*pow(sweep,4.);
          if(blade.x==2.&&abs(st.y-.825)<.026&&abs(st.x-.5)<.22)
            gain*=1.-.8*smoothstep(.94,1.,sin(t));
          if(blade.x==3.){
            vec2 disc=(st-vec2(.5,.814))*vec2(1.,4.);
            float arc=dot(disc,vec2(cos(t),sin(t)))/max(.01,length(disc));
            gain+=1.35*smoothstep(.64,.99,arc)*(1.-smoothstep(.24,.38,length(disc)));
          }
          if(blade.x==4.&&st.y<.427&&st.y>.042&&abs(st.x-.5)<.34){
            // Pharmacy wayfinding chevrons chase towards the pavement.
            float y=st.y-.21*abs(st.x-.5);
            float arrow=1.-smoothstep(.009,.022,abs(mod(y,.11)-.055));
            ink=vec3(.03,1.,.5)*arrow*(.5+.5*cos(st.y*15.+t*2.));
          }
          // A tired ballast briefly dims, then makes two attempts to restart.
          float fault=mod(time+eventCycle*fract(blade.y*.317),eventCycle);
          if(fault<3.&&blade.x>0.)gain*=.09+.91*max(smoothstep(2.3,3.,fault),smoothstep(.78,.99,sin(fault*8.)));
          if(closure>=0.)gain*=shopPower(shutter(closure));
          gl_FragColor=vec4(fog(ink*gain*signBrightness+vec3(.005,.007,.014)),1.);
          return;
        }
        vec3 albedo=vec3(${new T.Color(cfg.materials.ledge.color).toArray().join(',')});
        vec3 direct=displayLight(rolled)+lampLight(rolled,normalize(cameraPosition-P),albedo,${cfg.materials.ledge.roughness.toFixed(3)},.5);
        vec3 color=tint*ambientScale;
        if(max(max(tint.r,tint.g),tint.b)<.2){
          float key=max(0.,dot(rolled,normalize(vec3(-.65,1.,.46))));
          vec2 panel=vec2(abs(N.x)>.5?P.z:P.x,abs(N.y)>.5?P.z:P.y);
          float brushed=noise(panel*vec2(6.,.7));
          float seam=abs(mod(panel.x,1.6)-.8);
          float bevel=1.-smoothstep(.01,.05+fwidth(panel.x),seam);
          color*=vec3(.66,.78,.97)*(.61+.94*key)*(.83+.34*brushed);
          color*=1.-.45*bevel*(1.-smoothstep(.03,.13,fwidth(panel.x)));
          color*=skyExposure(P,N);
          color+=flashPower*flash*boltLight*.035*key;
          // Subpixel edge glints alias when projected onto the wet street.
          if(cameraPosition.y>=detailEye.y-.01){
          color=finishSurface(color,rolled,normalize(cameraPosition-P),panel,.47,1.);
          color+=edgeLight(N,rolled);
          }
        }
        if(tint.r>2.) color=tint*(.09+.91*smoothstep(.78,.98,sin(time*2.5+P.x*.07)));
        gl_FragColor=vec4(fog(color+direct),1.);
      }`,
  })
  furnishings: Furnishings
  street: Street
  signage: Signage
  pavement: Pavement
  life: CityLife
  private landmarks: Landmarks
  private waterways: Waterways
  ground: T.Mesh
  sky: T.Mesh
  last?: Game['world']['cells']
  alive = -1
  private wallIds: string[] = []
  private wallBounds = new T.Box3()
  constructor(scene: T.Scene) {
    const surface = (fragmentShader: string) =>
      new T.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader:
          'varying vec3 P;void main(){P=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);}',
        fragmentShader,
        side: T.BackSide,
      })
    this.walls.geometry.setAttribute('facade', this.facade)
    this.panelTints.forEach((b, i) => this.walls.geometry.setAttribute('tint' + i, b))
    this.blockers.forEach((b, i) => this.walls.geometry.setAttribute('panel' + i, b))
    this.sky = new T.Mesh(new T.SphereGeometry(1390, 32, 20), surface(skyFragment))
    const ground = {
      uniforms: this.uniforms,
      vertexShader: pavementVertex,
      fragmentShader: groundFragment,
    }
    this.pavement = new Pavement(
      scene,
      new T.ShaderMaterial({ ...ground, defines: { SIDEWALK: 1 } }),
      this.textures,
    )
    // Shorter triangles keep interpolated pavement coordinates stable at grazing angles.
    this.waterways = new Waterways(
      scene,
      shared,
      this.uniforms,
      this.pavement.plots,
      groundFragment,
    )
    Object.assign(this.uniforms, this.waterways.uniforms)
    this.ground = new T.Mesh(
      new T.PlaneGeometry(groundSpan, groundSpan, 32, 32),
      new T.ShaderMaterial(ground),
    )
    // The rotated ground's local Z is world height. Draw water last so
    // opaque streets mask it and both planes leave the mirror together.
    const water = new T.Mesh(
      this.ground.geometry,
      new T.ShaderMaterial({ ...ground, defines: { WATER: 1 } }),
    )
    water.name = 'Rivers and canals'
    water.position.z = -cfg.waterways.water_drop_m
    water.renderOrder = 2
    this.ground.add(water)
    this.life = new CityLife(scene, litSurface, this.uniforms)
    this.landmarks = new Landmarks(scene, shared, this.uniforms)
    this.furnishings = new Furnishings(scene, this.uniforms, litSurface, this.texturesReady)
    this.debris = new WindDebris(scene, this.uniforms, litSurface)
    this.street = new Street(scene, this.uniforms, shared)
    this.signage = new Signage(scene, this.uniforms, shared)
    scene.add(distantCity(shared, this.uniforms))
    this.sky.renderOrder = 3
    this.ground.renderOrder = 1
    this.ground.rotation.x = -Math.PI / 2
    castCityShadow(this.walls)
    this.wallDepth.instanceMatrix = this.walls.instanceMatrix
    this.wallDepth.frustumCulled = false
    this.wallDepth.renderOrder = -2
    this.walls.add(this.wallDepth)
    this.furnishings.ready.then(
      () => this.shadows.invalidate(),
      () => this.shadows.invalidate(),
    )
    scene.add(this.walls, this.sky, this.ground)
    const trim = new T.ShaderMaterial({
      uniforms: this.uniforms,
      vertexColors: true,
      vertexShader: `
        attribute float joint;
        uniform float time;
        uniform vec2 cityWind;
        varying vec3 P,albedo;
        centroid out vec3 trimNormal;
        flat out float coating;
        void main(){
          P=(instanceMatrix*vec4(position,1.)).xyz;
          if(joint==2.){
            float phase=dot(P.xz,vec2(.8,.42))+time*2.3;
            float flex=smoothstep(.0,.56,abs(position.y-.18));
            P.xz+=cityWind*flex*(${leafWind[0]}*sin(phase)+${leafWind[1]}*sin(phase*2.63));
          }
          mat3 basis=mat3(instanceMatrix);
          // The condenser bezels scale independently along their two axes.
          trimNormal=basis*(normal/vec3(dot(basis[0],basis[0]),dot(basis[1],basis[1]),dot(basis[2],basis[2])));
          albedo=color;
          if(joint==4.)albedo.b+=3.*step(.5,fract(dot(instanceMatrix[3].xz,vec2(.361,.713))));
          coating=joint;
          gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
        }`,
      fragmentShader:
        litSurface +
        shadowShader +
        finish +
        detailFade +
        `
        varying vec3 albedo;
        centroid in vec3 trimNormal;
        flat in float coating;
        uniform float frameEnd;
        uniform sampler2D notices;
        void main(){
          fadeDetail(frameEnd);
          vec3 n=normalize(trimNormal),v=normalize(cameraPosition-P);
          vec3 key=normalize(vec3(-.38,.82,.41));
          float sky=.27+.66*max(0.,dot(n,key));
          vec3 base=albedo*ambientScale*vec3(.66,.78,1.)*sky;
          vec3 c=finishSurface(base,n,v,faceMetres(P,n),.54,1.)*skyExposure(P,n);
          c+=displayLight(n)+lampLight(n,v,albedo,.38,.42);
          c+=flashPower*flash*boltLight*.14*sky;
          if(coating==1.)c=vec3(2.35,1.08,.42)*(.54+.46*max(0.,dot(n,v)));
          if(coating==3.)c=albedo*(.46+.54*max(0.,dot(n,v)));
          if(coating==4.){
            vec2 uv=(vec2(mod(round(albedo.b),3.),floor(round(albedo.b)/3.))+clamp(albedo.rg,.012,.988))/vec2(3.,2.);
            vec3 printColor=texture2D(notices,uv).rgb;
            float worn=texture2D(aggregate,faceMetres(P,n)*vec2(1.7,.58)).r;
            c=printColor*vec3(.75,.64,.54)*(.35+.65*albedo.g)*(1.-patina*.58*worn);
          }
          if(coating==2.)c=albedo*vec3(.34,.46,.49)+c*.3;
          gl_FragColor=vec4(fog(c),1.);
        }`,
    })
    this.architecture = new Architecture(scene, this.propMaterial, trim)
    this.corridor = new Corridor(scene, this.uniforms, shared)
    this.nightlife = new Nightlife(scene, this.uniforms, shared)
  }
  refreshScenery(section?: keyof typeof scenery, key?: string) {
    this.shadows.invalidate()
    if (!section || section === 'blocks' || section === 'street' || section === 'visibility')
      this.nightlife.invalidate()
    const u = this.uniforms
    const uniforms: Record<string, T.IUniform> = u
    if (!section || section === 'interiors')
      for (const [name, value] of Object.entries(interiorUniforms())) uniforms[name].value = value
    u.streetHaze.value = scenery.street.street_haze
    u.lampShafts.value = scenery.street.lamp_shafts
    const { shops, visibility } = scenery
    const b = scenery.blocks
    if (!section || section === 'blocks' || section === 'visibility') this.corridor.invalidate()
    u.quarterTint.value = b.quarter_colors.map((c) => new T.Color(c))
    u.areaTint.value = [0, 1, 2].map(localTint)
    u.districtStrength.value = b.district_strength
    this.life.invalidate()
    if (!section || section === 'islands' || section === 'visibility')
      this.waterways.refreshIslands()
    u.residentialWarmth.value = b.residential_warmth
    u.squareLight.value = b.square_lighting
    u.wheelPeriod.value = b.wheel_period_s
    u.squareEnd.value = visibility.facade_end
    if (
      !section ||
      section === 'visibility' ||
      section === 'facades' ||
      key === 'quarter_colors' ||
      key === 'crown_height' ||
      key === 'crown_span_fraction' ||
      key === 'square_lighting' ||
      (section === 'blocks' && !key)
    )
      this.last = undefined
    u.lampVariation.value = scenery.after_dark.lamp_variation
    u.patina.value = scenery.after_dark.patina
    u.eventCycle.value = scenery.after_dark.event_cycle_seconds
    u.outage.value = scenery.after_dark.outage_seconds
    u.nightCycle.value = b.night_cycle_seconds
    u.masonryDetail.value = b.masonry_detail
    u.cladding.value = b.cladding_strength
    u.windowRecess.value = b.window_recess
    u.cornerTrim.value = b.corner_trim
    u.fanSpeed.value = b.fan_speed
    u.beamStrength.value = b.beam_strength
    u.surfaceWear.value = scenery.street.surface_wear
    u.curbGrime.value = scenery.street.curb_grime
    u.decalStrength.value = scenery.street.decal_strength
    u.streetSpacing.value.set(scenery.street.litter_spacing, scenery.street.drain_spacing)
    u.frameEnd.value = frameRange()
    u.bevelRadius.value = scenery.street.bevel_radius_m
    u.textureSpan.value = scenery.street.texture_span
    u.shopBayWidth.value = shops.bay_width
    u.vendingHeight.value = vendingHeight()
    u.retailWidth.value = shops.min_retail_width
    u.shopBrightness.value.set(shops.min_brightness, shops.max_brightness)
    u.detailFadeStart.value = visibility.fade_start_fraction
    if (
      !section ||
      section === 'facades' ||
      (section === 'street' && (!key || key === 'clutter_chance')) ||
      (section === 'blocks' &&
        (!key ||
          [
            'district_colors',
            'district_strength',
            'balcony_chance',
            'stall_chance',
            'masonry_detail',
          ].includes(key))) ||
      (section === 'interiors' && (!key || key === 'sign_chance')) ||
      (section === 'shops' &&
        (!key || key === 'bay_width' || key === 'canopy_colors' || key === 'min_retail_width'))
    )
      this.architecture.invalidate(true)
    else if (section === 'visibility' && key !== 'fade_start_fraction')
      this.architecture.invalidate(false)
    if (
      !section ||
      section === 'model_scale' ||
      (section === 'blocks' && (!key || key === 'terrace_chance')) ||
      (section === 'street' && (!key || key === 'clutter_chance')) ||
      section === 'hologram' ||
      (section === 'visibility' && (!key || key === 'model_end' || key === 'model_step'))
    )
      this.furnishings.refreshScenery()
  }
  filterStreet(view: CameraVolumes, eye: T.Vector3) {
    // Looking up in flight can put the whole skyline outside the view.
    // Leave the separate shadow layer active even then.
    this.wallDepth.visible = view.intersectsBox(this.wallBounds)
    if (this.wallDepth.visible) this.walls.layers.enable(0)
    else this.walls.layers.disable(0)
    this.furnishings.filter(view, eye)
    this.architecture.parts.filter(view, eye)
    this.waterways.filter(view, eye)
    this.street.visibleLamps.filter(view, eye)
  }
  update(game: Game, eye: T.Vector3, time = game.time) {
    this.uniforms.detailEye.value.copy(eye)
    this.debris.update(eye)
    this.architecture.update(game.world, eye)
    this.nightlife.setCounters(this.stalls, eye)
    // Keep the display windows, ramen counters and puzzle lights in independent pools.
    const { counter_light, counter_light_range, district_colors } = scenery.blocks
    this.displays.reset(eye)
    const clock = (time / scenery.blocks.night_cycle_seconds) % 1
    const end = scenery.visibility.facade_end
    for (const { p, tile, branch, closure, power } of this.architecture.displays) {
      const d = p.distanceTo(eye)
      if (d >= end) continue
      const fade = 1 - T.MathUtils.smoothstep(d, end * scenery.visibility.fade_start_fraction, end)
      const brightness = T.MathUtils.lerp(
        scenery.shops.min_brightness,
        scenery.shops.max_brightness,
        power,
      )
      this.displays.add(
        p,
        tile === 2 ? this.recordColors[branch] : this.displayColors[tile],
        3.2 *
          scenery.street.shop_spill *
          brightness *
          shopPower(closure, clock) *
          fade *
          scenery.interiors.sign_brightness,
        scenery.shops.bay_width,
      )
    }
    this.displays.finish()
    this.counters.reset(eye)
    this.counterTint.set(district_colors[0])
    for (const pos of this.stalls) {
      const fade =
        1 -
        T.MathUtils.smoothstep(
          eye.distanceTo(pos),
          scenery.visibility.facade_end * scenery.visibility.fade_start_fraction,
          scenery.visibility.facade_end,
        )
      this.counters.add(pos, this.counterTint, counter_light * fade, counter_light_range)
    }
    const [start, open, closing, shut] = shiftEdges
    for (const { p, phase, kind } of this.architecture.workshops) {
      if (eye.distanceToSquared(p) > scenery.visibility.facade_end ** 2) continue
      const local = (time / scenery.after_dark.event_cycle_seconds + phase) % 1
      if (local >= shut) continue
      const fraction =
        T.MathUtils.smoothstep(local, start, open) *
        (1 - T.MathUtils.smoothstep(local, closing, shut))
      this.counterTint.set(district_colors[kind === 1 ? 1 : 0])
      const end = scenery.visibility.facade_end
      const fade =
        1 -
        T.MathUtils.smoothstep(eye.distanceTo(p), end * scenery.visibility.fade_start_fraction, end)
      this.counters.add(p, this.counterTint, counter_light * fraction * fade, counter_light_range)
    }
    this.counters.finish()
    const { world, climbed } = game
    this.waterways.update(eye)
    if (this.last === world.cells) {
      if (this.alive === climbed.size) return
      this.alive = climbed.size
      // A newly reached roof changes only its window activation channel.
      const colors = this.walls.instanceColor!
      for (let i = 0; i < this.walls.count; i++) {
        const active = Number(climbed.has(this.wallIds[i]))
        if (colors.getY(i) === active) continue
        colors.setY(i, active)
        colors.addUpdateRange(i * 3 + 1, 1)
        colors.needsUpdate = true
      }
      return
    }
    const winners = this.landmarks.update(world)
    this.signage.update(world.cells.values())
    this.last = world.cells
    this.alive = climbed.size
    const centerX = (world.center.x + 0.5) * chunkSize,
      centerZ = (world.center.z + 0.5) * chunkSize
    const mat = new T.Matrix4(),
      v = new T.Vector3()
    let count = 0
    // Submit nearby opaque walls first so depth testing rejects hidden facades.
    const distance = ({ i, j }: { i: number; j: number }) =>
      (i - world.center.x) ** 2 + (j - world.center.z) ** 2
    const cells = Array.from(world.cells.values()).sort((a, b) => distance(a) - distance(b))
    const size = new T.Vector3(),
      color = new T.Color()
    this.wallBounds.makeEmpty()
    for (const cell of cells) {
      let ground = cell.blocks[0]
      for (const block of cell.blocks) {
        if (block.box.min.y === 0) ground = block
        const plan = frontage(ground)
        const { box: bounds, id, seed, roof, lit, panels } = block
        // Material is the remainder. Pack the crown, housing, service face
        // and two palette bits per ground face into the quotient.
        let flags =
          Number(winners.has(block)) | (Number(plan.apartments) << 1) | ((plan.service + 1) << 2)
        if (bounds.min.y === 0)
          for (let face = 0; face < 4; face++)
            flags |= recordBranch(face, seed, plan.streetMask) << (5 + 2 * face)
        this.wallBounds.union(bounds)
        const tint = (seed & 65535) / 65535
        this.facade.setXYZW(
          count,
          seed & 65535,
          seed >>> 16,
          roof ? -1 : lit,
          (hash(seed, 0) % variants.length) + flags * variants.length,
        )
        // Encode face normal and axis in the signs of the two half extents.
        for (let i = 0; i < 3; i++) {
          const panel = panels?.[i]
          if (!panel) {
            this.blockers[i].setXYZW(count, 0, 0, 0, 0)
            continue
          }
          const tint = new T.Color(panel.color).multiplyScalar(0.006 * panel.intensity)
          this.panelTints[i].setXYZ(count, tint.r, tint.g, tint.b)
          const side = Math.abs(panel.angle) === Math.PI / 2
          const positive = panel.angle === 0 || panel.angle === Math.PI / 2
          this.blockers[i].setXYZW(
            count,
            side ? panel.z : panel.x,
            panel.y,
            panel.w * (positive ? 0.5 : -0.5),
            panel.h * (side ? -0.5 : 0.5),
          )
        }
        bounds.getSize(size)
        this.wallIds[count] = id
        this.walls.setMatrixAt(
          count,
          mat.makeScale(size.x, size.y, size.z).setPosition(bounds.getCenter(v)),
        )
        this.walls.setColorAt(
          count++,
          color.setRGB(
            tint,
            climbed.has(id) ? 1 : 0,
            plan.quarter * 3 + plan.area + Math.min(0.999, (tint * 3.1) % 1),
          ),
        )
      }
    }
    for (const b of [this.facade, ...this.panelTints, ...this.blockers]) uploadInstances(b, count)
    this.pavement.update(world, centerX, centerZ)
    this.street.update(world.cells.values(), centerX, centerZ)
    this.wallDepth.count = this.walls.count = count
    uploadInstances(this.walls.instanceMatrix, count)
    uploadInstances(this.walls.instanceColor!, count)
    this.walls.frustumCulled = false
  }
}
