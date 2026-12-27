// River landmark and public space surfaces. The paint attribute carries an RGB colour
// and, in alpha, a finish index (see the negative paints in metalwork.ts and
// public-spaces.ts). Prepended by RiverLandmarks with the shared helpers and riverEnd.
varying vec3 N,metres;
#ifdef PUBLIC_SPACE
varying vec2 detail;
#endif
flat in vec4 coating;
uniform float squareEnd,squareLight;
uniform sampler2D masonryMap;
void main(){
 #ifdef PUBLIC_SPACE
 fadeDetail(squareEnd);
 #else
 fadeDetail(riverEnd);
 #endif
 vec3 n=normalize(N),eye=normalize(cameraPosition-P);
 vec2 uv=faceMetres(metres,n);
 // Finish index: 0 painted metal, 1 glass, 2 warm lamp, 3 ice lamp, 4 red beacon,
 // 5 bulb, 6 retaining wall, 7 pitch, 8 water, 9 court, 10–11 leaves,
 // 12 mulch, 13 dressed stone, 14 falling water, 15 timber.
 int kind=int(coating.a);
 vec3 c=coating.rgb;
 if(kind==0){
    // Painted metal, with brass sheen on warm colours and storm flashes.
    float fill=.22+.26*max(0.,n.y)+.13*abs(n.x);
    vec3 base=c*fill*vec3(.68,.79,1.)*ambientScale;
    if(c.r>c.b*1.6)base=mix(base,foundryBrass(uv,n,eye),.24);
    c=finishSurface(base,n,eye,uv,.53,1.);
    c+=flashPower*flash*boltLight*.016*max(0.,dot(n,stormDirection));
 }else if(kind==1){
    // Individual warm rooms, dark glazing bars and reflected street lamps.
    vec2 pane=uv/vec2(1.72,3.95);
    vec2 f=abs(fract(pane)-.5);
    vec2 frame=1.-smoothstep(vec2(.432),vec2(.49)+fwidth(pane),f);
    float light=noise(floor(pane)*11.54);
    vec3 room=mix(vec3(.016,.058,.087),vec3(.94,.46,.18),smoothstep(.46,.79,light));
    c=finishSurface(room*frame.x*frame.y,n,eye,uv,.94,1.);
 }else if(kind==2)c=vec3(1.9,.83,.23);
 else if(kind==3)c=vec3(.18,1.24,1.73);
 // The red aviation beacon blinks; bulbs shimmer along the structure.
 else if(kind==4)c=vec3(3.,.054,.018)*(.15+.85*smoothstep(.6,.93,sin(time*3.)));
 else if(kind==5)c=vec3(2.4,2.2,1.74)*(.84+.16*sin(time*2.+metres.x*.16));
 else if(kind==6){
    // Masonry retaining wall with darkened 2.4 m courses.
    vec3 stone=texture2D(masonryMap,uv/vec2(5.76,5.12)).rgb;
    float joint=abs(fract(metres.y/2.4)-.5);
    vec3 base=vec3(.045,.058,.08)*(.42+stone.r*.78+stone.g*.38);
    base*=.64+.36*smoothstep(.006,.02+fwidth(joint),joint);
    c=finishSurface(base,n,eye,uv,.23,1.);
 #ifdef PUBLIC_SPACE
 }else if(kind==10||kind==11){
    float side=abs(detail.x), tip=detail.y;
    float grain=texture2D(aggregate,metres.xz*1.72+metres.y*.47).r;
    float rib=abs(fract(12.*tip-side*(1.64+.35*tip))-.5);
    float veins=(1.-smoothstep(.0,.075+fwidth(rib),rib))*(1.-smoothstep(.08,.38,fwidth(rib)));
    float light=.48+.45*abs(n.y)+.24*max(0.,dot(n,normalize(vec3(.32,1.,.51))));
    float rim=pow(1.-abs(clamp(dot(n,eye),-1.,1.)),3.);
    vec3 leaf=kind==10?vec3(.029,.115,.072):vec3(.069,.164,.094);
    c=leaf*light*(.55+.67*grain+.2*veins+.42*exp(-side*29.));
    c*=smoothstep(.58,1.34,metres.y)*.83+.17;
    float pendant=length(vec2(abs(metres.x)-FURNITURE_AXIS,mod(metres.z+1.62,3.24)-1.62));
    c+=vec3(.132,.082,.022)*exp(-1.53*pendant)*squareLight*smoothstep(.71,2.38,metres.y)*light;
    c+=vec3(.092,.127,.097)*rim*(.25+.75*tip);
    c+=min(streetReflection(reflect(-eye,n),3.),vec3(.6))*.06*grain;
 }else if(kind==12){
    float soil=texture2D(aggregate,uv*1.7).r;
    c=vec3(.028,.016,.012)*(.23+soil);
 }else if(kind==13){
    vec3 grain=texture2D(mineral,uv*.51).rgb;
    float dust=texture2D(aggregate,uv*.86).r;
    vec3 rock=mix(vec3(.035,.044,.058),vec3(.17,.158,.132),grain.r*dust);
    rock*=.55+.45*smoothstep(.03,.57,metres.y);
    if(abs(detail.x)>2. && abs(n.y)<.5 && metres.y<.34){
       vec2 p=metres.xz-detail;
       float row=(.35-metres.y)/.26;
       vec2 bond=vec2(atan(p.y,p.x)*20./6.2831853+mod(floor(row),2.)*.5,row);
       vec2 edges=abs(fract(bond+.5)-.5);
       rock*=.81+.28*noise(floor(bond)*1.17);
       rock*=.47+.53*smoothstep(.009,.037,min(edges.x,edges.y));
    }
    c=finishSurface(rock,n,eye,uv,.28,1.);
 }else if(kind==14){
    // Highlights track the elapsed fall time of the water exiting the spout.
    float fall=sqrt(max(0.,1.694-metres.y)*2./9.81);
    float bead=noise(vec2(31.*(fall-time),dot(metres.xz-detail,vec2(4.,7.))));
    float edge=pow(1.-abs(clamp(dot(n,eye),-1.,1.)),2.);
    c=vec3(.074,.131,.153)*(.37+bead)+vec3(.32,.44,.47)*edge;
    c+=min(streetReflection(reflect(-eye,n),1.8),vec3(1.))*.54;
    c+=vec3(.51,.57,.56)*smoothstep(.62,.85,bead);
 }else if(kind==8){
    vec2 p=metres.xz-detail;
    float r=length(p);
    float a=atan(p.y,p.x+.00001);
    float sector=6.2831853/12.;
    float delta=mod(a+.5*sector,sector)-.5*sector;
    float hit=length(vec2(cos(delta),sin(delta))*r-vec2(1.394,0.));
    vec2 wave=texture2D(mineral,p*.61+time*vec2(.055,-.033)).rg-.5;
    float splash=exp(-hit*8.)*step(metres.y,1.);
    float crest=sin(hit*91.-time*12.+wave.x*2.);
    wave+=vec2(cos(a),sin(a))*crest*splash;
    vec3 normal=normalize(n+vec3(wave.x,0.,wave.y)*.41);
    float glint=pow(1.-clamp(dot(eye,normal),0.,1.),3.);
    vec3 city=min(streetReflection(reflect(-eye,normal),1.6),vec3(1.7));
    c=vec3(.009,.042,.054)+city*(.32+.54*glint);
    c+=vec3(.32,.43,.45)*splash*(.88+.34*crest+wave.y*.26);
    vec2 lamp=abs(p);
    float d=distance(vec2(max(lamp.x,lamp.y),min(lamp.x,lamp.y)),vec2(.77,0.));
    c+=vec3(.95,.44,.13)*exp(-6.*d)*squareLight*(.72+wave.x);
    c*=1.-.77*smoothstep(1.46,1.7,r);
    if(metres.y>1.)c+=vec3(.044,.094,.113)*(.78+.36*sin(66.*r-5.*time+wave.x));
 }else if(kind==15){
    vec2 grain=uv*vec2(.43,4.);
    float fibre=texture2D(aggregate,grain).r;
    c=finishSurface(vec3(.107,.058,.035)*(.48+fibre),n,eye,uv,.34,1.);
 #endif
 }else if(kind==9){
    // Streetball court: centre circle, keys and three-point arcs.
    vec2 p=abs(metres.xz);
    float d=min(min(abs(length(p)-1.56),p.x),min(abs(p.x-6.65),abs(p.y-5.61)));
    d=min(d,abs(length(p-vec2(6.,0.))-4.24));
    if(p.x>3.)d=min(d,abs(p.y-1.81));
    if(p.y<1.81)d=min(d,abs(p.x-3.));
    float aa=max(.005,fwidth(d));
    vec3 floorPaint=p.y<1.81&&p.x>3.?vec3(.29,.085,.053):vec3(.019,.071,.108);
    c=finishSurface(mix(floorPaint,vec3(.81),1.-smoothstep(.02,.02+aa,d)),n,eye,metres.xz,.49,1.);
 }else{
    // Stadium pitch: mown stripes, centre circle, halfway line and boundary.
    vec2 p=abs(metres.xz);
    float d=min(min(abs(length(p)-3.),p.x),min(abs(p.x-18.),abs(p.y-9.5)));
    float aa=max(.02,fwidth(d));
    c=mix(vec3(.023,.145,.094)*(.84+.16*cos(p.x*1.6)),vec3(.91),1.-smoothstep(.045,.045+aa,d));
 }
 #ifdef PUBLIC_SPACE
 if(kind>=2&&kind<=5)c*=squareLight;
 #endif
 gl_FragColor=vec4(fog(c),1.);
}
