// Glazed brick lining, porcelain ribs and individually illuminated enamel letters.
uniform sampler2D enamel,ridgeStone;
uniform float bankEnd;
varying vec3 local,face;
flat in vec3 panel;

vec3 atlas(float row,vec2 uv){
 return texture2D(enamel,vec2(.006+.988*uv.x,1.-(row+.018+.964*(1.-uv.y))/8.)).rgb;
}

void main(){
 fadeDetail(bankEnd);
 float theme=panel.g;
 vec3 lamp=theme<.5?vec3(.18,1.15,1.25):theme<1.5?vec3(1.55,.57,.17):vec3(1.1,.29,.45);
 vec3 bronze=vec3(.33,.145,.041);
 vec3 enamelBase=vec3(.014,.028,.05);
 vec3 col=enamelBase;
 float u=local.x+.5;
 if(panel.r==3.){
   vec2 st=local.xy*vec2(3.12,1.12);
   vec2 q=vec2(abs(st.x)-.72,st.y);
   float r=length(q);
   if(abs(face.z)>.5){
     col=mix(vec3(.06,.075,.092),enamelBase,step(max(abs(st.x)/1.51,abs(st.y)/.51),1.));
     if(r<.495){
       float a=atan(q.y,q.x)+time*sign(st.x)*1.4+r*1.7;
       col=mix(vec3(.006,.009,.017),vec3(.11,.15,.17),smoothstep(.0,.25,sin(a*7.)));
       if(r<.115||r>.43)col=bronze*.54;
       if(r>.47)col=lamp*.4;
       col*=.8+.2*cos(st.y*111.);
     }else if(abs(st.x)>.215&&abs(st.x)<1.33&&abs(st.y)<.44){
       col+=vec3(.065)*smoothstep(.5,.8,sin(st.y*88.));
     }
   }
 }else if(panel.r==2.){
   if(abs(face.x)>.5){
     vec2 st=vec2(.5-sign(face.x)*local.z,.5+local.y);
     col=atlas(theme+panel.b,st)*vec3(2.4,2.,1.7);
     col+=bronze*.13;
   }
 }else{
   bool roof=panel.r==1.;
   vec2 q=vec2(P.x,roof?local.y:P.y);
   vec2 tile=q*(roof?vec2(1.8,2.):vec2(3.2,6.4));
   if(!roof)tile.x+=.5*mod(floor(tile.y),2.);
   vec2 edge=abs(fract(tile)-.5);
   vec2 aa=min(vec2(.4),fwidth(tile)*.55);
   vec2 joint=smoothstep(.454-aa,.49+aa,edge);
   float grain=texture2D(ridgeStone,q*.26).b;
   float wet=texture2D(ridgeStone,q*vec2(.66,.092)).r;
   float centre=abs(2.*u-1.);
   vec3 base=mix(enamelBase,vec3(.124,.183,.208),.42+.4*grain);
   if(roof){
     float v=abs(local.y);
     base*=.43+.4*grain;
     base+=lamp*(.11*exp(-abs(v-2.7)*1.3)+.038);
     base+=bronze*.36*step(3.65,v)*step(v,4.);
     base*=1.-.52*smoothstep(.93,1.,centre);
   }else{
     float h=P.y;
     float strip=abs(h-3.45);
     base*=.5+.47*wet;
     base+=lamp*(.32*exp(-2.*strip)+.16*exp(-abs(h-.64)*3.));
     base+=vec3(.33,.18,.07)*exp(-abs(h-5.7)*1.7);
     if(h<.84)base*=.32;
     if(h>.99&&h<2.58){
       vec2 st=vec2(face.z>0.?u:1.-u,(h-.99)/1.59);
       base=atlas(6.+panel.b,st)*(.39+.35*grain);
       base+=lamp*.022;
     }
     if(abs(h-2.88)<.092||abs(h-5.45)<.12)base=lamp*.21;
     base*=1.-.65*smoothstep(.78,1.,centre);
     base*=.62+.38*smoothstep(.1,.9,h);
   }
   col=base*mix(1.,.51,max(joint.x,joint.y))*(.74+.46*grain);
 }
 gl_FragColor=vec4(fog(col),1.);
}