// Bend the completed vertex, including instance, skin and billboard offsets.
// xy is horizontal forward, z is inverse radius in metres, w is the flat reach.
uniform vec4 cityFold;
void main(){
    flatCityVertex();
    if(cityFold.z<=0.) return;

    // Recover view space without inverting depth. Include temporal jitter.
    vec2 xy=(gl_Position.xy+projectionMatrix[2].xy*gl_Position.w)/
            vec2(projectionMatrix[0].x,projectionMatrix[1].y);
    vec3 relative=vec3(xy,-gl_Position.w)*mat3(viewMatrix);
    float run=dot(relative.xz,cityFold.xy)-cityFold.w;
    if(run<=0.) return;

    // A semicircle followed by its inverted horizontal tangent. The half-angle
    // identity keeps the lift stable as curvature approaches zero.
    float radius=1./cityFold.z;
    const float halfTurn=FOLD_PI;
    float angle=min(run*cityFold.z,halfTurn);
    float returning=max(0.,run-radius*halfTurn);
    float sine=sin(angle);
    float halfSine=sin(.5*angle);
    float rise=2.*halfSine*halfSine;
    float height=cameraPosition.y+relative.y-FOLD_ROAD_Y;
    // Compress tall towers toward the axis. Fade out their remaining
    // upright height by 90 degrees so their roofs point down at 180.
    float excess=max(0.,height-.5*radius);
    float arm=height-excess+excess/(1.+2.*excess*cityFold.z);
    vec2 shift=cityFold.xy*((radius-arm)*sine-run-returning);
    float upright=max(0.,1.-rise);
    float lift=(radius-arm)*rise-(height-arm)*(1.-upright*upright);
    gl_Position+=projectionMatrix*viewMatrix*vec4(shift.x,lift,shift.y,0.);
}
