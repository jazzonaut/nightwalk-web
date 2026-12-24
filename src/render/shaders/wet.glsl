// Ground plane main(): wet asphalt and pavement, markings, puddles, rain impacts,
// litter and the mirror reflection. City and waterways specialise it with the
// SIDEWALK, QUAY and WATER defines.
#if defined(SIDEWALK) && !defined(QUAY)
varying float footway;
varying float elevated;
#endif
uniform sampler2D puddleNoise, crossings, streetBends;
uniform sampler2D roadDecals;
uniform sampler2D aggregate;
uniform float pavementPattern; // 0 = original aggregate, 1 = mineral relief
uniform vec2 streetSpacing;
uniform float baseWetness;
uniform vec3 puddleSettings;
uniform vec4 asphalt;
uniform vec2 wetNoise;
uniform vec2 rainContact;
uniform vec4 footfall;
uniform vec3 refuge;
uniform vec4 stopRoof;
varying vec3 surfaceNormal;
varying vec4 edgeDistance;

// Use the same linear segments as the curb mesh, including on the plot
// behind it. The two road edges peak at opposite ends of the link.
vec2 wingDepth(vec2 t){
    return smoothstep(vec2(0.),vec2(1.),min(4.*t,1.5-2.*t));
}
vec2 sampledDepth(vec2 t){
    vec2 knot=floor(t*wingSteps);
    return mix(wingDepth(knot/wingSteps),wingDepth((knot+1.)/wingSteps),fract(t*wingSteps));
}
vec4 bendEdges(vec2 center,vec2 delta,vec2 linkDistance){
    ivec2 address=ivec2(mod(round(center/grid),tableSize));
    vec4 spans=texelFetch(streetBends,address,0);
    vec2 span=vec2(delta.y<0.?spans.z:spans.w,delta.x<0.?spans.x:spans.y);
    if(all(equal(span,vec2(0.))))return vec4(0.);
    vec2 t=clamp(linkDistance.yx/max(abs(span),vec2(1.)),0.,1.);
    vec2 first=sampledDepth(t),last=sampledDepth(1.-t);
    return vec4(sign(span)*(first-last),abs(sign(span))*(first+last))*(.5*curbInset);
}
float grain(vec2 uv){return texture2D(puddleNoise,uv).r;}
float puddleMask(vec2 p){
    if(puddleSettings.x<=0.)return 0.;
    vec2 uv=p*puddleSettings.x;
    float water=.6*grain(uv*.5)+.4*grain(uv*1.2+vec2(.3,.7));
    water*=.7+.3*grain(uv*4.+vec2(.1,.9));
    return smoothstep(puddleSettings.y-puddleSettings.z,puddleSettings.y+puddleSettings.z,water);
}

