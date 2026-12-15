uniform sampler2D shops;

// Each row contains two 3:1 elevations. Mirror the coordinate frame on
// X-facing walls so lettering always reads from outside the building.
vec3 shopfront(float u,float width,float height,uint seed,vec3 normal){
    float bays=max(1.,floor(width/shopBayWidth+.5));
    float x=(normal.x!=0.?width-u:u)*bays/width;
    vec2 st=vec2(x,(height-shopBase)/(shopTop-shopBase));
    vec2 footprint=fwidth(st);
    uint face=normal.x>0.?0u:normal.x<0.?1u:normal.z>0.?2u:3u;
    uint code=(seed>>6u)^(face*2654435761u);
    uint tile=((code>>8u)+uint(floor(x))*(3u+2u*(code%2u)))%8u;
    // Narrow access walls and some entire buildings are service entrances.
    if(width<retailWidth||seed%5u==0u)tile=3u+4u*(tile%2u);
    vec2 offset=vec2(tile%2u,3u-tile/2u);
    float lod=clamp(log2(max(1.,max(footprint.x*768.,footprint.y*256.))),0.,5.);
    vec2 pad=exp2(ceil(lod))/vec2(768.,256.);
    vec2 local=clamp(vec2(fract(x),st.y),pad,1.-pad);
    vec3 texel=textureLod(shops,(offset+local)*vec2(.5,.25),lod).rgb;
    float power=mix(shopBrightness.x,shopBrightness.y,float((code>>16u)%11u)*.1);
    return texel*power*(.42+2.8*max(texel.r,max(texel.g,texel.b)));
}

vec3 trimColor(float seed){
    return seed<.32?vec3(.015,.66,1.):seed<.58?vec3(1.,.025,.26):
           seed<.8?vec3(.43,.11,1.):vec3(1.,.27,.045);
}

// Filter thin light strips across their projected footprint.
float strip(float d,float radius,float pixel){
    return clamp((radius+.5*pixel-abs(d))/pixel,0.,min(1.,2.*radius/pixel));
}
