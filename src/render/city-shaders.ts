/**
 * GLSL sources for the city's own materials: tower walls and their depth
 * prepass, the sky dome, the ground, pavement and water planes, wall props
 * and facade trim. Each string is assembled from shared chunks and config.
 */

import * as T from 'three'

import { aliveness, core, tools, worldgen } from '../core/config.ts'
import { clearance } from '../core/roads.ts'
import { frontagePaletteSize } from '../core/frontage.ts'
import { bedtime, homeSlots } from '../core/window-life.ts'
import { closingTime } from '../core/shop-hours.ts'

import { masonry, coping } from './plinth.ts'
import { rollerShiftEdges } from './architecture.ts'
import { vehicleLightShader } from './craft-lights.ts'
import { FRAME_CLEARANCE, fanProfiles, hoopRadius, leafWind, windowSizes } from './facade-models.ts'
import { crownRange } from './landmarks.ts'
import { recordPalettes } from './lettering.ts'
import { mirrorConstants } from './mirror-coverage.ts'
import { roofLookup } from './rain-cover.ts'
import { counterLightShader, displayLightShader, objectLightShader } from './object-lights.ts'
import { lampConstants, pavementConstants, sidewalkTop } from './pavement.ts'
import { shadowShader } from './shadows.ts'
import avenueFinish from './shaders/avenue-finish.glsl?raw'
import { cafeShader } from './night-owl-light.ts'
import architecture from './shaders/architecture.glsl?raw'
import atmosphere from './shaders/atmosphere.glsl?raw'
import bevelShader from './shaders/bevel.glsl?raw'
import bridgeRoad from './shaders/bridge-road.glsl?raw'
import detailFade from './shaders/detail-fade.glsl?raw'
import finish from './shaders/finish.glsl?raw'
import interiors from './shaders/interiors.glsl?raw'
import noise from './shaders/noise.glsl?raw'
import profiles from './shaders/profiles.glsl?raw'
import streetLight from './shaders/street-light.glsl?raw'
import waterShader from './shaders/waterways.glsl?raw'
import wetGlass from './shaders/wet-glass.glsl?raw'
import wetSurface from './shaders/wet.glsl?raw'
import windowShader from './shaders/windows.glsl?raw'

const variants = worldgen.materials.building_variants
const silhouettes = aliveness.silhouettes

/**
 * Shared vertex and fragment prelude for weather, torch, noise and fog.
 */
export const atmosphereCore =
  `
uniform float time,flash,lightOn,rainFilm;
uniform float lampVariation,patina,eventCycle,outage;
uniform vec3 facing,ambientScale,torchOrigin,torchPower;
const float torchRange=${tools.spotlight.range.toFixed(2)},torchCutoff=${Math.cos(T.MathUtils.degToRad(tools.spotlight.spot_angle)).toFixed(6)},torchFalloff=${tools.spotlight.attenuation.toFixed(2)};
varying vec3 P;
${noise}
` + atmosphere

/** Fragment prelude with display light spill and wet glass, shared via City.atmosphere. */
export const atmosphereShader = atmosphereCore + displayLightShader + profiles + wetGlass

/** The atmosphere prelude plus streetlamp lighting for opaque lit surfaces. */
export const litSurface = atmosphereShader + lampConstants + streetLight

// Both walls and pavement sample the same world-scale wear map.
const surfaceShader = `
uniform sampler2D mineral;
uniform float surfaceWear,curbGrime,decalStrength,textureSpan;
float weathering(vec2 position){
    // Reuse the roughness channel to stay inside the 16-sampler WebGL limit.
    return clamp((texture2D(mineral,position/textureSpan).b-.56)*2.,-.56,.44);
}`

