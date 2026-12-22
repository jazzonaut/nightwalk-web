// Depth-tested additive light and steam.
varying vec4 tint;
void main(){
 vec2 uv=gl_PointCoord-.5;
 gl_FragColor=vec4(tint.rgb,tint.a*exp(-19.*dot(uv,uv)));
}
