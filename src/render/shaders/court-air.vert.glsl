// Camera-facing effects in world metres. The physical eye controls both reflection passes.
attribute float effect;
uniform vec3 detailEye;
uniform float time;
varying vec4 tint;
void main(){
 float id=float(gl_VertexID);
 vec3 at=position;
 float size;
 if(effect<.5){
   // Temperature plume above a hot cup.
   float f=fract(time*.37+id*.618);
   at+=vec3(.21*f*sin(id*17.+time),1.31*f,.17*f*cos(id+time));
   size=57.+f*212.;
   tint=vec4(.98,.64,.41,.084*sin(f*3.14159));
 }else if(effect<1.5){
   // Petals spiral down in the lee of the planted parapet.
   float f=fract(time*.13+id*.3757);
   at+=vec3(2.6*f+.61*cos(id+time),-4.1*f,1.3*sin(13.*id+f*6.28));
   size=14.+6.*sin(id+time*3.);
   tint=vec4(1.,.51,.26,sin(f*3.14159));
 }else{
   // Diffuse spill in the damp air in front of lamp glass.
   size=480.;
   tint=vec4(1.,.396,.099,.156);
 }
 vec4 world=modelMatrix*vec4(at,1.);
 vec4 view=viewMatrix*world;
 if(effect>1.5)view.z+=.24;
 gl_Position=projectionMatrix*view;
 float d=distance(detailEye,world.xyz);
 gl_PointSize=clamp(size/max(.1,-view.z),1.,144.);
 tint.a*=1.-smoothstep(6.,46.,d);
}