// Use the same position calculation in the depth and colour draws.
const wallPosition = `
P=(instanceMatrix*vec4(position,1.)).xyz;
// Extend only the foundation below the lowest corner. Never scale the storeys.
if(P.y<.001){
 float lowest=min(min(groundCorners.x,groundCorners.y),min(groundCorners.z,groundCorners.w));
 P.y+=min(0.,lowest-tint0.w);
}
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

const wallGrid = `const float spacingX=${worldgen.facades.window_spacing.toFixed(3)};
const float floorHeight=${worldgen.facades.floor_height.toFixed(3)};`

/**
 * Tower wall boxes. Each instance is an axis-aligned unit box scaled by its
 * matrix diagonal. `facade` packs the 32-bit seed in two 16-bit halves, the
 * lit fraction (negative for rooftop housings) and the material/flag word.
 * `panel0..2` and `tint0..2` carry up to three sign blockers and their spill.
 */
export const wallVertexShader = `
#define WALL_GRADE
attribute vec4 groundCorners;
invariant gl_Position;
uniform vec4 wallMaterials[${variants.length}];
${wallGrid}
const vec2 windowSize[4]=vec2[4](${windowSizes.map(([w, h]) => `vec2(${w.toFixed(6)},${h.toFixed(6)})`).join(',')});
flat out vec4 material;
flat out vec2 pane;
attribute vec4 facade;
float gradeHeight(vec2 xz);
uniform float shopBayWidth;
flat out vec4 shopLevels;
attribute vec4 panel0,panel1,panel2;
flat out vec4 blockers[3];
attribute vec4 tint0;
attribute vec3 tint1,tint2;
flat out vec3 spill[3];
flat out vec4 detail;
flat out uint towerSeed;
// Box faces have separate vertices. Only positions vary across a face.
varying vec3 P,L;
flat out vec3 N,D,info;
// Zero out signs facing away from this face before rasterization.
vec4 facePanel(vec4 panel){
 return sign(panel.z)==normal.x+normal.z&&sign(panel.w)==(abs(normal.x)>.5?-1.:1.)?panel:vec4(0.);
}
void main(){
D=vec3(instanceMatrix[0].x,instanceMatrix[1].y,instanceMatrix[2].z);
L=(position+.5)*D;N=normal;info=instanceColor;
detail=facade;
// Material and pane dimensions are constant across each tower.
material=wallMaterials[int(facade.w)%${variants.length}];
pane=.5*windowSize[int(mod(facade.x,4.))]/vec2(spacingX,floorHeight);
spill[0]=tint0.rgb;spill[1]=tint1;spill[2]=tint2;
blockers[0]=facePanel(panel0);blockers[1]=facePanel(panel1);blockers[2]=facePanel(panel2);
towerSeed=uint(facade.x)|(uint(facade.y)<<16u);
${wallPosition}
if(P.y<0.)L.y=P.y;
shopLevels=vec4(0.);
if(instanceMatrix[3].y-.5*D.y<.001&&abs(N.y)<.5){
 vec2 axis=abs(N.x)>.5?vec2(0.,1.):vec2(1.,0.);
 float width=dot(D.xz,axis);
 float bays=max(1.,floor(width/shopBayWidth+.5));
 vec2 center=instanceMatrix[3].xz+.5*N.xz*D.xz;
 for(int k=0;k<4;k++){
   if(float(k)>=bays)break;
   vec2 point=center+axis*width*((float(k)+.5)/bays-.5);
   shopLevels[k]=gradeHeight(point)-tint0.w;
 }
}
}`

/**
 * Wall shading: procedural windows with interiors and silhouettes, shop
 * fronts, district cladding, masonry, roofs and rooftop housings. Instance
 * colour carries the tint seed, the climbed flag and quarter*3 + area.
 */
export const wallFragmentShader =
  bevelShader +
  shadowShader +
  litSurface +
  surfaceShader +
  cafeShader +
  vehicleLightShader +
  objectLightShader +
  windowShader +
  `
uniform float shopBayWidth, retailWidth, vendingHeight;
uniform vec3 areaTint[3],quarterTint[8];
uniform sampler2D masonryMap,shopSigns;
uniform float inkWeight;
uniform vec4 inkRooms,inkFacade;
uniform float masonryDetail,mutedNeon,baseWetness;
uniform float residentialWarmth,detailFadeStart,frameEnd;
uniform float districtStrength,cladding,windowRecess,cornerTrim;
uniform vec2 shopBrightness;
const float shopBase=${sidewalkTop.toFixed(4)};
const float interiorRange=${silhouettes.visibility_range.toFixed(2)};
const float shopTop=${(worldgen.facades.ground_floor_height + worldgen.facades.floor_height - 0.1).toFixed(4)};
` +
  interiors +
  closingTime +
  `const vec4 shiftEdges=vec4(${rollerShiftEdges.map((n) => n.toFixed(4)).join(',')});` +
  'vec3 recordTint(vec3 c,uint branch){' +
  recordPalettes.map((order, i) => 'if(branch==' + i + 'u)return c.' + order + ';').join('') +
  'return c;}\n' +
  architecture +
  `
