// Integrate premultiplied in-scattering and opacity in two disjoint altitude bands.
varying vec2 vUv;
uniform sampler2D sceneDepth,weatherField;
uniform highp sampler3D mistVolume,cloudNoise;
uniform mat4 inverseLens;
uniform mat3 eyeBasis;
uniform vec3 physicalEye,shadowLight,stormDirection,boltLight,fogTint,mistLight;
uniform vec4 fieldGrid,optics,stratus;
uniform float time,rainFilm,flash,flashPower,volumeDensity,volumeRange;
uniform vec2 cityWind;

vec2 drift;
vec3 strike;
float phase;
void scatter(inout vec4 air,vec3 source,float depth){
    float opacity=(1.-air.a)*(1.-exp(-depth));
    air+=opacity*vec4(source,1.);
}

// Rotate each octave separately. A slow weather front controls where cloud
// banks form, how high their bases sit and how far their tops build up.
vec3 noiseAt(vec3 p){
    vec3 size=vec3(textureSize(cloudNoise,0));
    vec3 f=fract(p);
    return textureLod(cloudNoise,(floor(p)+f*f*(3.-2.*f)+.5)/size,0.).rgb;
}
float cloud(vec3 p){
    float h=(p.y-stratus.x)/(stratus.y-stratus.x);
    vec2 wind=p.xz-drift+vec2(12.,-7.)*(h-.5);
    vec2 axis=mat2(.8,.6,-.6,.8)*wind;
    vec3 front=noiseAt(vec3(axis/142.,time*.002));
    vec3 q=vec3(wind/42.,h*1.94)+1.2*front;
    vec3 billow=noiseAt(q);
    vec3 curl=mat3(.36,.48,-.8,-.8,.60,0.,.48,.64,.60)*(q*2.35)+billow*.68;
    vec3 detail=noiseAt(curl);
    float base=.05+.28*front.g+.08*(detail.y-.5);
    float top=.61+.33*billow.g+.18*(detail.z-.5);
    float profile=smoothstep(base,base+.17,h)*(1.-smoothstep(top-.32,top,h));
    float density=.48*billow.x+.31*front.x+.21*detail.x+.25*(stratus.w-.5);
    float erosion=noiseAt(curl*2.83+detail+vec3(drift*.01,0.)).z;
    return profile*smoothstep(.32,.61,density+.17*(erosion-.5)-.12*(1.-profile));
}

vec4 clouds(vec3 ray,float start,float end){
    vec4 air=vec4(0.);
    if(start>=end||stratus.w<=0.)return air;
    // Keep sample spacing independent of occluder distance at roof silhouettes.
    float ds=min(2.*volumeRange,(stratus.y-stratus.x)/max(.001,abs(ray.y)))/float(CLOUD_STEPS);
    for(int i=0;i<CLOUD_STEPS;i++){
        float t=start+float(i)*ds;
        if(t>=end||air.a>.995)break;
        float len=min(ds,end-t);
        vec3 p=physicalEye+ray*(t+.5*len);
        float mass=cloud(p);
        if(mass<.002)continue;
        float h=(p.y-stratus.x)/(stratus.y-stratus.x);
        float sun=exp(-3.2*cloud(p+shadowLight*12.)-1.6*mass);
        vec3 light=mix(vec3(.085,.044,.069),vec3(.043,.061,.118),h);
        light+=vec3(.23,.23,.33)*sun*phase*(.34+1.36*h*h)+strike*(.3+sun);
        scatter(air,light,mass*len*optics.x*stratus.w);
    }
    // Extinguish distant detail into the same horizon haze as the skyline.
    return air*(1.-smoothstep(volumeRange,volumeRange*3.,start));
}

vec4 streets(vec3 ray,float start,float end){
    vec4 air=vec4(0.);
    if(start>=end||volumeDensity<=0.)return air;
    for(int i=0;i<FOG_STEPS;i++){
        float u=float(i)/float(FOG_STEPS);
        float t=start+volumeRange*u*u;
        if(t>=end)break;
        float len=min(end-t,volumeRange*(2.*u+1./float(FOG_STEPS))/float(FOG_STEPS));
        // Nearby mist and lamp shafts already resolve the first street bay.
        float distanceAlongRay=t+.5*len;
        float takeover=smoothstep(optics.w,4.*optics.w,distanceAlongRay);
        if(takeover<=0.)continue;
        vec3 p=physicalEye+ray*distanceAlongRay;
        vec2 uv=(p.xz-fieldGrid.xy)*fieldGrid.z;
        vec4 site=textureLod(weatherField,uv,0.);
        float edge=length(p.xz-physicalEye.xz)*fieldGrid.z;
        float nearCity=1.-smoothstep(.28,.395,edge);
        float h=max(0.,p.y-site.r*nearCity);
        float cover=max(site.b,site.g);
        if(t<volumeRange)cover=max(cover,roofAt(p.xz));
        float open=1.-nearCity*step(p.y,cover);
        // Sample along the light path so roofs cast shadows into adjacent air.
        vec3 sunPoint=p+shadowLight*17.;
        vec3 roof=textureLod(weatherField,uv+shadowLight.xz*17.*fieldGrid.z,0.).rgb;
        float lit=open*(1.-nearCity*smoothstep(-2.,2.,max(roof.g,roof.b)-sunPoint.y));
        vec2 wind=p.xz-drift;
        float bank=textureLod(mistVolume,vec3(wind.x/120.,h/40.,wind.y/120.),.8).r;
        vec2 sheet=(wind+cityWind*.12*h)/68.;
        float shower=textureLod(mistVolume,vec3(sheet.x,h/max(.01,stratus.x),sheet.y),.6).r;
        float rain=rainFilm*open*smoothstep(.49,.81,shower);
        float fog=smoothstep(.24,.76,bank)*exp(-h/23.)*mix(.12,1.,open);
        vec3 light=fogTint+mistLight*.2+lit*(vec3(.067,.08,.14)*phase+strike);
        float dy=(h-optics.w)/optics.w;
        light+=vec3(.76,.32,.115)*site.a*nearCity*exp(-3.*dy*dy);
        scatter(air,light,takeover*len*volumeDensity*optics.y*(fog+.44*rain));
    }
    return air;
}

void main(){
    vec4 local=inverseLens*vec4(vUv*2.-1.,texture2D(sceneDepth,vUv).r*2.-1.,1.);
    vec3 ray=eyeBasis*normalize(local.xyz);
    float limit=length(local.xyz)/local.w;
    drift=time*stratus.z*cityWind/max(.001,length(cityWind));
    float g=optics.z;
    phase=(1.-g*g)*pow(max(.01,1.+g*g-2.*g*dot(ray,shadowLight)),-1.5);
    strike=boltLight*flash*flashPower*(.02+.18*pow(max(0.,dot(ray,stormDirection)),6.));
    float vertical=abs(ray.y)<.00001?.00001:ray.y;
    vec2 cuts=(stratus.xy-physicalEye.y)/vertical;
    vec4 high=clouds(ray,max(0.,min(cuts.x,cuts.y)),min(limit,max(cuts.x,cuts.y)));
    high*=smoothstep(0.,2.*optics.w,limit);
    vec4 low=streets(ray,vertical>0.?0.:max(0.,cuts.x),vertical>0.?min(limit,cuts.x):limit);
    gl_FragColor=vertical>0.?low+(1.-low.a)*high:high+(1.-high.a)*low;
}
