// The pavement mirror and main pass use the same physical eye. A stationary
// interleaved gradient mask works with depth writes and needs no alpha sorting.
uniform vec3 detailEye;
uniform float detailFadeStart;
void fadeDetail(float endDistance){
    float d=distance(P,detailEye);
    float start=endDistance*detailFadeStart;
    if(d<=start)return;
    float threshold=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
    if(smoothstep(start,endDistance,d)>threshold)discard;
}