uniform sampler2D windowMasks;
flat in vec4 material;
flat in vec2 pane;
flat in vec4 detail;
flat in vec4 blockers[3];
flat in vec3 spill[3];
flat in uint towerSeed;
uint combine(uint a,uint b){return (a^b)*16777619u;}
uint maskHash(uint level,uint index){return combine(combine(combine(2166136261u,towerSeed),level),index);}
float unitFloat(uint value){return float(value)/4294967296.;}
${wallGrid}
const float darkChance=${worldgen.windows.variation.dark_floor_chance.toFixed(4)};
const float fullChance=darkChance+${worldgen.windows.variation.fully_lit_floor_chance.toFixed(4)};
const float checkerChance=fullChance+${worldgen.windows.variation.checkerboard_floor_chance.toFixed(4)};
varying vec3 L;
flat in vec4 shopLevels;
flat in vec3 N,D,info;
${doorway}
void main(){
cutDoorway(P);
float seed=info.x;
float w=abs(N.x)>.5?D.z:D.x;
float u=abs(N.x)>.5?L.z:L.x;
if(N.x+N.z<0.)u=w-u;
vec2 uv=vec2(u,L.y);

float bottom=P.y-L.y;
float ground=bottom<.01?${worldgen.facades.ground_floor_height.toFixed(3)}:0.;
float columns=max(0.,floor((w-2.)/spacingX));
float start=(w-columns*spacingX)*.5;
float columnX=abs(N.x)>.5?L.z:L.x;
vec2 grid=vec2((columnX-start)/spacingX,(L.y-ground)/floorHeight);
vec2 cell=floor(grid),q=fract(grid)-.5;
float stain=noise(uv*vec2(4.,.2))*.4+noise(uv*.42)*.6;
vec3 c=mix(vec3(.001,.0016,.005),vec3(.009,.011,.025),seed*stain);
c*=ambientScale*(.32+.22*abs(N.x)+.25*step(.46,q.y));
c+=flashPower*flash*boltLight*.011*max(0.,dot(N,stormDirection));
vec2 a=max(fwidth(grid),vec2(.004));
// The integer holds both the frontage district and the larger quarter.
int area=int(info.z)%3, ward=(int(info.z)%${frontagePaletteSize})/3;
vec3 enamel=quarterTint[ward];
vec3 localTint=mix(areaTint[area],enamel,.76);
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
if(inkWeight>0.){
    trim*=mix(1.,step(windowHash(vec2(seed,23.)),inkFacade.x),inkWeight);
    accent=mix(accent,vec3(.025,.073,.064),inkWeight);
}
vec2 pixel=a*vec2(spacingX,floorHeight);
float edge=min(u,w-u);
float crown=D.y-L.y;
vec3 rolled=rolledNormal(N,L-.5*D,.5*D);
// The lamp pass sees the same porous stone as the sky reflection. Pale
// aggregate scatters more light than the binder. Pits retain their shadow.
vec3 diffuse=material.rgb*(.6+.8*stain);
float lampRoughness=material.a;
if(abs(P.y-lampHeight)<lampRange && abs(N.y)<.5){
    vec4 stoneField=texture2D(mineral,uv/(textureSpan*.43));
    float exposed=cladding*surfaceWear;
    diffuse+=exposed*stoneField.a*stoneField.b*vec3(.064,.061,.055);
    lampRoughness=clamp(lampRoughness+exposed*(stoneField.b-.56)*.32,.12,1.);
}
vec3 direct=cafeSpill(rolled)+displayLight(rolled)+edgeLight(N,rolled)+lampLight(rolled,normalize(cameraPosition-P),diffuse,lampRoughness,.5);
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
float units=max(1.,floor(w/shopBayWidth+.5));
float shopY=L.y-shopLevels[clamp(int(columnX*units/w),0,3)];
if(ground>0.&&shopY<shopTop){
    if(shopY<shopBase){
      float course=fract(shopY*3.);
      vec3 stone=vec3(.048,.05,.065)*(.63+.45*stain)*(.48+.52*smoothstep(0.,.07,course));
      gl_FragColor=vec4(fog(stone+direct),1.);return;
    }
    int service=(flags>>2)&7;
    uint branches=uint((flags>>5)&255);
    int anchor=int(info.z)/${frontagePaletteSize}-1;
    c+=shopfront(u,w,shopY,towerSeed,N,service,area,branches,anchor)*(apartmentBlock?.74:1.);
    // Diffuse spill from the district lamps at the bay divisions.
    int faceId=abs(N.x)>.5?(N.x>0.?1:2):(N.z>0.?3:4);
    if(faceId!=service){
      float bays=max(1.,floor(w/shopBayWidth+.5));
      float dx=abs(fract(u*bays/w+.5)-.5)*w/bays;
      vec2 d=vec2(dx,max(0.,abs(shopY-ground-floorHeight+1.59)-.36));
      float reach=1.-smoothstep(frameEnd*detailFadeStart,frameEnd,distance(P,detailEye));
      vec3 glow=area==0?vec3(.39,.078,.014):area==1?vec3(.021,.165,.32):vec3(.21,.125,.27);
      // Rain boards shade the wall. Let the individual shop lamps graze
      // the trim without bleaching the painted lettering on the shutters.
      float crook=abs(shopTop-shopY-.41);
      float patinaMask=clamp(.65+.44*stain,.4,1.);
      vec3 spillTint=mix(glow,enamel*.32,districtStrength);
      c+=spillTint*reach*exp(-dot(d,d)*2.65);
      c+=reach*patinaMask*(.065*exp(-crook*2.7)+.033*exp(-dot(d,d)*.38))
         *mix(spillTint,vec3(1.,.51,.21),.55);
    }
    gl_FragColor=vec4(fog(c+direct+craftLight(N)+objectLight(N)),1.);
    return;
}
// Integrate the window rectangle over the projected pixel footprint.
float style=mod(detail.x,4.);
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
    vec4 field=texture2D(mineral,uv/(textureSpan*.43));
    slope+=surfaceWear*(field.rg-.5)*.49;
    vec3 relief=normalize(N+.56*(tangent*slope.x+vec3(0.,slope.y,0.)));
    shine*=clamp(1.48-field.b+.36*baseWetness,.42,1.8);
    c*=mix(1.,field.a,finish*surfaceWear);
    vec3 ray=reflect(-normalize(cameraPosition-P),relief);
    vec3 reflectedSky=streetReflection(ray,area==2?5.:3.7);
    c+=finish*shine*(vec3(.013,.019,.03)+.011*localTint+reflectedSky*(area==2?.08:.32));
    c*=1.+finish*(.46*slope.y-.18*slope.x);
    c*=1.-min(.85,finish*(grout*.48+holes*.36));
}
// The packed texture holds staggered brick relief, aggregate and mineral streaks.
float closeWall=1.-smoothstep(.055,.22,max(pixel.x,pixel.y));
bool brick=bottom<.01&&D.y<${worldgen.buildings.heritage_max_height.toFixed(2)}&&(area!=1||ward==2||ward==6);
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
      float ink=texture2D(shopSigns,vec2(.5*ad.x,.875+.125*ad.y)).r;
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
// District-specific spandrels sit between the windows. Keep the surface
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
 // Deep reveal, glazed tile and rainscreen profiles follow each tower frame.
 float relief=closeWall*districtStrength;
 float joint=strip(sill-.09,.048,pixel.y);
 float lip=strip(sill-.17,.038,pixel.y);
 float inset=strip(vertical-.18,.055,pixel.x);
 float patinaBand=smoothstep(.28,.5,abs(q.x))*(.24+.76*stain);
 c*=1.-relief*(.47*joint+.36*inset+.32*patinaBand);
 c+=relief*enamel*(lip*.052+.023*patinaBand);
 if(ward==1||ward==2||ward==6){
    vec2 courses=uv*vec2(1.26,3.5);
    vec2 da=fwidth(courses);
    courses.x+=.5*mod(floor(courses.y),2.);
    vec2 mortar=abs(fract(courses)-.5);
    vec2 jointLine=smoothstep(vec2(.47)-da,vec2(.495)+da,mortar)*(1.-smoothstep(vec2(.075),vec2(.39),da));
    c*=1.-.41*relief*max(jointLine.x,jointLine.y);
    c+=vec3(.024,.012,.006)*relief*stain*stain;
 }else{
    float shine=pow(max(0.,1.-abs(dot(N,normalize(cameraPosition-P)))),3.);
    c+=relief*enamel*(.018+.052*shine)*(.3+.7*stain);
 }
}
// A street block shares one ceramic finish and a cornice height. Pick up
// the quarter colour on fluted piers along avenues, on recessed tiles in
// side streets, and under the coping along the length of the shop row.
int elevation=abs(N.x)>.5?(N.x>0.?0:1):(N.z>0.?2:3);
bool avenue=((flags>>17)&(1<<elevation))!=0;
float batch=float((flags>>15)&3);
float shoulder=${(worldgen.facades.ground_floor_height + worldgen.buildings.massing.podium_floors * worldgen.facades.floor_height).toFixed(3)};
float plinth=1.-smoothstep(shoulder-.3,shoulder+.1,P.y);
float jointX=(.5-abs(q.x))*spacingX;
float jointY=(.5-abs(q.y))*floorHeight;
float pilaster=strip(jointX,.17,pixel.x);
float tile=strip(jointY-.36,.21,pixel.y);
float ribbon=strip(P.y-shoulder+.26,.21,pixel.y);
float ceramic=avenue?pilaster:tile;
vec3 glaze=mix(enamel,areaTint[area],.07*batch);
float pigment=districtStrength*(painted?0.:1.)*(.64+.5*stain);
c*=1.+pigment*(glaze-.45)*.7;
c+=pigment*glaze*(.019+.019*plinth+(.058+.064*plinth)*ceramic+.22*ribbon);
c+=pigment*material.rgb*.48;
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
if(ground>0.){
    // Match visitWindows across both ends of a pane over a stepped shop.
    vec2 ends=(start+(cell.x+.5+vec2(-pane.x,pane.x))*spacingX)*units/w;
    ivec2 bays=clamp(ivec2(ends),ivec2(0),ivec2(3));
    float fascia=max(shopLevels[bays.x],shopLevels[bays.y])+floorHeight;
    blocked=blocked||(cell.y+.5-pane.y)*floorHeight<fascia+${FRAME_CLEARANCE.toFixed(3)};
}
// Signs suppress whole overlapping windows, including the visible edges.
vec2 windowCenter=vec2((abs(N.x)>.5?P.z:P.x)-q.x*spacingX,P.y-q.y*floorHeight);
// Three expands literal indices so ANGLE never dynamically indexes a varying.
#pragma unroll_loop_start
for ( int i = 0; i < 3; i ++ ) {
  if(blockers[i].z!=0.){
    vec4 signBounds=blockers[i];
    vec2 overlap=abs(windowCenter-signBounds.xy)-abs(signBounds.zw)-pane*vec2(spacingX,floorHeight);
    blocked=blocked||(overlap.x<0.&&overlap.y<=0.);
    vec2 separation=max(abs(vec2(abs(N.x)>.5?P.z:P.x,P.y)-signBounds.xy)-abs(signBounds.zw),0.);
    float light=exp(-length(separation)*.72)*(1.-smoothstep(30.,55.,distance(P,cameraPosition)));
    c+=spill[i]*light;
  }
}
#pragma unroll_loop_end
float windowTop=ground+(cell.y+.5+pane.y)*floorHeight;
if(!blocked&&cell.x>=0.&&cell.x<columns&&cell.y>=0.&&windowTop<=D.y-1.){
    // The C# renderer numbers opposite faces in pairs, Z faces first.
    uint level=uint(max(0.,floor((bottom+ground)/floorHeight)+cell.y));
    uint index=2u*uint(max(0.,cell.x))+(N.x+N.z<0.?1u:0u);
    if(abs(N.x)>.5)index+=2u*uint(max(0.,floor((D.x-2.)/spacingX)));
    uint floorSeed=combine(combine(2166136261u,towerSeed),level);
    float floorRand=unitFloat(combine(floorSeed,5u));
    float r=unitFloat(combine(combine(floorSeed,index),6u));
    // Keep the full projected footprint at the edges of a pane.
    vec2 lo=max(q-.5*a,-pane), hi=min(q+.5*a,pane);
    vec2 mask=clamp((hi-lo)/a,0.,1.);
    float coverage=mask.x*mask.y;
    bool reflected=cameraPosition.y<detailEye.y-.01;
    float proximity=nearGlass();
    float lit=floorRand<darkChance?float(r<.1):floorRand<fullChance?1.:
    floorRand<checkerChance?float((level+index)%2u==0u):float(r<detail.z);
    uint face=(abs(N.x)>.5?2u:0u)+(index&1u);
    float variation=unitFloat(combine(maskHash(level,index),face));
    float unit=0.;
    if(apartmentBlock){
        // Rooms in a flat share curtains and shade but are lit independently.
        unit=windowHash(vec2(floor(cell.x/3.)+seed,float(level)));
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
    // The recessed common rooms stay occupied in the evening, using
    // the same reveals, glass and interior lighting as the rest of the shaft.
    if((flags&16384)!=0&&info.y<.5&&r<.51)lit=1.;
    // The first kitchen shift reaches the market and waterfront before dawn.
    if((ward==1||ward==7)&&P.y<22.&&phaseNight>.79+.16*floorRand&&r<.53)lit=1.;
    if(ward==5&&floorRand<.38&&r<.42)lit=1.;
    if(ward==6&&phaseNight>.29&&r>.16)lit=0.;
    if(ward==3&&phaseNight>.51+.23*floorRand&&r>.096)lit=0.;
    // Vacant shop houses retain only a few lit rooms on the upper floors.
    if(info.y<.5&&towerSeed%25u==0u&&r>.04)lit=0.;
    bool hall=false;
    float flatSeed=0.;
    if(inkWeight>0.){
        flatSeed=windowHash(vec2(floor(cell.x/3.)+seed,float(level)));
        float middle=floor((D.y-ground)/floorHeight*.5);
        hall=(flags&8192)!=0 && cell.y>=middle-floor(inkFacade.y*.5) && cell.y<middle+ceil(inkFacade.y*.5);
        float occupied=hall?1.:float(floorRand>=inkRooms.x && flatSeed<inkRooms.y)*mix(.7,1.,lit);
        lit=mix(lit,occupied,inkWeight);
    }
    // Match visitWindows by local floor, column and face (including setbacks).
    int routine=-1;
    float shut=0.,localTime=0.;
    float life=proximity*min(1.,interiorStrength)*smoothstep(0.,.1,roomDepth);
    if(life>0.&&apartmentBlock&&info.y<.5&&towerSeed%25u!=0u&&(ground==0.||cell.y>=1.)){
        uint key=combine(combine(maskHash(uint(cell.y),uint(cell.x)),uint(elevation)),0x65b4u);
        if(float(key&255u)<residentChance*${homeSlots.toFixed(1)}){
            routine=int((key>>8u)&3u);
            localTime=time*activitySpeed+float(key>>16u)/65536.*nightCycle;
            float hour=fract(localTime/nightCycle);
            const float bed[6]=float[6](${bedtime.join(',')});
            shut=smoothstep(bed[0],bed[1],hour)-smoothstep(bed[4],bed[5],hour);
            float awake=1.-smoothstep(bed[1],bed[2],hour)+smoothstep(bed[3],bed[4],hour);
            lit=mix(lit,awake,life);
        }
    }
    // Furnishings follow occupancy even while the building dims.
    float roomLight=lit;
    // A building-wide rolling switch-off. Emergency windows stay on.
    float switchTime=mod(time+float(towerSeed%997u)/997.*eventCycle,eventCycle);
    float floorDelay=outage*.35*(1.-L.y/D.y);
    float dim=smoothstep(floorDelay,floorDelay+.06*outage,switchTime)*(1.-smoothstep(.8*outage,outage,switchTime));
    if(towerSeed%3u==0u&&variation>.08)lit*=1.-dim;
    // Unlit panes still reflect the street. Only lit rooms need a lamp colour.
    // Nearby stone also receives room light outside the pane footprint.
    vec3 col=vec3(0.);
    if(lit>0.&&(coverage>0.||proximity>0.)){
        col=windowLight(detail.x/65535.,variation,localTint,districtStrength);
        if(apartmentBlock){
            float shade=mix(.42,1.,unit);
            col=mix(col,windowWarm*vec3(1.,.84,.66)*max(col.r,max(col.g,col.b)),residentialWarmth)*shade;
        }
        col=mix(col,col*(.64+.61*enamel),.52*districtStrength);
        if(inkWeight>0.){
            float fade=1.-smoothstep(inkFacade.z,inkFacade.w,distance(P,detailEye));
            bool warm=flatSeed<mix(.5*inkRooms.z,1.5*inkRooms.z,seed)*inkRooms.y;
            vec3 lamp=warm?vec3(.55,.28,.105):vec3(.24,.30,.42);
            vec3 painted=hall?vec3(1.,.43,.095):lamp*inkRooms.w*(.36+.64*variation);
            col=mix(col,painted*fade,inkWeight);
        }
        if(routine>=0){
            vec3 bulb=routine==3?vec3(.22,.37,.67):routine==1?vec3(.67,.23,.18):vec3(.76,.42,.18);
            col=mix(col,bulb,life);
        }
        // Reflections retain the overall light of the pane.
        if(!reflected&&coverage>0.&&proximity>0.){
            vec2 paneUV=q/(2.*pane)+.5;
            if(N.x>0.||N.z<0.)paneUV.x=1.-paneUV.x;
            col=mix(col,apartment(col,paneUV,2.*pane*vec2(spacingX,floorHeight),pixel,N,windowHash(vec2(variation,seed)),routine,localTime,shut),smoothstep(.0,.5,roomLight));
        }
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
    }
    // Projecting sill, perimeter gasket and mineral trails under the corners.
    vec2 opening=(abs(q)-pane)*vec2(spacingX,floorHeight);
    float surround=max(opening.x,opening.y);
    // Bounce a little room light onto the stone closest to the opening.
    float closeTrim=reflected?0.:1.-smoothstep(.035,.19,max(pixel.x,pixel.y));
    if(coverage<1.){
        float rimLight=exp(-max(surround,0.)*4.2)*lit*proximity;
        // Room light gathers on the projecting lower sill and decays along both jambs.
        float bounce=rimLight*(.28+.72*step(q.y,0.)*smoothstep(-.1,.07,opening.y));
        c+=bounce*vec3(.074,.029,.009)*closeTrim;
        c+=min(col,vec3(1.))*rimLight*.13;
        if(closeTrim>0.){
            float gasket=strip(surround-.027,.026,max(pixel.x,pixel.y));
            float ledge=strip(opening.y-.078,.047,pixel.y)*step(q.y,0.)*step(opening.x,.13);
            float runoff=exp(-abs(opening.x+.028)*14.)*step(q.y,0.)*smoothstep(.07,.21,opening.y);
            c*=1.-closeTrim*(.53*gasket+.47*runoff*stain);
            c+=closeTrim*ledge*vec3(.041,.059,.087)*(.44+stain);
        }
    }
    if(coverage>0.){
        float frame=strip(q.x,.015,a.x);
        float transom=strip(q.y-pane.y*.5,.012,a.y);
        float blinds=1.-.34*(.5+.5*cos(q.y*94.))*(1.-smoothstep(.015,.07,a.y))*step(.6,variation);
        vec3 glass=vec3(.006,.012,.026)*(.58+.68*variation)*(.5+.5*grazing)+sheen*(.55+.7*floorRand)+mix(vec3(.002,.005,.014),accent*.014,.35+.3*stain);
        // Clip the glass against the reveal in the direction of the view ray.
        if(!reflected&&proximity>0.){
            vec2 slope=sightline(N);
            if(N.x>0.||N.z<0.)slope.x=-slope.x;
            vec2 inset=pane-abs(q+slope*windowRecess/vec2(spacingX,floorHeight));
            vec2 clear=clamp(.5+inset/a,0.,1.);
            float reveal=(1.-clear.x*clear.y)*smoothstep(0.,.04,windowRecess)*proximity;
            col=mix(col,col*.085+accent*.024,reveal);
            vec3 viewDir=normalize(cameraPosition-P);
            vec3 reflectedRay=reflect(-viewDir,N);
            reflectedRay.y+=.014*(stain-.5)+.006*(variation-.5);
            float rim=1.-clamp(dot(N,viewDir),0.,1.);
            vec3 city=streetReflection(reflectedRay,1.8+variation+2.*(1.-closeTrim));
            glass+=(city+reflectedDisplays(reflectedRay))*glassReflection*(.48+1.2*rim*rim)*proximity*(1.-reveal);
            glass=mix(glass,vec3(.006,.01,.019)*(.5+stain),reveal);
            glass*=.44+.56*smoothstep(.01,.16,-surround);
            glass=wetGlass(glass,vec2(P.x+P.z,P.y),max(pixel.x,pixel.y));
        }
        // Catch the warm light from the recessed sills on the café's glazing.
        if(cafeFront.w>0. && N.z>.5 && abs(P.z-cafeFront.z)<2. && abs(P.x-cafeFront.x)<13.){
          float weight=cafeFront.w*(1.-smoothstep(3.,7.,cell.y));
          float uplight=exp(-max(0.,q.y+pane.y)*5.);
          glass+=weight*(vec3(.38,.128,.021)*uplight+vec3(.019,.032,.039)*stain);
          col*=mix(vec3(1.),vec3(1.44,.95,.56),weight);
        }
        else if(ground>0.&&cell.y<=3.){
          // Low glazing picks up a little district colour between occupied rooms.
          float reach=1.-smoothstep(frameEnd*detailFadeStart,frameEnd,distance(P,detailEye));
          vec3 wash=mix(vec3(.103,.047,.016),localTint*.095,variation);
          glass+=wash*reach*exp(-max(0.,q.y+pane.y)*6.)*stain*(1.-.72*lit);
        }
        col*=mix(vec3(1.),accent,style==3.?.32:.1);
        c=mix(c,(col*lit*blinds*(.75+.38*q.y)+glass)*(1.-.82*max(frame,transom)),coverage);
    }
}

}
gl_FragColor=vec4(fog(c+direct+craftLight(N)+objectLight(N)),1.);
}`

/** Depth-only prepass for the walls. It cuts the same doorway as the colour pass. */
export const wallDepthVertexShader = `
#define WALL_GRADE
attribute vec4 groundCorners;
attribute vec4 tint0;
invariant gl_Position; varying vec3 P; void main(){${wallPosition}}`

export const wallDepthFragmentShader = `varying vec3 P; ${doorway}
        void main(){cutDoorway(P);gl_FragColor=vec4(0.);}`

/** World-space position for the back faces of the sky sphere. */
export const skyVertexShader =
  'varying vec3 P;void main(){P=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);}'

/** The sky dome samples the same backdrop as the fog, without silhouettes. */
export const skyFragmentShader =
  atmosphereShader +
  `
