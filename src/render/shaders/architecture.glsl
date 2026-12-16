uniform sampler2D flyers;

// Each row contains two 3:1 elevations. Mirror the coordinate frame on
// X-facing walls so lettering always reads from outside the building.
vec3 shopfront(float u,float width,float height,uint seed,vec3 normal,int service){
    float bays=max(1.,floor(width/shopBayWidth+.5));
    float x=(normal.x!=0.?width-u:u)*bays/width;
    vec2 st=vec2(x,(height-shopBase)/(shopTop-shopBase));
    vec2 footprint=fwidth(st);
    uint face=normal.x>0.?0u:normal.x<0.?1u:normal.z>0.?2u:3u;
    uint code=(seed>>6u)^(face*2654435761u);
    uint tile=((code>>8u)+uint(floor(x))*(3u+2u*(code%2u)))%8u;
    // Narrow access walls and some entire buildings are service entrances.
    if(int(face)+1==service||width<retailWidth||seed%5u==0u)tile=3u+4u*(tile%2u);
    vec2 offset=vec2(tile%2u,3u-tile/2u);
    vec2 faceUV=vec2(fract(x),st.y);
    if(tile==5u){
        // Machines occupy 77% of this 3:1 tile. Repeat complete banks under a metal fascia.
        float bankHeight=clamp(vendingHeight/.77,.1,shopTop-shopBase);
        float repeats=max(1.,round(width/bays/(3.*bankHeight)));
        faceUV=vec2(fract(faceUV.x*repeats),(height-shopBase)/bankHeight);
        footprint*=vec2(repeats,(shopTop-shopBase)/bankHeight);
        if(faceUV.y>1.){
            // The upper strip of the service shutter has continuous steel ribs.
            offset=vec2(1.,2.);
            faceUV=vec2(fract(x),.64+.36*(height-shopBase-bankHeight)/(shopTop-shopBase-bankHeight));
        }
    }
    float lod=clamp(log2(max(1.,max(footprint.x*768.,footprint.y*256.))),0.,5.);
    vec2 pad=exp2(ceil(lod))/vec2(768.,256.);
    vec2 local=clamp(faceUV,pad,1.-pad);
    vec3 texel=textureLod(shops,(offset+local)*vec2(.5,.25),lod).rgb;
    float power=mix(shopBrightness.x,shopBrightness.y,float((code>>16u)%11u)*.1);
    vec3 color=texel*power*(.42+2.8*max(texel.r,max(texel.g,texel.b)));
    if(tile<=2u||tile==4u){
        float staff=windowHash(vec2(float(code%997u),floor(x)+19.));
        color=displayBay(color,local,width/bays,lod,tile,normal,power,staff);
        // A broad band moves along the lightbox above the fixed window frame.
        float phase=float(code%97u)+floor(x)*.43;
        float sweep=.5+.5*cos(local.x*4.-time*signSpeed*(.85+.17*float(tile))+phase);
        color*=1.+smoothstep(.74,.8,local.y)*(.32*pow(sweep,5.)-.08);
    }
    // Independent closing times per bay. Leave the all-night shop lit.
    if(tile==0u||tile==2u||tile==4u){
        float shut=shutter(float(code%97u)+97.*floor(x));
        float edge=.77*(1.-shut);
        float rib=.5+.5*cos((local.y-edge)*192.);
        vec3 steel=vec3(.021,.029,.048)*(.7+.6*rib+.21*weathering(vec2(u,height)));
        color*=1.-.96*smoothstep(.06,.4,shut);
        if(local.y>edge&&local.y<.77&&shut>0.)color=steel+vec3(.054)*step(local.y,edge+.013);
    }
    // Runoff collects at the base of shop windows and under the shutters.
    float dirt=weathering(vec2(u*2.,height*.55));
    color*=1.-curbGrime*clamp(.4+dirt,0.,1.)*(1.-smoothstep(.0,.32,st.y));
    if(tile==3u||tile==7u){
        if(seed%25u==0u){
            float plank=abs(local.y-.39-.26*(local.x-.5));
            color*=.29;
            if(plank<.032||abs(local.y-.55+.16*local.x)<.033)
                color=vec3(.074,.035,.022)*(.74+dirt);
        }
        // Paper and paint sit on the closed doors, clear of the shop signage.
        uint id=(code+uint(floor(x))*5u+3u)%8u;
        vec2 origin=vec2(id%4u,id/4u);
        float span=min(2.3,.48*width/bays);
        vec2 rel=vec2((fract(x)-.32)*width/bays,height-shopBase-1.45)/span+.5;
        vec4 art=textureLod(flyers,(origin+clamp(rel,.01,.99))*vec2(.25,.5),min(lod+1.,4.));
        float mask=step(max(abs(rel.x-.5),abs(rel.y-.5)),.49);
        color=mix(color,art.rgb*vec3(.49,.48,.63)*(.85+dirt*.32),
                  mask*art.a*decalStrength*(1.-smoothstep(2.,5.,lod)));
    }
    // The two sheltered counters share a backlit frosted transom.
    if(face==2u&&width>=18.&&(seed%10u==5u||seed%10u==4u)&&abs(u-width*.5)<4.2){
        float panel=abs(fract((u-width*.5)/1.4+.5)-.5);
        vec3 glass=vec3(.45,.186,.054)*(.65+.21*dirt+.13*cos(u*5.));
        float counter=u-width*.5;
        // Silhouettes of canisters behind steamed glass at the coffee counter.
        if(seed%10u==4u&&counter<-.5){
            vec2 rack=vec2(counter*3.,height*2.2);
            float jar=length((fract(rack)-vec2(.5,.32))*vec2(1.,.82));
            glass*=.58+.42*smoothstep(.21,.36,jar)*smoothstep(.02,.14,fract(rack.y));
        }
        float bulb=length(vec2(fract(counter/2.8+.5)-.5,(local.y-.564)*1.62));
        glass+=vec3(.88,.49,.18)*exp(-bulb*14.);
        vec2 guest=vec2(counter-1.9-.07*sin(time),height-1.91);
        float silhouette=min(length(guest)-.18,length((guest+vec2(.04,.52))*vec2(.67,.46))-.21);
        glass*=.36+.64*smoothstep(-.05,.08,silhouette);
        glass*=mix(.31,1.,smoothstep(.33,.36,local.y));
        float bars=step(.46,panel)+step(.68,local.y)+step(local.y,.16);
        color=mix(glass,vec3(.045,.016,.012),min(1.,bars));
    }
    return color;
}

vec3 trimColor(float seed){
    return seed<.32?vec3(.015,.66,1.):seed<.58?vec3(1.,.025,.26):
           seed<.8?vec3(.43,.11,1.):vec3(1.,.27,.045);
}

// Filter thin light strips across their projected footprint.
float strip(float d,float radius,float pixel){
    return clamp((radius+.5*pixel-abs(d))/pixel,0.,min(1.,2.*radius/pixel));
}
