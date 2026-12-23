// Soft warm light under the tailgate and blue skylight along the guard hairs.
uniform sampler2D coat;
uniform float activityEnd;
// With MSAA, sample inside narrow triangles to avoid extrapolated negative tints.
centroid in vec3 coatTint,coatNormal;
centroid in vec2 coatUV;
centroid in float height;
void main(){
    fadeDetail(activityEnd);
    vec3 n=coatNormal*inversesqrt(max(dot(coatNormal,coatNormal),1.e-8));
    vec3 eye=normalize(cameraPosition-P);
    vec3 albedo=texture2D(coat,coatUV).rgb*clamp(coatTint,0.,1.);
    float key=max(0.,dot(n,normalize(vec3(-.44,.81,-.38))));
    float rim=pow(1.-clamp(abs(dot(n,eye)),0.,1.),3.);
    vec3 lighting=vec3(.32,.33,.46)*ambientScale+vec3(.84,.68,.5)*key;
    vec3 c=albedo*(lighting+flash*flashPower*.3);
    c+=rim*(vec3(.13,.14,.21)*sqrt(albedo));
    c*=.23+.77*smoothstep(.0,.093,height);
    gl_FragColor=vec4(fog(c),1.);
}
