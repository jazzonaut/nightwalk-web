// Brushed copper and ceramic bands with moving reflections of cyan and amber signs.
varying vec3 P,N;
uniform float clock;

void main(){
  vec3 n=normalize(N);
  float angle=atan(P.x,P.z);
  float y=P.y;
  float phase=clock*4.+y*.65;
  float rim=pow(1.-abs(n.z),3.);
  float scratch=fract(sin(dot(floor(vec2(angle*140.,y*490.)),vec2(78.2,15.7)))*4258.);
  vec3 r=reflect(vec3(0.,0.,-1.),n);
  float sky=smoothstep(-.4,.6,r.y);
  vec3 metal=vec3(.86,.38,.16);
  if(y<-.81 || (y>-.49&&y<-.33))metal=vec3(.22,.27,.34);
  vec3 c=metal*(.25+.67*sky+.09*scratch);
  c+=vec3(.97,.78,.55)*pow(max(0.,1.-abs(r.y-.64)),14.);
  c+=vec3(.14,.73,1.)*pow(max(0.,1.-abs(r.y+.54)),9.);
  float windows=pow(.5+.5*cos(phase+r.x*7.),14.);
  c+=vec3(.9,.35,.16)*windows*.65;
  c+=vec3(.32,.72,1.)*rim*.75;
  if(y< -1.54)c*=.48;
  float ring=abs(y+.55);
  float core=length(P.xz);
  float diode=1.-smoothstep(.08,.13,core);
  float light=max(1.-smoothstep(.051,.065,ring),y< -1.55?diode:0.);
  if(y> -1.09&&y<-.86&&fract(angle*4.46)<.18)c*=.28;
  c+=vec3(.05,.85,1.)*(light+exp(-ring*12.)*.6);
  if(y< -1.55)c+=vec3(.14,.88,1.)*exp(-abs(core-.32)*90.);
  gl_FragColor=vec4(c,1.);
}
