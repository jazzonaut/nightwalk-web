// Integrate only the visible section of the cone, before bloom and exposure.
uniform highp sampler2DShadow beamDepth;
uniform mat4 beamVP,beamWorld;
uniform vec3 beamEye,beamSource,beamAxis,beamColor;
uniform float beamTime,beamRain;

float beamVisibility(vec3 p){
    vec4 q=beamVP*vec4(p,1.);
    vec3 uv=q.xyz/q.w*.5+.5;
    // Depth bias proportional to projected texel size at the sample.
    uv.z-=lampNear/(max(q.w,lampNear)*float(textureSize(beamDepth,0).x))*3.;
    return texture(beamDepth,uv);
}

// Projector optics have a bright inner beam, a feathered penumbra and a thin outer ring.
float beamProfile(vec3 p,float along){
    vec3 radial=p-beamSource-beamAxis*along;
    float r=length(radial)/max(.001,along*slopeM);
    float edge=1.-smoothstep(coreRadius,1.,r);
    float ring=1.-smoothstep(0.,.045,abs(r-coreRadius));
    float hot=1.-smoothstep(0.,.38,r);
    return (edge*(1.-.68*r*r)+.24*ring+.58*hot)*(1.-smoothstep(.72,1.,along/reachM));
}

vec3 searchlight(vec2 uv,float depth,vec3 base){
    vec4 nearPoint=beamWorld*vec4(2.*uv-1.,-1.,1.);
    vec3 ray=normalize(nearPoint.xyz);
    vec3 offset=beamEye-beamSource;
    float along=dot(offset,beamAxis),forward=dot(ray,beamAxis);
    float slope2=1.+slopeM*slopeM;
    float a=1.-slope2*forward*forward;
    float b=dot(offset,ray)-slope2*along*forward;
    float c=dot(offset,offset)-slope2*along*along;
    float disc=b*b-a*c;
    if(disc<=0.)return vec3(0.);
    float distanceM=depth*length(nearPoint.xyz);
    float lo=0.,hi=distanceM;
    // Clip against the axial caps first to reject the backwards half of the double cone.
    if(abs(forward)<1e-6){
        if(along<=0.||along>=reachM)return vec3(0.);
    }else{
        vec2 caps=(vec2(0.,reachM)-along)/forward;
        lo=max(lo,min(caps.x,caps.y));
        hi=min(hi,max(caps.x,caps.y));
    }
    float root=sqrt(disc);
    if(abs(a)<1e-6){
        if(b>0.)hi=min(hi,-c/(2.*b));
        else lo=max(lo,-c/(2.*b));
    }else if(a>0.){
        lo=max(lo,(-b-root)/a);
        hi=min(hi,(-b+root)/a);
    }else if(forward>0.)lo=max(lo,(-b-root)/a);
    else hi=min(hi,(-b+root)/a);
    if(hi<=lo)return vec3(0.);

    // A camera inside the light sees many short chords. Scale the sample count
    // by the visible length up to one full beam radius at maximum range.
    int samples=int(clamp(ceil(float(beamSteps)*(hi-lo)/(slopeM*reachM)),4.,float(beamSteps)));
    float stepM=(hi-lo)/float(samples);
    float t=lo+stepM*(.25+.5*hash(gl_FragCoord.xy));
    float mist=0.;
    for(int i=0;i<samples;i++){
        vec3 p=beamEye+ray*t;
        float z=along+t*forward;
        vec2 wind=vec2(.43,-.18)*beamTime;
        float vapor=noise(p.xz*.32+p.y*.18+wind);
        float wisps=noise(p.xy*.76+p.z*.35-wind);
        // Broken wind-blown layers and fine falling scatter inside the shaft.
        vec2 rain=vec2((p.x+.35*p.z)*18.,(p.y+beamTime*9.)*2.);
        float drops=smoothstep(.964,1.,hash(floor(rain)))*(1.-abs(fract(rain.y)*2.-1.));
        float density=.17+.91*vapor+.51*wisps+1.5*drops*beamRain;
        mist+=beamVisibility(p)*beamProfile(p,z)*density/(2.+z);
        t+=stepM;
    }
    // Aerial perspective and stronger forward scattering when looking towards the lamp.
    float radiance=mist*stepM*scatterPower*(1.+2.*pow(max(0.,-forward),6.));
    float z=along+distanceM*forward;
    vec3 spill=vec3(0.);
    if(z>0.&&z<reachM&&distanceM<=hi+.001){
        vec3 p=beamEye+ray*distanceM;
        float pool=beamVisibility(p)*beamProfile(p,z)*spillPower;
        spill=pool*(.12+sqrt(max(base,vec3(0.))));
    }
    float haze=1.-smoothstep(0.,1.,lo/reachM);
    return beamColor*(min(radiance,1.35)+spill)*mix(.42,1.,haze);
}