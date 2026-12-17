// Nightwalk's window_lit.gdshader uses a shared seed per tower and
// StableHash(building, floor, window, face) for each window's UV2.x.
uniform vec3 windowWarm, windowCool, accentPink, accentCyan;
uniform vec4 windowChances;
uniform float windowEmission;

float windowHash(vec2 p){
    vec3 v=fract(p.xyx*.1031);
    v+=dot(v,v.yzx+33.33);
    return fract((v.x+v.y)*v.z);
}

vec3 windowLight(float seed,float variation,vec3 district,float strength){
    float p=fract((seed*7.31+.5)*.1031);
    p*=p+33.33;
    float warmBias=fract(p*(p+p))<.45?.75:.25;
    float accent=windowHash(vec2(seed*13.7,variation*17.3));
    vec3 light;
    if(accent<windowChances.w)
        // Accent rooms echo the district. Ordinary room lamps retain their own colour.
        light=1.3*mix(accent<.5*windowChances.w?accentPink:accentCyan,district,.55*strength);
    else
        light=windowHash(vec2(seed*5.3,variation*11.7))<warmBias?windowWarm:1.1*windowCool;
    float roll=windowHash(vec2(variation*100.,seed*50.));
    float transmission=roll<windowChances.x?.15:roll<windowChances.y?.4:roll<windowChances.z?.6:1.;
    return light*transmission;
}
