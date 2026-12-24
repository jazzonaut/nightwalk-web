// Parallax interiors behind lit windows: apartment rooms with residents, shop
// interiors with staff and display bays, and their reflections in the glass.
uniform sampler2D shops,rooms,retail;
uniform vec3 detailEye;
uniform float residentCycleSeconds;
uniform float cycleJitterSeconds;
uniform float reachRadiansPerSecond;
uniform float staffRadiansPerSecond;
uniform float staffTravelFraction;
uniform float staffHeight;
uniform float residentHeightFraction;
uniform float retreatStrength;
uniform float pendantsPerBay;
uniform float pendantHeightFraction;
uniform float shadeRadius;
uniform float lamplight,roomDepth,interiorStrength,residentChance,activitySpeed;
uniform float shopDepth,glassReflection,signSpeed,shopkeeperChance;

// Trace from the pane to a recessed wall, floor or ceiling. The rooms are
// wider than their openings, so a sideways view reveals the window recess.
vec3 interiorHit(vec2 paneUV,vec2 aperture,vec2 extent,vec2 slope,float depth){
    vec2 start=(paneUV-.5)*aperture;
    vec2 travel=(.5*extent-sign(slope)*start)/max(abs(slope),vec2(.0001));
    float z=min(depth,min(travel.x,travel.y));
    return vec3(clamp(.5+(start+z*slope)/extent,0.,1.),z/max(.001,depth));
}

vec2 sightline(vec3 normal){
    vec3 ray=P-cameraPosition;
    return vec2(dot(ray,cross(vec3(0.,1.,0.),normal)),ray.y)/max(.1,-dot(ray,normal));
}

float nearGlass(){
    return 1.-smoothstep(.45*interiorRange,interiorRange,distance(P,detailEye));
}

// Distance to a tapered limb in the figure's local plane.
float limb(vec2 p,vec2 a,vec2 b,float ra,float rb){
    vec2 axis=b-a;
    float t=clamp(dot(p-a,axis)/dot(axis,axis),0.,1.);
    return length(p-a-t*axis)-mix(ra,rb,t);
}
float resident(vec2 p,float clock,float seed,float retreat,float lod,float walk){
    p=(p-vec2(0.,.12*retreat))/(1.-.23*retreat);
    if(abs(p.x)>.57||p.y>1.12||p.y<0.)return 0.;
    float t=clock+seed*84.;
    if(seed<.5)p.x=-p.x;
    float reach=smoothstep(.53,.96,sin(t*reachRadiansPerSecond))*(1.-walk);
    float stepPhase=sin(t*4.8)*walk;
    float lean=.027*sin(t*.87)+.056*reach;
    vec2 hip=vec2(0.,.49);
    vec2 shoulder=vec2(lean,.767+.006*sin(2.1*t)-.024*reach);
    vec2 head=shoulder+vec2(.017+.024*reach,.145);
    vec3 bust=profileAt((p-head)*1.78,fract(seed*13.)*4.,1.8+.6*lod+retreat);
    float portrait=(bust.r-.23*bust.g-.15*bust.b)*smoothstep(.59,.68,p.y);
    float d=limb(p,hip,shoulder-vec2(0.,.049),.094,.085);
    for(int i=-1;i<=1;i+=2){
        float side=float(i);
        vec2 foot=vec2(side*(.057+.102*stepPhase),.026+.033*max(0.,side*stepPhase));
        d=min(d,limb(p,hip+vec2(.043*side,0.),foot,.067,.032));
        vec2 joint=shoulder+vec2(.034*side,-.018);
        float angle=side*(.17-.42*stepPhase)+max(side,0.)*.65*reach;
        vec2 elbow=joint+.168*vec2(sin(angle),-cos(angle));
        angle+=.32+max(side,0.)*(.24+.46*reach);
        vec2 wrist=elbow+.156*vec2(sin(angle),-cos(angle));
        vec2 hand=wrist+.068*vec2(sin(angle-.18),-cos(angle-.18));
        d=min(d,min(limb(p,joint,elbow,.046,.033),limb(p,elbow,wrist,.033,.019)));
        d=min(d,limb(p,wrist,hand,.022,.014));
    }
    float blur=.013+.03*retreat+.005*exp2(min(3.,lod));
    return max(portrait,.93*(1.-smoothstep(-blur,blur,d)))*(1.-.39*retreat);
}

