// Display-space post-processing, after the HDR and anti-aliasing passes.
uniform sampler2D tDiffuse;
uniform bool nightVision;
uniform float muzzleFlash;
uniform vec2 crop;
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
    gl_FragColor=vec4(clamp(color,0.,1.),1.);
}
