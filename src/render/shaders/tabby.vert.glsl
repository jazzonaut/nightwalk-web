// The resting chest rises while the paws and tail stay on the ground.
uniform float time,chestRise;
varying vec3 P;
centroid out vec3 coatTint,coatNormal;
centroid out vec2 coatUV;
centroid out float height;
void main(){
    vec3 p=position;
    height=p.y;
    float chest=smoothstep(.04,.20,p.y)*(1.-smoothstep(.06,.21,abs(p.x)));
    p.y+=chestRise*chest*sin(time*2.35);
    P=(modelMatrix*vec4(p,1.)).xyz;
    coatTint=color;
    coatUV=uv;
    coatNormal=mat3(modelMatrix)*normal;
    gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
}
