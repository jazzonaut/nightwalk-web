// Local coordinates are relative to the centre of the café floor in metres.
// Mirror the lamp rows across the entrance and evaluate the nearest pendant.
uniform vec4 cafeFront;
vec3 cafeSpill(vec3 n){
    vec3 q=P-cafeFront.xyz;
    if(cafeFront.w<=0.||abs(q.x)>13.5||abs(q.z)>5.||q.y>7.)return vec3(0.);
    n.x*=sign(q.x);
    q.x=abs(q.x);
    float pendant=wingX+pendantPitch*clamp(round((q.x-wingX)/pendantPitch),-1.,1.);
    vec3 lamp=mix(sconce,vec3(pendant,pendantYZ),smoothstep(4.12,5.24,q.x));
    vec3 l=lamp-q;
    float d2=dot(l,l);
    float spot=(.15+.85*max(0.,dot(n,l)*inversesqrt(d2+.04)))/(1.+d2);
    vec3 bar=vec3(clamp(q.x,1.37,2.83),2.47,0.)-q;
    float wash=(.25+.75*max(0.,dot(n,bar*inversesqrt(dot(bar,bar)+.04))))/(1.+dot(bar,bar));
    float edge=1.-smoothstep(11.6,13.5,q.x);
    edge*=1.-smoothstep(2.9,5.,abs(q.z));
    edge*=1.-smoothstep(4.5,7.,q.y);
    return vec3(1.,.41,.115)*cafeFront.w*edge*(.53*spot+.45*wash);
}
