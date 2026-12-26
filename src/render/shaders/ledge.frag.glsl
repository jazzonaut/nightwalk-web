// Blackened brass frame around a luminous, segmented glass walkway.
varying vec3 local, face;
varying float phase;
uniform float clockTime;
void main(){
    vec2 uv=abs(face.y)>.5?local.xz:vec2(abs(face.x)>.5?local.z:local.x,local.y);
    vec2 tiles=abs(face.y)>.5?vec2(8.,6.):vec2(12.,1.);
    vec2 dist=abs(uv-.5);
    vec2 frame=.5-dist;
    float edge=min(frame.x,frame.y);
    vec2 cell=abs(fract(uv*tiles)-.5);
    float seam=max(cell.x,cell.y);
    vec3 mint=vec3(.035,1.,.61);
    vec3 amber=vec3(1.,.38,.036);
    float wave=.5+.5*cos(local.z*12.-clockTime*4.);
    vec3 c=vec3(.013,.042,.053)+mint*.07*wave;
    c+=vec3(.23,.095,.044)*step(.43,seam);
    c+=mint*(.6+wave)*smoothstep(.475,.5,seam);
    if(abs(face.y)>.5){
        float arrow=abs(fract((uv.y+dist.x*.58)*4.-clockTime*.5)-.5);
        c+=mint*step(dist.x,.18)*(1.-smoothstep(.025,.055,arrow))*.9;
        if(edge<.055)c=vec3(.16,.063,.029)+amber*exp(-abs(edge-.021)*320.)*3.;
    }else{
        float stripe=step(.51,fract(uv.x*24.+uv.y*.6));
        c=vec3(.028,.023,.024)+stripe*amber*.32;
        c+=mint*exp(-abs(dist.y-.31)*26.)*3.5;
        c+=amber*exp(-abs(dist.y-.45)*45.)*1.7;
    }
    c+=(1.-phase)*mint*(.08+1.6*pow(local.z,5.));
    gl_FragColor=vec4(c,1.);
}
