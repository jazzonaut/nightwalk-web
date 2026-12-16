// Use object-space metres on moving equipment so scratches travel with the paint.
uniform sampler2D aggregate;
uniform float baseWetness,surfaceWear,textureSpan;
// Aged yellow brass. Blue-green oxidation interrupts polished highlights.
vec3 foundryBrass(vec2 metres,vec3 n,vec3 eye){
    float tarnish=texture2D(aggregate,metres/textureSpan*2.6).r;
    vec3 r=reflect(-eye,n);
    float gleam=pow(max(0.,1.-abs(r.y-.23)),8.);
    vec3 metal=vec3(.49,.208,.057)*(.62+.34*n.y+.34*tarnish);
    metal+=vec3(.63,.354,.128)*gleam;
    return mix(metal,vec3(.033,.102,.095),surfaceWear*smoothstep(.61,.78,tarnish));
}
vec2 faceMetres(vec3 p,vec3 n){
    vec3 a=abs(n);
    return a.y>max(a.x,a.z)?p.xz:vec2(a.x>a.z?p.z:p.x,p.y);
}
vec3 finishSurface(vec3 base,vec3 n,vec3 eye,vec2 metres,float gloss,float exposure){
    float damp=clamp(baseWetness*exposure,0.,1.)*smoothstep(-.6,.8,n.y+.46);
    vec2 uv=metres/textureSpan;
    float grit=texture2D(aggregate,uv*3.).r-.56;
    float streak=texture2D(aggregate,uv*vec2(7.,.68)).r-.56;
    float wear=surfaceWear*(grit+.8*streak);
    vec3 r=reflect(-eye,n);
    float edge=pow(1.-clamp(dot(n,eye),0.,1.),4.);
    float shine=clamp(gloss+.48*damp+.28*wear,0.,1.);
    float horizon=pow(max(0.,1.-abs(r.y-.1+wear*.07)),14.);
    vec3 sky=vec3(.075,.13,.24)*(.22+max(0.,r.y));
    vec3 bounce=mix(vec3(.16,.035,.091),vec3(.015,.126,.16),.5+.5*r.x);
    // Chips expose dark primer and oxidation collects in the low streaks.
    float chips=surfaceWear*smoothstep(.22,.37,grit-streak*.54);
    float oxide=surfaceWear*smoothstep(.19,.38,streak+.52*grit);
    base=mix(base,base.bgr*vec3(.32,.27,.18),chips);
    base=mix(base,vec3(.115,.037,.013),.53*oxide);
    return base*max(.28,1.+wear*1.31-.17*damp)+(sky+bounce*horizon)*shine*(.15+.85*edge+.32*damp);
}
