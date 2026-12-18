// River landmark and public space surfaces. The paint attribute carries an RGB colour
// and, in alpha, a finish index (see the negative paints in metalwork.ts and
// public-spaces.ts). Prepended by RiverLandmarks with the shared helpers and riverEnd.
varying vec3 N,metres;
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
 // 5 bulb, 6 retaining wall, 7 pitch, 8 water, 9 court.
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
 }else if(kind==8){
    // Fountain water with sparkles and street reflections.
    float ripple=noise(metres.xz*4.+time*.7+metres.y);
    c=vec3(.06,.48,.79)*(.48+.56*ripple);
    c+=vec3(.76,1.,1.4)*smoothstep(.68,.9,noise(uv*14.-time*3.));
    c+=streetReflection(reflect(-eye,n),2.)*.51;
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
