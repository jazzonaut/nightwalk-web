// Filtered rock relief in world metres. Use the same tiling on steep cuts and soft slopes.
uniform sampler2D ridgeStone;
vec3 ridgeFinish(vec3 base,vec3 n,float path,float grain){
 vec3 w=n*n;
 w*=w;
 w/=max(.001,w.x+w.y+w.z);
 vec3 q=P*.31;
 vec4 x=texture2D(ridgeStone,q.zy);
 vec4 y=texture2D(ridgeStone,q.xz);
 vec4 z=texture2D(ridgeStone,q.xy);
 vec4 rockSample=x*w.x+y*w.y+z*w.z;
 vec3 micro=vec3(0.,x.g-.5,x.r-.5)*w.x+vec3(y.r-.5,0.,y.g-.5)*w.y+
   vec3(z.r-.5,z.g-.5,0.)*w.z;
 vec3 normal=normalize(n+micro*1.35);
 vec3 eye=normalize(cameraPosition-P);
 vec3 sky=normalize(vec3(-.48,.65,.56));
 float sun=max(0.,dot(normal,sky));
 float sheen=pow(max(0.,dot(normal,normalize(eye+sky))),18.);
 vec2 uv=P.xz+P.y*vec2(.31,-.57);
 vec4 small=texture2D(ridgeStone,mat2(.8,.6,-.6,.8)*uv*1.65);
 float damp=1.-smoothstep(.15,.83,rockSample.b+.38*(grain-.5));
 float mossy=smoothstep(.35,.91,n.y+.42*(grain-.52)+.34*(small.b-.5)+.28*damp);
 vec3 mineral=mix(vec3(.033,.039,.068),vec3(.17,.148,.156),rockSample.b);
 vec3 growth=mix(vec3(.011,.046,.039),vec3(.128,.187,.066),smoothstep(.35,.85,grain+.25*small.b));
 vec3 soil=mix(mineral,growth,mossy);
 vec3 c=mix(base,soil,.66)*(.65+.9*sun)*(.5+small.b);
 c*=mix(.19,1.,rockSample.a)*(.56+.44*small.a);
 c+=vec3(.16,.27,.39)*sheen*(.18+damp)*(1.-mossy*.75);
 return mix(c,base*(.53+.67*small.b+.2*rockSample.b),path);
}
