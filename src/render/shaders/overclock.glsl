// Time dilation in display space. The central aim point is kept optically stable.
// x = focus, y = tracking, z = launch/return envelope, w = real flight seconds.
uniform vec4 dilation;
uniform vec2 optics; // aspect, wetness

// Staggered refractive beads expand away from the flight axis. Each layer travels at a
// different depth. One cell lookup per layer avoids a screen-wide particle search.
vec3 droplets(vec3 color,vec2 p,float density,float depth){
    float age=dilation.w*depth;
    float phase=fract(age);
    float spread=exp2(phase*2.);
    vec2 cell=p*density/spread;
    cell+=vec2(8.,time*.38)+floor(age)*13.;
    vec2 id=floor(cell);
    vec2 rand=fract(sin(vec2(dot(id,vec2(17.,53.)),dot(id,vec2(41.,91.))))*4627.);
    vec2 q=fract(cell)-.25-rand*.5;
    vec2 radial=normalize(p+.00001);
    float stretch=1.+dilation.y*5.*length(p);
    q-=radial*dot(q,radial)*(1.-1./stretch);
    q.y*=.82;
    q/=.019+.049*rand.x*rand.x;
    float d=length(q);
    if(d>1.||rand.y<.44)return color;
    float life=mix(1.,smoothstep(0.,.17,phase)*(1.-smoothstep(.75,1.,phase)),dilation.y);
    float visible=(1.-smoothstep(.7,1.,d))*life*optics.y*smoothstep(.05,.22,length(p));
    vec3 lens=sampleScene(vUv-q*.014)+vec3(.045,.12,.16);
    lens+=vec3(.38,.83,1.)*pow(d,3.);
    lens+=vec3(1.)*(1.-smoothstep(.04,.29,length(q-vec2(-.32,.36))));
    return mix(color,lens,visible*.86);
}

vec3 timeLens(vec3 base){
    vec2 uv=vUv-.5;
    vec2 p=uv*vec2(optics.x,1.);
    float radius=length(p);
    float travel=dilation.y;
    float pulse=dilation.z;
    float weight=max(dilation.x,travel);
    float edge=smoothstep(.1,.72,radius);
    // An expanding shock front and separated colour fringes at the outer edge.
    float wave=exp(-abs(radius-(1.-pulse)*.86)*32.)*pulse;
    vec2 bend=uv*(.026*wave+.009*edge*weight);
    vec3 c=base;
    c.r=sampleScene(vUv-bend).r;
    c.b=sampleScene(vUv+bend).b;
    if(travel>0.||pulse>0.){
      vec2 stride=uv*(.021*travel+.04*pulse)*edge;
      for(int i=1;i<=5;i++)c+=sampleScene(vUv-stride*float(i));
      c/=6.;
    }
    vec3 cold=mix(vec3(luminance(c)),c,.74)*vec3(.76,1.12,1.35);
    c=mix(c,cold,weight*(1.-smoothstep(.32,.85,c.r)));
    c+=vec3(.04,.36,.51)*edge*weight*(.34+.18*sin(dilation.w*3.));
    c+=vec3(.32,.91,1.)*(wave+.18*pulse);
    if(optics.y>0.&&weight>0.){
      c=mix(c,droplets(c,p,16.,1.15),weight);
      c=mix(c,droplets(c,p,29.,1.82),weight);
    }
    return c;
}
