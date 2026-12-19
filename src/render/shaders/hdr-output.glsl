// Linear bloom precedes the same ACES and sRGB transforms as Three's OutputPass.
precision highp float;
uniform sampler2D tDiffuse,bloomTexture;
uniform bool bloomEnabled;
varying vec2 vUv;
#include <tonemapping_pars_fragment>
#include <colorspace_pars_fragment>

void main(){
    vec3 hdr=texture2D(tDiffuse,vUv).rgb;
    if(bloomEnabled)hdr+=texture2D(bloomTexture,vUv).rgb;
    gl_FragColor=sRGBTransferOETF(vec4(ACESFilmicToneMapping(hdr),1.));
}
