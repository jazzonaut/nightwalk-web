// The same transforms as the city pass, including each vehicle's interpolated roll.
#ifdef RAGDOLL
attribute float _rig;
#endif
#ifdef FRAME
attribute mat4 frame;
#else
varying vec3 surface;
#endif
uniform float scanRange;
uniform vec3 scanOrigin;
varying float distanceToEye, distanceToPulse;
varying vec3 point;
void main(){
#ifdef FRAME
    vec4 world=frame*vec4(position,1.);
#else
    vec3 p=position,n=normal;
    #ifdef RAGDOLL
    skinPedestrian(p,n,_rig);
    #endif
    vec4 world=instanceMatrix*vec4(p,1.);
    surface=mat3(instanceMatrix)*n;
#endif
    point=world.xyz;
    distanceToEye=distance(point,cameraPosition);
    distanceToPulse=distance(point,scanOrigin);
    gl_Position=projectionMatrix*viewMatrix*world;
}
