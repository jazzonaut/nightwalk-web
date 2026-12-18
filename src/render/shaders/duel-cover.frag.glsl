// Painted steel with recessed louvres, anodised trim and backlit service strips.
// All markings lie on the surface, without coplanar decals at long range.
#include <fog_pars_fragment>
varying vec3 panel, spans, face;
float stripe(float d,float width){
  float aa=max(.0001,fwidth(d)*.6);
  return 1.-smoothstep(width-aa,width+aa,abs(d));
}
void main(){
  float x=abs(face.x)>.5?panel.z:panel.x;
  float y=spans.y-panel.y;
  float w=abs(face.x)>.5?spans.z:spans.x;
  float end=min(x,w-x);
  vec3 c=mix(vec3(.023,.036,.076),vec3(.07,.12,.18),panel.y/spans.y);
  float grain=fract(sin(dot(floor(vec2(x*380.,y*800.)),vec2(3.71,69.1)))*13478.);
  c*=.9+.2*grain;
  c+=vec3(.04,.12,.16)*exp(-y*7.);
  if(spans.y>spans.x&&abs(face.z)>.5){
    float line=fract(y*10.);
    vec3 vent=vec3(.003,.006,.015)+vec3(.023,.042,.071)*smoothstep(.38,.87,line);
    vent+=vec3(.06,.095,.13)*stripe(line-.83,.04);
    c=mix(c,vent,smoothstep(.09,.11,end)*smoothstep(.23,.26,y));
  }else{
    float rib=abs(fract(x*1.5)-.5);
    c*=1.-.78*stripe(rib,.017);
    c+=vec3(.022,.036,.054)*stripe(rib-.032,.008);
    c*=1.-.68*stripe(y-.55,.009);
  }
  c*=1.-.85*stripe(y-.125,.052);
  c+=vec3(.14,.23,.34)*stripe(y-.035,.006);
  c+=vec3(2.,.43,.058)*stripe(y-.125,.014)*stripe(end-.155,.088);
  if(face.y>.5)c=vec3(.09,.19,.26);
  gl_FragColor=vec4(c,1.);
  #include <fog_fragment>
}
