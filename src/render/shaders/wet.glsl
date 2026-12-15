// Nightwalk wet_surface and wet_surface_common adapted to a planar HDR reflection.
uniform float baseWetness;
uniform vec3 puddleSettings;
uniform vec4 asphalt;
uniform vec2 wetNoise;

float puddleMask(vec2 p){
    if(puddleSettings.x<=0.)return 0.;
    // Procedural lattice frequency approximates the octaves in the Godot noise texture.
    vec2 uv=p*puddleSettings.x*5.;
    float water=.6*noise(uv*.5)+.4*noise(uv*1.2+vec2(.3,.7));
    water*=.7+.3*noise(uv*4.+vec2(.1,.9));
    return smoothstep(puddleSettings.y-puddleSettings.z,puddleSettings.y+puddleSettings.z,water);
}

vec3 wetRoad(vec2 p,vec3 base,float side){
    vec2 tex=p*asphalt.x;
    float grain=.4*noise(tex*.1)+.35*noise(tex*.4+vec2(.33,.66))+.25*noise(tex*1.5+vec2(.77,.22));
    base*=1.+(grain-.5)*asphalt.y*2.;
    base*=1.-.15*smoothstep(.7,.75,noise(p*.02+vec2(.5,.1)));
    base+=flashPower*flash*boltLight*.012;
    if(wet<=0.)return base;
    float moisture=clamp(wet+(noise(p*wetNoise.x+.5)-.5)*2.*wetNoise.y,0.,1.);
    float water=puddleMask(p)*(side>0.?.55:1.);
    float rough=mix(mix(.88,asphalt.w,moisture),asphalt.w*.7,water);
    float fade=clamp(wet/max(baseWetness,.001),0.,1.);
    base*=mix(1.,mix(1.-asphalt.z*moisture*.7,.5,water),fade);
    vec2 uv=gl_FragCoord.xy/resolution;
    vec2 normalNoise=vec2(noise(p*2.7),noise(p*5.3+8.))-.5;
    vec2 mirrorUv=vec2(uv.x,1.-uv.y)+normalNoise*rough*vec2(.013,.052);
    vec2 spread=vec2(0.,.04*rough);
    float lod=max(0.,log2(resolution.y*.012*rough));
    vec3 ref=.4*textureLod(reflection,mirrorUv,lod).rgb;
    ref+=.24*textureLod(reflection,mirrorUv-spread,lod).rgb;
    ref+=.24*textureLod(reflection,mirrorUv+spread,lod).rgb;
    ref+=.06*textureLod(reflection,mirrorUv-2.*spread,lod).rgb;
    ref+=.06*textureLod(reflection,mirrorUv+2.*spread,lod).rgb;
    float fresnel=pow(1.-abs(normalize(P-cameraPosition).y),4.);
    float spec=mix(mix(.5,.8,moisture),.9,water);
    return base+min(ref,vec3(3.))*(.018+.23*fresnel)*spec*wet*(.45+.55*water);
}
