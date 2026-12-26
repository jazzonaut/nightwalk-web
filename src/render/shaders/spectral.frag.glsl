// Architectural linework and heat signatures are independent of opaque city depth.
uniform float scanRange, scanPhase, clockTime;
uniform vec3 tint;
varying float distanceToEye, distanceToPulse;
varying vec3 point;
#ifndef FRAME
varying vec3 surface;
#endif
void main(){
    float fade=1.-smoothstep(.48,1.,distanceToEye/scanRange);
    float wave=scanPhase*1.25-distanceToPulse/scanRange;
    float reveal=max(smoothstep(0.,.07,wave),smoothstep(.85,1.,scanPhase));
    float echo=exp(-abs(wave)*48.);
#ifdef FRAME
    vec3 light=tint*(.38+echo);
#else
    float rim=1.-abs(dot(normalize(surface),normalize(cameraPosition-point)));
    float band=.5+.5*cos(point.y*14.-clockTime*3.);
    vec3 light=tint*(.49+.21*band+rim)+vec3(.86,.95,1.)*(rim*rim*.69+echo);
#endif
    gl_FragColor=vec4(light*fade*reveal,1.);
}
