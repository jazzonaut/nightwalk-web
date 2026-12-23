// Use object-space metres on moving equipment so scratches travel with the paint.
uniform sampler2D aggregate,mineral;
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
    vec4 field=texture2D(mineral,uv/.43);
    float grit=(field.b-.56)*1.3;
    base*=mix(1.,field.a,surfaceWear);
    float streak=texture2D(aggregate,uv*vec2(8.,1.72)).r-.56;
    float wear=surfaceWear*(.71*grit+.45*streak);
    // Fine pitting and vertical rain tracks break up the reflected light.
    vec3 tangent=normalize(cross(abs(n.y)>.8?vec3(0.,0.,1.):vec3(0.,1.,0.),n));
    vec2 slopes=(field.rg-.5)*(.31-.13*gloss);
    vec3 micro=normalize(n+surfaceWear*(slopes.x*tangent+slopes.y*cross(n,tangent)));
    vec3 r=reflect(-eye,micro);
    float edge=pow(1.-clamp(dot(n,eye),0.,1.),4.);
    float shine=clamp(gloss+.48*damp+.28*wear,0.,1.);
    float roughness=clamp(1.-shine+.58*grit,.08,1.);
    vec3 reflected=streetReflection(r,1.55+4.5*roughness);
    vec3 sky=vec3(.059,.116,.22)*(.17+max(0.,r.y));
    vec3 fresnel=mix(vec3(.052)+.27*base,vec3(.87),edge);
    // Chips expose dark primer and oxidation collects in the low streaks.
    float chips=surfaceWear*smoothstep(.22,.37,grit-streak*.54);
    float oxide=surfaceWear*smoothstep(.19,.38,streak+.52*grit);
    base=mix(base,base.bgr*vec3(.32,.27,.18),chips);
    base=mix(base,vec3(.115,.037,.013),.53*oxide);
    vec3 coat=reflected*(fresnel+shine*.19)+sky*(.11+.72*edge+.22*damp);
    return base*max(.28,1.+wear-.21*damp)+coat*shine;
}
