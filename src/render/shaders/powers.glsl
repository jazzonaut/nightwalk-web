// Lens xy is the displayed centre, z is radius in screen heights, w is forward depth.
uniform vec4 lens, fieldTime;
uniform sampler2D fieldDepth, signatures;
uniform mat4 unproject;
uniform vec3 scanOrigin, eyePosition, wellCentre;
uniform float scanRange, wellRadius;

vec3 scanCity(vec3 base, vec3 world, vec2 uv){
    float phase=fieldTime.y;
    float dist=length(world-eyePosition);
    float wave=1.25*phase-distance(world,scanOrigin)/scanRange;
    float amount=max(smoothstep(-.035,.035,wave),smoothstep(.68,1.,phase));
    float echo=exp(-abs(wave)*95.);
    vec2 px=1./vec2(textureSize(fieldDepth,0));
    vec2 slope=vec2(1.-texture2D(fieldDepth,uv+vec2(px.x,0.)).r,
                    1.-texture2D(fieldDepth,uv+vec2(0.,px.y)).r);
    float z=1.-texture2D(fieldDepth,uv).r;
    float outline=smoothstep(.018,.19,length(slope-z)/max(.00004,z));
    // Keep facade detail registered to the city as the scan crosses it.
    vec3 width=fwidth(world);
    vec3 lines=abs(fract(world*.5+.5)-.5)/max(.0001+width*.5,vec3(.0001));
    vec3 grid=(1.-smoothstep(vec3(.12),vec3(.91),lines))*smoothstep(vec3(.001),vec3(.02),width)
               *(1.-smoothstep(vec3(.18),vec3(.85),width));
    float wire=max(grid.x,max(grid.y,grid.z));
    float light=luminance(base);
    float detail=min(1.,abs(dFdx(light))+abs(dFdy(light)));
    vec3 ink=vec3(.009,.015,.057)+vec3(.045,.065,.16)*(1.-vUv.y);
    vec3 blue=vec3(.09,.65,1.);
    float fade=1.-smoothstep(.45,1.,dist/scanRange);
    ink+=blue*(outline*.69+detail*1.35+wire*.135+light*.43)*(.15+.85*fade);
    ink+=vec3(.36,.1,.76)*pow(max(light,0.),2.)*.55;
    ink*=.94+.06*cos(gl_FragCoord.y*3.14159);
    vec3 targets=texture2D(signatures,uv).rgb;
    vec2 stepUV=1.7/vec2(textureSize(signatures,0));
    vec3 glow=texture2D(signatures,uv+stepUV).rgb+texture2D(signatures,uv-stepUV).rgb
      +texture2D(signatures,uv+vec2(stepUV.x,-stepUV.y)).rgb+texture2D(signatures,uv+vec2(-stepUV.x,stepUV.y)).rgb;
    return mix(base,ink,amount)+targets+glow*.105+echo*vec3(.37,1.,1.)*(.54+wire);
}

// Temporally coherent turbulence along wrapped angular coordinates.
float filament(float a,float r,float t){
    float s=sin(9.*a+22.*r-5.*t)+.5*sin(17.*a-36.*r+8.*t);
    return .52+.25*sin(56.*r+2.*s+4.*a-8.*t)+.23*sin(113.*r+3.*s-12.*t);
}

vec3 singularity(vec3 base,vec3 world){
    // Surface lighting ties the disk to nearby cars, walls and wet pavement.
    vec3 local=world-wellCentre;
    float range=length(local)/wellRadius;
    float shell=abs(range-fieldTime.w);
    float light=exp(-range*5.)*fieldTime.z;
    float ripple=exp(-shell*100.)*sin(fieldTime.w*3.14159);
    float caustic=.6+.4*sin(50.*range-6.*fieldTime.x);
    base+=vec3(.54,.18,1.)*(light*caustic+1.3*ripple);
    vec2 aspect=vec2(optics.x,1.);
    vec2 p=(vUv-lens.xy)*aspect/lens.z;
    float r=length(p);
    if(r>6. || length(world-eyePosition)<length(wellCentre-eyePosition)*.93)return base;
    float t=fieldTime.x;
    float fade=1.-smoothstep(3.,6.,r);
    vec2 axis=p/max(.001,r);
    vec2 twist=vec2(-axis.y,axis.x);
    float bend=fade/(.46+r*r);
    vec2 warp=lens.z*(axis*1.75+twist*.63)*bend/aspect;
    vec2 source=clamp(vUv-warp,vec2(.001),vec2(.999));
    vec3 refracted=vec3(sampleScene(source-warp*.09).r,sampleScene(source).g,sampleScene(source+warp*.09).b);
    vec3 col=mix(base,refracted,fade*(1.-.8*fieldTime.y));
    // A tilted hot disk, with its far side lensed into a second arc over the horizon.
    p=mat2(.978,.208,-.208,.978)*p;
    float a=atan(p.y,p.x+.00001);
    float arc=exp(-p.x*p.x*.53);
    float h=p.y+.17*arc;
    float disk=length(vec2(p.x,h*5.7));
    float back=length(vec2(p.x,(p.y-1.24*arc)*8.));
    float heat=filament(a,r,t);
    float edge=max(.008,1./(float(textureSize(tDiffuse,0).y)*crop.y*lens.z));
    float photon=abs(r-1.);
    vec3 violet=vec3(.42,.095,1.);
    vec3 gold=vec3(1.,.47,.12);
    vec3 plasma=mix(violet,gold,smoothstep(-1.6,1.45,p.x+.3*sin(3.*a+t)));
    col+=violet*(.36+heat*.28)*exp(-1.26*photon);
    col+=plasma*exp(-abs(back-1.6)*2.1)*(.48+heat);
    col*=smoothstep(.97-edge,1.+edge,r);
    col+=plasma*(.13+heat)*exp(-9.*photon);
    col+=vec3(1.,.86,.68)*1.45*exp(-photon/(.019+edge));
    float band=exp(-1.16*abs(disk-1.7))*(.36+filament(a,disk,t));
    float front=1.-smoothstep(-.025,.06,h);
    col+=mix(plasma,vec3(1.,.77,.51),.32)*band*(front+smoothstep(.96,1.1,r))*
      (1.-smoothstep(2.6,4.7,disk));
    col+=vec3(1.,.46,.21)*exp(-abs(h)*73.-abs(p.x)*.58)*.84;
    // Curved trains of incandescent fragments spiralling toward the disk.
    float stream=r*8.+.7*sin(a*3.+t)+t*2.;
    float ring=floor(stream);
    float seed=fract(sin(ring*32.71)*413.14);
    float trail=fract((a/6.2831853+seed)*7.+r*.32-t*(.54+seed));
    float spark=pow(trail,15.)*exp(-abs(fract(stream)-.5)*8.);
    col+=plasma*fade*smoothstep(1.,1.5,r)*spark*2.;
    return mix(base,col,fieldTime.z);
}

vec3 powerColor(vec3 base){
    vec2 uv=(vUv-.5)*crop+.5;
    float depth=texture2D(fieldDepth,uv).r;
    vec4 point=unproject*vec4(vec3(uv,depth)*2.-1.,1.);
    vec3 world=point.xyz/max(.000001,point.w);
    if(fieldTime.y>0.)base=scanCity(base,world,uv);
    if(lens.z>.0001)base=singularity(base,world);
    return kineticColor(wallRide(base,world),world);
}
