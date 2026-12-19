// Work in chassis space so window fittings, tyres and wheel castings follow the motor.
vec3 saloon(vec3 base,float h){
    float aa=max(.002,fwidth(local.z));
    float row=abs(fract((local.z+3.96)/.78)-.5);
    float upright=1.-smoothstep(.011,.019+aa,abs(row-.475));
    float rail=1.-smoothstep(.005,.012+aa,abs(h-.74));
    float strap=1.-smoothstep(.006,.01+aa,abs(length(vec2(row-.26,(h-.62)*1.75))-.069));
    float tether=step(.62,h)*step(h,.74)*(1.-smoothstep(.008,.014+aa,abs(row-.26)));
    float back=(1.-smoothstep(.24,.32,row))*(1.-smoothstep(.25,.32,h+.39*row*row));
    float ceiling=smoothstep(.64,.96,h);
    vec3 glow=mix(vec3(.014,.06,.084),vec3(.28,.168,.067),ceiling);
    glow+=vec3(.105,.079,.041)*exp(-48.*abs(h-.82));
    glow*=.39+.61*smoothstep(.04,.15,h);
    glow=mix(glow,vec3(.027,.045,.061),back);
    glow=mix(glow,vec3(.36,.216,.083),max(rail,upright)*.87);
    glow*=1.-.87*max(strap,tether);
    return base+glow*(1.-smoothstep(.03,.19,aa));
}

vec3 cabinTrim(vec3 base,vec2 body,float h){
    // A dark dash, two rows of headrests and a thin reflected instrument strip.
    float coord=abs(body.y)>.9?body.x:body.y;
    float row=abs(abs(coord)-.36);
    float head=1.-smoothstep(.147,.193,length(vec2(row,(h-.49)*.97)));
    float seat=(1.-smoothstep(.21,.28,row))*(1.-smoothstep(.34,.42,h));
    float support=(1.-smoothstep(.028,.043,row))*step(h,.49);
    // Tall cabs have a deep dashboard, a central seal and a high sun blind.
    if(local.y>1.15&&body.y>.82){
        float mid=1.-smoothstep(.009,.022,abs(body.x));
        float dash=1.-smoothstep(.14,.2,h);
        float blind=smoothstep(.82,.86,h);
        vec3 cabin=vec3(.025,.049,.076)*(.4+.6*h);
        cabin+=vec3(.31,.17,.051)*exp(-86.*abs(h-.802));
        cabin+=vec3(.07,.25,.29)*exp(-145.*abs(h-.137))*step(.24,abs(body.x));
        return base*(1.-.47*mid)+cabin*(1.-.82*max(mid,max(dash,blind)));
    }
    vec3 light=vec3(.071,.088,.114)*smoothstep(.12,.92,h);
    light+=vec3(.092,.062,.032)*exp(-28.*abs(h-.87));
    light*=1.-.79*max(head,max(support,seat));
    light+=vec3(.018,.107,.12)*exp(-95.*abs(h-.116));
    return base+light;
}

vec3 wheelFinish(vec3 base){
    vec2 q=(local.yz-uvSign)/max(.001,uvSign.x);
    float r=length(q);
    float aa=max(fwidth(r),.002);
    float a=atan(q.y,q.x+.00001);
    float detail=1.-smoothstep(.04,.16,aa);
    vec3 c=base;
    if(r>.68){
        float shoulder=smoothstep(.86,.99,r);
        float tread=sin(52.*a+28.*r+29.*abs(local.x));
        float line=1.-smoothstep(.005,.011+aa,abs(r-.778));
        c+=vec3(.051,.059,.072)*detail*(.28+line*.54+shoulder*tread*.25);
        c*=1.-.51*detail*shoulder*smoothstep(.47,.75,tread);
    }else{
        float ring=1.-smoothstep(.006,.016+aa,abs(r-.595));
        float lug=length(vec2(r-.133,fract(a*6./6.283185+.5)*.137-.0685));
        float bolt=1.-smoothstep(.016,.029+aa,lug);
        float shine=.45+.55*pow(abs(cos(a+.75)),2.);
        c+=detail*(vec3(.25,.31,.35)*ring*shine+vec3(.44,.33,.18)*bolt);
        c+=vec3(.18,.22,.29)*(1.-smoothstep(.056,.076+aa,r));
    }
    return c;
}
