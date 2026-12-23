// The continuous pane strips use the same nine apartment interiors as ordinary towers.
uniform sampler2D masonryMap,rooms,indigoSalon,indigoGarden;
uniform vec3 glaze;
uniform float occupancy,activated,rangeEnd;
uniform float moduleWeight,treeWeight,salonSpill,stoneBrightness,tierBase;
uniform vec4 salonPosition,terracePosition;
varying vec4 style;
varying vec3 surfaceNormal;
// Pool the sconces into one warm source per landing. Both tiers share the same origin.
vec3 landingLight(vec4 source,vec3 n){
   vec3 d=source.xyz+vec3(0.,2.15,0.)-P;
   float r2=dot(d,d);
   float lambert=max(0.,dot(d,n)*inversesqrt(.22+r2));
   return source.w*vec3(.29,.112,.029)*(.39+.61*lambert)*max(0.,1.-r2*.013)/(1.+r2*.39);
}
void main(){
#ifdef NEAR_TRIM
 fadeDetail(rangeEnd);
#endif
 float id=style.z;
 if(id>50.){
   if(treeWeight>coverageNoise())discard;
   id-=64.;
 }else if(id>30.){
   if(moduleWeight>coverageNoise())discard;
   id-=32.;
 }
 // Under MSAA the pixel centre can be far outside a subpixel strip.
 // Only the multi-storey window uses repeated UVs.
 vec2 st=abs(id-5.)<.5?style.xy:clamp(style.xy,0.,1.);
 vec3 n=normalize(surfaceNormal),V=normalize(cameraPosition-P);
 if(dot(V,n)<0.)n=-n;
 vec2 uv=faceMetres(P,n);
 vec3 c;
 if(id<-.5){
   float tile=-1.-id;
   vec2 atlas=(vec2(mod(tile,4.),1.-floor(tile/4.))+st)/vec2(4.,2.);
   vec4 leaf=texture2D(indigoGarden,atlas);
   if(leaf.a<.32)discard;
   vec3 tint=leaf.rgb/max(leaf.a,.55);
   c=tint*tint*mix(vec3(.49,.38,.16),vec3(.91,.97,.72),st.y)*ambientScale;
   c+=tint*vec3(.114,.077,.022)*st.y;
 }else if(id>5.5&&id<6.5){
   vec2 offset=vec2(dot(V,vec3(n.z,0.,-n.x)),V.y);
   c=texture2D(indigoSalon,clamp(st-offset*.065,.002,.998)).rgb*.8;
   c+=.08*streetReflection(reflect(-V,n),1.2);
 }else if(id>4.5&&id<5.5){
   vec2 q=vec2(st.x,fract(st.y))-.5;
   vec2 aa=min(vec2(.12),fwidth(st))+.001;
   float lintel=abs(q.y);
   float glass=1.-smoothstep(.294-aa.y,.294+aa.y,lintel);
   vec2 paneUV=q/vec2(1.,.588)+.5;
   float seed=fract(sin(floor(st.y)*36.52+style.w*23.71)*813.31);
   // The first two floors around the reception are shared public rooms.
   float lobby=salonPosition.w*step(floor(st.y),1.)*step(length(P.xz-salonPosition.xz),7.);
   float lit=step(seed,mix(mix(occupancy,.62,lobby),.84,activated));
   float edgeDistance=min(.5-abs(q.x),.5-lintel);
   float recess=.37+.63*smoothstep(0.,.17,edgeDistance);
   vec3 frame=glaze*stoneBrightness*.52*ambientScale*recess;
   vec3 reflection=streetReflection(reflect(-V,n),1.45);
   vec3 pane=vec3(.002,.004,.011)+.12*reflection;
   if(lit>.5){
     float tile=floor(fract(seed*153.4)*9.);
     vec2 offset=vec2(dot(V,vec3(n.z,0.,-n.x)),V.y);
     vec2 back=clamp(paneUV-offset*.14,.021,.979);
     vec2 xy=(vec2(mod(tile,3.),floor(tile/3.))+back)/3.;
     vec3 room=textureLod(rooms,xy,clamp(log2(aa.y*180.),0.,5.)).rgb;
     pane+=room*vec3(.89,.64,.49)+vec3(.132,.044,.015);
   }
   vec2 bar=smoothstep(vec2(.017,.009)-aa,vec2(.017,.009)+aa,abs(q-vec2(0.,.132)));
   pane*=.14+.86*bar.x*bar.y;
   pane*=.41+.59*smoothstep(0.,.077,min(.5-abs(q.x),.294-lintel));
   c=mix(frame*(.65+.35*smoothstep(.31,.44,lintel)),pane,glass);
   c+=vec3(.025,.024,.038)*(1.-smoothstep(.01,.023,abs(lintel-.31)));
   c+=lit*vec3(.098,.034,.009)*exp(-abs(lintel-.29)*20.)*recess;
 }else if(id>10.5){
   float rim=pow(abs(2.*st.x-1.),3.);
   c=foundryBrass(uv,n,V)*.7+vec3(.31,.14,.037)*(.47+rim);
 }else if(id>9.5){
   float flute=sin(3.14159*st.x);
   c=mix(vec3(.48,.115,.014),vec3(2.1,1.31,.68),flute*flute)*(.74+.26*st.y);
 }else if(id>8.5){
   float crown=clamp(style.w+st.y*.2,0.,1.);
   c=foundryBrass(uv,n,V)*(.2+.46*pow(1.-crown,2.));
   c+=vec3(.39,.118,.026)*pow(1.-crown,4.);
 }else if(abs(id-4.)<.5||id>7.5){
   c=vec3(1.,.436,.134)*(id>7.5?1.84:.67);
 }else{
   vec3 grain=texture2D(masonryMap,uv/3.).rgb;
   vec3 tint=id<.5?glaze*.69:id<1.5?glaze*.88:id<2.5?foundryBrass(uv,n,V)*.56:id<3.5?vec3(.012,.049,.059):glaze*.085;
   if(id<1.5)tint=mix(tint,vec3(.039,.084,.185),.29)*stoneBrightness;
   float metal=id>1.5&&id<2.5?1.:.09;
   c=architecturalFinish(tint*(.78+.67*grain.g),n,V,uv,metal,.86);
   c*=.93+.18*n.y+.11*n.x;
   c+=flashPower*flash*boltLight*.016*max(0.,dot(n,stormDirection));
 }
 vec3 spill=landingLight(salonPosition,n)+landingLight(terracePosition,n);
 if(id>=0.&&id<1.5){
   float h=max(0.,P.y-tierBase);
   c+=vec3(.18,.067,.018)*exp(-h*.91)*(1.-abs(n.y));
 }
 c+=salonSpill*spill*mix(.4,1.,step(0.,id));
 gl_FragColor=vec4(fog(c),1.);
}
