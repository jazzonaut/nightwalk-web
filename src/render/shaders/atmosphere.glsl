// Range packs distance and altitude pairs. Optics packs density, depth cap,
// district bounce strength and the reduction on steep rays.
// Cloud base and ceiling in metres, drift speed and optical depth.
uniform vec4 stratus;
uniform vec2 cityWind;
uniform vec4 hazeRange,hazeOptics;
uniform vec2 horizonRange;
uniform float skylineSoftness;
uniform vec3 hazeScatter;
uniform float streetHaze,fogDensity, aerial, volumeDensity, volumeRange, mistHeight, flashPower;
uniform vec3 fogTint, volumeLight, mistLight, boltLight;
uniform sampler2D skyMap,streetProbe;
// Nightwalk street panorama in square-root HDR, with the seam behind +Z.
// Rough surfaces sample a wider cone through the mip chain.
vec3 streetReflection(vec3 ray,float lod){
    vec2 st=vec2(atan(ray.x,-ray.z+.000001)/6.2831853,asin(clamp(ray.y,-1.,1.))/3.14159265)+.5;
    vec3 light=textureLod(streetProbe,st,lod).rgb;
    return 4.*light*light;
}
uniform vec3 stormDirection,skyTop,skyHorizon,groundHorizon,groundBottom;
uniform float skyCurve,mistRadius,mistDensity,mistFalloff,mistEmission,mistAmbient;
uniform highp sampler3D mistVolume;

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

// Sky map lookup by azimuth and elevation. Lightning is measured along the
// 3D ray, so it does not break at the longitude seam.
vec3 air(vec3 ray,float domeVisibility){
    float elevation=asin(clamp(ray.y,-1.,1.))/3.14159265;
    vec2 uv=vec2(atan(ray.x,-ray.z)/6.2831853,elevation)+.5;
    // The shared sky render target has only level zero. Avoid implicit
    // gradients when surfaces take different branches.
    vec3 curtains=textureLod(skyMap,uv,0.).rgb;
    vec3 base=horizonGradient(ray.y);
    float altitude=smoothstep(12.,120.,abs(cameraPosition.y));
    float horizon=exp(-abs(ray.y-.08)*4.);
    vec3 tint=mix(vec3(.016,.017,.106),vec3(.032,.037,.137),altitude);
    tint*=mix(.65+.53*horizon,1.02+.06*horizon-.28*max(ray.y,0.),altitude);
    tint+=vec3(.013,.014,.024)*smoothstep(.1,.85,-ray.y)*(1.-altitude);
    float halo=max(dot(ray,normalize(vec3(.24,.1,-1.))),0.);
    vec3 glow=mix(.155,.022,altitude)*vec3(.44,.6,1.)*(pow(halo,9.)*.38+pow(halo,42.)*.62);
    // City light scattered into the low sky between towers.
    float band=(ray.y-.125)*12.;
    vec3 skylight=vec3(.023,.025,.042)*smoothstep(-.08,.28,ray.y);
    skylight+=vec3(.022,.031,.027)*exp(-band*band);
    glow+=skylight*(1.-altitude);
    // Less atmospheric absorption above the towers reveals the aurora.
    vec3 dome=mix(vec3(.027,.016,.054),vec3(.18,.124,.39),altitude*domeVisibility);
    tint+=altitude*mix(vec3(-.002,-.001,-.035),vec3(.009,.011,.002),smoothstep(-.6,.08,ray.y));
    float distanceToFlash=length(ray-stormDirection);
    vec3 lightning=boltLight*flash*flashPower*vec3(.57,.71,1.)*(.009+.52*exp(-distanceToFlash*4.5));
    // Blue volumetric haze absorbs most of the dome emission. Backlight
    // reveals the folds during a stroke without brightening the entire sky.
    float backlight=flash*exp(-distanceToFlash*1.8);
    return mix(tint,base,.15)+curtains*(dome+backlight*vec3(.43,.26,.86))+glow+lightning;
}

vec3 air(vec3 ray){return air(ray,1.);}

