// The RG slopes, roughness and crevice mask share one tile in metre space.

vec3 architecturalFinish(vec3 pigment,vec3 n,vec3 eye,vec2 metres,float metal,float wet){
    vec4 field=texture2D(mineral,metres/(textureSpan*.43));
    vec3 axis=abs(n.y)>.8?vec3(0.,0.,1.):vec3(0.,1.,0.);
    vec3 tangent=normalize(cross(axis,n));
    vec3 bitangent=cross(n,tangent);
    vec2 slope=(field.rg-.5)*mix(.34,.17,metal);
    vec3 micro=normalize(n+tangent*slope.x+bitangent*slope.y);
    float damp=clamp(baseWetness*wet,0.,1.);
    float rough=clamp(field.b+.11-.31*metal-.18*damp,.17,.92);
    vec3 ray=reflect(-eye,micro);
    float grazing=pow(1.-clamp(dot(micro,eye),0.,1.),5.);
    vec3 f0=mix(vec3(.045),vec3(.88,.52,.19),metal);
    vec3 fresnel=mix(f0,vec3(1.),grazing);
    vec3 env=streetReflection(ray,rough*5.7);
    float edge=pow(max(0.,1.-abs(ray.y-.28)),7.);
    env+=vec3(.19,.21,.35)*(.062+.27*max(ray.y,0.)+.19*edge);
    float relief=dot(micro,vec3(.36,.78,-.51));
    vec3 diffuse=pigment*(.83+.28*relief+.24*(field.b-.5))*
                 mix(1.,field.a,surfaceWear)*ambientScale;
    return diffuse*(1.-.19*damp)+env*fresnel*(1.-.76*rough);
}
float coverageNoise(){
    return fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
}
