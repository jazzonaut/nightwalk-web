// Amber light scattered by the outside of the tram glazing. Front faces only.
varying vec3 P;
varying vec3 local;
uniform float riverEnd;
uniform vec3 detailEye;
uniform float detailFadeStart;
uniform float carLength;
void main(){
 float viewDistance=distance(P,detailEye);
 float fade=1.-smoothstep(detailFadeStart*riverEnd,riverEnd,viewDistance);
 float r=abs(normalize(cameraPosition-P).x);
 float lamp=abs(fract(local.z*4./carLength)-.5);
 float glow=1./(1.+6.*lamp*lamp+5.*(local.y-.58)*(local.y-.58));
 float reflection=smoothstep(.81,1.,sin(local.z*1.35+local.y*.48+3.*r));
 vec3 amber=vec3(1.,.392,.083)*(.066+.54*glow+.086*local.y*local.y);
 vec3 cold=vec3(.11,.18,.29)*(.1+reflection)*(1.-r);
 gl_FragColor=vec4(amber+cold,fade);
}
