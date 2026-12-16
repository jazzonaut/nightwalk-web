#ifdef WATERWAYS
uniform sampler2D bankTable;
uniform float mirrorFade;
uniform vec2 bankOrigin;
uniform vec4 channelLayout,waterLook;
uniform vec3 deepColor,shallowColor,quayColor,deckColor;

// The two texels store the same linear bank segments as banksAt on the CPU.
vec2 shoreDistances(vec2 p){
    float u=p.x/channelLayout.x;
    int row=int(floor((p.y-channelLayout.z)/channelLayout.y+.5)-bankOrigin.y);
    ivec2 cell=ivec2(int(floor(u)-bankOrigin.x),row);
    vec2 edges=mix(texelFetch(bankTable,cell,0).rg,texelFetch(bankTable,cell+ivec2(1,0),0).rg,fract(u));
    return vec2(max(edges.x-p.y,p.y-edges.y),abs(p.x-major*round(p.x/major))-waterLook.x);
}
vec3 river(vec2 p,vec2 edge,float pixel){
    vec3 ray=normalize(P-cameraPosition);
    float flow=time*waterLook.y;
    vec2 uv=p*vec2(.029,.11);
    float n=grain(uv+vec2(-flow*.047,flow*.009))-.5;
    float m=grain(uv*2.7+vec2(-flow*.072,n*.14))-.5;
    float wave=(n+.54*m)*(1.-smoothstep(.4,3.,pixel));
    vec3 sky=air(reflect(ray,normalize(vec3(.12*m,1.,.21*n))),0.);
    vec3 reflected=sky;
    if(wet>0.){
        vec4 clip=mirrorVP*vec4(P,1.);
        vec2 screen=clip.xy/clip.w*.5+.5;
        vec2 shift=vec2(.28*m,2.7*wave)*waterLook.w;
        float lod=clamp(.24+log2(1.+pixel*1.4),0.,4.);
        vec3 r=textureLod(reflection,screen+shift,lod).rgb;
        r+=textureLod(reflection,screen+shift*.78,lod+.6).rgb*.55;
        reflected=mix(sky,r/1.55,mirrorFade);
    }
    float distanceToEdge=min(-edge.x,edge.y);
    float rim=exp(-distanceToEdge*.7);
    vec3 water=mix(deepColor,shallowColor,rim*.76+wave*.17);
    water+=reflected*waterLook.z*(.49+.51*pow(1.-clamp(-ray.y,0.,1.),3.));
    float glint=pow(max(0.,.53+wave*.8),5.);
    water+=shallowColor*(glint*.48+rim*.32);
    water+=mix(quayColor,deckColor,step(edge.y,-edge.x))*rim*glint*.43;
    return water;
}
#endif
