// Two seats per row, viewed through both panes. Keep each pose tied to
// its physical seat when the other rider leaves or the camera changes sides.
flat in float seatsTaken;
vec3 rider(vec3 glass,vec2 p,float seat,float lod,bool farSeat){
    float seed=fract((seat+1.)*(.618034+.037*seat));
    p.y+=.115*(seed-.5);
    p.x+=.072*sin(seat*2.3)*smoothstep(-.4,.04,p.y);
    if(farSeat)p=(p+vec2(.105,.035))*1.09;
    float style=1.53*floor(.5*seat)+2.3*mod(seat,2.);
    vec3 bust=profileAt(p,style,lod+(farSeat?1.:0.));
    vec3 light=vec3(.057,.032,.017)*bust.g+vec3(.035,.052,.074)*bust.b;
    return glass+(farSeat?.52:.76)*(light-glass*bust.r);
}
vec3 passengers(vec3 glass, float row, float side, vec2 p, float footprint) {
    if(seatsTaken==0.)return glass;
    int pair=(int(seatsTaken)>>(2*int(row)))&3;
    if(pair==0)return glass;
    int nearest=side>0.?0:1;
    // 256 texels per 80 cm, with a little diffusion through the glass.
    float lod=max(1.25,log2(max(1.,320.*footprint)));
    if((pair&(1<<(1-nearest)))!=0)
        glass=rider(glass,p,2.*row+float(1-nearest),lod,true);
    if((pair&(1<<nearest))!=0)
        glass=rider(glass,p,2.*row+float(nearest),lod,false);
    return glass;
}
