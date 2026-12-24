// Tower wall helpers: shop fronts with their display bays and signs, district
// trim colours and `strip`, an anti-aliased line of a given radius.
uniform sampler2D flyers,broadsides,workshops;

// Each row contains two 3:1 elevations. Mirror the coordinate frame on
// X-facing walls so lettering always reads from outside the building.
vec3 shopfront(float u,float width,float height,uint seed,vec3 normal,int service,int area,uint branches,int anchor){
    float bays=max(1.,floor(width/shopBayWidth+.5));
    float x=(normal.x!=0.?width-u:u)*bays/width;
    vec2 st=vec2(x,(height-shopBase)/(shopTop-shopBase));
    vec2 footprint=fwidth(st);
    uint face=normal.x>0.?0u:normal.x<0.?1u:normal.z>0.?2u:3u;
    uint code=(seed>>6u)^(face*2654435761u);
    // Same edition as the projecting blade in street-style.ts.
    uint edition=(code^(code>>13u)^(uint(floor(x))*0x9e3779b1u))%5u;
    uint tile=((code>>8u)+uint(floor(x))*(3u+2u*(code%2u)))%8u;
    if(anchor>=0&&int(face)==(anchor&3)&&floor(x)==0.)tile=uint(anchor/4);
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
    // Align the replacement fascia with the illustrated transom. The packed
    // atlas has two columns below the 256 px mural and blade row.
    float sill=tile==7u?.73:tile==3u?.83:tile==5u?.77:.74;
    if(edition!=0u && local.y>sill && (tile!=5u || height<shopBase+vendingHeight/.77)){
        uint style=edition-1u;
        vec2 origin=vec2(1024.*float(style%2u),1680.-112.*float(tile*2u+style/2u));
        vec2 size=vec2(1024.,112.);
        vec2 uv=vec2(local.x,(local.y-sill)/(1.-sill));
        float level=min(4.,lod+.5);
        vec2 inset=vec2(exp2(ceil(level)))/size;
        vec3 panel=textureLod(shopSigns,(origin+size*clamp(uv,inset,1.-inset))/2048.,level).rgb;
        float join=smoothstep(sill,sill+.012,local.y);
        texel=mix(texel,panel*(.81+.15*weathering(vec2(u,height))),join);
    }
    float power=mix(shopBrightness.x,shopBrightness.y,float((code>>16u)%11u)*.1);
    vec3 color=texel*power*(.42+2.8*max(texel.r,max(texel.g,texel.b)));
    if(tile<=2u||tile==4u){
        float staff=windowHash(vec2(float(code%997u),floor(x)+19.));
        color=displayBay(color,local,width/bays,lod,tile,normal,power,staff,edition);
        // Same branch as recordBranch() on the CPU. Recolour the neon and
        // illustrated window together without changing the tenant or hours.
        if(tile==2u) color=recordTint(color,(branches>>(2u*face))&3u);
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
        color*=shopPower(shut);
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
    // Paste a second, ragged print across the exposed metal, leaving the flyers visible.
    if((tile==3u||tile==7u)&&seed%25u!=0u&&lod<5.){
        float id=float((code/5u+uint(floor(x)))%4u);
        vec2 paper=vec2((fract(x)-.66)*width/bays,height-shopBase-1.61)/2.08;
        paper.x+=paper.y*(.07-.05*id);
        float rag=max(abs(paper.x),abs(paper.y))+.075*dirt;
        float paste=(1.-smoothstep(.47,.49,rag))*(1.-smoothstep(3.,5.,lod))*decalStrength;
        vec2 row=vec2(mod(id,2.),1.-floor(id*.5));
        vec3 printColor=textureLod(broadsides,(row+clamp(paper+.5,.008,.992))*.5,min(lod+1.,5.)).rgb;
        color=mix(color,printColor*vec3(.32,.29,.32)*(.84+.55*dirt),paste);
    }
    // A short late shift behind the shutter reveals a recessed workshop.
    if((tile==3u||tile==7u)&&seed%25u!=0u&&width/bays>5.){
        uint shop=code+uint(floor(x))*347u;
        float shift=fract(time/eventCycle+float(shop%101u)/101.);
        float openDoor=smoothstep(shiftEdges.x,shiftEdges.y,shift)*(1.-smoothstep(shiftEdges.z,shiftEdges.w,shift));
        float bayWidth=width/bays;
        vec2 aperture=vec2(min(4.55,bayWidth*.73),3.56);
        vec2 paneUV=vec2((fract(x)-.5)*bayWidth,height-shopBase)/aperture+vec2(.5,0.);
        if(abs(abs(paneUV.x-.5)-.5)<.018&&paneUV.y<1.&&paneUV.y>=0.)color=vec3(.017,.024,.043);
        // Rolled steel on workshop shutters. Bend the reflected
        // street along each slat and leave the open workshop untouched.
        float metalReach=1.-smoothstep(frameEnd*detailFadeStart,frameEnd,distance(P,detailEye));
        if(metalReach>0.){
            float d=height-openDoor*aperture.y;
            float slat=fract(d/(.12+.0125*float(shop%5u)));
            float strength=metalReach*(1.-smoothstep(.013,.072,footprint.y*(shopTop-shopBase)));
            float plate=(1.-smoothstep(.44,.49,abs(fract(x)-.5)))*smoothstep(.0,.13,d);
            vec3 bent=normalize(normal+vec3(0.,.29*(slat-.5)+.055*dirt,0.));
            vec3 reflected=streetReflection(reflect(normalize(P-cameraPosition),bent),3.2);
            float ridge=exp(-abs(slat-.85)*21.);
            float crease=1.-smoothstep(.0,.12,slat);
            vec3 metal=color*(vec3(.69,.85,.96)-.42*crease)+reflected*(.085+.18*ridge);
            metal+=vec3(.061,.046,.026)*ridge*(.6+dirt);
            // Vertical rust runs from failing seams. Road spray eats the bottom slats.
            float runoff=texture2D(mineral,vec2(u*.6,d*.042)).b;
            float scratch=texture2D(mineral,vec2(u,d)*.72).b;
            float spray=1.-smoothstep(.08,.84,d+.46*(scratch-.5));
            float rust=surfaceWear*(.48+.13*float(shop%5u))*smoothstep(.56,.72,.53*runoff+.33*scratch+.14*ridge+.13*spray);
            metal=mix(metal,vec3(.105,.042,.016)*(.54+scratch),rust*.82);
            metal*=1.-surfaceWear*(.48*spray+.19*crease);
            color=mix(color,metal,strength*plate);
        }
        if(paneUV.x>0.&&paneUV.x<1.&&paneUV.y>=0.&&paneUV.y<openDoor){
            float kind=shop%4u==0u?3.:float(area);
            vec2 origin=vec2(mod(kind,2.),1.-floor(kind*.5));
            vec3 hit=interiorHit(paneUV,aperture,aperture*1.13,sightline(normal),shopDepth*.26);
            vec2 coords=clamp(hit.xy,.012,.988);
            vec3 inside=textureLod(workshops,(origin+coords)*.5,min(4.,lod+1.)).rgb;
            float reveal=smoothstep(.0,.05,openDoor-paneUV.y);
            color=inside*(.56+1.9*inside)*(.34+.66*hit.z)*reveal;
            if(paneUV.y>openDoor-.015)color=vec3(.12,.14,.17);
        }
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
        if(seed%2u==0u)guest.x=-guest.x;
        vec3 patron=profileAt(guest,float((seed/2u)%4u),max(2.6,lod));
        glass*=1.-.64*patron.r+.18*patron.g+.11*patron.b;
        glass*=mix(.31,1.,smoothstep(.33,.36,local.y));
        float bars=step(.46,panel)+step(.68,local.y)+step(local.y,.16);
        color=mix(glass,vec3(.045,.016,.012),min(1.,bars));
    }
    // Light from the enamel fascia grazes the upper trim. Keep the painted
    // lettering and the light inside the shop in their original colours.
    float lip=smoothstep(.88,.97,st.y);
    color+=areaTint[area]*districtStrength*lip*(.034+.05*dirt);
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
