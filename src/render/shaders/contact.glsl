// Screen-space contact shadows in creases, applied as the scene enters the composer.
// projectionInfo holds projection[14], projection[10] and the vertical focal length in pixels.
uniform sampler2D tDiffuse,sceneDepth,airMap;
uniform bool weatherVisible;
uniform vec3 projectionInfo;
uniform float contactRadius,contactStrength;
varying vec2 vUv;

float distanceAt(vec2 uv){
    return projectionInfo.x/(2.*texture2D(sceneDepth,uv).r-1.+projectionInfo.y);
}
// Opposite samples cancel on a slope. Reject pairs that straddle a large
// depth discontinuity so a foreground object cannot cast a halo on the sky.
float valley(vec2 stepUV,float z,float span){
    vec2 dz=z-vec2(distanceAt(vUv-stepUV),distanceAt(vUv+stepUV));
    float gap=max(abs(dz.x),abs(dz.y));
    vec2 slope=dz*inversesqrt(dz*dz+span*span);
    return max(0.,slope.x+slope.y-.08)*(1.-smoothstep(.45,1.,gap/contactRadius));
}
// Reject sky samples across a foreground edge, including sub-texel railings.
vec4 weather(float z){
    vec2 size=vec2(textureSize(airMap,0));
    vec2 p=vUv*size-.5;
    vec2 f=fract(p);
    vec4 air=vec4(0.);
    float total=0.;
    for(int j=0;j<2;j++)for(int i=0;i<2;i++){
        vec2 offset=vec2(i,j);
        vec2 uv=(floor(p)+offset+.5)/size;
        vec2 w=mix(1.-f,f,offset);
        float delta=12.*(distanceAt(uv)-z)/max(1.,z);
        float weight=w.x*w.y/(1.+delta*delta);
        air+=texture2D(airMap,uv)*weight;
        total+=weight;
    }
    return air/max(total,.03);
}
void main(){
    vec3 color=texture2D(tDiffuse,vUv).rgb;
    if(contactStrength>0.){
        float z=distanceAt(vUv);
        float pixel=z/projectionInfo.z;
        float width=contactRadius/pixel;
        if(width>3.){
            vec2 texel=1./vec2(textureSize(sceneDepth,0));
            float r=max(1.,floor(.11*width+.5));
            float s=max(1.,floor(.28*width+.5));
            float dark=valley(vec2(r,0.)*texel,z,r*pixel)+valley(vec2(0.,r)*texel,z,r*pixel)
                +valley(vec2(s,s)*texel,z,1.4142*s*pixel)+valley(vec2(s,-s)*texel,z,1.4142*s*pixel);
            float diffuse=1.-smoothstep(.16,.78,max(color.r,max(color.g,color.b)));
            color*=1.-contactStrength*diffuse*min(.78,dark*.34)*smoothstep(3.,10.,width);
        }
    }
    #ifdef SEARCHLIGHT
    color+=searchlight(vUv,distanceAt(vUv),color);
    #endif
    vec4 air=weatherVisible?weather(distanceAt(vUv)):vec4(0.);
    gl_FragColor=vec4(color*(1.-air.a)+air.rgb,1.);
}