// The lower 1536 px of the profile atlas hold eight rows of poses.
vec3 homePose(vec2 p,float tile,float lod){
    vec2 cell=vec2(mod(tile,8.),7.-floor(tile/8.));
    return textureLod(profiles,(cell+clamp(p,.024,.976))*vec2(.125,192./1792.),min(3.,lod)).rgb;
}

vec3 household(vec3 light,vec3 backdrop,vec2 uv,vec2 ray,vec2 aperture,float lod,int routine,float t,float shut){
    vec2 p=uv+ray*roomDepth*.22/aperture;
    vec2 scale=vec2(max(.68,aperture.x/aperture.y),1.);
    p=(p-.5)*scale+.5;
    p.y=.89*p.y+.058;
    float frame=16.*fract(t*(routine==1?4.:routine==3?1.:3.)/max(.1,residentCycleSeconds));
    float start=float(routine*16);
    vec3 pose=mix(homePose(p,start+floor(frame),lod),homePose(p,start+mod(floor(frame)+1.,16.),lod),fract(frame));
    pose*=1.-smoothstep(.48,.5,max(abs(p.x-.5),p.y-.5));
    float tv=routine==3?.7+.2*sin(t*3.)+.1*sin(t*7.):1.;
    vec2 delta=p-(routine==3?vec2(.75,.44):vec2(.68,.64));
    float glow=exp(-5.*dot(delta,delta));
    vec3 color=backdrop*.53+light*(.15+.75*glow)*tv;
    color=color*(1.-pose.r*.97)+pose.g*vec3(.83,.39,.11)+pose.b*vec3(.13,.25,.58)*tv;
    float fold=uv.x+.012*sin(uv.y*4.+t*.75)*(1.-uv.y);
    float hem=min(fold,1.-fold);
    float cloth=.12+.09*cos(100.*fold)+.05*cos(193.*fold);
    return mix(color,light*cloth+.09*color,1.-smoothstep(.056,.085,hem-.46*shut));
}

vec3 apartment(vec3 light,vec2 paneUV,vec2 aperture,vec2 pixel,vec3 normal,float seed,int routine,float localTime,float shut){
    float amount=interiorStrength*nearGlass()*smoothstep(0.,.1,roomDepth);
    if(amount<=0.)return light;
    float resolution=max(pixel.x/aperture.x,pixel.y/aperture.y);
    // The final blend has no interior contribution beyond this footprint.
    float weight=amount*(1.-smoothstep(.005,.05,resolution));
    if(weight<=0.)return light;
    vec2 ray=sightline(normal);
    vec3 hit=interiorHit(paneUV,aperture,max(aperture*1.28,vec2(2.55,2.45)),ray,roomDepth);
    float id=floor(seed*9.);
    vec2 tile=vec2(mod(id,3.),2.-floor(id/3.));
    float lod=clamp(log2(max(1.,resolution*180.)),0.,4.);
    vec2 back=mix(vec2(.035),vec2(.965),hit.xy);
    vec3 texel=textureLod(rooms,(tile+back)/3.,lod).rgb;
    float clock=time*activitySpeed;
    if(routine>=0){
        vec3 backdrop=mix(light*.21,texel,smoothstep(.94,1.,hit.z));
        return mix(light,household(light,backdrop,paneUV,ray,aperture,lod,routine,localTime,shut),weight);
    }
    float offset=seed*137.;
    float screen=id==4.||id==0.||id==6.?1.:0.;
    float tv=screen*(.5+.27*sin(clock*2.4+offset)+.21*sin(clock*4.7+offset));
    vec3 wall=light*(.12+.26*hit.z)+vec3(.0225,.026,.04)*tv;
    vec3 room=texel*(.91+.425*tv)+light*.12;
    vec3 color=mix(wall,room,smoothstep(.94,1.,hit.z));
    // Draw an occasional resident between the glass and furniture.
    float who=windowHash(vec2(seed,23.77));
    if(who<residentChance){
        float key=windowHash(vec2(seed,57.2));
        float phase=fract(clock/(residentCycleSeconds+key*cycleJitterSeconds)+key);
        float x=mix(-.46,.49,smoothstep(.02,.27,phase))+smoothstep(.51,.8,phase);
        float retreat=retreatStrength*(.5+.5*cos(6.283*phase));
        vec2 local=paneUV+ray*roomDepth*(.23+.49*retreat)/aperture;
        float walk=smoothstep(.05,.36,abs(x-.49));
        color*=1.-.86*resident((local-vec2(x,0.))*vec2(aperture.x/aperture.y,1.)/residentHeightFraction,clock,key,retreat,lod,walk);
    }
    float curtain=windowHash(vec2(seed,7.1));
    // The upper rail stays fixed. Light and air catch the loose lower folds.
    float breeze=sin(clock*1.37+offset)+.46*sin(clock*2.1+offset+paneUV.y*4.);
    float gather=.041*(1.-paneUV.y)*breeze;
    float hem=min(paneUV.x,1.-paneUV.x)+.035*sin(paneUV.y*4.+offset)+gather;
    float folds=.5+.5*cos((paneUV.x+gather)*94.+1.6*sin(hem*44.));
    float drape=(1.-smoothstep(.04,.15,hem))*step(.4,curtain);
    color=mix(color,light*(.085+.215*folds)+.09*color,drape);
    // A nearby reading lamp with a tapered shade and a pool on the wall.
    if(who>.47 && screen<.5){
        vec2 lamp=paneUV+ray*.37/aperture-vec2(curtain>.5?.69:.29,.39);
        lamp.x*=aperture.x/aperture.y;
        float d=max(abs(lamp.y)-.054,abs(lamp.x)-.075+.35*lamp.y);
        float shade=1.-smoothstep(-resolution,resolution+.001,d);
        float stem=(1.-smoothstep(.004,.008+resolution,abs(lamp.x)))*step(lamp.y,0.);
        color*=1.-.75*stem;
        color+=vec3(1.,.48,.14)*(.26*exp(-length(lamp)*7.)+.54*shade)*(1.-drape);
    }
    color+=vec3(.017,.046,.092)*tv*(1.-drape)*smoothstep(.1,.8,hit.z);
    // Slow independent light changes avoid synchronized floors.
    float dim=smoothstep(.82,.99,sin(clock*(.062+.051*seed)+offset));
    color*=1.-.86*dim;
    // When the opening is small, preserve the glow instead of resolving furniture.
    return mix(light,color,weight);
}

