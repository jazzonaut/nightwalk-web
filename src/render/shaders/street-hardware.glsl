// Close-range box fittings share the parent's light, wear maps and distance fade.
#ifdef STREET_HARDWARE
flat in float fittingId;
uniform sampler2D streetPrint;
vec3 fittingSurface(vec3 n,vec3 eye,float exposure){
  vec2 panel=faceMetres(local,normalize(N));
  float grit=texture2D(aggregate,panel*1.6).r;
  vec3 ray=reflect(-eye,n);
  vec3 reflection=min(streetReflection(ray,2.4),vec3(.85));
  float edge=pow(1.-clamp(dot(n,eye),0.,1.),3.);
  if(fittingId==6.){
    vec3 label=texture2D(streetPrint,st).rgb;
    #if defined(CABINET)||defined(BIN)
    label*=.42+.32*grit;
    #else
    label*=.81+.21*grit;
    #endif
    return label+reflection*(.045+edge*.34);
  }
  if(fittingId==5.)return vec3(1.43,1.14,.73)*(.87+.16*grit);
  if(fittingId==7.)return vec3(.36,.88,.69);
  vec3 albedo=fittingId==1.?vec3(.031,.039,.051):vec3(.12,.141,.15);
  if(fittingId==3.){
    vec2 board=vec2(local.x,local.z+local.y);
    float grain=texture2D(aggregate,board*vec2(.34,5.3)).r;
    float fibre=noise(board*vec2(4.,118.));
    albedo=vec3(.171,.078,.035)*(.38+.55*grain+.51*fibre);
    albedo*=.74+.26*smoothstep(.01,.08,min(st.y,1.-st.y));
  }
  if(fittingId==4.)albedo=foundryBrass(panel,n,eye)*.54;
  float key=.36+.51*max(0.,dot(n,normalize(vec3(-.43,.88,.38))));
  vec3 c=key*albedo*(.6+.64*grit)+lampLight(n,eye,albedo,.51,.5);
  #ifdef SHELTER
  c+=albedo*vec3(.48,.32,.16)*smoothstep(.2,.94,height);
  #endif
  return finishSurface(c,n,eye,panel,.36,exposure)+reflection*edge*.08;
}
#endif