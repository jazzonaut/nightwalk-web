// Soft contact at the shoes, with a broader penumbra penumbra away from the stall.
varying vec2 offset;
varying vec3 P;
uniform vec3 detailEye;
uniform float endDistance;
void main(){
 float distanceFade=1.-smoothstep(.65*endDistance,endDistance,distance(P,detailEye));
 vec2 foot=offset*vec2(4.,2.8);
 vec2 penumbra=(offset-vec2(.31,0.))*vec2(1.87,2.4);
 float strength=.54*exp(-dot(foot,foot))+.34*exp(-dot(penumbra,penumbra));
 gl_FragColor=vec4(.008,.005,.012,strength*distanceFade);
}