// World-aligned dashes stop before the intersection and its seeded crosswalk.
float markings(vec2 p,vec2 ns,vec2 ew,int code,bool access){
    vec2 center=vec2(ns.x,ew.x),halfRoad=vec2(ns.y,ew.y);
    vec2 delta=p-center;
    int arms=code/4;
    bool north=(arms&3)==0||((arms&12)!=0&&abs(delta.x)-ns.y<abs(delta.y)-ew.y);
    vec2 axes=north?delta:delta.yx;
    vec2 widths=north?halfRoad:halfRoad.yx;
    float along=north?p.y:p.x;
    float across=along-axes.y;
    int approach=north?(delta.y<0.?4:8):(delta.x<0.?1:2);
    float direction=float(code%4);
    bool zebra=abs(direction-(north?1.:2.))<.5;
    float gap=widths.y+(zebra?crossingDepth+dash:0.);
    float start=floor(along/cycle)*cycle;
    float paint=0.;
    vec2 aa=max(fwidth(p),vec2(.0001))*.5;
    if(!north)aa=aa.yx;
    if(arms==12||arms==3||start+dash<=across-gap||start>=across+gap){
        float lateral=abs(axes.x);
        float line=1.-smoothstep(halfLine-aa.x,halfLine+aa.x,lateral);
        if(widths.x>minorHalf){
            line=max(line,1.-smoothstep(.5*halfLine-aa.x,.5*halfLine+aa.x,abs(lateral-laneWidth)));
        }
        paint=line*(1.-smoothstep(dash*.5-aa.y,dash*.5+aa.y,abs(along-start-dash*.5)));
    }
    // Solid lines distinguish the kerbside reserve from a traffic lane.
    float edge=widths.x>minorHalf?laneHalf:laneWidth;
    if(widths.x>edge+.1&&abs(axes.y)>gap){
        float edgeDistance=abs(abs(axes.x)-edge);
        float reserve=1.-smoothstep(.4*halfLine-aa.x,.4*halfLine+aa.x,edgeDistance);
        // Break the kerbside line through a slip bay. The street paint
        // follows the same dash phase, wear and reflections as the lane line.
        if(access&&!north)reserve*=1.-smoothstep(dash*.5-aa.y,dash*.5+aa.y,abs(along-start-dash*.5));
        paint=max(paint,reserve);
    }
    if(zebra){
        float n=floor((widths.x*2.-.5)/period);
        float dx=abs(mod(axes.x+n*period*.5,period)-period*.5);
        float dy=abs(abs(axes.y)-widths.y-.25-crossingDepth*.5);
        if(abs(axes.x)<n*period*.5)
            paint=max(paint,(1.-smoothstep(stripe*.5-aa.x,stripe*.5+aa.x,dx))*(1.-smoothstep(crossingDepth*.5-aa.y,crossingDepth*.5+aa.y,dy)));
    }
    return (arms&approach)==0?0.:paint*(1.-smoothstep(markingRange-markingMargin,markingRange,distance(P,cameraPosition)));
}

// Two 384px ironwork tiles above eight 192px individual paper scraps.
#ifndef SIDEWALK
vec4 streetDetail(vec2 local,vec2 tile,float width,float pixel){
    vec2 uv=local/width+.5;
    if(any(greaterThan(abs(uv-.5),vec2(.49))))return vec4(0.);
    float lod=log2(max(1.,pixel*384./width));
    vec4 art=textureLod(roadDecals,(tile+uv)*.5,min(lod,5.));
    art.a*=decalStrength*(1.-smoothstep(3.,6.,lod));
    return art;
}

#else
// Seed each scrap from the curb, keeping its position stable across camera moves.
vec4 paper(vec2 local,vec2 key,float pixel){
    float count=hash(key);
    if(count<.36)return vec4(0.);
    float center=mix(.28,.72,hash(key+17.))*streetSpacing.x;
    if(abs(local.x-center)>1.1)return vec4(0.);
    for(int i=0;i<3;i++){
        if(count<.36+.25*float(i))break;
        vec2 seed=key+vec2(37.,71.)*float(i+1);
        float offset=i==0?0.:(i==1?1.:-1.)*mix(.22,.86,hash(seed));
        float inset=hash(seed+3.);
        vec2 delta=local-vec2(center+offset,.24+1.38*inset*inset);
        float span=mix(.19,.42,hash(seed+5.));
        if(dot(delta,delta)>span*span*.25)continue;
        float angle=hash(seed+11.)*6.283185;
        vec2 axis=vec2(cos(angle),sin(angle));
        vec2 uv=mat2(axis,vec2(-axis.y,axis.x))*delta/span+.5;
        float id=floor(hash(seed+19.)*8.);
        float lod=log2(max(1.,pixel*192./span));
        vec4 sheet=textureLod(roadDecals,(vec2(mod(id,4.),floor(id/4.))+uv)*.25,min(lod,4.));
        sheet.a*=decalStrength*(1.-smoothstep(3.,6.,lod));
        if(sheet.a>0.)return sheet;
    }
    return vec4(0.);
}
#endif

// Each impact stays in its own cell for its whole lifetime. Two staggered
// fields break up the spacing. xy is the slope, z the crest and w the splash.
vec4 impact(vec2 grid,float pixel){
    vec2 cell=floor(grid);
    float clock=time*(.65+.65*hash(cell))+hash(cell+14.);
    float age=fract(clock);
    vec2 key=cell+floor(clock)*vec2(7.,29.);
    vec2 d=fract(grid)-.26-.48*vec2(hash(key),hash(key+2.));
    float r=length(d);
    float w=.012+.55*pixel;
    float wave=r-.24*age;
    float crest=1.-smoothstep(0.,w,abs(wave));
    float trough=1.-smoothstep(0.,w,abs(wave+.035));
    float splash=(1.-smoothstep(.005,.019+pixel,abs(r-.18*age)))*(1.-smoothstep(.01,.17,age));
    float decay=(1.-age)*(1.-age)*smoothstep(0.,.1,age);
    return vec4(d/max(.01,r)*(crest-.65*trough)*decay,crest*decay,splash);
}

