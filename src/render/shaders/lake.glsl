// Dark reflecting pools, submerged shale, weathered paving and broken wet margins.
uniform sampler2D reflection,aggregate,mineral;
uniform mat4 mirrorVP;
uniform float mirrorFade,lakeEnd;
varying vec4 bank;

void main(){
 fadeDetail(lakeEnd);
 vec2 p=P.xz;
 float d=bank.x;
 vec3 eye=-normalize(surfaceVector());
 float pool=exp(-.94*length(vec2(d-LAMP_OFFSET,bank.z)));
 float grit=texture2D(aggregate,p*.57).r;
 vec3 stone=texture2D(mineral,p*.23).rgb;
 float clump=noise(p*.48+grit*.17);
 float margin=d+.36*(clump-.5)+.19*(grit-.5);
 vec3 color;
 if(d<0.){
   // Cross-wind ripples carry the skyline. Keep quiet pockets by the reeds.
   vec2 drift=time*vec2(.016,-.023);
   vec2 swell=texture2D(mineral,p*vec2(.08,.14)+drift).rg-.5;
   vec2 ripple=texture2D(mineral,p*vec2(.32,.68)-drift*1.6+swell*.03).rg-.5;
   vec2 wave=(swell+.38*ripple)*(.45+.55*clump);
   vec2 gust=vec2(noise(p*vec2(1.7,5.3)+time*vec2(.17,.48)),noise(p*vec2(3.1,8.4)-time*vec2(.29,.64)))-.5;
   wave+=gust*(.32+.41*clump);
   vec3 N=normalize(vec3(.16*wave.x,1.,.16*wave.y));
   vec3 ray=reflect(-eye,N);
   vec3 reflected=streetReflection(ray,2.4);
   if(mirrorFade>0.){
     vec3 q=cameraPosition+surfaceVector();
     q.y=2.*ROAD_HEIGHT-q.y;
     vec3 clip=(mirrorVP*vec4(q,1.)).xyw;
     vec2 uv=clip.xy/max(.001,clip.z)*.5+.5+wave*vec2(.024,.068);
     float bound=min(min(uv.x,uv.y),min(1.-uv.x,1.-uv.y));
     if(bound>0.)reflected=mix(reflected,textureLod(reflection,uv,1.35).rgb,mirrorFade*smoothstep(.0,.06,bound));
   }
   float shallow=exp(1.34*min(margin,0.));
   float fresnel=pow(1.-clamp(dot(N,eye),0.,1.),4.);
   vec3 mud=mix(vec3(.022,.035,.032),vec3(.11,.092,.057),clump)*(.46+grit);
   color=mix(vec3(.006,.026,.031),mud,shallow);
   color+=min(reflected,vec3(3.))*(.21+.65*fresnel)*(1.-.49*shallow);
   // Reflected lamp streaks break up in the ripples. Shade the bed beneath the bridge.
   float glint=exp(-3.2*abs(bank.z+wave.x*.85)+.68*d);
   color+=vec3(.78,.32,.1)*glint*clamp(.17+wave.y*1.7,0.,1.);
   color*=.25+.75*smoothstep(WALK_HALF-.2,WALK_HALF+.93,abs(bank.w)+.14*wave.x);
 }else{
   // Stagger the joints of three concentric courses. Soil and moss
   // creep over the path in small patches instead of a painted outline.
   float row=d/WALK*3.-1.5;
   vec2 grid=vec2(bank.y+.5*mod(floor(row),2.),row);
   // Continue the approach paving through the bank even where its curved
   // triangles rise above the rectangular street entrance.
   bool approach=bank.z>90. || (d>WALK && abs(bank.w)<WALK_HALF);
   if(approach)grid=vec2(p.y*1.25,bank.w/WALK*3.+1.5);
   vec2 seam=abs(fract(grid+.5)-.5);
   vec2 aa=max(vec2(.001),fwidth(grid));
   vec2 joint=smoothstep(vec2(.002),vec2(.016)+aa,seam);
   float path=1.-smoothstep(WALK_HALF-.12,WALK_HALF+.06,abs(d-WALK)+.18*(grit-.5)+.22*(clump-.5));
   if(approach)path=1.;
   vec3 moss=mix(vec3(.014,.019,.016),vec3(.064,.091,.044),clump)*(.43+grit);
   vec3 slab=mix(vec3(.046,.048,.056),vec3(.128,.114,.098),noise(floor(grid)*.46));
   slab*=.63+.37*min(joint.x,joint.y);
   slab*=.51+.7*stone.b+.21*grit;
   vec3 ray=reflect(-eye,normalize(vec3((stone.r-.5)*.24,1.,(stone.g-.5)*.24)));
   slab+=min(streetReflection(ray,4.),vec3(.6))*(.024+.22*pow(1.-max(0.,eye.y),3.));
   color=mix(moss,slab,path);
   color*=.42+.58*smoothstep(-.05,.46,margin);
   color+=vec3(.54,.235,.066)*pool*(.4+grit);
 }
 gl_FragColor=vec4(fog(color),1.);
}