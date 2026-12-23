// The continuous pane strips use the same nine apartment interiors as ordinary towers.
uniform sampler2D masonryMap,rooms,indigoSalon,indigoGarden;
uniform vec3 glaze;
uniform float occupancy,activated,rangeEnd;
varying vec4 style;
varying vec3 surfaceNormal;
void main(){
#ifdef NEAR_TRIM
 fadeDetail(rangeEnd);
#endif
 float id=style.z;
 vec2 st=style.xy;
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
   c=tint*tint*mix(vec3(.81,.52,.33),vec3(1.,.98,.83),st.y)*ambientScale;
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
   float lit=step(seed,mix(occupancy,.84,activated));
   vec3 frame=glaze*.23*ambientScale;
   vec3 reflection=streetReflection(reflect(-V,n),1.45);
   vec3 pane=vec3(.001,.002,.006)+.09*reflection;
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
   c+=vec3(.02,.012,.007)*(1.-smoothstep(.01,.023,abs(lintel-.31)));
 }else if(id>8.5){
   float crown=style.w+st.y*.2;
   c=foundryBrass(uv,n,V)*(.2+.46*pow(1.-crown,2.));
   c+=vec3(.39,.118,.026)*pow(1.-crown,4.);
 }else if(abs(id-4.)<.5||id>7.5){
   c=vec3(1.,.436,.134)*(id>7.5?1.84:.67);
 }else{
   vec3 grain=texture2D(masonryMap,uv/3.).rgb;
   vec3 tint=id<.5?glaze*.69:id<1.5?glaze*.88:id<2.5?foundryBrass(uv,n,V)*.56:id<3.5?vec3(.012,.049,.059):glaze*.085;
   c=finishSurface(tint*(.62+.77*grain.g),n,V,uv,id>1.5?.42:.14,.86);
   c*=ambientScale*(.65+.21*n.y+.14*n.x);
   c+=flashPower*flash*boltLight*.016*max(0.,dot(n,stormDirection));
 }
 gl_FragColor=vec4(fog(c),1.);
}
