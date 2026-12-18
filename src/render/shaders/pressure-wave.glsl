// Expanding dust front and reflected light on the road, in radial coordinates.
varying vec2 st;
varying vec3 state;
void main(){
  float age=state.x;
  float radius=length(st);
  float grit=noise(st*16.+state.z);
  float front=1.-pow(1.-age,3.);
  float d=radius-front+.045*(grit-.5);
  float ring=exp(-abs(d)*54.)*(.2+grit);
  float dust=exp(-abs(d+.085)*12.)*grit;
  float glow=exp(-radius*4.-age*6.);
  vec3 rgb=vec3(1.,.38,.095)*(glow*5.+ring*1.7)+vec3(.65,.32,.2)*dust;
  gl_FragColor=vec4(rgb,state.y*(1.-age)*(1.-smoothstep(.91,1.,radius)));
}
