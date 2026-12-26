// Display-space post-processing, after the HDR and anti-aliasing passes.
uniform sampler2D tDiffuse;
uniform bool nightVision, inkMode;
uniform float paperStrength, sceneColor, accentMix;
uniform vec3 surfaceTint;
uniform float muzzleFlash;
uniform vec2 crop, balance;
uniform int medium;
uniform vec4 strokes;
uniform float steps;
uniform vec3 shadowTint, highlightTint, vignetteColor;
uniform float mutedNeon,grading, contrast, saturation, chromatic;
uniform float vignette, softness, filmGrain, time, speed;
varying vec2 vUv;


vec3 sampleScene(vec2 uv) {
    return texture2D(tDiffuse,(uv-.5)*crop+.5).rgb;
}
// TIME_LENS
float grain(vec2 p) {
    vec3 h=fract(p.xyx*.1031);
    h+=dot(h,h.yzx+33.33);
    return fract((h.x+h.y)*h.z)*2.-1.;
}
// Follow the gentler luminance gradient to simplify painted planes while
// preserving hard silhouette edges. Static grain breaks up the tonal steps.
vec3 painted(vec3 c){
    vec2 px=1./(vec2(textureSize(tDiffuse,0))*crop);
    vec3 a=sampleScene(vUv+vec2(px.x,0.)),b=sampleScene(vUv-vec2(px.x,0.));
    vec3 d=sampleScene(vUv+vec2(0.,px.y)),e=sampleScene(vUv-vec2(0.,px.y));
    vec3 pair=abs(luminance(a-b))<abs(luminance(d-e))?a+b:d+e;
    c=mix(c,pair*.5,.52*(1.-smoothstep(.025,.16,abs(luminance(pair*.5-c)))));
    float light=luminance(c);
    float warmth=smoothstep(.012,.13,c.r-max(c.b,c.g*.84))*smoothstep(-.12,.025,c.g-c.b);
    warmth=max(warmth,smoothstep(.82,.98,light));
    float chroma=max(c.r,max(c.g,c.b))-min(c.r,min(c.g,c.b));
    float value=light*(1.-.68*smoothstep(.15,.55,chroma));
    float bands=value*26.;
    value=mix(value,(floor(bands)+smoothstep(.2,.8,fract(bands)))/26.,.36);
    float wash=smoothstep(.09,.28,value);
    vec3 blue=shadowTint*.21+surfaceTint*value*mix(.56,1.,wash);
    blue*=1.-.56*smoothstep(.36,.8,value);
    blue=mix(blue,vec3(.29,.43,.48),smoothstep(.38,1.,value)*.8);
    vec3 honey=mix(c,highlightTint*c.r,accentMix);
    honey+=vec3(.0,.14,.31)*smoothstep(.76,1.,light);
    vec2 p=gl_FragCoord.xy;
    float paper=grain(p)+.55*grain(floor(vec2(p.x+.35*p.y,p.y)*vec2(.21,.76)));
    // Retain some local sign and material colours under the ink wash.
    vec3 surface=mix(blue,c,sceneColor);
    vec3 paint=mix(surface,honey,warmth);
    return mix(vec3(luminance(paint)),paint,saturation)+paperStrength*paper;
}
// Sample the scene before grading for contours. Keep paper fibres fixed to
// the screen so marks don't swim when standing still.
vec3 illustration(vec3 c){
    vec2 px=strokes.y/(vec2(textureSize(tDiffuse,0))*crop);
    vec2 p=gl_FragCoord.xy;
    float tooth=grain(p)+.55*grain(floor(vec2(p.x+.36*p.y,p.y)*vec2(.21,.76)));
    float rough=tooth*strokes.w;
    vec2 uv=vUv+px*rough*vec2(.45,-.32);
    vec3 left=sampleScene(uv-vec2(px.x,0.)),right=sampleScene(uv+vec2(px.x,0.));
    vec3 up=sampleScene(uv+vec2(0.,px.y)),down=sampleScene(uv-vec2(0.,px.y));
    vec2 gradient=vec2(luminance(right-left),luminance(up-down));
    float edge=smoothstep(.04,.32,length(gradient))*strokes.z;
    float light=clamp(luminance(c),0.,1.);
    float bands=steps-1.;
    if(medium==1){
        // Dry brush. Drag pigment along the contour, breaking up flat washes.
        vec2 tangent=vec2(-gradient.y,gradient.x)+vec2(.014,.006);
        vec2 delta=px*tangent/max(.001,length(tangent))*(1.9+.75*rough);
        vec3 brush=(sampleScene(uv+delta)+sampleScene(uv-delta)+left+right+up+down)/6.;
        vec3 paint=c+.72*(1.-edge)*(brush-sampleScene(vUv));
        float value=luminance(paint);
        float wash=floor(max(0.,value+.045*rough)*bands+.5)/bands;
        return (paint+.42*(wash-value))*(1.-.52*edge)+rough*.055;
    }
    if(medium==2){
        // Screen print with narrow, ragged cuts between flat colour plates.
        float cut=floor(clamp(sqrt(light)+.058*rough,0.,1.)*bands+.5)/bands;
        vec3 ink=mix(vec3(.019,.028,.075),vec3(.98,.85,.61),cut*cut);
        ink+=clamp(c-light,-.36,.36)*cut;
        return ink*(1.-edge)+.036*rough;
    }
    // Graphite. Layer diagonal strokes in darker planes, leaving the
    // brightest faces as bare stock and a trace of colour in luminous signs.
    vec2 paper=p/strokes.y;
    float wobble=.3*sin(paper.y*.18)+.9*rough;
    float hatch=smoothstep(.35,.91,sin(dot(paper,vec2(.92,.62))+wobble));
    float crossHatch=smoothstep(.44,.94,sin(dot(paper,vec2(.74,-1.13))+wobble));
    float shade=1.-sqrt(light);
    shade=mix(shade,floor(shade*bands+.5)/bands,.36);
    float graphite=shade*(.57+.26*hatch+.22*crossHatch*shade)+edge*.75;
    return mix(vec3(.96,.91,.80),vec3(.045,.048,.075),clamp(graphite,0.,1.))+.13*(c-light)+.072*rough;
}