// Reflect nearby display lights as soft area sources. The ray's closest
// approach is in metres, so the image slides across panes as the eye moves.
// Exclude the window's own spill point (offset from the facade for lighting).
vec3 reflectedDisplays(vec3 ray){
    vec3 result=vec3(0.);
    for(int i=0;i<displayCount;i++){
        vec3 delta=displayCenters[i].xyz-P;
        float t=dot(delta,ray);
        float width=displayCenters[i].w;
        float weight=smoothstep(.15,.35,t/width)*(1.-smoothstep(1.,2.5,t/width));
        if(weight<=0.)continue;
        vec3 gap=delta-t*ray;
        vec2 edge=vec2(length(gap.xz)/width,abs(gap.y));
        vec2 mask=1.-smoothstep(vec2(.18,.55),vec2(.4,1.7),edge);
        result+=displayPower[i]*weight*mask.x*mask.y*.054;
    }
    return result;
}

vec3 displayBay(vec3 original,vec2 local,float bayWidth,float lod,uint tile,vec3 normal,float power,float seed,uint edition){
    float fade=nearGlass()*smoothstep(.0,.24,shopDepth);
    if(fade<=0.)return original;
    vec2 uv=(local-vec2(.057,.055))/vec2(.886,.684);
    vec2 border=min(uv,1.-uv);
    float opening=smoothstep(.0,.022,min(border.x,border.y));
    if(opening<=0.)return original;
    vec2 aperture=vec2(bayWidth*.886,(shopTop-shopBase)*.684);
    vec2 ray=sightline(normal);
    vec3 hit=interiorHit(uv,aperture,aperture*vec2(1.08,1.18),ray,shopDepth);
    float row=tile==4u?0.:3.-float(tile);
    vec2 coords=(vec2(0.,row)+mix(vec2(.023,.04),vec2(.977,.96),hit.xy))*vec2(1.,.25);
    vec3 image=textureLod(retail,coords,min(4.,lod+.35)).rgb;
    vec3 hue=tile==0u?vec3(1.,.28,.08):tile==1u?vec3(.05,.68,1.):tile==2u?vec3(1.,.07,.46):vec3(.04,1.,.7);
    vec3 reveal=(.026+.105*hit.z)*hue+image*.18;
    vec3 shop=mix(reveal,image*1.85+.035*hue,smoothstep(.965,1.,hit.z))*power;
    // Staff move on a plane behind the counter, ahead of the shelving.
    if(seed<shopkeeperChance){
        float clock=time*activitySpeed;
        float a=clock*staffRadiansPerSecond+seed*67.;
        float retreat=retreatStrength*(.5+.5*sin(a*.77));
        vec2 plane=(uv-.5)*aperture+ray*shopDepth*(.26+.46*retreat);
        float x=staffTravelFraction*aperture.x*(smoothstep(-.86,.86,sin(a))-.5);
        vec2 person=vec2(plane.x-x,plane.y+.5*aperture.y)/staffHeight;
        float walk=smoothstep(.53,.96,abs(cos(a)));
        shop*=1.-.86*resident(person,clock,fract(seed*7.),retreat,lod,walk)*smoothstep(.21,.29,uv.y);
    }
    // The low record bins are just inside the glass, in front of the back wall.
    if(tile==2u){
        vec2 close=clamp(uv+ray*.32/aperture,.01,.99);
        vec3 bins=textureLod(shops,vec2((.057+close.x*.886)*.5,(2.04+.65*close.y)*.25),min(lod,4.)).rgb;
        float edge=.25+.04*sin(floor(close.x*23.)*17.);
        shop=mix(shop,bins*power*1.4,1.-smoothstep(edge-.022,edge+.022,close.y));
    }
    // Ribbed amber shades and walnut counter fronts in food and record bays.
    if((tile==0u||tile==2u)&&lamplight>0.){
        vec2 q=uv+ray*min(.46,shopDepth*.26)/aperture;
        vec2 p=vec2((fract(q.x*pendantsPerBay)-.5)*aperture.x/pendantsPerBay,(q.y-pendantHeightFraction)*aperture.y);
        float aa=.005*exp2(min(lod,4.));
        float sway=sin(time*activitySpeed*1.8+seed*24.+floor(q.x*pendantsPerBay))*.043;
        p.x+=sway*clamp(1.-p.y/.64,0.,1.);
        float shade=length(p*vec2(1.,1.28));
        float cord=(1.-smoothstep(.009,.012+aa,abs(p.x)))*step(0.,p.y);
        vec3 warm=vec3(1.,.39,.11);
        vec3 bar=shop*vec3(1.08,.91,.78)+warm*(.036+.32*exp(-shade*3.));
        bar*=1.-.82*cord;
        float rib=.94+.06*cos(91.*p.y)/(1.+aa*40.);
        bar=mix(bar,warm*rib*(1.9-2.8*shade),1.-smoothstep(shadeRadius,shadeRadius+.008+aa,shade));
        float panel=1.-smoothstep(.132,.14,q.y);
        vec3 wood=vec3(.12,.045,.021)*(.7+.22*cos(41.*q.x*aperture.x)/(1.+aa*35.));
        bar=mix(bar,wood,panel)+warm*.49*exp(-abs(q.y-.14)*192.);
        shop=mix(shop,bar,lamplight);
    }
    // Reflection travels opposite to the recessed display. Mullions stay on the pane.
    vec3 eye=normalize(cameraPosition-P);
    vec3 reflected=reflect(-eye,normal);
    float rim=1.-clamp(dot(normal,eye),0.,1.);
    vec3 street=streetReflection(reflected,1.65+.32*lod)+reflectedDisplays(reflected);
    shop+=glassReflection*(.045*original+street*(.46+1.65*rim*rim));
    // Vary the pane rhythm and transom, keeping the handles on the centre joint.
    float panes=edition==1u?2.:edition==3u?6.:4.;
    float frame=abs(fract(uv.x*panes+.5)-.5)*aperture.x/panes;
    if(edition==2u||edition==4u){
        float rail=edition==2u?.81:.27;
        frame=min(frame,abs(uv.y-rail)*aperture.y);
        if(uv.y<rail && edition==4u)shop*=.52;
    }
    float aa=.012*exp2(lod);
    float metal=1.-smoothstep(.028,.028+aa,frame);
    shop=mix(shop,vec3(.012,.016,.034)+hue*.034,metal);
    vec2 handle=abs(uv-.5)*aperture;
    float grip=(1.-smoothstep(.014,.014+aa,abs(handle.x-.145)))*(1.-smoothstep(.26,.26+aa,handle.y));
    shop=mix(shop,hue*.33+.067,grip);
    shop=wetGlass(shop,uv*aperture,.003*exp2(lod));
    return mix(original,shop,opening*fade);
}
