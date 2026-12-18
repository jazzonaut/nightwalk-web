// Feathered billboards with two layers of rising turbulence and a hot core.
varying vec2 st;
varying vec4 state;
void main(){
  vec2 q=st*2.4+vec2(state.y,-state.z*3.);
  float turbulence=noise(q)*.65+noise(q*2.7+state.z)*.35;
  float density=1.-length(st)+.85*(turbulence-.5);
  float alpha=smoothstep(.02,.7,density)*state.w;
  float heat=state.x*(.25+.7*density+.35*turbulence);
  vec3 smoke=mix(vec3(.018,.014,.024),vec3(.19,.18,.2),turbulence);
  vec3 fire=mix(vec3(1.6,.065,.004),vec3(4.,1.9,.42),smoothstep(.35,1.1,heat));
  if(state.x>2.){
    float r=length(st);
    gl_FragColor=vec4(vec3(9.,5.,1.8),state.w*pow(max(0.,1.-r),2.));
    return;
  }
  gl_FragColor=vec4(mix(smoke,fire,smoothstep(.08,.5,heat)),alpha);
}
