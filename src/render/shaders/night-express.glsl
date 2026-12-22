// Body coordinates in metres stay fixed to the carriage across timetable wraps.
uniform sampler2D expressPaint;
uniform float inkWeight;
vec3 expressBody(vec3 n,vec3 eye){
    n=normalize(n);
    bool side=abs(n.x)>abs(n.z);
    if(abs(n.y)>.75)return finishSurface(tint,n,eye,metres.xz,.6,1.);
    vec2 pixel;
    float glow;
    if(side){
        pixel=vec2(2048.,384.)*vec2(st.x,1.-st.y);
        pixel.y=clamp(pixel.y,3.,381.)+384.*mod(part+step(0.,n.x),2.);
        glow=.48;
    }else{
        if(!(part==carCount&&n.z>0.||part==1.&&n.z<0.))return vec3(.014,.019,.036);
        pixel=clamp(vec2(320.,256.)*vec2(st.x,1.-st.y),vec2(3.),vec2(317.,253.));
        glow=pixel.y>185.&&pixel.y<216.?2.3:1.;
        pixel+=vec2(n.z<0.?320.:0.,768.);
    }
    vec3 ink=texture2D(expressPaint,vec2(0.,1.)+pixel/vec2(2048.,-1024.)).rgb;
    vec3 coat=finishSurface(.46*ink,n,eye,faceMetres(metres,n),.8,1.);
    vec3 original=coat+ink*glow*smoothstep(.27,.9,max(ink.r,max(ink.g,ink.b)));
    if(inkWeight>0.){
        // Keep the atlas passenger silhouettes and dark enamel between the panes.
        float y=side?mod(pixel.y,384.):pixel.y-768.;
        bool lamp=!side&&y>185.&&y<216.;
        bool glass=side&&y>100.&&y<236.;
        float light=max(ink.r,max(ink.g,ink.b));
        vec3 amber=lamp?vec3(1.,.61,.23):vec3(1.,.46,.095);
        vec3 painted=coat*vec3(.38,.47,.46)+amber*light*smoothstep(.08,.48,light)*(glass?1.32:lamp?3.:.52);
        return mix(original,painted,inkWeight);
    }
    return original;
}

// Recessed fan with radial blades behind a safety grille.
vec3 compressor(vec3 c){
    vec2 q=vec2(abs(metres.x)-.59,metres.z);
    float r=length(q);
    float blade=sin(11.*atan(q.y,q.x+.00001)+r*8.);
    float grille=smoothstep(.35,.46,abs(fract(q.y*17.)-.5));
    vec3 rotor=mix(vec3(.009,.015,.024),c,grille+.21*blade+.21);
    return mix(c,rotor,step(.11,r)*step(r,.53))+vec3(.085,.14,.16)*step(.53,r)*step(r,.56);
}

// World-aligned steel plates, rivets and damp aggregate on the elevated structure.
vec3 railFinish(vec3 n, vec3 eye){
    vec2 q=faceMetres(P,n);
    float ballast=texture2D(aggregate,q*2.).r;
    vec3 c=finishSurface(tint*(.65+.32*n.y),n,eye,q,.42,1.);
    if(part==-3.){
        if(n.y>.5)return c*(.52+.75*ballast);
        vec2 plate=abs(fract(q*vec2(.5,2.))-.5);
        float edge=max(plate.x,plate.y);
        c*=.55+.65*ballast;
        c*=1.-.62*smoothstep(.47,.5,edge);
        c+=vec3(.14,.18,.21)*(1.-smoothstep(.025,.047,length((plate-vec2(.45,.36))*vec2(3.,1.))));
    }
    if(part==-4.&&n.y>.6)c+=vec3(.105,.132,.16)*(.38+.75*ballast);
    if(part==-5.&&abs(n.z)>.5&&abs(metres.y)<.37)
        c=mix(vec3(.014,.018,.026),vec3(.83,.43,.075),step(.5,fract((metres.x+metres.y)*3.)));
    return c;
}
