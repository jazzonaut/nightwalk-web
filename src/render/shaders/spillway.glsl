// Scrolling streaks on the weirs and ripples running out from their feet.
varying vec3 flow;
uniform float waterTime,bankEnd;
void main(){
 fadeDetail(bankEnd);
 float run=flow.x>.5?-P.z:P.z;
 float t=waterTime;
 float falling=1.-abs(flow.y);
 vec2 uv=vec2(P.x,mix(run,-P.y,falling));
 vec2 waves=uv*vec2(8.,13.)-vec2(0.,t*6.);
 float ripple=noise(waves+noise(waves*.4));
 float streams=noise(vec2(uv.x*38.,uv.y*3.-t*8.));
 float foam=smoothstep(.57,.98,.46*streams+.54*ripple);
 vec3 water=mix(vec3(.008,.066,.094),vec3(.09,.68,.73),.16+ripple*.32+falling*streams*.48);
 water+=vec3(.59,1.23,1.38)*foam;
 gl_FragColor=vec4(fog(water),1.);
}
