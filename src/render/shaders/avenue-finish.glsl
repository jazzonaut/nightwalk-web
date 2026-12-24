// Relieved bronze, kiln-fired tile and lacquer on street-facing shops.
// The wet street probe provides the broad reflected light. The narrow lobes
// pick out the brass edges facing the upper windows and canopy.
vec3 avenueFinish(float kind,vec3 paint,vec3 n,vec3 v,vec3 light,vec2 metres){
    vec3 r=reflect(-v,n);
    float rim=pow(1.-clamp(dot(n,v),0.,1.),3.);
    vec2 uv=metres/textureSpan;
    float grain=texture2D(aggregate,uv*vec2(4.,1.4)).r;
    float polish=1.-surfaceWear*smoothstep(.57,.84,grain);
    float gleam=pow(max(0.,1.-abs(r.y-.27)),10.);
    vec3 bounce=cafeSpill(n);
    // Accumulation follows rain paths, foot splash and the actual material grain.
    vec2 wall=vec2(P.x+P.z,P.y);
    float runs=texture2D(aggregate,wall*vec2(.73,.043)).r;
    float grit=texture2D(mineral,wall*.68).b;
    float damp=1.-smoothstep(.15,.98,P.y+.32*(grain-.5));
    float track=smoothstep(.57,.74,.72*runs+.28*grain);
    float scuff=smoothstep(.57,.73,.45*grit+.35*grain+.2*runs+.075*damp);
    float soil=surfaceWear*clamp(.65*damp+.58*track+.31*scuff,0.,1.);
    polish*=1.-soil;
    if(kind==9.){
        return paint*(1.-soil)*(.57+.43*abs(dot(n,v)));
    }
    if(kind==5.){
        vec3 alloy=foundryBrass(metres,n,v);
        vec3 glint=streetReflection(r,2.4)*vec3(1.,.72,.44);
        float edge=pow(max(0.,dot(r,normalize(vec3(.48,.75,.49)))),18.);
        vec3 metal=.36*light+alloy*(.035+.29*paint)+paint*(glint*.81+
          vec3(1.,.78,.53)*(.06+polish*(.9*edge+.39*rim+.26*gleam)))+bounce*(.07+.56*paint);
        vec3 oxide=mix(vec3(.066,.031,.015),vec3(.024,.068,.058),smoothstep(.47,.68,runs));
        return mix(metal,oxide,soil*.83);
    }
    if(kind==6.){
        // Frosted fluting darkens towards the metal leading.
        float flute=.92+.08*cos(94.*(metres.x+.12*grain));
        return paint*(.08+.92*pow(max(0.,dot(n,v)),1.6))*flute+rim*vec3(.09,.074,.048);
    }
    if(kind==7.){
        vec2 st=metres*vec2(1.42,3.8);
        vec2 width=max(fwidth(st),vec2(.001));
        vec2 dist=abs(fract(st)-.5);
        vec2 seam=1.-smoothstep(vec2(.013)-width,.013+width,dist);
        float joint=max(seam.x,seam.y)*(1.-smoothstep(.06,.32,max(width.x,width.y)));
        float glaze=.55+.34*hash(floor(st))+.38*grain;
        vec3 enamel=light*.33+paint*glaze*(.42+.32*n.y);
        enamel+=streetReflection(r,3.)*(.14+.52*rim)*polish;
        float chip=surfaceWear*smoothstep(.59,.7,grit+.12*track)*smoothstep(.39,.5,max(dist.x,dist.y));
        enamel=mix(enamel,vec3(.083,.066,.048)*(.37+grain),chip);
        return (enamel+.14*bounce+vec3(.032,.051,.056)*gleam)*(1.-.62*joint)*(1.-.65*soil);
    }
    // Quarter-sawn boards run vertically on screens and along the shop soffit.
    vec2 wood=abs(n.y)>.6?metres.yx:metres;
    float streak=texture2D(aggregate,wood*vec2(2.6,.087)).r;
    float fibre=.5+.5*sin(wood.x*237.+streak*14.);
    vec3 timber=mix(paint,vec3(.21,.138,.074),surfaceWear*scuff*.57);
    return (.28*light+timber*(.27+.76*streak+.26*fibre)*(.58+2.*bounce))*(1.-.72*soil)+
        vec3(.12,.052,.022)*polish*(.54*gleam+rim);
}
