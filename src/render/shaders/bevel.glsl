// Rounded-edge lighting for box geometry: bevelled normals and an edge highlight.
uniform float bevelRadius;
// Axis-aligned box faces. Bend the lighting normal towards the adjacent face,
// reaching the shared bisector at the seam. Keep texture coordinates planar.
vec3 rolledNormal(vec3 n, vec3 offset, vec3 halfSize){
    float radius=min(bevelRadius,.85*min(halfSize.x,min(halfSize.y,halfSize.z)));
    vec3 margin=halfSize-abs(offset);
    vec3 pixel=max(fwidth(offset),vec3(.00001));
    vec3 roll=1.-smoothstep(vec3(0.),max(pixel,vec3(radius)),margin);
    roll*=min(vec3(1.),radius/pixel)*(1.-abs(n));
    return normalize(n+sign(offset)*roll);
}
// Broad sky reflection on the rolled edge, strongest on the upper shoulder.
vec3 edgeLight(vec3 n,vec3 rolled){
    return vec3(.14,.21,.32)*(1.-dot(n,rolled))*(.65+.55*rolled.y);
}
