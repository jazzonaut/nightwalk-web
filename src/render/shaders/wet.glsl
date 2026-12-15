uniform sampler2D puddleNoise, lampGrid, crossings;
uniform vec2 tileOrigin;
uniform mat4 mirrorVP;
uniform float baseWetness;
uniform vec3 puddleSettings;
uniform vec4 asphalt;
uniform vec2 wetNoise;
varying vec3 surfaceNormal;
varying vec4 edgeDistance;

float grain(vec2 uv){return texture2D(puddleNoise,uv).r;}
float puddleMask(vec2 p){
    if(puddleSettings.x<=0.)return 0.;
    vec2 uv=p*puddleSettings.x;
    float water=.6*grain(uv*.5)+.4*grain(uv*1.2+vec2(.3,.7));
    water*=.7+.3*grain(uv*4.+vec2(.1,.9));
    return smoothstep(puddleSettings.y-puddleSettings.z,puddleSettings.y+puddleSettings.z,water);
}

// World-aligned dashes stop before the intersection and its seeded crosswalk.
float markings(vec2 p){
    vec2 ns=street(p.x),ew=street(p.y);
    vec2 center=vec2(ns.x,ew.x),halfRoad=vec2(ns.y,ew.y);
    vec2 delta=p-center;
    bool north=abs(delta.x)-ns.y<abs(delta.y)-ew.y;
    vec2 axes=north?delta:delta.yx;
    vec2 widths=north?halfRoad:halfRoad.yx;
    float along=north?p.y:p.x;
    float across=along-axes.y;
    float direction=texelFetch(crossings,ivec2(mod(round(center/grid),tableSize)),0).r*255.;
    bool zebra=abs(direction-(north?1.:2.))<.5;
    float gap=widths.y+(zebra?crossingDepth+dash:0.);
    float start=floor(along/cycle)*cycle;
    float paint=0.;
    vec2 aa=max(fwidth(p),vec2(.0001))*.5;
    if(!north)aa=aa.yx;
    if(start+dash<=across-gap||start>=across+gap)
        paint=(1.-smoothstep(halfLine-aa.x,halfLine+aa.x,abs(axes.x)))*(1.-smoothstep(dash*.5-aa.y,dash*.5+aa.y,abs(along-start-dash*.5)));
    if(zebra){
        float n=floor((widths.x*2.-.5)/period);
        float dx=abs(mod(axes.x+n*period*.5,period)-period*.5);
        float dy=abs(abs(axes.y)-widths.y-.25-crossingDepth*.5);
        if(abs(axes.x)<n*period*.5)
            paint=max(paint,(1.-smoothstep(stripe*.5-aa.x,stripe*.5+aa.x,dx))*(1.-smoothstep(crossingDepth*.5-aa.y,crossingDepth*.5+aa.y,dy)));
    }
    return paint*(1.-smoothstep(markingRange-markingMargin,markingRange,distance(P,cameraPosition)));
}

// Evaluate a finite-range omni light with the GGX distribution and Smith visibility.
vec3 lampLight(vec3 N,vec3 V,vec3 diffuse,float rough,float spec){
    ivec2 tile=ivec2(floor((P.xz-tileOrigin)/tileSize));
    tile.x*=capacity;
    if(any(lessThan(tile,ivec2(0)))||any(greaterThanEqual(tile,textureSize(lampGrid,0))))return vec3(0.);
    int count=int(texelFetch(lampGrid,tile,0).x);
    float nv=max(.001,dot(N,V)),a=rough*rough,a2=a*a;
    vec3 total=vec3(0.);
    for(int i=1;i<=count;i++){
        vec2 xz=texelFetch(lampGrid,tile+ivec2(i,0),0).xy;
        vec3 lamp=vec3(xz.x,lampHeight,xz.y);
        vec3 L=lamp-P;
        float d=length(L);
        if(d>=lampRange)continue;
        L/=d;
        float nl=max(dot(N,L),0.);
        vec3 H=normalize(V+L);
        float nh=max(dot(N,H),0.),lh=max(dot(L,H),0.);
        float b=nh*nh*(a2-1.)+1.;
        float D=a2/(3.14159*b*b);
        float vis=.5/max(.0001,nl*mix(nv,1.,a)+nv*mix(nl,1.,a));
        float F=mix(.16*spec*spec,1.,pow(1.-min(lh,1.),5.));
        float fade=1.-smoothstep(fadeEnd-fadeLength,fadeEnd,distance(lamp,cameraPosition));
        float falloff=1.-pow(d/lampRange,4.);
        total+=lampPower*nl*fade*falloff*falloff*pow(max(d,1.),-attenuation)*(diffuse*.31831+vec3(3.14159*D*vis*F));
    }
    return total;
}
void main(){
    vec2 p=P.xz,tex=p*asphalt.x;
    float variation=.4*grain(tex*.1)+.35*grain(tex*.4+vec2(.33,.66))+.25*grain(tex*1.5+vec2(.77,.22));
    vec3 base=albedo*(1.+(variation-.5)*asphalt.y*2.);
    float curb=0.,paint=0.;
    #ifdef SIDEWALK
    float edge=min(min(edgeDistance.x,edgeDistance.y),min(edgeDistance.z,edgeDistance.w));
    curb=step(.5,surfaceNormal.y)*(1.-smoothstep(curbWidth*.85,curbWidth,edge));
    #else
    base*=1.-.15*smoothstep(.7,.75,grain(p*.02+vec2(.5,.1)));
    paint=markings(p);
    #endif
    float moisture=clamp(baseWetness+(grain(p*wetNoise.x+.5)-.5)*2.*wetNoise.y,0.,1.);
    float water=puddleMask(p);
    float rough=mix(mix(dryRoughness,asphalt.w,moisture),asphalt.w*.7,water);
    base*=mix(1.-asphalt.z*moisture*.7,.5,water);
    base=mix(mix(base,curbColor*(.95+.1*grain(p*.3)),curb),paintColor,paint);
    rough=mix(mix(rough,curbRoughness,curb),paintRoughness,paint);
    float spec=mix(mix(mix(.5,.8,moisture),.9,water),.6,curb);
    vec3 V=normalize(cameraPosition-P),N=surfaceNormal;
    vec3 color=base*ambientScale*vec3(.135,.17,.36)+flashPower*flash*boltLight*.012;
    color+=lampLight(N,V,base,rough,spec)+craftLight(N)+objectLight(N);
    if(wet>0.&&N.y>.5){
        vec4 clip=mirrorVP*vec4(P,1.);
        vec2 uv=clip.xy/clip.w*.5+.5;
        vec2 slope=vec2(grain(p*.24),grain(p*.32+8.))-.5;
        uv+=slope*rough*vec2(.013,.052);
        vec2 spread=vec2(0.,.04*rough);
        float lod=max(0.,log2(float(textureSize(reflection,0).y)*.027*rough));
        vec3 ref=.4*textureLod(reflection,uv,lod).rgb;
        ref+=.24*textureLod(reflection,uv-spread,lod).rgb;
        ref+=.24*textureLod(reflection,uv+spread,lod).rgb;
        ref+=.06*textureLod(reflection,uv-2.*spread,lod).rgb;
        ref+=.06*textureLod(reflection,uv+2.*spread,lod).rgb;
        float fresnel=pow(1.-abs(V.y),4.);
        color+=min(ref,vec3(3.))*(.018+.23*fresnel)*spec*wet*(.45+.55*water);
    }
    gl_FragColor=vec4(mix(fog(color),air(-V),smoothstep(610.,950.,distance(P,cameraPosition))),1.);
}
