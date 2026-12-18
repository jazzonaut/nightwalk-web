// Rivers and canals for the ground shader: bank and shore distances from the
// bank table, and the water surface with boat wakes.
#ifndef QUAY
uniform sampler2D bankTable;
uniform float mirrorFade,structureEnd;
#ifndef SIDEWALK
uniform float detailFadeStart;
uniform vec3 detailEye;
#endif
uniform vec2 bankOrigin;
uniform vec4 channelLayout,waterLook;
uniform vec3 deepColor,shallowColor,quayColor,deckColor;

// One texel holds the river and its tributary at a shared world knot.
vec2 bankDistances(vec2 p){
    float u=p.x/channelLayout.x;
    float id=2.*floor(.5*((p.y-channelLayout.z)/channelLayout.y+.5));
    int row=int((id-bankOrigin.y)*.5);
    ivec2 cell=ivec2(int(floor(u)-bankOrigin.x),row);
    vec4 b=mix(texelFetch(bankTable,cell,0),texelFetch(bankTable,cell+ivec2(1,0),0),fract(u));
    float shore=max(b.x-p.y,p.y-b.w);
    if(b.y<b.z)shore=max(shore,min(p.y-b.y,b.z-p.y));
    return vec2(shore,b.y);
}
#ifndef SIDEWALK
vec2 shoreDistances(vec2 p){
    vec2 bank=bankDistances(p);
    float id=2.*floor(.5*((p.y-channelLayout.z)/channelLayout.y+.5));
    float n=round(p.x/major);
    float road=abs(p.x-major*n)-waterLook.x;
    // The deck is real geometry on alternate river crossings. Continue
    // the water and reflections below it, including in the mirror pass.
    if(mod(id,4.)==0. && mod(n,2.)==1. && p.y<=bank.y){
        // Restore the flat distant road as the raised geometry fades out.
        float far=smoothstep(detailFadeStart*structureEnd,structureEnd,distance(P,detailEye));
        road=max(road,waterLook.x*(1.-2.*far));
    }
    return vec2(bank.x,road);
}
uniform vec4 wakes[8];
uniform int wakeCount;
uniform float boatEnd,waterDrop;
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
        // Translate the reflected ray to the shared road mirror's eye.
        vec4 clip=mirrorVP*vec4(P+vec3(0.,2.*waterDrop,0.),1.);
        vec2 screen=clip.xy/clip.w*.5+.5;
        vec2 shift=vec2(.28*m,2.7*wave)*waterLook.w;
        float lod=clamp(.24+log2(1.+pixel*1.4),0.,4.);
        vec3 r=textureLod(reflection,screen+shift,lod).rgb;
        r+=textureLod(reflection,screen+shift*.78,lod+.6).rgb*.55;
        reflected=mix(sky,r/1.55,mirrorFade);
    }
    float distanceToEdge=max(0.,min(-edge.x,edge.y));
    float rim=exp(-distanceToEdge*.7);
    vec3 water=mix(deepColor,shallowColor,rim*.76+wave*.17);
    water+=reflected*waterLook.z*(.49+.51*pow(1.-clamp(-ray.y,0.,1.),3.));
    float glint=pow(max(0.,.53+wave*.8),5.);
    water+=shallowColor*(glint*.48+rim*.32);
    water+=mix(quayColor,deckColor,step(edge.y,-edge.x))*rim*glint*.43;
    for(int i=0;i<wakeCount;i++){
        vec4 boat=wakes[i];
        vec2 d=p-boat.xy;
        float aft=-d.y*sign(boat.z)-boat.w;
        float trail=abs(d.x)-2.-.22*aft;
        float fade=1.-smoothstep(detailFadeStart*boatEnd,boatEnd,distance(vec3(boat.x,P.y+1.,boat.y),detailEye));
        float foam=exp(-abs(trail+wave)*1.7)*smoothstep(-3.,0.,aft)*(1.-smoothstep(0.,31.,aft));
        // The smooth bow pushes a narrow, broken ridge out into the wake.
        float along=abs(d.y)-boat.w;
        // Both models taper over the outer third of their length. Keep
        // the contact patch under the keel, including while moored.
        float taper=smoothstep(.68,1.,abs(d.y)/boat.w);
        float side=abs(d.x)-mix(2.03,.85,taper*taper);
        float wash=exp(-abs(side+.21*wave)*4.)*(1.-smoothstep(-.18,.56,along));
        float bow=wash*smoothstep(-2.,.5,along)*step(0.,d.y*boat.z);
        float churn=exp(-.62*d.x*d.x)*smoothstep(.7,2.,aft)*(1.-smoothstep(2.,12.,aft));
        float contact=1.-smoothstep(-.14,.44,side);
        water*=1.-.68*contact*(1.-smoothstep(-.45,.22,along))*fade;
        water+=vec3(.32,.51,.59)*(wash*.36+bow+.65*churn)*abs(boat.z)*fade*max(0.,.43+wave);
        water+=vec3(.15,.26,.32)*foam*abs(boat.z)*fade*(.37+glint);
    }
    return water;
}
#endif
#endif
