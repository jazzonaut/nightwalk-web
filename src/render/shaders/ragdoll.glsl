// Joint palette for the painted stroller. Positions and normals share the same blended frame.
uniform highp sampler2D jointFrames;
mat4 jointFrame(int boneId){
  int slot=gl_InstanceID%POSES_PER_ROW;
  ivec2 at=ivec2(slot*POSE_TEXELS+boneId*4,gl_InstanceID/POSES_PER_ROW);
  return mat4(texelFetch(jointFrames,at,0),texelFetch(jointFrames,at+ivec2(1,0),0),
              texelFetch(jointFrames,at+ivec2(2,0),0),texelFetch(jointFrames,at+ivec2(3,0),0));
}
// Most vertices need one bone. Only fetch the neighbour inside a seam.
mat4 blendJoint(int a,int b,float weight){
  if(weight<=0.)return jointFrame(a);
  if(weight>=1.)return jointFrame(b);
  return jointFrame(a)*(1.-weight)+jointFrame(b)*weight;
}
void skinPedestrian(inout vec3 p,inout vec3 n,float rig){
  int side=p.x<0.?0:1;
  mat4 skin;
  if(rig==1.){
    if(p.y<.82)skin=blendJoint(4+side,2+side,smoothstep(.43,.55,p.y));
    else skin=blendJoint(2+side,0,smoothstep(.82,.91,p.y));
  }else if(rig==2.){
    if(p.y<1.34)skin=blendJoint(8+side,6+side,smoothstep(1.06,1.20,p.y));
    else skin=blendJoint(6+side,0,smoothstep(1.34,1.47,p.y));
  }else{
    skin=blendJoint(0,1,smoothstep(1.47,1.59,p.y));
  }
  p=(skin*vec4(p,1.)).xyz;
  n=mat3(skin)*n;
}
