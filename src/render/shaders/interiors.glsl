uniform sampler2D shops,rooms,retail,residents;
uniform vec3 detailEye;
uniform float roomDepth,interiorStrength,residentChance,activitySpeed;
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

// A softly projected profile walks across a room, occasionally stopping.
float resident(vec2 uv, float clock, float seed, float lod){
    float phase=fract(clock/(17.+seed*12.)+seed);
    float x=phase<.26?mix(-.28,.52,smoothstep(.04,.26,phase)):mix(.52,1.28,smoothstep(.51,.77,phase));
    if(seed<.5)uv.x=1.-uv.x;
    float breathe=.012*sin(clock*2.7+seed*60.);
    vec2 p=vec2((uv.x-x)/1.05+.5,uv.y/(.78+breathe));
    if(p.x<.15||p.x>.85||p.y>1.)return 0.;
    p.x=(p.x+step(.5,fract(seed*7.)))*.5;
    return textureLod(residents,p,min(lod+1.,4.)).r;
}

vec3 apartment(vec3 light,vec2 paneUV,vec2 aperture,vec2 pixel,vec3 normal,float seed){
    float amount=interiorStrength*nearGlass()*smoothstep(0.,.1,roomDepth);
    if(amount<=0.)return light;
    vec2 ray=sightline(normal);
    vec3 hit=interiorHit(paneUV,aperture,max(aperture*1.28,vec2(2.55,2.45)),ray,roomDepth);
    float id=floor(seed*9.);
    vec2 tile=vec2(mod(id,3.),2.-floor(id/3.));
    float resolution=max(pixel.x/aperture.x,pixel.y/aperture.y);
    float lod=clamp(log2(max(1.,resolution*180.)),0.,4.);
    vec2 back=mix(vec2(.035),vec2(.965),hit.xy);
    vec3 texel=textureLod(rooms,(tile+back)/3.,lod).rgb;
    float clock=time*activitySpeed;
    float offset=seed*137.;
    float screen=id==4.||id==0.||id==6.?1.:0.;
    float tv=screen*(.5+.27*sin(clock*2.4+offset)+.21*sin(clock*4.7+offset));
    vec3 wall=light*(.12+.26*hit.z)+vec3(.0225,.026,.04)*tv;
    vec3 room=texel*(.91+.425*tv)+light*.12;
    vec3 color=mix(wall,room,smoothstep(.94,1.,hit.z));
    // Draw an occasional resident between the glass and furniture.
    float who=windowHash(vec2(seed,23.77));
    if(who<residentChance){
        vec2 local=paneUV+ray*min(.42,roomDepth*.45)/aperture;
        color*=1.-.88*resident(local,clock,windowHash(vec2(seed,57.2)),lod);
    }
    float curtain=windowHash(vec2(seed,7.1));
    float hem=min(paneUV.x,1.-paneUV.x)+.035*sin(paneUV.y*4.+offset);
    float drape=(1.-smoothstep(.04,.15,hem))*step(.4,curtain);
    color=mix(color,light*(.12+.08*sin(paneUV.x*97.)),drape);
    // Slow independent light changes avoid synchronized floors.
    float dim=smoothstep(.82,.99,sin(clock*(.062+.051*seed)+offset));
    color*=1.-.86*dim;
    // When the opening is small, preserve the glow instead of resolving furniture.
    return mix(light,color,amount*(1.-smoothstep(.005,.05,resolution)));
}

vec3 displayBay(vec3 original,vec2 local,float bayWidth,float lod,uint tile,vec3 normal,float power,float seed){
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
        vec2 plane=(uv-.5)*aperture+ray*min(1.1,shopDepth*.65);
        float clock=time*activitySpeed;
        float travel=sin(clock*.31+seed*67.);
        float x=.2*aperture.x*smoothstep(-.85,.85,travel)-.1*aperture.x;
        vec2 person=vec2((plane.x-x)/2.6+.5,(plane.y+.5*aperture.y)/2.48);
        float silhouette=resident(person,0.,.37,lod)*smoothstep(.25,.32,uv.y);
        shop*=1.-.84*silhouette;
    }
    // The low record bins are just inside the glass, in front of the back wall.
    if(tile==2u){
        vec2 close=clamp(uv+ray*.32/aperture,.01,.99);
        vec3 bins=textureLod(shops,vec2((.057+close.x*.886)*.5,(2.04+.65*close.y)*.25),min(lod,4.)).rgb;
        float edge=.25+.04*sin(floor(close.x*23.)*17.);
        shop=mix(shop,bins*power*1.4,1.-smoothstep(edge-.022,edge+.022,close.y));
    }
    // Reflection travels opposite to the recessed display. Mullions stay on the pane.
    vec2 reflected=uv-ray*.34;
    float sheen=pow(.5+.5*cos(reflected.x*16.+reflected.y*1.4),12.);
    shop+=glassReflection*(.045*original+vec3(.07,.16,.29)*(.22+sheen));
    float frame=abs(fract(uv.x*4.+.5)-.5)*aperture.x*.25;
    float aa=.012*exp2(lod);
    float metal=1.-smoothstep(.028,.028+aa,frame);
    shop=mix(shop,vec3(.012,.016,.034)+hue*.034,metal);
    vec2 handle=abs(uv-.5)*aperture;
    float grip=(1.-smoothstep(.014,.014+aa,abs(handle.x-.145)))*(1.-smoothstep(.26,.26+aa,handle.y));
    shop=mix(shop,hue*.33+.067,grip);
    return mix(original,shop,opening*fade);
}