// Clip the camera ray to the vertical extent of the mist, including reflected
// views starting below ground. Integrate only the segment before the surface.
float groundOpticalDepth(vec3 ray,float distanceToSurface){
    if(min(P.y,cameraPosition.y)>=mistHeight||mistRadius<=0.||mistDensity<=0.)return 0.;
    float dy=abs(ray.y)<1e-6?1e-6:ray.y;
    vec2 bounds=(vec2(0.,mistHeight)-cameraPosition.y)/dy;
    float start=max(0.,min(bounds.x,bounds.y));
    // Fade radially before the integration limit, independent of street direction.
    float radialRate=length(ray.xz)/mistRadius;
    float limit=2./max(radialRate,1e-6);
    float end=min(min(limit,distanceToSurface),max(bounds.x,bounds.y));
    if(end<=start)return 0.;
    const int steps=4;
    float stride=(end-start)/float(steps);
    vec3 direction=ray/vec3(2.*mistRadius,mistHeight,2.*mistRadius);
    vec3 uv=vec3(.5,cameraPosition.y/mistHeight,.5)+direction*(start+.5*stride);
    // Advect the low layer independently of the upper cloud deck.
    uv.xz+=(cameraPosition.xz-time*cityWind*.24)/(2.*mistRadius);
    vec2 drift=uv.xz*2.7+time*cityWind*.003;
    float bank=textureLod(mistVolume,vec3(drift.x,.17,drift.y),1.).r;
    // Equal steps in height give a geometric progression of density weights.
    float weight=exp(-mistFalloff*uv.y);
    float ratio=exp(-mistFalloff*direction.y*stride);
    // Filter the cellular field over the footprint of each integration step.
    float lod=log2(max(1.,radialRate*stride*32.));
    float radius=radialRate*(start+.5*stride);
    float density=0.;
    for(int i=0;i<steps;i++){
        float top=1.-smoothstep(.9,1.,uv.y);
        float envelope=1.-smoothstep(.35,1.18,radius);
        float noise=textureLod(mistVolume,uv,lod).r;
        density+=noise*weight*top*envelope*(.67+.49*smoothstep(.17,.72,bank));
        radius+=radialRate*stride;
        weight*=ratio;
        uv+=direction*stride;
    }
    return density*stride*mistDensity;
}

// At street level every surface along the same sightline must converge
// before the nearest streaming boundary. Leave the rooftop panorama intact.
float lowAngle(vec3 ray){
    return 1.-smoothstep(.12,.74,abs(ray.y));
}
float streetLayer(){
    return 1.-smoothstep(hazeRange.z,hazeRange.w,abs(cameraPosition.y));
}
vec3 scatterAlong(vec3 c,vec3 ray,float d,vec3 sky,float layerWeight){
    float edge=layerWeight*smoothstep(horizonRange.x,horizonRange.y,d);
    d=mix(d,min(d,horizonRange.y),layerWeight);
    float travel=max(0.,d-2.);
    #ifdef NO_MIST_SHADOWS_OR_MIRROR
    const float groundDepth=0.;
    #else
    float groundDepth=groundOpticalDepth(ray,d);
    #endif
    // Above the street layer, thinner air preserves distant window light.
    float upperAir=smoothstep(60.,180.,min(P.y,cameraPosition.y));
    float localDepth=volumeDensity*min(travel,volumeRange)*(1.-.2*upperAir);
    // Clip a moving bank of low cloud against the first visible surface.
    if(stratus.w>0.&&min(P.y,cameraPosition.y)<stratus.y&&max(P.y,cameraPosition.y)>stratus.x){
        vec2 span=(stratus.xy-cameraPosition.y)/(abs(ray.y)<.00001?.00001:ray.y);
        float enter=max(0.,min(span.x,span.y)),leave=min(d,max(span.x,span.y));
        vec3 mid=cameraPosition+ray*((enter+leave)*.5);
        float height=(mid.y-stratus.x)/(stratus.y-stratus.x);
        vec3 uvw=(mid+time*stratus.z*vec3(1.,0.,.27))/vec3(125.,74.,145.);
        uvw.y=height;
        float bank=textureLod(mistVolume,uvw,1.).r;
        float mass=smoothstep(.04,.6,bank)*max(0.,4.*height*(1.-height));
        localDepth+=stratus.w*mass*(1.-exp(-max(0.,leave-enter)*.018));
    }
    float farDepth=fogDensity*travel;
    // Integrate the smooth density ramp, then approach the depth cap smoothly.
    float layer=streetHaze*layerWeight;
    float ramp=hazeRange.y-hazeRange.x;
    float t=clamp((travel-hazeRange.x)/ramp,0.,1.);
    float pathLength=ramp*t*t*t*(1.-.5*t)+max(0.,travel-hazeRange.y);
    float depth=layer*hazeOptics.y*(1.-exp(-pathLength*hazeOptics.x/max(hazeOptics.y,1e-5)));
    float visibility=(1.-edge)*exp(-farDepth-localDepth-depth);
    vec3 haze=mix(fogTint,sky,aerial);
    vec3 scatter=volumeLight+sky*.73+mistLight*.018;
    float cloud=1.-exp(-localDepth);
    vec3 veil=mix(haze,scatter,cloud*.8);
    // Keep the dark bases of nearby towers distinct from the distant glow.
    veil*=mix(.7,1.,smoothstep(15.,85.,d));
    // Downward rays pick up diffuse city light in the street canyon.
    float canyon=(1.-smoothstep(mistHeight,60.,P.y))*smoothstep(mistHeight,13.,cameraPosition.y);
    // Limit the scattering path to the portion inside the lower city.
    float path=inversesqrt(1.+d*d/(30.*30.));
    veil+=vec3(.029,.029,.027)*canyon*path*smoothstep(.15,.85,-ray.y);
    c*=exp(-.0014*travel*(1.-smoothstep(80.,200.,abs(cameraPosition.y))));
    if(lightOn>0.){
        vec3 toSurface=P-torchOrigin;
        float dist=max(length(toSurface),.01);
        float cone=smoothstep(torchCutoff,1.,dot(toSurface/dist,facing));
        float fade=max(0.,1.-pow(dist/torchRange,4.));
        c+=torchPower*cone*fade*fade/pow(max(1.,dist),torchFalloff);
    }
    // Sample the local light field once per ray. The surface distance controls
    // transmission, never the location or brightness of the light in the air.
    vec3 localPoint=cameraPosition+ray*(.5*hazeRange.y);
    float district=.5+.5*sin(dot(localPoint.xz,vec2(.019,.022)));
    vec3 bounce=mix(vec3(.061,.006,.074),vec3(.002,.075,.11),district);
    bounce*=smoothstep(-.17,.015,ray.y)*exp(-abs(localPoint.y)*.023)*hazeOptics.z;
    float glow=mix(1.,lowAngle(ray),hazeOptics.w);
    veil+=layer*(hazeScatter*glow+bounce);
    // Let distant streets take on the diffuse sky colour. Keep the aerial
    // palette above the street layer and avoid adding sky glow twice.
    veil=mix(veil,max(veil,sky),min(layer,1.)*(1.-exp(-farDepth)));
    vec3 distant=mix(veil,c,visibility);
    // Ambient scattering is lit by the blue sky. Local emission stays neutral.
    vec3 groundLight=mistLight*(mistEmission+mistAmbient*ambientScale*vec3(.62,.86,1.32));
    return mix(groundLight,distant,exp(-groundDepth));
}

