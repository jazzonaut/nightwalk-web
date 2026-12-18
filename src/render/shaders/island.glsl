// Island ground shading shared by the streamed terrain and the outcrop rocks.
// Expects P (world position), noise() and cameraPosition from the prelude.
// waterY is the river surface height in world metres.

uniform sampler2D aggregate,litter;
uniform vec3 rock,moss;
uniform float waterY;

// Project mineral grain on all faces. Blend rather than switch projections
// at the shoulders of the outcrops.
float stoneGrain(vec3 p,vec3 n){
    vec3 w=n*n;
    w*=w;
    vec3 grain=vec3(texture2D(aggregate,p.zy).r,texture2D(aggregate,p.xz).r,texture2D(aggregate,p.xy).r);
    return dot(grain,w)/max(.001,w.x+w.y+w.z);
}

// Colour of island ground at P with world normal n. cover scales moss and
// lichen growth (0..1), path blends in trail gravel (0..1) and shade darkens
// the ground under the tree canopy (0..1).
vec3 islandSurface(vec3 n,float cover,float path,float shade){
    vec2 uv=P.xz+P.y*vec2(.34,-.46);
    float scale=max(length(dFdx(P)),length(dFdy(P)));
    // Fade the finest marks once a pixel spans more than a few centimetres.
    float fine=1.-smoothstep(.025,.28,scale);
    float grain=stoneGrain(P*.37,n)-.56;
    float grit=texture2D(aggregate,uv*1.53).r-.56;
    float band=noise(uv*.36)+.36*noise(uv*1.2);
    float peat=noise(uv*.84+band)+.4*noise(uv*3.2);
    float tuft=noise(uv*6.4+band*2.)-.5;
    float fleck=noise(uv*18.)*fine;
    float needles=texture2D(litter,uv*.49+tuft*.008).r-.5;
    float height=P.y-waterY;
    // Tilted bedding planes with thin dark cracks between the layers.
    float layer=P.y*3.9+.46*P.x-.26*P.z+band+grain;
    float fault=abs(fract(layer)-.5);
    float split=(1.-smoothstep(.018,.09,fault))*(1.-smoothstep(.025,.24,scale));
    float exposure=clamp(.38+.58*n.y+.36*n.x-.22*n.z,.18,1.26);
    vec3 mineral=rock*(.61+.44*band+1.35*grain+.74*grit)*(1.-.47*split);
    vec3 lichen=mix(moss*vec3(.32,.51,.68),moss*vec3(1.66,1.32,.74),smoothstep(.48,2.,band+peat+tuft*.56));
    lichen*=max(.16,.58+.38*peat+.28*grain+.73*grit+.52*fleck+.47*tuft);
    // Growth favours level ground well above the waterline.
    float growth=smoothstep(.54,.92,n.y+.44*(band-.8)+.28*grain+.45*tuft+.23*grit);
    growth*=smoothstep(.36,1.56,height+grain+.29*band);
    vec3 c=mix(mineral,lichen,growth*cover);
    vec3 gravel=vec3(.095,.081,.079)*(.86+grain+.8*grit+.6*fleck);
    c=mix(c,gravel,path);
    c*=max(.18,1.+needles*1.55);
    c+=vec3(.11,.056,.013)*smoothstep(.18,.4,needles)*growth;
    c*=exposure*(1.-.7*shade);
    // Darken and add a cool sheen to the wet band just above the water.
    float wet=1.-smoothstep(.09,.65,height+grain);
    vec3 view=normalize(cameraPosition-P);
    float sheen=pow(1.-clamp(dot(n,view),0.,1.),4.);
    c*=1.-.54*wet;
    c+=vec3(.032,.077,.105)*(.15+.85*sheen)*(wet+.22*(1.-growth));
    return max(vec3(.001),c);
}
