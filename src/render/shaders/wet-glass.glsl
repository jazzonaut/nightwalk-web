// Beads pin to a pane until a heavier drop starts sliding down its lane.
// Keep both the bright lower rim and darker lens smaller than the cell.
vec3 wetGlass(vec3 color,vec2 metres,float footprint){
    float strength=min(1.,rainFilm)*(1.-smoothstep(.004,.026,footprint));
    if(strength<=0.) return color;
    vec2 grid=metres*vec2(18.,12.);
    float column=hash(vec2(floor(grid.x),7.));
    float clock=time*(.49+column)+column*32.;
    float moving=step(.72,column);
    grid.y+=moving*(floor(clock)+smoothstep(.27,.98,fract(clock)));
    vec2 cell=floor(grid);
    float id=hash(cell);
    vec2 q=fract(grid)-.5+.44*(vec2(id,hash(cell+2.))-.5);
    q.y*=1.5-.81*moving;
    float radius=.04+.17*id*id;
    float aa=max(.016,footprint*10.);
    float drop=1.-smoothstep(radius-aa,radius+aa,length(q));
    float lip=(1.-smoothstep(.01,.045+aa,length(q+vec2(.32,.55)*radius)))*smoothstep(.38,.96,id);
    return color*(1.-.31*drop*strength)+vec3(.34,.5,.71)*strength*(lip+.09*drop);
}
