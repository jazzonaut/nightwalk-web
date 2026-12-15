// Godot's zipline_cable.gdshader shifts cyan toward blue at grazing angles.
uniform float emission;
varying vec3 N,E,highlight;
void main(){
    float edge=1.-abs(dot(normalize(N),normalize(E)));
    float hue=.5+.16*edge;
    vec3 rgb=clamp(abs(mod(hue*6.+vec3(0.,4.,2.),6.)-3.)-1.,0.,1.);
    vec3 tint=mix(vec3(1.),rgb,.8)*(.5+.3*edge);
    gl_FragColor=vec4(highlight.r>0.?highlight*2.:tint*emission,1.);
}
