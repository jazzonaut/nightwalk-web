// Painted-portrait helpers shared by pedestrians and couriers: brush texture, rim light and
// procedurally painted faces (cheeks, lips, eyes and brows) in rest-space metres.

// Rest-space strokes stay attached to the cloth through a stride or sweep.
// Sample the same pigment at two brush widths for broad strokes and dry edges.
float brushStroke(vec3 p){
    vec2 uv=mat2(.88,-.48,.48,.88)*vec2(p.x+.42*p.z,p.y);
    float dry=texture2D(aggregate,uv*vec2(1.8,.28)).r;
    float broad=texture2D(aggregate,uv*vec2(.52,.09)).r;
    return smoothstep(.38,.73,mix(broad,dry,.45));
}

// Cool painterly rim light towards grazing angles, tinted further by the brush value.
vec3 paintedRim(vec3 n,vec3 eye,float brush){
    float rim=pow(1.-clamp(dot(n,eye),0.,1.),3.);
    return vec3(.038,.088,.104)*rim*(.46+brush*.55)+vec3(.012,.019,.034)*brush;
}

#if defined(PASSENGER) || defined(WALKER) || defined(CYCLIST) || defined(CLEANER)
// Local facial landmarks in metres on each rest mesh. The cleaner's bowed head
// uses the original eyelid contours in the texture under the helmet.
vec3 paintFace(vec3 base,vec3 p,out float face,out float head){
    #ifdef CLEANER
    head=smoothstep(1.48,1.52,p.y);
    // Preserve the hard hat and lift only the skin beneath its brim.
    face=head*(1.-smoothstep(1.65,1.67,p.y))*smoothstep(.03,.14,base.r-base.b);
    return mix(base,vec3(.43,.225,.156),face*.35);
    #else
    #ifdef PASSENGER
    vec3 socket=vec3(-.004,1.562,.10);
    head=smoothstep(1.42,1.49,p.y);
    #elif defined(WALKER)
    vec3 socket=vec3(.003,1.702,.127);
    head=smoothstep(1.55,1.60,p.y);
    #else
    vec3 socket=vec3(.003,1.634,.124);
    head=smoothstep(1.44,1.51,p.y);
    #endif

    // q is relative to the midpoint between the eyes; x mirrors both eyes onto one side.
    vec3 q=p-socket;
    float x=abs(q.x);
    float skin=smoothstep(.026,.115,base.r-base.b*.65);
    face=head*skin;
    float front=smoothstep(-.044,-.012,q.z)*(1.-smoothstep(.024,.05,q.z));

    // Blushed cheeks, plus painted lips on the passenger model.
    vec2 cheek=vec2(x-.045,q.y+.034);
    vec3 peach=mix(vec3(.68,.377,.258),vec3(.82,.33,.25),.68*exp(-dot(cheek,cheek)*1900.));
    #ifdef PASSENGER
    float lips=front*(1.-smoothstep(.012,.026,x))*smoothstep(-.082,-.07,q.y)*(1.-smoothstep(-.062,-.054,q.y));
    float lipLine=q.y+.066-3.*x*x;
    base=mix(base,peach,face*.41);
    base=mix(base,vec3(.50,.114,.113)*(.62+base.r),lips*.7);
    base=mix(base,vec3(.13,.022,.028),lips*(1.-smoothstep(.0004,.002,abs(lipLine)))*.7);
    #else
    peach*=.7;
    base=mix(base,peach,.32*face);
    #endif

    // Fade the fine lines once a pixel covers most of the opening.
    float pixel=max(.0003,fwidth(q.y));
    float detail=front*(1.-smoothstep(.003,.012,pixel));
    // u runs -1..1 across the eye opening.
    float u=(x-.033)/.017;
    float lid=1.-smoothstep(.78,1.08,abs(u));
    float orbital=1.-smoothstep(.56,1.52,length(vec2(u*.86,q.y/.014)));
    #if defined(PASSENGER) && !defined(PROMENADE)
    // Lowered gaze towards the screen, with a narrow sliver of the iris.
    float aperture=.0029;
    float gaze=.0038;
    #else
    float aperture=.0039;
    float gaze=.0007;
    #endif

    // Eye: curved opening, iris with glint, upper lash line, then the brow above.
    float y=q.y-.001*u-.001*u*u;
    float opening=aperture*max(0.,1.-u*u);
    float aa=min(.003,pixel*.7);
    float iris=length(vec2(x-.032,y+gaze));
    vec3 ink=vec3(.048,.016,.014);
    vec3 irisTone=mix(ink,vec3(.16,.064,.033),smoothstep(.001,.005,iris));
    vec3 eye=mix(irisTone,vec3(.39,.285,.23),smoothstep(.005-aa,.006+aa,iris));
    float glint=length(vec2(x-.032+.002*sign(q.x),y+gaze-.0026));
    eye+=vec3(.24,.21,.17)*(1.-smoothstep(.0003,.0014+aa,glint));
    float lash=1.-smoothstep(.0004,.0019+aa,abs(y-opening));
    float inside=1.-smoothstep(opening-aa,opening+aa,abs(y));
    vec3 socketTone=mix(base,peach*vec3(.91,.81,.77),orbital*.94);
    socketTone=mix(socketTone,eye,inside*lid);
    socketTone=mix(socketTone,ink,lash*lid);
    float browX=(x-.034)/.024;
    float browY=q.y-(.015-.004*browX*browX);
    float brow=(1.-smoothstep(.001,.004+aa,abs(browY)))*(1.-smoothstep(.48,1.,abs(browX)));
    socketTone=mix(socketTone,ink,brow*.49);
    face=max(face,detail*orbital);
    return mix(base,socketTone,detail);
    #endif
}
#endif
