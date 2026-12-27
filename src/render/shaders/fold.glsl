// Bend the completed vertex, including instance, skin and billboard offsets.
// xy is horizontal forward, z is inverse radius in metres, w is the flat reach.
varying float cityRise;
uniform vec4 cityFold;
uniform vec4 roomFootprint;
uniform vec2 roomLevel;
uniform vec4 streetGrid;

uniform highp sampler2D streetDatum;

uniform highp sampler2D terraces;
uniform vec4 parcelGrid;
// Convert road-relative metres into a frame centred on the physical eye.
// Use the exact diagonal of PlaneGeometry and the CPU street sampler.
float gradeHeight(vec2 xz){
    vec2 g=xz/streetGrid.w-streetGrid.xy;
    ivec2 cell=ivec2(floor(g));
    if(any(lessThan(cell,ivec2(0)))||any(greaterThanEqual(cell,textureSize(streetDatum,0)-1)))return 0.;
    vec2 f=fract(g);
    float s=f.x+f.y;
    bool upper=s>1.;
    float corner=texelFetch(streetDatum,cell+(upper?ivec2(1):ivec2(0)),0).r;
    float east=texelFetch(streetDatum,cell+ivec2(1,0),0).r;
    float south=texelFetch(streetDatum,cell+ivec2(0,1),0).r;
    return corner*abs(1.-s)+dot(vec2(east,south),upper?1.-f.yx:f);
}
#if defined(COURT_GRADE) || defined(ANCHORED_GRADE) || defined(MOTOR_GRADE) || defined(CONTACT_GRADE)
uniform highp sampler2D courtLevels;
uniform vec2 courtOrigin;
// Mirror CourtSurface. Only the approaches and ground-level supports take up relief.
float courtHeight(vec3 p,float datum){
    if(p.y<=COURT_KERB)return datum;
    vec2 address=floor(p.xz/vec2(2.*COURT_SPAN,COURT_SPAN)+vec2(.5,0.));
    #if !defined(COURT_GRADE) || defined(APPROACH_GRADE) || defined(CABIN_GRADE)
    if(abs(p.x-address.x*2.*COURT_SPAN)>=COURT_WIDTH)return datum;
    #endif
    ivec2 cell=ivec2(address-courtOrigin);
    if(any(lessThan(cell,ivec2(0)))||any(greaterThanEqual(cell,textureSize(courtLevels,0))))return datum;
    vec4 c=texelFetch(courtLevels,cell,0);
    if(c.w==0.)return datum;
    #if defined(COURT_GRADE) && !defined(APPROACH_GRADE) && !defined(CABIN_GRADE)
    // The projecting arches, wings and eaves belong to the same rigid shell.
    return mix(datum,c.z,clamp((p.y-COURT_KERB)/(COURT_BASE-COURT_KERB),0.,1.));
    #else
    float edge=(address.y+step(c.x,p.z))*COURT_SPAN;
    float along=1.-smoothstep(c.y,abs(edge-c.x),abs(p.z-c.x));
    float base=clamp((p.y-COURT_KERB)/(COURT_BASE-COURT_KERB),0.,1.);
    return mix(datum,c.z,along*base*(1.-smoothstep(c.w,c.w+parcelGrid.z,p.y)));
    #endif
}
#endif
void main(){
    cityRise=0.;
    flatCityVertex();
    if(projectionMatrix[3].w!=0.)return;

    // Recover view space without inverting depth. Include temporal jitter.
    vec2 xy=(gl_Position.xy+projectionMatrix[2].xy*gl_Position.w)/
            vec2(projectionMatrix[0].x,projectionMatrix[1].y);
    vec3 relative=vec3(xy,-gl_Position.w)*mat3(viewMatrix);
    vec2 locationXZ=cameraPosition.xz+relative.xz;
    #ifdef ANCHORED_GRADE
    locationXZ=instanceMatrix[3].xz;
    #endif
    #ifdef PUBLIC_SPACE
    // Fountain assemblies carry the bowl centre in pivot. Leaf UVs stay in [-1,1].
    if(abs(pivot.x)>2.) locationXZ=modelMatrix[3].xz+pivot;
    #endif
    #if !defined(RIGID_GRADE) && !defined(WALL_GRADE)
    if(cityFold.z<=0.&&streetGrid.z==0.&&dot(locationXZ,locationXZ)<FLAT_SQUARED)return;
    #endif
    #ifdef WALL_GRADE
    float altitude=tint0.w-streetGrid.z;
    #elif defined(ROOM_GRADE)
    float altitude=roomLevel.x-streetGrid.z;
    #elif defined(RIGID_GRADE)
    // One translation for the entire posed instance, including all moving joints.
    float altitude=gradeHeight(instanceMatrix[3].xz)-streetGrid.z;
    #else
    float datum=gradeHeight(locationXZ);
    #ifdef PUBLIC_SPACE
    if(abs(pivot.x)>2.){
        // Keep fittings and water level as one unit. Raise only on the high side.
        vec2 span=vec2(1.86,0.);
        float high=max(max(gradeHeight(locationXZ+span),gradeHeight(locationXZ-span)),
                       max(gradeHeight(locationXZ+span.yx),gradeHeight(locationXZ-span.yx)));
        datum+=max(0.,(high-datum)*1.414214-.29);
    }
    #endif
    float altitude=datum-streetGrid.z;
    #ifndef NATURAL_TERRAIN
    #ifdef ANCHORED_GRADE
    float above=instanceMatrix[3].y-parcelGrid.w;
    #else
    float above=cameraPosition.y+relative.y-parcelGrid.w;
    #endif
    if(above>0.){
        vec2 uv=(locationXZ-parcelGrid.xy)/vec2(textureSize(terraces,0));
        if(all(greaterThan(uv,vec2(0.)))&&all(lessThan(uv,vec2(1.)))){
            vec4 lot=textureLod(terraces,uv,0.);
            float delta=dot(lot.rg,vec2(256.,1.))*SUMMIT_SCALE-datum*lot.a;
            float roof=(127.5*lot.b+1.)*parcelGrid.z;
            float base=smoothstep(0.,max(parcelGrid.z,2.*abs(delta)),above);
            altitude+=delta*base*(1.-smoothstep(roof,roof+2.*parcelGrid.z,above));
        }
    }
    #endif
    #endif
    #if defined(ANCHORED_GRADE) || defined(CONTACT_GRADE)
    // Staff, visitors and carried items stand on the finished floor, even at
    // the back of a steep lot. Keep rooftop actors on their usual datum.
    vec3 anchor=instanceMatrix[3].xyz;
    if(anchor.y<roomLevel.y+parcelGrid.w&&all(greaterThanEqual(anchor.xz,roomFootprint.xy))
        &&all(lessThanEqual(anchor.xz,roomFootprint.zw)))altitude=roomLevel.x-streetGrid.z;
    #endif
    #ifdef FITTING_GRADE
    if(spec.z>=0.)altitude=spec.z-streetGrid.z;
    #endif
    #ifdef COURT_GRADE
    vec3 site=cameraPosition+relative;
    #ifdef CABIN_GRADE
    site=modelMatrix[3].xyz;
    altitude=gradeHeight(site.xz)-streetGrid.z;
    #endif
    altitude=courtHeight(site,altitude+streetGrid.z)-streetGrid.z;
    #elif defined(ANCHORED_GRADE) || defined(MOTOR_GRADE) || defined(CONTACT_GRADE)
    altitude=courtHeight(instanceMatrix[3].xyz,altitude+streetGrid.z)-streetGrid.z;
    #endif
    cityRise=altitude;
    #ifdef PAVEMENT_GRADE
    mirrorClip+=mirrorVP[1].xyw*altitude;
    #endif
    gl_Position+=projectionMatrix*viewMatrix[1]*altitude;
    relative.y+=altitude;
    if(cityFold.z<=0.)return;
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