// POWER_FUNCTIONS
void main(){
    vec2 offset=vUv-.5;
    float radius=length(offset);
    vec2 direction=offset/max(radius,.00001);
    vec2 shift=direction*(chromatic+SPEED_FRINGE*speed)*pow(radius,1.2);
    vec3 color=sampleScene(vUv).rgb;
    if(speed>.4 && chromatic>=0.){
        float green=0.;
        for(int i=0;i<5;i++){
            float t=float(i)*.25-.5;
            green+=sampleScene(vUv+offset*t*SPEED_SMEAR*speed*speed).g*(1.-abs(t)*.5);
        }
        color.g=green/4.25;
    }
    if(chromatic>=0.){
        color.r=sampleScene(vUv+shift).r;
        color.b=sampleScene(vUv-shift).b;
    }
    if(inkMode)color=mix(color,painted(color),grading);
    else {
    float lum=luminance(color);
    color*=mix(vec3(1.),shadowTint,grading*(1.-smoothstep(0.,.5,lum)));
    color*=mix(vec3(1.),highlightTint,grading*smoothstep(.5,1.,lum));
    color=(color-.5)*contrast+.5;
    color=mix(vec3(luminance(color)),color,saturation);
    // Desaturate midtones most. Keep saturated neon cores and bright signals.
    float peak=max(color.r,max(color.g,color.b));
    float quiet=mutedNeon*(1.-smoothstep(.34,.86,peak));
    // A slate neutral preserves blue-hour shadows as magenta and green recede.
    vec3 slate=mix(vec3(.65,.91,1.59),vec3(1.),smoothstep(.21,.61,peak));
    color=mix(color,slate*luminance(color),quiet);
    }
    if(medium!=0)color=mix(color,illustration(color),strokes.x);
    if(balance.x!=0.||balance.y!=1.){
        color=mix(vec3(luminance(color)),color,balance.y);
        color*=1.+balance.x*vec3(.37,.04,-.34);
    }
    if(filmGrain>0.)color+=grain(vUv*1000.+time*2.5)*filmGrain*max(.3,1.-abs(luminance(color)-.5)*2.);
    if(vignette>0.){
        // The corner of the viewport is at sqrt(0.5) in centered UVs.
        // Strength limits the darkening even at the very edge.
        float mask=smoothstep(softness-speed*.15,1.,radius*sqrt(2.));
        color=mix(color,vignetteColor,vignette*mask);
    }
    if(speed>.5){
        float lines=sin(atan(-offset.y,offset.x)*60.+time*5.)*.5+.5;
        color+=lines*lines*lines*smoothstep(.2,.7,radius)*.3*(speed-.5);
    }
    if(dilation.x+dilation.y+dilation.z>.001)color=timeLens(color);
    if(muzzleFlash>.001){
        // A compact white core, hot gas and a streak just below the sight line.
        vec2 p=offset*vec2(optics.x,1.)+vec2(-.055,.105);
        float r=length(p);
        float core=exp(-90.*r);
        float flare=exp(-12.*abs(p.x)-240.*abs(p.y));
        float halo=exp(-10.*r);
        color+=muzzleFlash*(vec3(3.,2.6,1.9)*core+vec3(1.,.55,.19)*(flare+halo));
    }
    if(nightVision){
        // Lift low light with a square-root response and retain some colour for clothing IDs.
        float light=sqrt(max(0.,luminance(color)));
        vec3 phosphor=vec3(.56,1.,.87)*light;
        color=mix(phosphor,color,.32)+vec3(.01,.035,.026);
    }
    // POWER_COMPOSITE
    gl_FragColor=vec4(clamp(color,0.,1.),1.);
}
