// Seated stroller skinning. Joint centres and skin weights are measured on
// pedestrians.glb in local metres. The instance origin remains on the floor.
mat2 seatTurn(float angle){
    return mat2(cos(angle),-sin(angle),sin(angle),cos(angle));
}

void sit(inout vec3 p,inout vec3 n,float seat,vec3 gait){
    float side=p.x<0.?-1.:1.;
    float pelvis=seat+.10;
    if(_rig==1.){
        // Rest knee and hip are .41 m apart. Support the thighs on the slats,
        // keeping a little clearance at the front of the bench.
        float kneeY=max(.49,pelvis-.046);
        float rise=kneeY-pelvis;
        float kneeZ=sqrt(max(0.,bone*bone-rise*rise));
        float footZ=kneeZ+.028+side*.13*gait.y;
        float footY=max(ankleY,kneeY-.48);
        float thighAngle=atan(kneeZ,pelvis-kneeY);
        float shinAngle=atan(footZ-kneeZ,kneeY-footY);
        float thigh=smoothstep(.405,.565,p.y);
        float ankle=smoothstep(.08,.18,p.y);
        float hip=smoothstep(.76,.9,p.y);
        vec2 knee=vec2(kneeY,kneeZ);
        vec2 shin=mix(vec2(footY,footZ),knee,(p.y-ankleY)/bone);
        vec2 upper=mix(knee,vec2(pelvis,0.),(p.y-.49)/bone);
        vec2 centre=mix(shin,upper,thigh);
        centre=mix(vec2(footY+p.y-ankleY,footZ),centre,ankle);
        centre=mix(centre,vec2(pelvis+p.y-hipY,0.),hip);
        mat2 bend=seatTurn(mix(shinAngle,thighAngle,thigh)*ankle*(1.-hip));
        p.yz=centre+bend*vec2(0.,p.z);
        n.yz=bend*n.yz;
        p.x+=side*(.04+.04*gait.z)*(1.-smoothstep(.48,.86,position.y));
        return;
    }

    // Lean from the pelvis, with the head lifted to follow the conversation.
    float lean=.13+.16*gait.x;
    if(_rig==2.){
        // Fold the forearms towards the lap independently of the shoulders.
        float elbow=1.-smoothstep(1.05,1.21,p.y);
        float gesture=attention.z-.8;
        mat2 fold=seatTurn(elbow*(.74+.13*side*gait.y+.18*gesture));
        vec2 pivot=vec2(1.13,-.01);
        p.yz=pivot+fold*(p.yz-pivot);
        n.yz=fold*n.yz;
        mat2 inward=seatTurn(-side*elbow*(.43+.15*gait.z));
        p.xz=inward*(p.xz-vec2(.28*side,0.))+vec2(.28*side,0.);
        n.xz=inward*n.xz;
        mat2 shoulder=seatTurn((.22+.1*gait.y)*(1.-smoothstep(1.30,1.46,position.y)));
        vec2 joint=vec2(1.43,0.);
        p.yz=joint+shoulder*(p.yz-joint);
        n.yz=shoulder*n.yz;
    }
    mat2 spine=seatTurn(-lean);
    p.yz=vec2(pelvis,0.)+spine*(p.yz-vec2(hipY,0.));
    n.yz=spine*n.yz;
    if(_rig!=2.){
        vec2 neck=vec2(pelvis,0.)+spine*vec2(1.52-hipY,0.);
        mat2 lift=seatTurn(lean*smoothstep(1.48,1.6,position.y));
        p.yz=neck+lift*(p.yz-neck);
        n.yz=lift*n.yz;
    }
}
