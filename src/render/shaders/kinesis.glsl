// The physical target projects into screen heights. Its neighbourhood also lights real surfaces.
uniform vec4 tether, kinetics, travel;
uniform vec3 kineticOrigin;
const vec3 jade=vec3(.06,1.,.72);
const vec3 brass=vec3(1.,.56,.14);
const float turnK=6.28318530718;

float ticksK(float phase, float count, float duty){
    float cell=abs(fract(phase*count+.5)-.5);
    return 1.-smoothstep(duty,duty+.05,cell);
}

// Braided arcs from below the frame, with travelling knots of white heat.
vec3 cableLight(vec2 p,vec2 to,float side,float t){
    vec2 start=vec2(side*.42,-.57);
    vec2 d=to-start;
    float len=max(.01,length(d));
    vec2 u=d/len;
    vec2 at=p-start;
    float f=clamp(dot(at,u)/len,0.,1.);
    float y=dot(at,vec2(-u.y,u.x));
    float sweep=sin(3.14159*f);
    float arc=side*sweep*(.046+.016*sin(t*4.+f*16.));
    float env=smoothstep(.0,.13,f)*(1.-smoothstep(.88,1.,f));
    float heat=0.;
    for(int i=0;i<3;i++){
        float phase=float(i)*2.0944+f*10.-5.*t;
        float pulse=.5+.5*cos(phase*2.-f*32.);
        float dist=abs(y-arc-sweep*(.012*sin(phase)+.002*sin(6.*phase+80.*f)));
        heat+=(.38+.62*pulse)*(exp(-dist*680.)+.14*exp(-dist*95.));
    }
    return env*(jade*heat+vec3(.7,1.,.97)*max(0.,heat-.44));
}

vec3 tetherLight(vec3 c,vec2 p,vec3 world,float t){
    vec2 at=(tether.xy-.5)*vec2(optics.x,1.);
    vec2 q=p-at;
    float radius=tether.z;
    float r=length(q)/radius;
    float a=atan(q.y,q.x+.00001)/turnK;
    float burst=kinetics.z;
    float phase=1.-burst;
    float metres=distance(world,kineticOrigin)/tether.w;
    float waves=sin(metres*21.-t*7.)*.5+.5;
    float wash=exp(-metres*metres*.85);
    float rim=exp(-abs(metres-.78)*7.);
    if(kinetics.y>0.){
        c+=jade*(wash*(.1+.2*waves)+rim*.12);
        c+=cableLight(p,at+vec2(.65,-.45)*radius,1.,t);
        c+=cableLight(p,at+vec2(-.65,-.45)*radius,-1.,t);
        // Gyroscope winding up around the silhouette.
        for(int i=0;i<3;i++){
            float angle=float(i)*2.0944+t*.58;
            vec2 v=mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*q/radius;
            float orbit=length(v*vec2(.95,1.52+.22*sin(t+float(i))));
            float side=smoothstep(-.8,.7,v.y);
            float focus=exp(-abs(orbit-1.)*135.)+.13*exp(-abs(orbit-1.)*15.);
            c+=mix(jade,brass,float(i==1))*focus*(.18+.82*side);
        }
        float arc=ticksK(a+t*.055,6.,.27);
        c+=jade*exp(-abs(r-1.11)*165.)*arc;
        c+=brass*exp(-abs(r-1.18)*55.)*ticksK(a-t*.028,60.,.075);
        float lane=floor(32.*a);
        float seed=fract(sin(lane*13.47)*4462.1);
        float spark=fract(t*(.4+seed*.5)+seed);
        c+=mix(brass,jade,seed)*ticksK(a,32.,.046)*exp(-abs(r-1.-.55*spark)*36.)*(1.-spark);
    }
    if(burst>0.){
        float front=kinetics.y>0.?1.+burst*1.6:.4+phase*3.6;
        float rip=abs(r-front);
        float shard=fract(sin(floor(a*116.)*47.16)*3561.94);
        vec3 fire=mix(jade,brass,kinetics.w);
        c+=fire*burst*(.8*exp(-rip*38.)+.26*exp(-rip*5.)+
            .9*exp(-abs(metres-front)*8.)+step(.74,shard)*exp(-abs(r-front*shard)*7.));
    }
    return c;
}

vec3 timeTravel(vec3 base, vec2 p,float t){
    float rewind=travel.y;
    float force=max(travel.x,rewind);
    float a=atan(p.y,p.x+.00001)/turnK;
    float r=length(p);
    float edge=smoothstep(.075,.62,r);
    vec2 shift=(vUv-.5)*edge*force*travel.w;
    vec3 c=base;
    vec3 ink=mix(vec3(.08,.85,1.),vec3(.9,.22,.85),rewind);
    if(travel.w>0.){
        // Draw the colour channels out along the direction of travel.
        vec3 smear=vec3(0.);
        for(int i=1;i<=5;i++)smear+=sampleScene(vUv-shift*float(i)*.047);
        c=mix(c,smear*.2,force*edge*.68);
        c.r=mix(c.r,sampleScene(vUv-shift*.085).r,edge*force);
        c.b=mix(c.b,sampleScene(vUv+shift*.036).b,edge*force);
    }
    float track=floor(a*376.);
    float seed=fract(sin(track*64.724)*8531.86);
    float streak=fract(seed+r*(.9+seed*3.)+t*(rewind*2.-1.)*(1.+seed));
    c+=ink*force*edge*(.1+.9*pow(streak,9.)*seed*seed*travel.w);
    if(rewind>0.){
        // A counter-rotating clock, with a bright track for the remaining history.
        float dial=a-.25+t*.06;
        float index=ticksK(dial,12.,.022);
        float minute=ticksK(dial,60.,.061);
        float marks=(1.-smoothstep(.009,.011,abs(r-.389)))*minute+
            (1.-smoothstep(.022,.024,abs(r-.379)))*index;
        float charge=step(fract(.25-a),travel.z);
        vec3 gold=brass*(marks*.72+exp(-abs(r-.406)*380.)*(.22+charge));
        float teeth=ticksK(a-t*.044,96.,.22);
        gold+=brass*teeth*exp(-abs(r-.436)*170.)*.63;
        float tip=length(p-.4*vec2(sin(turnK*travel.z),cos(turnK*travel.z)));
        gold+=vec3(1.,.84,.56)*exp(-tip*64.)*1.45;
        float column=floor(p.x*134.);
        float scroll=fract(sin(column*33.)*1441.+p.y-t*.65);
        float glyph=step(.24,grain(floor(vec2(p.x*405.,(p.y-t*.65)*290.))));
        vec3 rain=jade*pow(scroll,8.)*glyph*edge;
        c=mix(c,vec3(.08,.035,.16)+vec3(.7,.61,1.)*luminance(c),rewind*.64);
        c+=rewind*(gold+rain*.52*travel.w);
    }
    return c;
}

vec3 kineticColor(vec3 c,vec3 world){
    vec2 p=(vUv-.5)*vec2(optics.x,1.);
    if(tether.z>0.)c=tetherLight(c,p,world,kinetics.x);
    if(travel.x+travel.y>0.)c=timeTravel(c,p,kinetics.x);
    return c;
}
