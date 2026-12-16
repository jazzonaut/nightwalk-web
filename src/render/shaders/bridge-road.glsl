// One section through both the level approaches and the elevated span.
vec3 bridgeRoad(float x,float along,float pixel,float halfWidth,float grain,vec3 pigment){
    float d=min(abs(x-.14),abs(x-halfWidth+.4));
    if(mod(along,cycle)<dash)d=min(d,abs(x-halfWidth*.5));
    float aa=max(.001,pixel);
    float line=clamp((.06+.5*aa-d)/aa,0.,min(1.,.12/aa));
    return vec3(.009,.012,.024)*(.7+.6*grain)+pigment*line*.066;
}
