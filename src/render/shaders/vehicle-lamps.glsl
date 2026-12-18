// Procedural lamp lenses shared by the road vehicle, courier and skycraft shaders.
// Coordinates run from -1 to 1 across the optical face. Fade fine lens
// detail towards its average as the emitter shrinks below a few pixels.

// A round projector headlamp: a bright core inside a chrome ring.
vec3 projector(vec3 light, vec2 q, float facing){
 float r=length(q);
 float detail=1.-smoothstep(.13,.65,fwidth(r));
 float core=exp(-5.8*r*r);
 float ring=1.-smoothstep(.04,.13,abs(r-.77));
 float lens=.07+1.72*core+.58*ring;
 return light*mix(.58,lens,detail)*(.24+.76*facing*facing)+vec3(.09,.12,.16)*ring;
}

// A rounded-rectangle lens with ribs across its width, for tail lights and indicators.
vec3 ribbedLens(vec3 light,vec2 q,float facing){
 float detail=1.-smoothstep(.09,.45,fwidth(q.x)+fwidth(q.y));
 float r=length(max(abs(q)-vec2(.72,.47),0.)*vec2(1.85,1.));
 float rim=smoothstep(.19,.31,r)*(1.-smoothstep(.39,.53,r));
 float ribs=.5+.5*cos(q.x*25.);
 float centre=exp(-5.*q.y*q.y);
 float lens=.14+.68*rim+.48*centre+.21*ribs;
 return light*mix(.71,lens,detail)*(.36+.64*facing)+vec3(.065,.045,.034)*rim*detail;
}