vec3 groundFog(vec3 color){
    vec3 v=P-cameraPosition;
    // Only the aerial view still needs the outer pavement-to-sky fade.
    float blend=(1.-streetLayer())*smoothstep(610.,950.,length(v));
    float d=max(length(v),.001);
    vec3 ray=v/d;
    vec3 sky;
    vec3 shaded=surfaceFog(color,ray,d,true,sky);
    if(blend<=0.)return shaded;
    return mix(shaded,sky,blend);
}
void main(){
    vec2 p=P.xz,tex=p*asphalt.x;
    float footprint=max(length(dFdx(p)),length(dFdy(p)));
    #ifndef SIDEWALK
    vec2 shore=shoreDistances(p);
    #ifdef WATER
    gl_FragColor=vec4(groundFog(river(p,shore,footprint)),1.);
    return;
    #else
    if(shore.x<0.&&shore.y>0.)discard;
    #endif
    #endif
    #ifdef QUAY
    fadeDetail(bankEnd);
    #endif
    #if defined(SIDEWALK) && !defined(QUAY)
    float shoreGap=bankDistances(p).x-channelLayout.w;
    if(footway<.5&&shoreGap<0.)discard;
    // The extra strip along an avenue is ordinary paving on land. Blend
    // into the deck only at a bank, including flat canal crossings.
    float deckFinish=footway>.5&&footway<1.5 ? 1.-smoothstep(-2.,0.,shoreGap) : 0.;
    // Share the raised span's coverage mask, including in reflections.
    if(elevated>.5)fadeDetail(structureEnd);
    #endif
    vec4 gritField=texture2D(mineral,p/(textureSpan*.43));
    float aggregateWear=texture2D(aggregate,p/textureSpan).r-143./255.;
    float mineralWear=weathering(p)+.31*(gritField.b-.56);
    float wear=mix(aggregateWear,mineralWear,pavementPattern)*surfaceWear;
    float relief=surfaceWear*pavementPattern;
    vec4 decal=vec4(0.);
    float variation=.4*grain(tex*.1)+.35*grain(tex*.4+vec2(.33,.66))+.25*grain(tex*1.5+vec2(.77,.22));
    vec3 base=albedo*(1.+(variation-.5)*asphalt.y*2.)*mix(1.,gritField.a,relief);
    float curb=0.,paint=0.;
    #ifdef SIDEWALK
    vec2 slab=abs(fract(p/vec2(1.6,.8))-.5)*vec2(1.6,.8);
    vec2 pixel=max(fwidth(p),vec2(.001));
    vec2 joint=1.-smoothstep(vec2(.012)-pixel,.012+pixel,slab);
    float seam=max(joint.x,joint.y)*(.44+.29*variation)*(1.-smoothstep(.04,.3,max(pixel.x,pixel.y)));
    #ifdef QUAY
    base=quayStone*(.94+.12*variation);
    #endif
    base*=1.5-.88*seam;
    vec4 kerbs=edgeDistance;
    #ifndef QUAY
    if(footway<.5 && min(min(kerbs.x,kerbs.y),min(kerbs.z,kerbs.w))<2.){
        vec2 col=street(p.x),row=street(p.y);
        vec2 center=vec2(col.x,row.x),delta=p-center;
        vec4 bend=bendEdges(center,delta,abs(delta)-vec2(col.y,row.y)-approachClearance);
        vec2 extra=bend.zw-sign(delta)*bend.xy;
        kerbs+=extra.xxyy;
    }
    #endif
    float edge=min(min(kerbs.x,kerbs.y),min(kerbs.z,kerbs.w));
    curb=step(.5,surfaceNormal.y)*(1.-smoothstep(curbWidth*.85,curbWidth,edge));
    bool westEast=min(kerbs.x,kerbs.y)<min(kerbs.z,kerbs.w);
    float along=westEast?p.y:p.x;
    float block=floor(along/streetSpacing.x);
    float edgeAxis=westEast?p.x:p.y;
    float edgeOrigin=edgeAxis+(min(kerbs.x,kerbs.z)==edge?-edge:edge);
    if(surfaceNormal.y>.5&&edge<2.&&footprint<.14){
        vec2 key=vec2(block,round(edgeOrigin*4.)+(westEast?.5:0.));
        decal=paper(vec2(mod(along,streetSpacing.x),edge),key,footprint);
    }
    // Scuffed amber curb paint breaks into short strips near the corners.
    float corner=max(min(kerbs.x,kerbs.y),min(kerbs.z,kerbs.w));
    float stripeWear=smoothstep(-.16,.06,wear)*(1.-smoothstep(.04,.18,footprint));
    float stripeMask=curb*(1.-smoothstep(3.,5.,corner))*stripeWear*decalStrength;
    stripeMask*=1.-smoothstep(.49-footprint,.49+footprint,abs(mod(along,1.4)-.7));
    float grime=(1.-smoothstep(.0,.8,edge))+.42*seam;
    #else
    base*=1.-.15*smoothstep(.7,.75,grain(p*.02+vec2(.5,.1)));
    vec2 ns=street(p.x),ew=street(p.y);
    vec2 delta=p-vec2(ns.x,ew.x);
    vec2 linkDistance=abs(delta)-vec2(ns.y,ew.y)-approachClearance;
    if(mod(ns.x,major)==0.)ns.y=laneHalf;
    ivec2 address=ivec2(mod(round(vec2(ns.x,ew.x)/grid),tableSize));
    int code=int(texelFetch(crossings,address,0).r*255.+.5);
    bool access=(code&(delta.x<0.?128:64))!=0;
    code=code&63;
    // Follow the same two quarter-point extensions as the pavement mesh.
    vec4 bend=bendEdges(vec2(ns.x,ew.x),delta,linkDistance);
    ns+=vec2(bend.x,-bend.z);
    ew+=vec2(bend.y,-bend.w);
    paint=markings(p,ns,ew,code,access);
    // Utility trench repairs and irregular bitumen seams follow the curb.
    vec2 roadUV=abs(p.x-ns.x)<ns.y?p-vec2(ns.x,0.):p.yx-vec2(ew.x,0.);
    vec2 trench=abs(vec2(roadUV.x-3.1,mod(roadUV.y,37.)-16.))-vec2(.78,2.25);
    float cut=max(trench.x,trench.y)+.17*wear;
    float repair=surfaceWear*(1.-smoothstep(.04,.24,footprint));
    base*=1.-repair*(.24*(1.-smoothstep(-.03,.03,cut))+.4*exp(-abs(cut)*31.));
    vec2 border=abs(p-vec2(ns.x,ew.x))-vec2(ns.y,ew.y);
    bool vertical=border.x<border.y;
    float along=vertical?p.y:p.x;
    float edge=-min(border.x,border.y);
    float grime=1.-smoothstep(.0,1.15,edge);
    if(max(border.x,border.y)>1.&&edge>0.){
        bool drain=edge<1.4;
        float interval=streetSpacing.y*(drain?1.:2.);
        float offset=drain?interval-1.:5.;
        vec2 delta=vec2(mod(along,interval)-offset,edge-(drain?.61:2.6));
        decal=streetDetail(delta,vec2(drain?1.:0.,1.),drain?1.12:1.25,footprint);
        decal.rgb*=clamp(.32+wear,.08,.7);
    }
    #endif
    #ifndef SIDEWALK
    bool arterial=ns.y==laneHalf;
    float approach=arterial?1.-smoothstep(channelLayout.w,channelLayout.w*4.,shore.x):0.;
    if((code/4&3)!=0)approach*=smoothstep(ew.y+crossingDepth,ew.y+crossingDepth+dash,abs(p.y-ew.x));
    if(shore.x<channelLayout.w){
        decal=vec4(0.);
        float aa=max(.01,footprint);
        if(shore.y<=0.){
            // Keep the arterial stripe continuous across the dry deck.
            float stripe=abs(shore.y+waterLook.x);
            paint=1.-smoothstep(.055,.055+aa,stripe);
            base+=deckColor*.065*exp(shore.y*.95);
        }else{
            vec2 joint=abs(fract(p/vec2(2.,1.))-.5);
            float panel=smoothstep(.012,.012+aa,min(joint.x,joint.y));
            base=mix(base,vec3(.095,.098,.149)*(.61+.39*panel),1.-smoothstep(.8,1.,shore.x/channelLayout.w));
            base+=quayColor*.16*exp(-shore.x*2.);
            paint=0.;
        }
    }
    #endif
    // Bitumen repair seams, fractured along the aggregate rather than a regular tile edge.
    if(footprint<.065){
        vec2 st=p*.19;
        vec2 joint=abs(fract(st+.021*wear)-.5);
        float cut=abs(max(joint.x,joint.y)-.32);
        float repair=smoothstep(.48,.7,grain(floor(st)*.113))*(1.-smoothstep(.018,.065,footprint))*patina;
        base*=1.-repair*(.28*step(max(joint.x,joint.y),.32)+.62*(1.-smoothstep(.002,.009,cut)));
        paint*=1.-repair*step(max(joint.x,joint.y),.32);
    }
    float dirt=curbGrime*grime*(.46+.44*variation-.38*wear);
    paint*=1.-surfaceWear*smoothstep(.08,.33,-wear);
    float moisture=clamp(baseWetness+(grain(p*wetNoise.x+.5)-.5)*2.*wetNoise.y,0.,1.);
    vec3 room=P-refuge;
    float cover=(1.-smoothstep(3.95,4.28,abs(room.x)))*(1.-smoothstep(1.2,1.49,abs(room.z)))*(1.-smoothstep(.03,.18,abs(room.y)));
    #ifdef SIDEWALK
    vec2 stopOffset=p-stopRoof.xy;
    vec2 overhang=abs(vec2(dot(stopOffset,stopRoof.zw),dot(stopOffset,vec2(-stopRoof.w,stopRoof.z))));
    vec2 margin=1.-smoothstep(canopyHalf-.28,canopyHalf+.06,overhang);
    float canopy=margin.x*margin.y*dot(stopRoof.zw,stopRoof.zw);
    cover=max(cover,canopy*(1.-smoothstep(6.,10.,distance(detailEye,vec3(stopRoof.x,shopWalkHeight,stopRoof.y))))*(1.-smoothstep(.4,1.,P.y)));
    #endif
    // Windblown mist reaches the edges of a shelter. The centre dries first.
    moisture*=1.-cover*(1.-.31*baseWetness);
    float basin=puddleMask(p);
    float water=smoothstep(.13,.88,basin+.24*wear-.1*(1.-moisture))*smoothstep(.0,.51,baseWetness)*(1.-cover);
    vec2 current=vec2(0.);
    float foam=0.;
    #ifndef SIDEWALK
    // Follow the bent curb. The channel runs towards the same grate as the decal.
    if(edge>0.&&edge<1.05&&max(border.x,border.y)>1.&&footprint<.095&&rainContact.x>0.){
        float pitch=streetSpacing.y;
        float toDrain=mod(along+1.+pitch*.5,pitch)-pitch*.5;
        float nearDrain=exp(-abs(toDrain)*1.6);
        float across=edge-mix(.18,.61,nearDrain)+.12*wear;
        float flow=(1.-smoothstep(.045,.28+nearDrain*.13,abs(across)));
        flow*=min(1.,rainContact.x*2.)*(1.-smoothstep(.032,.095,footprint))*smoothstep(1.,1.6,max(border.x,border.y));
        float rate=abs(toDrain)+time*.83;
        float riffle=grain(vec2(rate*.94,across*6.4)+.22*wear);
        float crest=sin(rate*18.+riffle*8.+across*9.);
        foam=flow*(.35+.65*nearDrain)*smoothstep(.6,.97,riffle+.24*crest);
        float side=vertical?sign(p.x-ns.x):sign(p.y-ew.x);
        current=vec2(side*(riffle-.5),sign(toDrain)*crest)*flow*.36;
        if(!vertical)current=current.yx;
        water=max(water,flow*(1.-.85*decal.a));
    }
    #endif
    float rough=mix(mix(dryRoughness,asphalt.w,moisture),asphalt.w*.7,water);
    // Wet paint shares the same film of water as the road beneath it.
    base=mix(base,paintColor,paint)*mix(1.-asphalt.z*moisture*.7,.5,water);
    base=mix(base,curbColor*(.95+.1*grain(p*.3)),curb);
    #ifdef SIDEWALK
    base=mix(base,vec3(.74,.38,.045),stripeMask);
    // Wet paper absorbs some of the surrounding colour and darkens in puddles.
    decal.rgb*=mix(.86,.51,max(moisture,water));
    decal.a*=clamp(.87+wear-.27*dirt,.36,.95);
    #endif
    base*=max(.12,1.+1.65*wear)*(1.-.76*clamp(dirt,0.,1.));
    base=mix(base,decal.rgb,decal.a);
    rough=mix(mix(rough,curbRoughness,curb),paintRoughness,paint);
    rough=clamp(rough*(1.-wear+.55*dirt),.035,1.);
    // Keep a single set of paving joints. Mix fine grain in two directions so
    // strong spots in the noise map never repeat as a visible row of flecks.
    if(footprint<.06){
      float weight=(1.-smoothstep(.009,.06,footprint))*patina*(1.-decal.a);
      vec2 rotated=mat2(.8,.6,-.6,.8)*p;
      float fleck=.55*grain(p*1.37)+.45*grain(rotated*2.13+.31);
      base*=1.+weight*(fleck-.5)*.32;
      rough=mix(rough,.15,weight*.18*smoothstep(.6,.84,fleck));
    }
    float spec=mix(mix(mix(.5,.8,moisture),.9,water),.6,curb);
    vec3 V=normalize(cameraPosition-P),N=surfaceNormal;
    vec2 waves=vec2(0.);
    float sparkle=0.;
    // Both impact fields vanish at the end of their distance fade.
    float travel=distance(cameraPosition,P);
    const float impactEnd=18.;
    if(N.y>.5&&footprint<.075&&rainContact.x+rainContact.y>0.&&travel<impactEnd){
        float fade=(1.-smoothstep(.018,.075,footprint))*(1.-smoothstep(6.,impactEnd,travel));
        vec4 drops=(impact(p*1.24,footprint*1.24)+impact(p*1.73+7.,footprint*1.73))*fade;
        waves=drops.xy*mix(.12*moisture,1.32,water)*rainContact.x;
        sparkle=(drops.w*mix(.16,1.,water)*rainContact.y+.58*drops.z*water*rainContact.x)*moisture;
    }
    waves=(waves+current)*(1.-cover);
    sparkle+=foam;
    sparkle*=1.-cover;
    float stepAge=footfall.w;
    if(stepAge>=0.&&stepAge<.58&&abs(P.y-footfall.y)<shopWalkHeight+.06&&rainContact.x>0.){
        vec2 offset=P.xz-footfall.xz;
        float radius=length(offset);
        float ring=radius-stepAge*.91;
        float splash=exp(-abs(ring)*46.)*(1.-smoothstep(.08,.58,stepAge))*rainContact.x*(1.-cover);
        waves+=offset/max(radius,.01)*splash;
        sparkle+=splash*.48;
    }
    float exposureSky=skyExposure(P,surfaceNormal);
    vec3 color=base*exposureSky*ambientScale*ambientScaleRoad*vec3(.135,.17,.36)+flashPower*flash*boltLight*.012;
#ifndef SIDEWALK
    color+=decal.rgb*decal.a*vec3(.13,.15,.22);
#endif
    // Repaired slabs on the public sidewalks. Retain the pavement's joint grid,
    // mineral grain and puddles so the film breaks up at the existing seams.
    vec2 cafeOffset=abs(p-cafeFront.xz);
    float polish=cafeFront.w*(1.-smoothstep(11.7,13.5,cafeOffset.x))*
        (1.-smoothstep(2.7,5.,cafeOffset.y))*step(.9,N.y)*(1.-smoothstep(.2,.6,abs(P.y-cafeFront.y)));
    #ifdef SIDEWALK
    // The café retains its double inlay. Ordinary footways have variable
    // stone grades between intersections and no decorative kerb strip.
    float inlay=polish;
    #ifndef QUAY
    if((footway<1.5 || (footway>3.5 && footway<4.5)) && surfaceNormal.y>.9){
        float grade=hash(floor((p+vec2(.8,.4))/grid)+.37);
        float nearWalk=1.-smoothstep(.05,.24,footprint);
        polish=max(polish,(.35+.46*grade)*nearWalk*(1.-curb)*(1.-deckFinish));
    }
    #endif
    if(polish>0.){
        float bevel=1.-smoothstep(.012,.036+footprint,min(slab.x,slab.y));
        float lip=max(0.,bevel-1.6*seam)*(1.-smoothstep(.02,.09,footprint));
        float border=abs(abs(cafeOffset.y-2.09)-.062);
        float brass=(1.-smoothstep(.012,.012+footprint,border))*(1.-smoothstep(.04,.16,footprint));
        // Rough replacement flags break up the reflection and interrupt the inlay.
        vec2 flag=floor(p/vec2(1.6,.8)+.5);
        float replacement=step(.83,hash(flag+17.));
        float grit=surfaceWear*clamp(.56*replacement+smoothstep(.53,.71,.64*gritField.b+.36*variation)+.33*seam,0.,1.);
        brass*=inlay*(1.-grit);
        color*=1.-polish*(.32*seam+.22*variation);
        color+=polish*grit*vec3(.026,.019,.012)*(.35+gritField.a);
        rough=mix(rough,.65,polish*grit*(1.-water));
        polish*=1.-.81*grit;
        color+=polish*(vec3(.044,.045,.055)*lip+vec3(.19,.084,.024)*brass)*(1.-seam);
    }
    #endif
    color+=cafeSpill(N)*(.45+.56*variation);
    polish*=smoothstep(.0,.45,moisture);
    spec*=1.+polish*(1.9+1.4*water);
    rough*=1.-polish*(.24+.19*variation);
    // Wet aggregate spreads near-normal lamp highlights across the asphalt.
    float overhead=smoothstep(.45,.95,V.y);
    color+=lampLight(N,V,base,rough*(1.+.12*overhead),spec*(1.+.3*overhead))+craftLight(N)+objectLight(N);
    #ifdef SIDEWALK
    color+=counterLight(N)+base*exposureSky*vec3(.09,.1,.15)*(.55+.45*surfaceNormal.y);
    #ifndef QUAY
    if(footway>4.5){
        // Brass guide strips and diagonal stonework on pedestrian links.
        vec2 path=footway<5.5?p:p.yx;
        float across=abs(path.y-grid*round(path.y/grid));
        float band=1.-smoothstep(.04,.04+footprint,abs(across-2.35));
        float groove=abs(fract((path.x+across)*.83)-.5);
        float joint=(1.-smoothstep(.018,.018+footprint,groove))*(1.-smoothstep(.08,.38,footprint));
        color=mix(color,color*vec3(1.42,1.16,.96)*(1.-.21*joint),1.-smoothstep(2.,2.3,across));
        color+=vec3(.22,.105,.044)*band*(1.-smoothstep(.06,.3,footprint));
    }else if(footway>3.5){
        color+=vec3(.21,.098,.027)*curb*(.55+.45*variation);
    }else if(footway>1.5){
        float axis=abs(p.x-major*round(p.x/major));
        float bar=abs(mod(axis,period)-period*.5);
        float zebra=1.-smoothstep(stripe*.5-footprint,stripe*.5+footprint,bar);
        float band=(1.-smoothstep(laneHalf-.7,laneHalf-.4,axis))*zebra;
        color+=vec3(.105,.096,.078)*band*(1.-smoothstep(.25,.8,footprint))*(.64+.36*variation)*float(footway<2.5&&N.y>.9);
    }else if(deckFinish>0.){
        float inlay=abs(edge-.52);
        color+=deckFinish*(vec3(.032,.021,.011)*(.38+.62*(1.-seam))+.11*quayColor*(1.-smoothstep(.035,.035+footprint,inlay)));
    }
    #endif
    #endif
    color+=sparkle*vec3(.13,.19,.31)+displayLight(N)*(.74+.54*moisture);
    #ifndef NO_MIST_SHADOWS_OR_MIRROR
    if(wet>0.&&N.y>.5){
        vec2 uv=mirrorClip.xy/mirrorClip.z*.5+.5;
        vec2 slope=vec2(grain(p*.24),grain(p*.32+8.))-.5;
        #ifdef SIDEWALK
        slope+=.34*(gritField.rg-.5)*relief;
        slope*=.34+seam;
        #endif
        // Smooth deep pools, broken menisci on the shallow perimeter.
        float lip=4.*water*(1.-water);
        uv+=slope*rough*vec2(.013,mirrorGrain)*(1.-.72*water+.83*lip);
        color*=1.+.19*lip*moisture;
        uv+=vec2(dot(waves,vec2(V.z,-V.x)),dot(waves,V.xz))*vec2(.009,mirrorRipple);
        // Cover a narrow vertical ellipse with a centre and four symmetric taps.
        // Cover the gaps between the four taps so narrow bright windows stay
        // stable during small camera translations with either colour treatment.
        vec2 size=vec2(textureSize(reflection,0));
        float radius=size.y*rough;
        vec2 spread=radius*vec2(.011,mirrorSpread)/size;
        vec2 opposite=vec2(-spread.x,spread.y);
        float lod=log2(max(1.,radius*mirrorBlur));
        vec3 ref=.4*textureLod(reflection,uv,lod).rgb;
        ref+=.15*textureLod(reflection,uv-spread,lod).rgb;
        ref+=.15*textureLod(reflection,uv+spread,lod).rgb;
        ref+=.15*textureLod(reflection,uv-opposite,lod).rgb;
        ref+=.15*textureLod(reflection,uv+opposite,lod).rgb;
        #ifdef SIDEWALK
        ref*=1.-.8*seam;
        #endif
        float fresnel=pow(1.-abs(V.y),4.)+polish*.18;
        color+=min(ref,vec3(3.))*(.038+.40*fresnel)*spec*wet*(.57+.48*water)*(1.-.88*cover)
            *clamp(1.+wear-.6*decal.a,.2,1.5);
    }
    #endif
    #ifdef QUAY
    // Twin bronze inlays follow the sheared paving right through bends.
    float rim=min(edgeDistance.z,edgeDistance.w);
    float line=1.-smoothstep(.035,.035+footprint,abs(rim-.48));
    float pool=abs(mod(p.x+quayStep*.5,quayStep)-quayStep*.5);
    color+=quayStone*(.14-.084*seam);
    color+=quayColor*(.17*line/(1.+8.*footprint)+.16*exp(-length(vec2(rim,pool))));
    color+=quayStone*.22*curb;
    #endif
    #ifndef SIDEWALK
    if(approach>0.&&abs(p.x-ns.x)<laneHalf)
        color=mix(color,bridgeRoad(abs(p.x-ns.x),p.y,footprint,laneHalf,variation,quayColor),approach);
    float quayside=abs(shore.x-.45);
    float post=abs(mod(p.x+channelLayout.x*.5,channelLayout.x)-channelLayout.x*.5);
    color+=quayColor*.126*exp(-length(vec2(quayside,post))*1.43)*step(.0,shore.y);
    // Widen the rail highlight at altitude as the instanced lamps fade.
    float distant=smoothstep(.25,1.5,footprint);
    float deckGlow=exp(-abs(shore.y+.28)*mix(2.,.7,distant));
    color+=deckColor*(.06+.32*distant)*deckGlow*(1.-smoothstep(0.,channelLayout.w,shore.x));
    color+=quayColor*.13*distant*exp(-quayside*.7)*step(0.,shore.y);
    #endif
    vec2 threshold=vec2(max(abs(room.x)-3.,0.),room.z-1.);
    color+=(1.-smoothstep(5.,11.,distance(refuge,detailEye)))*vec3(.135,.046,.012)*exp(-dot(threshold,threshold)*.51-abs(room.y)*2.);
    gl_FragColor=vec4(groundFog(color),1.);
}