void main(){
vec3 v=normalize(P-cameraPosition);
gl_FragColor=vec4(backdrop(v,vec3(0.),0.),1.);}`

/**
 * Ground plane fragment shader, specialised by defines: SIDEWALK for the
 * pavement plots, QUAY for embankments and WATER for rivers and canals. The
 * plain variant is the wet asphalt road with its mirror reflection.
 */
export const groundFragmentShader =
  shadowShader +
  litSurface +
  cafeShader +
  surfaceShader +
  vehicleLightShader +
  objectLightShader +
  counterLightShader +
  `
const float spacing=${worldgen.roads.minor_spacing.toFixed(2)};
const float major=${worldgen.roads.major_spacing.toFixed(2)};
const float clearance=${clearance.toFixed(2)};
// Return the closest valid centerline and its half width. A minor road
// that would crowd a major intersection is suppressed on the CPU too.
vec2 street(float x){
    vec2 found=vec2(round(x/major)*major,${(worldgen.roads.major_width / 2).toFixed(2)});
    for(int i=0;i<2;i++){
        float candidate=(floor(x/spacing)+float(i))*spacing;
        if(abs(candidate-round(candidate/major)*major)>=clearance&&abs(candidate-x)<abs(found.x-x))
            found=vec2(candidate,${(worldgen.roads.minor_width / 2).toFixed(2)});
    }
    return found;
}
varying vec3 mirrorClip;
uniform sampler2D reflection;
uniform vec2 resolution;
uniform float wet;
${roofLookup}
${pavementConstants}
${mirrorConstants}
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

