// Parkour. Project two live rails onto the actual wall, then scatter hot sparks into the slipstream.
// wallMotion = grip, landing impulse, kick impulse, signed side. A zero side is a vertical climb.
uniform vec4 wallMotion;
uniform vec2 wallBank;
// Simulation seconds, approaching edge, rise per metre and gravitational curvature.
uniform vec4 wallArc;
uniform vec3 wallNormal, wallForward, wallFoot, wallStart;
uniform float wallReach;
const vec3 arcBlue=vec3(.035,.72,1.);
const vec3 sun=vec3(1.,.36,.055);

float runHash(float id){
    return fract(sin(id*63.14159+28.75)*15672.31);
}

float runGlow(float d,float w){
    return exp(-abs(d)/w)+.28*exp(-abs(d)/(.19+w));
}

vec3 railLight(vec3 world){
    vec3 surface=world-wallFoot;
    float depth=dot(surface,wallNormal);
    float s=dot(surface,wallForward);
    float mask=(1.-smoothstep(.12,wallReach*.82,abs(depth)))*
        (1.-smoothstep(6.,21.,abs(s)));
    float t=wallArc.x;
    float track=dot(world-wallStart,wallForward);
    vec3 across=cross(wallForward,wallNormal);
    float side=wallMotion.w;
    float y=dot(surface,across);
    // Keep the side rails just above the runner's feet and draw the climb rails vertically.
    // Anchor the illuminated trajectory in the world as the runner rises and descends.
    float height=track*(wallArc.z-wallArc.w*track);
    y-=side*(1.24+height+wallStart.y-wallFoot.y);
    float aa=clamp(.45*fwidth(y),.009,.095);
    if(mask<.001)return vec3(0.);
    y+=.033*sin(track*3.1+t*7.)+.017*sin(track*9.-t*15.);
    float d=abs(y);
    float width=.38+.07*sin(track*1.5-t*6.);
    float wave=fract(.22*track-.74*t);
    float hot=pow(wave,6.);
    float strip=runGlow(d-width,aa+.013);
    float secondary=runGlow(d-width-.1,aa)*step(.25,fract(track*.88));
    float arrow=abs(fract(track*.59+d*.86-t*.92)-.5);
    float end=1.-smoothstep(.20,.29,d);
    vec3 rail=mix(arcBlue,sun,wallArc.y);
    vec3 c=rail*(strip*1.35+secondary*.63+exp(-d*1.8)*.16);
    c+=vec3(.72,1.,1.)*hot*strip;
    c+=sun*end*(.25+1.35*runGlow(arrow,aa+.028))*(.45+.55*wave);
    // A fractured luminous wake, brightest where the feet last pushed off.
    float vein=abs(y-.53*sin(track*2.7+t)-.03*sin(track*45.+t*8.));
    c+=rail*exp(-vein*63.)*exp(-abs(s)*.36);
    // Expanding impact front at the catch, separate from the ring on launch.
    float catchWave=length(vec2(track,y))-(1.-wallMotion.y)*5.;
    c+=rail*runGlow(catchWave,.045+aa)*wallMotion.y;
    float ring=length(vec2(s,y))-(1.-wallMotion.z)*5.;
    c+=sun*runGlow(ring,.065)*wallMotion.z*2.;
    return c*mask;
}

vec3 wallRide(vec3 c,vec3 world){
    float grip=wallMotion.x;
    float kick=wallMotion.z;
    float start=wallMotion.y;
    float side=wallMotion.w;
    float power=max(grip,max(start,kick));
    if(power<=0.)return c;
    c+=railLight(world)*max(grip,kick);

    vec2 p=(vUv-.5)*vec2(optics.x,1.);
    float r=length(p);
    float t=wallArc.x;
    float edge=smoothstep(.12,.7,r);
    float motion=travel.w;
    float a=atan(p.y,p.x+.00001)/turnK;
    float id=floor(a*410.);
    float seed=runHash(id);
    float wake=fract(r*(.86+1.4*seed)-t*(1.+seed*1.6)+seed);
    float burst=max(start*.5,kick);
    float ring=abs(r-(1.-burst)*.92);
    vec3 tint=mix(arcBlue,sun,max(kick,wallArc.y));
    // Refraction only near the rim, so the crosshair remains stationary.
    if(motion>.5){
        vec2 shift=(vUv-.5)*edge*(grip*.026+kick*.104);
        vec3 lens=vec3(sampleScene(vUv-shift*1.23).r,sampleScene(vUv-shift).g,
                       sampleScene(vUv-shift*.64).b);
        c=mix(c,lens,edge*power*.47);
        c+=mix(arcBlue,sun,step(.84,seed))*pow(wake,12.)*seed*edge*(grip*.36+kick*.78);
        c+=tint*(exp(-ring*38.)+.26*exp(-ring*9.))*burst*.9;
    }
    // A pair of braided plasma streams bend around the view on the wall side.
    // The ribbons follow the contacting facade all the way under the camera.
    vec2 floorUV=mat2(wallBank.x,wallBank.y,-wallBank.y,wallBank.x)*p;
    vec2 q=vec2(floorUV.x*side+abs(floorUV.x)*(1.-abs(side)),floorUV.y);
    float u=q.x-.53*q.y;
    float band=smoothstep(.14,.73,u)*(1.-smoothstep(.72,1.24,u));
    float bend=q.y+.46*u+.064+.06*sin(u*7.+t*3.);
    float fibre=.018*sin(u*43.-t*12.)+.006*sin(u*148.+t*35.);
    float ribbon=exp(-abs(bend+fibre)*298.)+.19*exp(-abs(bend)*34.);
    ribbon+=.65*exp(-abs(bend-fibre-.035*sin(u*18.+t*7.))*480.);
    float flare=exp(-abs(bend)*12.-abs(u-.73)*11.);
    c+=(tint*ribbon+vec3(.32,.68,1.)*flare)*band*grip*motion;

    // Thin amber flecks fly outwards in independent angular lanes.
    float lane=floor(a*192.);
    float h=runHash(lane);
    float phase=fract(t*(.92+1.45*h)+h);
    float dist=abs(r-.15-phase*.88);
    float spark=exp(-dist*(42.+h*31.))*ticksK(a,192.,.028);
    float shower=smoothstep(.08,.51,u)*grip+kick;
    c+=mix(sun,vec3(1.,.91,.54),h)*shower*spark*2.4*motion;
    return c;
}
