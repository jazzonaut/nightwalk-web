// Tags 74–105 select four editions per shop. Add 32 on east-facing shelves.
vec3 stockFinish(float index,vec3 n,vec3 eye){
    float shop=floor(mod(index,32.)/4.);
    bool east=index>=32.;
    vec2 st=signUV;
    float facing=east?n.x:n.z;
    if(shop==2.||shop==4.){
        // The cylinder's local Y axis points out of the case on Z and into it on X.
        if(facing<.8)return vec3(.064,.047,.036);
        st=.5+(east?vec2(-local.z,local.x):vec2(local.x,-local.z));
    }else if(shop==1.||shop==7.){
        // Wrap the enamel label over the forward half of the tin or bottle.
        if(facing<.08)return tint*.24;
        st=vec2(.5+(east?-local.z:local.x),local.y+.5);
    }else if(abs(facing)<.5)return tint*.29;
    // Each door carries its plaque row in the quarter steps of the tag.
    if(shop==5.&&abs(st.x-.5)<.209&&abs(st.y-.754)<.088){
        st.y=.814-.0586*floor(fract(index)*4.)+(st.y-.754)*.32;
    }
    vec2 atlas=(vec2(shop,3.-mod(floor(index),4.))+clamp(st,.008,.992))*.125;
    vec4 print=texture2D(lanesArtwork,atlas);
    if(shop==3.){
        if(print.a<.5)discard;
        return print.rgb*(.52+.63*st.y);
    }
    float light=.7+.3*max(facing,0.);
    if(shop==4.){
        vec2 d=st-.5;
        float gleam=pow(abs(dot(normalize(d+.00001),normalize(vec2(.48,.85)+eye.xz*.25))),18.);
        return print.rgb*light+vec3(.09,.12,.19)*gleam*smoothstep(.17,.19,length(d));
    }
    vec3 painted=print.rgb*light;
    return painted+vec3(.085,.065,.045)*pow(max(0.,dot(n,normalize(eye+vec3(.22,.31,.1)))),12.);
}
