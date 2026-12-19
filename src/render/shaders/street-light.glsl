// Streetlamp lighting. lampGrid stores the nearby lamp positions for each 16 m tile.
uniform sampler2D lampGrid;
uniform vec2 tileOrigin;

// Evaluate a finite-range omni light with the GGX distribution and Smith visibility.
vec3 lampLight(vec3 N,vec3 V,vec3 diffuse,float rough,float spec){
    if(abs(P.y-lampHeight)>=lampRange)return vec3(0.);
    // Beyond this distance even the closest contributing lamp has faded.
    float travel=distance(P,cameraPosition);
    if(travel>=fadeStart+fadeLength+lampRange)return vec3(0.);
    ivec2 tile=ivec2(floor((P.xz-tileOrigin)/tileSize));
    tile.x*=capacity;
    if(any(lessThan(tile,ivec2(0)))||any(greaterThanEqual(tile,textureSize(lampGrid,0))))return vec3(0.);
    int count=int(texelFetch(lampGrid,tile,0).x);
    float nv=max(.001,dot(N,V)),a=max(rough*rough,.035*.035),a2=a*a;
    vec3 total=vec3(0.);
    for(int i=1;i<=count;i++){
        vec2 xz=texelFetch(lampGrid,tile+ivec2(i,0),0).xy;
        vec3 lamp=vec3(xz.x,lampHeight,xz.y);
        vec3 L=lamp-P;
        float d2=dot(L,L);
        if(d2>=lampRange*lampRange||dot(L,N)<=0.)continue;
        float d=sqrt(d2);
        L/=d;
        float nl=max(dot(N,L),0.);
        vec3 H=normalize(V+L);
        // Interpolation and rounding can push this cosine above one.
        // Keep the GGX denominator at least a2, even at normal incidence.
        float nh=clamp(dot(N,H),0.,1.),lh=max(dot(L,H),0.);
        float b=mix(1.,a2,nh*nh);
        float D=a2/(3.14159*b*b);
        float vis=.5/max(.0001,nl*mix(nv,1.,a)+nv*mix(nl,1.,a));
        float F=mix(.16*spec*spec,1.,pow(1.-min(lh,1.),5.));
        float fade=1.-smoothstep(fadeStart,fadeStart+fadeLength,distance(lamp,cameraPosition));
        float falloff=1.-pow(d/lampRange,4.);
        vec3 energy=lampPower*fade*falloff*falloff*pow(max(d,1.),-attenuation);
        // Group adjacent fittings into pools of sodium and cooler light.
        float circuit=fract(dot(floor(xz/tileSize),vec2(.381966,.61871)));
        energy*=mix(vec3(1.),circuit<.24?vec3(.46,.64,.94):circuit<.58?vec3(1.24,.85,.56):vec3(.88),lampVariation);
        // Godot scales omni energy by PI, cancelling the Lambertian 1/PI.
        float highlight=nl*3.14159*D*vis*F;
        // Approximate local single scattering over the final stretch of fog.
        // The incident and outgoing directions are -L and V (Henyey-Greenstein).
        float g=anisotropy;
        float phase=(1.-g*g)*.25/pow(1.+g*g+2.*g*dot(L,V),1.5);
        float scatter=phase*(1.-exp(-volumeDensity*min(travel,d)))*smoothstep(0.,.15,nl);
        // Calibrate low-intensity light separately from the wet specular peak.
        total+=energy*(diffuseAndFogGain*(nl*diffuse+scatter)+highlight);
    }
    return total;
}
