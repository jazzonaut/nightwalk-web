// Side-view bust centred on the head. Each tile covers 80 cm square.
// Keep mip footprints inside the selected portrait, including distant panes.
uniform sampler2D profiles;
vec3 profileAt(vec2 metres,float style,float lod){
    vec2 uv=metres/.8+vec2(.5,.70);
    if(abs(uv.x-.5)>.46||uv.y>1.)return vec3(0.);
    float level=clamp(lod,0.,4.);
    vec2 tile=vec2(mod(floor(style),4.),0.);
    return textureLod(profiles,(tile+vec2(0.,6.)+clamp(uv,.04,.96))/vec2(6.,7.),level).rgb;
}