// X adds haze to the sky, Y brings distant surfaces toward the sky.
// At steep upward angles, favour the dark dome over the lit fog so the
// roofs recede without turning the whole sky orange. Keep downward rays intact.
vec2 skylineBlend(vec3 ray,float layer){
    float exposed=1.-layer*lowAngle(ray);
    float steep=smoothstep(.48,.92,abs(ray.y));
    float overhead=ray.y>0.?steep*max(0.,skylineSoftness-1.):0.;
    return exposed*(vec2(.5*min(1.,skylineSoftness)*(1.-steep))+vec2(.25,.75)*overhead);
}

// Pavement traditionally uses the full dome. Above softness one, bring
// that background into the same air as the towers so their bases disappear.
vec3 surfaceFog(vec3 c,vec3 ray,float d,bool pavement,out vec3 sky){
    float layer=streetLayer();
    // Above one, bring the transition closer and carry the same sky glow
    // through the far buildings. Keep the two blend weights complementary.
    float extra=max(0.,skylineSoftness-1.);
    float start=mix(hazeRange.y,hazeRange.x,extra);
    float end=mix(horizonRange.x,hazeRange.y,extra);
    float distant=smoothstep(start,max(start+1.,end),d);
    vec2 blend=skylineBlend(ray,layer);
    float dome=1.-layer*lowAngle(ray)-blend.x;
    float matchSky=pavement?extra:1.;
    sky=air(ray,mix(1.,extra*distant*dome,matchSky));
    vec3 surface=scatterAlong(c,ray,d,sky,layer);
    return mix(surface,sky,distant*blend.y*matchSky);
}

// Material coordinates stay local to the parcel. The air follows the actual
// line of sight to the elevated surface in both cameras.
#ifdef CITY_RELIEF
varying float cityRise;
#endif
vec3 surfaceVector(){
    vec3 v=P-cameraPosition;
    #ifdef CITY_RELIEF
    v.y+=cityRise;
    #endif
    return v;
}

vec3 fog(vec3 c){
    vec3 v=surfaceVector(),sky;
    float d=max(length(v),.001);
    return surfaceFog(c,v/d,d,false,sky);
}

vec3 backdrop(vec3 ray,vec3 tint,float amount){
    float layer=streetLayer();
    // Use the same angular falloff as the low city lights. The aurora
    // and silhouette tint remain visible above the street canyon.
    float weight=layer*lowAngle(ray)+skylineBlend(ray,layer).x;
    vec3 sky=air(ray,1.-weight);
    vec3 raw=mix(sky,tint,amount*(1.-max(0.,skylineSoftness-1.)));
    if(weight<=0.)return raw;
    return mix(raw,scatterAlong(raw,ray,horizonRange.y,sky,layer),weight);
}
