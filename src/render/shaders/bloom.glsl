// Bright pass for UnrealBloomPass: soft-knee threshold, peak clamp and a taper
// that only affects the overscan border around the visible frame.
uniform sampler2D tDiffuse;
uniform float luminosityThreshold;
uniform float peakLimit;
uniform vec2 crop;
varying vec2 vUv;

void main(){
    vec3 hdr=texture2D(tDiffuse,vUv).rgb;
    // A single invalid or extreme sample must not light up the blur pyramid.
    // Scale all channels together to preserve the hue of bright neon.
    if(any(isnan(hdr))||any(isinf(hdr)))hdr=vec3(0.);
    float peak=max(hdr.r,max(hdr.g,hdr.b));
    hdr*=peakLimit/max(peak,peakLimit);
    // Blend thin neon and window highlights through the threshold as their coverage changes.
    float luma=dot(hdr,vec3(.2126,.7152,.0722));
    float knee=max(.01,luminosityThreshold*.2);
    // Scatter excess energy with a quadratic transition at the threshold.
    float excess=luma-luminosityThreshold;
    float soft=clamp(excess+knee,0.,2.*knee);
    float weight=max(excess,soft*soft/(4.*knee))/max(luma,.0001);

    // Only attenuate the extra border, never the visible frame. Otherwise the last
    // bright texel can be repeated over a whole blur kernel as it leaves the target.
    vec2 border=(1.-abs(vUv*2.-1.))/max(1.-crop,vec2(.00001));
    float support=smoothstep(0.,1.,min(border.x,border.y));
    gl_FragColor=vec4(hdr*weight*support,1.);
}
