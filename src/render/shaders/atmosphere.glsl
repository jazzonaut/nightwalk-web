uniform float fogDensity, aerial, volumeDensity, volumeRange, mistHeight, flashPower;
uniform vec3 fogTint, volumeLight, mistLight, boltLight;
uniform sampler2D skyMap;
uniform vec3 stormDirection,skyTop,skyHorizon,groundHorizon,groundBottom;
uniform float skyCurve,mistRadius;

vec3 horizonGradient(float y){
    // Join the two power curves over roughly five degrees either side of
    // horizontal. Cubic Hermite interpolation matches both values and slopes.
    const float band=.08;
    float slope=pow(max(abs(y),band),skyCurve);
    vec3 below=mix(groundHorizon,groundBottom,slope);
    vec3 above=mix(skyHorizon,skyTop,slope);
    float t=smoothstep(-band,band,y);
    float u=clamp(.5+.5*y/band,0.,1.);
    vec3 tangent=mix(groundHorizon-groundBottom,skyHorizon-skyTop,u);
    return mix(below,above,t)+2.*skyCurve*slope*u*(1.-u)*tangent;
}

// Wrap the angular lookup in azimuth so lightning spans the longitude seam.
vec3 air(vec3 ray){
    float elevation=asin(clamp(ray.y,-1.,1.))/3.14159265;
    vec2 uv=vec2(atan(ray.x,-ray.z)/6.2831853,elevation)+.5;
    vec3 curtains=texture2D(skyMap,uv).rgb;
    vec3 base=horizonGradient(ray.y);
    float altitude=smoothstep(12.,120.,abs(cameraPosition.y));
    float horizon=exp(-abs(ray.y-.08)*4.);
    vec3 tint=mix(vec3(.016,.017,.106),vec3(.032,.037,.137),altitude);
    tint*=mix(.65+.53*horizon,1.02+.06*horizon-.28*max(ray.y,0.),altitude);
    tint+=vec3(.013,.014,.024)*smoothstep(.1,.85,-ray.y)*(1.-altitude);
    float halo=max(dot(ray,normalize(vec3(.24,.1,-1.))),0.);
    vec3 glow=mix(.155,.04,altitude)*vec3(.44,.6,1.)*(pow(halo,9.)*.38+pow(halo,42.)*.62);
    float distanceToFlash=length(ray-stormDirection);
    vec3 lightning=boltLight*flash*flashPower*vec3(.57,.71,1.)*(.009+.52*exp(-distanceToFlash*4.5));
    // Blue volumetric haze absorbs most of the dome emission. Backlight
    // reveals the folds during a stroke without brightening the entire sky.
    float backlight=flash*exp(-distanceToFlash*1.8);
    return mix(tint,base,.15)+curtains*vec3(.027,.016,.054)*(1.+backlight*16.)+glow+lightning;
}

// Average exp(-height/H) along the segment rather than evaluating it at
// the hit point. A downward view crosses only a short stretch of ground mist.
float layerWeight(float start, float end){
    float delta=abs(end-start)/mistHeight;
    float nearDensity=exp(-min(start,end)/mistHeight);
    return nearDensity*(delta<.001?1.:(1.-exp(-delta))/delta);
}

vec3 fog(vec3 c){
    vec3 v=P-cameraPosition;
    float d=max(length(v),.001);
    vec3 ray=v/d;
    float travel=max(0.,d-2.);
    float low=layerWeight(abs(cameraPosition.y),max(P.y,0.));
    vec2 samplePoint=mix(cameraPosition.xz,P.xz,.55);
    float drift=noise(samplePoint*.036+vec2(time*.023,-time*.014));
    float localDepth=volumeDensity*min(travel,volumeRange);
    float groundDepth=volumeDensity*min(travel,mistRadius)*low*(.6+1.45*drift);
    float farDepth=fogDensity*travel;
    float visibility=exp(-farDepth-localDepth-groundDepth);
    vec3 sky=air(ray);
    vec3 haze=mix(fogTint,sky,aerial);
    vec3 scatter=volumeLight+sky*.73+mistLight*(.018+.055*low);
    float cloud=1.-exp(-localDepth-groundDepth);
    vec3 veil=mix(haze,scatter,cloud*.8);
    // Keep the dark bases of nearby towers distinct from the distant glow.
    veil*=mix(.7,1.,smoothstep(15.,85.,d));
    c*=exp(-.0014*travel*(1.-smoothstep(80.,200.,abs(cameraPosition.y))));
    if(lightOn>0.){
        vec3 toSurface=P-torchOrigin;
        float dist=max(length(toSurface),.01);
        float cone=smoothstep(torchCutoff,1.,dot(toSurface/dist,facing));
        float fade=max(0.,1.-pow(dist/torchRange,4.));
        c+=torchPower*cone*fade*fade/pow(max(1.,dist),torchFalloff);
    }
    return mix(veil,c,visibility);
}