/**
 * Wall props: ledges, pipes, enamel boards, projecting blade signs (IDs 1-4,
 * negative IDs for boards), extractor fans (5, 6) and iron panels (7).
 * Built on demand so the config is read when the city is constructed.
 */
export function propShaders() {
  return {
    vertexShader: `
      #define RIGID_GRADE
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
        blade=vec2(bladeId.x>=${masonry}.?bladeId.x:(side?abs(normal.x):abs(normal.z))*bladeId.x,dot(instanceMatrix[3].xz,vec2(.37,.61)));
        endDistance=fadeEnd;closure=bladeId.y;
        // Projecting enamel signs pivot from their top clevis. Move both faces together.
        if(bladeId.x>=1.&&bladeId.x<5.){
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
      uniform sampler2D blades,boards,shopSigns;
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
        if(blade.x>=${masonry}.){
          // Bed joints start under the coping, independent of the street slope.
          bool cap=blade.x==${coping}.;
          vec2 uv=faceMetres(P,N);
          float down=halfSize.y-offset.y;
          vec3 viewDir=normalize(cameraPosition-P);
          vec3 stone=tint*vec3(1.46,1.19,.88);
          vec3 light=lampLight(rolled,viewDir,stone,cap?.38:.73,.5);
          vec3 c=stone*ambientScale+light+displayLight(rolled);
          if(abs(N.y)<.5){
            vec2 block=vec2(uv.x,down)/vec2(.86,.27);
            block.x+=.5*mod(floor(block.y),2.);
            vec2 joint=abs(fract(block+.5)-.5)*vec2(.86,.27);
            vec2 aa=max(fwidth(vec2(uv.x,down)),vec2(.001));
            vec2 seam=1.-smoothstep(vec2(.003),vec2(.012)+aa,joint);
            if(cap){
              float line=1.-smoothstep(.004,.008+aa.y,abs(down-.047));
              c+=foundryBrass(uv,rolled,viewDir)*.38*line;
            }else{
              c*=.81+.34*noise(floor(block)*.87);
              c*=1.-.73*max(seam.x,seam.y)*(1.-smoothstep(.02,.09,max(aa.x,aa.y)));
              c*=.48+.52*smoothstep(0.,.09,down);
            }
          }
          c=finishSurface(c,rolled,viewDir,uv,cap?.48:.12,1.);
          gl_FragColor=vec4(fog(c),1.);
          return;
        }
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
          float edition=fract(blade.x)*8.;
          if(edition>0.){
            float slot=(floor(blade.x)-1.)*4.+edition-1.;
            vec2 span=vec2(64.,256.);
            vec2 pixels=fwidth(signUV)*span;
            float mip=clamp(log2(max(1.,max(pixels.x,pixels.y))),0.,4.);
            vec2 pad=vec2(exp2(ceil(mip)))/span;
            vec2 loc=vec2(1024.+64.*slot,1792.)+span*clamp(signUV,pad,1.-pad);
            vec3 art=textureLod(shopSigns,loc/2048.,mip).rgb;
            float power=closure<0.?1.:shopPower(shutter(closure));
            gl_FragColor=vec4(fog(art*power*signBrightness+vec3(.006,.009,.014)),1.);
            return;
          }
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
        vec3 albedo=vec3(${new T.Color(worldgen.materials.ledge.color).toArray().join(',')});
        vec3 direct=displayLight(rolled)+lampLight(rolled,normalize(cameraPosition-P),albedo,${worldgen.materials.ledge.roughness.toFixed(3)},.5);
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
  }
}

/**
 * Facade trim from `Architecture`: vertex colours carry albedo, and the
 * `joint` attribute selects foliage sway (2), notice prints (4) and the
 * coatings shaded in the fragment shader.
 */
export function trimShaders() {
  return {
    vertexShader: `
        #define RIGID_GRADE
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
          // Stable changes of timber stain and replacement tile batches.
          if(joint==7.||joint==8.){
            vec2 address=floor(instanceMatrix[3].xz/12.);
            float batch=fract(dot(address,vec2(.618,.317)));
            albedo*=mix(vec3(.62,.85,.96),vec3(1.23,.91,.69),batch);
          }
          // Different ages of ballast on individual stretches of cornice.
          if(joint==9.)albedo*=.18+.74*smoothstep(.22,.85,fract(dot(instanceMatrix[3].xyz,vec3(.317,.155,.893))));
          coating=joint;
          gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
        }`,
    fragmentShader:
      litSurface +
      shadowShader +
      finish +
      detailFade +
      cafeShader +
      avenueFinish +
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
          if(coating>=5.)c=avenueFinish(coating,albedo,n,v,c,faceMetres(P,n));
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
  }
}
