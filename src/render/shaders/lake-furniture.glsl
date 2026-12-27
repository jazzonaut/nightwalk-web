// Wet timber, dark iron, opal lamp glass and cut lily leaves.
uniform sampler2D aggregate,mineral;
uniform float bankEnd;
varying vec3 face,tint,local;
flat in vec3 dimensions;
flat in vec3 surface;
void main(){
    fadeDetail(bankEnd);
    vec3 n=normalize(face);
    vec3 eye=-normalize(surfaceVector());
    vec3 uvw=local*dimensions;
    float seed=surface.y;
    float kind=surface.x;
    vec3 c=tint;
    if(kind==3.){
        // Frosted panes behind the lantern frames.
        c*=.73+.52*cos(local.y*4.)+.06*noise(P.xz*36.+P.y);
    }else if(kind==4.){
        float angle=seed*31.;
        vec2 leaf=mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*local.xz;
        float r=length(leaf);
        if(r>.49 || (leaf.x>0. && abs(leaf.y)<leaf.x*.18))discard;
        float vein=abs(sin(atan(leaf.y,leaf.x+.0001)*9.));
        c*=.59+.68*r+.13*exp(-vein*10.);
    }else{
        bool plank=kind==2.;
        bool wood=kind>0.;
        vec2 board=dimensions.x>max(dimensions.y,dimensions.z)?uvw.xz:
            dimensions.z>dimensions.y?uvw.zx:uvw.yx;
        board.y+=.007*sin(board.x*5.+seed)+seed;
        vec2 grain=board*vec2(.26,5.);
        float rough=texture2D(aggregate,grain).r;
        float streak=noise(board*vec2(4.,118.));
        float grit=texture2D(mineral,P.xz*.42+P.y*.2).b;
        c*=wood?.52+.53*rough+.37*streak:.74+.42*grit;
        float shine=.08;
        if(plank){
            // Recessed fixings over each stringer and a worn bevel at the joint.
            vec2 edge=(.5-abs(local.xz))*dimensions.xz;
            float screw=length(edge-vec2(.18,.045));
            float aa=max(.001,fwidth(screw));
            c*=.55+.45*smoothstep(0.,.012,edge.y);
            c*=1.-.86*(1.-smoothstep(.007,.012+aa,screw))*(1.-smoothstep(.01,.04,aa));
            c*=1.-.57*smoothstep(.31,.5,abs(local.x));
            float falloff=exp(-.71*surface.z-.93*abs(edge.x-.18));
            c+=vec3(.18,.072,.022)*falloff*(.54+rough);
            shine=.2+.27*smoothstep(.44,.67,grit);
        }
        vec3 ray=reflect(-eye,n);
        float fresnel=pow(1.-clamp(dot(n,eye),0.,1.),4.);
        vec3 sky=streetReflection(ray,3.8);
        c*=.43+.4*max(n.y,0.)+.21*max(dot(n,vec3(-.72,.6,.35)),0.);
        c+=min(sky,vec3(.69))*(.022+shine*fresnel);
        c+=vec3(.04,.023,.009)*smoothstep(.56,.98,grit)*max(n.y,0.);
    }
    gl_FragColor=vec4(fog(c),1.);
}