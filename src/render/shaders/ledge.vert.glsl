// Local +Z points out from the wall. Instance red carries the extrusion phase.
varying vec3 local, face;
varying float phase;
void main(){
    phase=instanceColor.r;
    local=position+.5;
    face=normal;
    vec3 part=position;
    part.z=local.z*(1.-pow(1.-phase,3.))-.5;
    gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(part,1.);
}
