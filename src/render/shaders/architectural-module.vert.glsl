#define RIGID_GRADE
// A single module draw across all tiers. The transform includes non-uniform bay scaling.
attribute vec2 uv1;
varying vec3 P,worldNormal,pigment;
varying vec4 maps;
varying vec3 localPosition;
varying float weight;
void main(){
    mat3 basis=mat3(instanceMatrix);
    vec3 scale2=vec3(dot(basis[0],basis[0]),dot(basis[1],basis[1]),dot(basis[2],basis[2]));
    worldNormal=normalize(basis*(normal/scale2));
    P=(instanceMatrix*vec4(position,1.)).xyz;
    localPosition=position;
    maps=vec4(uv,uv1);
    pigment=color.rgb;
    weight=instanceColor.r;
    gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
}
