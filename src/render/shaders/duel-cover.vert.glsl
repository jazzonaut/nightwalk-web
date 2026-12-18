// Per-instance box dimensions define the same panel edges as the cover raycasts.
#include <fog_pars_vertex>
varying vec3 panel, spans, face;
void main(){
  spans=vec3(instanceMatrix[0].x,instanceMatrix[1].y,instanceMatrix[2].z);
  panel=(position+.5)*spans;
  face=normal;
  vec4 mvPosition=modelViewMatrix*instanceMatrix*vec4(position,1.);
  gl_Position=projectionMatrix*mvPosition;
  #include <fog_vertex>
}
