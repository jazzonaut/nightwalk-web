// River kit finishes. Avoid the street reflection loop on large, elevated surfaces.
varying vec3 N,metres;
flat in vec4 coating;
flat in vec2 layoutData;
varying vec2 galleryGrid;
uniform float riverEnd,districtStrength;
uniform vec3 quarterTint[8];
uniform sampler2D masonryMap,roomAtlas,courtMap;
// Coursed granite with a dark splash zone and runoff under the coping.
vec3 quayStone(vec2 uv){
  float grit=texture2D(masonryMap,uv*.14).g;
  float drip=texture2D(aggregate,uv*vec2(.22,.025)).r;
  vec2 blocks=uv/vec2(1.48,.61);
  blocks.x+=.5*mod(floor(blocks.y),2.);
  vec2 joint=abs(fract(blocks)-.5);
  float edge=max(joint.x,joint.y);
  float mortar=smoothstep(.454,.49+fwidth(edge),edge);
  float dry=smoothstep(.38,1.45,metres.y-quayTide+.58*(drip-.5));
  vec3 colour=mix(vec3(.019,.032,.049),vec3(.113,.143,.198),dry);
  return colour*(.32+.41*grit+.29*hash(floor(blocks))+.31*drip)*(1.-.7*mortar);
}

// The recessed grille has a bronze fanlight above straight vertical bars.
// layoutData holds the first pier coordinate and centre spacing in metres.
vec3 quayBay(vec3 stone,vec3 n){
  float u=abs(n.x)>.5?metres.z:abs(metres.x);
  float bay=(u-layoutData.x)/layoutData.y;
  vec2 p=vec2((fract(bay)-.5)*layoutData.y,metres.y-1.82);
  float radius=min(1.72,.5*layoutData.y-.91);
  vec2 arch=vec2(p.x,max(p.y,0.));
  float dist=length(arch)-radius;
  float aa=clamp(fwidth(u)+fwidth(p.y),.015,.26)*.5;
  float angle=atan(arch.x,max(.001,arch.y));
  float joint=abs(fract(angle*4.14+.5)-.5);
  float courses=mix(.5,1.,smoothstep(.015,.048+aa,joint));
  vec3 ring=vec3(.16,.18,.23)*(.57+stone.g*3.)*mix(1.,courses,step(0.,p.y));
  stone*=.35+.65*smoothstep(.32,1.15,.5*layoutData.y-abs(p.x));
  stone=mix(stone,ring,1.-smoothstep(.28-aa,.28+aa,dist));
  float bars=abs(fract((p.y>0.?angle*3.82:p.x*2.35)+.5)-.5);
  float grille=smoothstep(.075,.13+aa,bars)*smoothstep(.04,.08+aa,abs(p.y));
  float lamp=hash(vec2(floor(bay),sign(metres.x)+sign(n.z)));
  vec3 amber=vec3(1.,.393,.105);
  float light=(.13+.83*step(.43,lamp))*smoothstep(-1.6,.5,p.y);
  vec3 panes=vec3(.012,.024,.048)+amber*light*(.28+.72*smoothstep(.03,.24,p.y));
  vec3 inset=mix(vec3(.026,.023,.029),panes,grille);
  inset*=smoothstep(.04,.43,-dist);
  inset=mix(vec3(.016,.023,.039),inset,smoothstep(.04,.36,metres.y));
  inset+=vec3(.23,.116,.048)*(1.-smoothstep(.025,.055+aa,abs(dist+.18)));
  return mix(stone,inset,1.-smoothstep(-aa,aa,dist));
}
void main(){
 fadeDetail(riverEnd);
 vec3 n=normalize(N),eye=normalize(cameraPosition-P);
 vec2 uv=faceMetres(metres,n);
 int kind=int(coating.a);
 vec3 c=coating.rgb;
 if(kind==48||(kind>=21&&kind<=28)||(kind>=31&&kind<=34)||(kind>=43&&kind<=45)){
   // Signs face both ways. Reverse the back face so it remains legible from the lift.
   bool side=abs(n.x)>.5;
   vec2 st=(vec2(side?metres.z:metres.x,metres.y)-layoutData)/vec2(4.6,.68);
   st.x*=side?-sign(n.x):sign(n.z);
   vec2 coord=clamp(st+.5,.012,.988);
   int row=kind==48?15:kind>=43?kind-31:kind>=31?kind-23:kind-21;
   float panels=float(textureSize(courtMap,0).y)/128.;
   coord.y=(panels-1.-float(row)+coord.y)/panels;
   vec3 ink=texture2D(courtMap,coord).rgb;
   c=abs(n.y)<.5?ink*ink*vec3(1.63,1.31,1.08):vec3(.11,.055,.021);
 }else if(kind==49){
   // Hammered celadon glass, warm from below with cool reflections from the rail.
   vec2 st=metres.xz;
   float grain=texture2D(aggregate,st*.83).r;
   float cloud=texture2D(masonryMap,st*.23).g;
   vec3 r=reflect(-eye,n);
   float glint=pow(max(0.,1.-abs(r.y-.42)),12.);
   c=mix(vec3(.012,.085,.084),vec3(.11,.49,.37),grain*cloud);
   c+=vec3(.36,.22,.094)*glint*(.42+grain);
   c+=vec3(.04,.17,.22)*pow(1.-abs(dot(n,eye)),2.);
 }else if(kind==46){
   // Wet glass in front of tumbling linen. Opposite stacks alternate wash cycles.
   vec2 p=(metres.zy-layoutData)*3.45;
   float phase=time*3.*step(.5,mod(round(layoutData.x)+round(layoutData.y),2.));
   vec2 spin=mat2(cos(phase),sin(phase),-sin(phase),cos(phase))*p;
   float linen=texture2D(aggregate,.43*spin).r;
   float fold=smoothstep(.22,.62,linen+.24*spin.x-.35*p.y);
   c=mix(vec3(.006,.013,.028),vec3(.23,.36,.38)*linen,fold);
   c*=1.-.77*smoothstep(.62,1.,length(p));
   c+=vec3(.39,.29,.19)*exp(-80.*abs(length(p)-.82))*max(0.,p.y);
   c+=vec3(.18,.23,.31)*pow(1.-abs(dot(n,eye)),3.);
 }else if(kind==38||kind==39||kind==42){
    // Rain-dark aggregate and a flush, interrupted centre stripe.
    float grit=texture2D(aggregate,uv*.84).r;
    float damp=texture2D(masonryMap,uv*.16).g;
    float edge=pow(max(0.,1.-abs(dot(eye,n))),3.);
    c=vec3(.039,.049,.088)*(.35+grit)+vec3(.095,.144,.29)*edge*(.4+baseWetness*damp);
    c+=vec3(.24,.108,.038)*pow(max(0.,1.-abs(sin(uv.y*.39))),3.)*baseWetness*grit;
    if((kind==39||kind==42)&&fract((kind==42?metres.x:metres.z)*.21)<.5)c+=vec3(.42,.38,.28)*(.45+grit);
    c*=.43+.57*max(0.,n.y);
 }else if(kind==35){
   vec4 field=texture2D(mineral,uv/(textureSpan*.43));
   vec2 joint=abs(fract(uv/vec2(.86,.61))-.5);
   float seam=smoothstep(.467,.5,max(joint.x,joint.y));
   vec2 slope=(field.rg-.5)*.24*surfaceWear;
   float rim=1.-clamp(abs(dot(eye,n)+dot(slope,eye.xy)),0.,1.);
   c=vec3(.049,.068,.134)*(.39+.68*field.b+.34*n.y)*(1.-.7*seam)*mix(1.,field.a,surfaceWear);
   c+=vec3(.05,.074,.148)*rim*rim*(1.38-field.b+.3*baseWetness);
 }else if(kind==60||kind==61){
    // Retain timber on the inside of the counters. Each outward-facing pair
    // shares one light source, with separate room views behind the transoms.
    vec2 grid=vec2(metres.z/layoutData.y,(metres.y-layoutData.x-.6)/2.19);
    if(kind==61){
      float y=metres.y-layoutData.x;
      grid=vec2((metres.z+layoutData.y)*2./teaBay,y<4.4?(y-.78)/3.03:(y-5.22)/3.29);
    }
    vec2 q=vec2(fract(grid.x),grid.y);
    float pair=floor(grid.x*.5);
    float upper=step(5.,metres.y-layoutData.x);
    vec2 district=floor(P.xz-metres.xz+.5);
    float lit=hash(vec2(pair+upper*7.,district.y));
    vec2 view=clamp(q+vec2(eye.z,-eye.y)*.17,.045,.955);
    float tile=floor(hash(vec2(floor(grid.x),layoutData.x+upper)+district)*16.);
    vec2 atlas=(vec2(mod(tile,4.),floor(tile*.25))+view)*.25;
    vec3 room=textureGrad(roomAtlas,atlas,dFdx(grid)*.25,dFdy(grid)*.25).rgb;
    float recess=smoothstep(.01,.17,min(min(q.x,1.-q.x),min(q.y,1.-q.y)));
    vec3 lamp=mix(vec3(.29,.57,.65),vec3(1.,.51,.19),smoothstep(.2,.48,lit));
    vec3 glass=room*room*lamp*(.47+lit*1.46)+vec3(.014,.028,.049);
    glass+=.16*streetReflection(reflect(-eye,n),2.);
    float pier=abs(fract(grid.x*.5+.5)-.5)*(kind==61?teaBay:2.*layoutData.y);
    c=n.x<-.5?glass*(.37+.63*recess)+vec3(.27,.094,.022)*exp(-pier*2.7-abs(q.y-.65)):
      vec3(.12,.043,.018)*(.6+texture2D(aggregate,uv*vec2(.21,1.67)).r);
 }else if(kind==36){
   vec2 panes=(metres.zy-layoutData)/vec2(5.46,3.54)+.5;
   vec2 st=vec2(1.-panes.x,panes.y);
   float room=floor(hash(layoutData+vec2(floor(st.x*2.),0.))*16.);
   vec2 tile=vec2(mod(room,4.),floor(room*.25));
   vec2 coord=vec2(fract(st.x*2.),st.y)+vec2(eye.z,-eye.y)*.18;
   vec3 interior=textureGrad(roomAtlas,(tile+clamp(coord,.042,.958))*.25,dFdx(st)*vec2(.5,.25),dFdy(st)*vec2(.5,.25)).rgb;
   float trim=1.-smoothstep(.004,.012,abs(st.x-.5));
   c=interior*interior*vec3(2.7,1.63,.98)*(.57+.43*st.y)*(1.-.9*trim);
   c+=vec3(.06,.085,.17)*pow(1.-abs(dot(eye,n)),2.);
 }else if(kind==20||kind==37||kind==50){
   vec2 slabs=uv/vec2(.82,1.64);
   vec4 paving=texture2D(mineral,uv/(textureSpan*.43));
   float grain=paving.b*mix(1.,paving.a,surfaceWear);
   float fleck=texture2D(masonryMap,uv*.19).g;
   vec2 joint=abs(fract(slabs)-.5);
   float rim=smoothstep(.467,.498,max(joint.x,joint.y));
   float fres=pow(max(0.,1.-abs(dot(n,eye))),3.);
   c=vec3(.035,.053,.098)*(.35+grain+.29*fleck)*(1.-.72*rim);
   c+=vec3(.071,.098,.19)*fres*(.22+baseWetness*fleck);
   float station=abs(abs(metres.z)-(kind==50?layoutData.y:layoutData.x));
   float aisle=abs(abs(metres.x)-(kind==50?courtWalk:layoutData.y));
   float bay=abs(fract(metres.z/8.+.5)-.5)*8.;
   float lamp=length(vec2(aisle-1.89,bay));
   float shop=length(vec2(max(0.,abs(metres.x)-4.),station-4.));
   float falloff=1./(1.+lamp*lamp)+1.2/(1.+shop*shop*.4);
   float streak=1./(1.+lamp*lamp*.41+abs(aisle-1.89)*6.);
   c+=vec3(1.,.418,.116)*(.38+grain)*(.46*falloff+.79*streak*baseWetness);
   // The two drops are either side of the tram canopy. Reuse its local
   // coordinates for soft spill and leave the light pool to nearby props.
   vec2 underLamp=vec2(abs(metres.x)-4.,station);
   c+=vec3(.16,.075,.025)*max(n.y,0.)/(1.+.53*dot(underLamp,underLamp));
   if(kind==37){
     vec2 tree=metres.xz+vec2(3.,0.);
     vec2 lantern=abs(tree)-vec2(4.08,1.63);
     float ring=abs(length(tree)-5.31);
     c*=.77+.23*smoothstep(.22,.31,ring);
     c+=vec3(.95,.39,.084)*(.25+grain)*(.77/(1.+dot(lantern,lantern))+.084/(1.+21.*ring*ring));
   }
   // Shop lights rake across the windowside pavement and catch the rail caps.
   float along=abs(fract(metres.z/6.)-.5)*6.;
   float strip=1.-smoothstep(15.,20.,abs(metres.z));
   float pool=1./(1.+pow(abs(metres.x+8.)*.76,2.)+.15*along*along);
   c+=vec3(.68,.27,.078)*pool*strip*(.17+.69*grain);
   if(kind==50 && abs(metres.z)<layoutData.x && n.y>.9){
      // Polished basalt under the arcade. Soft penumbrae around fluted bases,
      // and broad reflections stretched away from each paper shade.
      vec2 p=vec2(metres.x-teaPost,mod(metres.z+layoutData.x,teaBay)-.5*teaBay);
      vec2 lampDelta=vec2(p.x-2.39,p.y);
      float shadow=smoothstep(.22,1.04,length(p*vec2(.88,1.14)));
      float border=smoothstep(-11.2,-9.6,metres.x)*(1.-smoothstep(-5.3,-4.24,metres.x));
      vec2 streakUV=lampDelta-1.6*eye.xz;
      float sheen=1./(1.+6.*streakUV.x*streakUV.x+streakUV.y*streakUV.y);
      vec3 stone=vec3(.046,.044,.057)*(.56+grain*.69+fleck*.36);
      float pool=1./(1.+.7*dot(lampDelta,lampDelta))+.65/(1.+.84*pow(abs(p.x+1.63),2.));
      stone+=vec3(.88,.396,.129)*(.21+grain)*(.62*pool+.57*sheen);
      // Reflect the illuminated cove and the pair of pendants in each bay.
      // Project from the virtual source below the polished floor along the eye ray.
      vec2 viewSlope=eye.xz/max(.13,eye.y);
      vec2 reflected=p-2.99*viewSlope;
      reflected.y=mod(reflected.y+.5*teaBay,teaBay)-.5*teaBay;
      reflected.x=abs(reflected.x)-2.39;
      float bloom=1./(1.+dot(reflected,reflected)*6.);
      float counter=p.x+2.44-viewSlope.x;
      float ribbon=1./(1.+counter*counter*12.);
      vec2 pot=vec2(metres.x-teaPotX,abs(p.y)-teaPotOffset);
      float contact=smoothstep(.15,.83,length(pot));
      stone+=vec3(.99,.48,.156)*(.43*bloom+.18*ribbon)*(.25+grain)*(.56+.44*baseWetness);
      stone+=vec3(.016,.047,.049)*max(0.,1.-abs(p.x)*.31);
      stone*= (.21+.79*shadow)*(.32+.68*border)*(1.-.47*rim)*(.26+.74*contact);
      c=mix(c,stone,smoothstep(0.,1.4,layoutData.x-abs(metres.z)));
   }
   c*=.26+.74*max(0.,n.y);
 }else if(kind==0){
   float edge=1.-abs(dot(n,eye));
   float grain=texture2D(masonryMap,uv*.34).g;
   float fill=.28+.38*max(0.,n.y)+.14*abs(n.x)+.14*grain;
   c*=vec3(.69,.78,1.)*fill*ambientScale;
   c+=vec3(.092,.123,.23)*edge*edge*(.5+grain);
   c+=flashPower*flash*boltLight*.016*max(0.,dot(n,stormDirection));
 }else if(kind==13){
    c=foundryBrass(uv,n,eye)*vec3(.82,.89,1.)*(.61+.28*n.y);
 }else if(kind==14 || kind==18){
    // Sandblasted glass and ribbed silk. Suppress subpixel rings in distant lanterns.
    float textile=texture2D(aggregate,uv*.44).r;
    float rib=kind==18?metres.y*19.:uv.x*38.;
    float groove=1.-smoothstep(.015,.09+fwidth(rib),abs(fract(rib)-.5));
    float glow=.71+.39*textile-.31*groove*(1.-smoothstep(.12,.55,fwidth(rib)));
    float rim=abs(dot(n,eye));
    c=glow*(.41+.81*rim)*(kind==18?vec3(2.62,.45,.065):vec3(2.3,1.04,.245));
 }else if(kind==15 || kind==16 || kind==19){
    // Use the surface field for the existing lacquer reflection. A second coat
    // would repeat the expensive probe lookup across the entire station.
    vec4 field=texture2D(mineral,uv/(textureSpan*.43));
    vec2 slope=(field.rg-.5)*.2*surfaceWear;
    vec3 r=reflect(-eye,normalize(n+vec3(slope.x,slope.y,-slope.x)));
    float fleck=field.b*mix(1.,field.a,surfaceWear);
    float shine=pow(max(0.,1.-abs(r.y-.39)),9.);
    if(kind==16){
       float vein=texture2D(masonryMap,uv*vec2(.18,1.94)).g;
       c=vec3(.24,.084,.031)*(.18+.43*fleck+.54*vein);
    }else if(kind==19){
       c=vec3(.29,.046,.032)*(.47+.57*fleck);
    }else c=vec3(.021,.036,.076)*(.68+.5*fleck);
    c+=vec3(.18,.22,.33)*(shine*.59+max(0.,n.y)*.24);
    c+=vec3(.33,.145,.043)*pow(max(0.,r.y),8.);
 }else if(kind==17 || (kind==10 && abs(n.y)>.9)){
    vec2 grid=uv/vec2(1.34,.73);
    grid.x+=.5*mod(floor(grid.y),2.);
    vec2 edge=abs(fract(grid)-.5);
    float seam=max(edge.x,edge.y);
    float gap=smoothstep(.479,.497,seam)*(1.-smoothstep(.04,.3,fwidth(grid.x)));
    float grain=texture2D(mineral,uv/(textureSpan*.43)).b;
    float veins=texture2D(masonryMap,uv*.12).b;
    c=vec3(.11,.15,.25)*(.44*veins+.57*grain+.1);
    c+=vec3(.086,.113,.235)*pow(max(0.,1.-abs(dot(n,eye))),4.)*(.16+baseWetness*veins);
    c*=1.-.7*gap;
    c+=vec3(.12,.14,.21)*smoothstep(.467,.481,seam)*(1.-gap)*.22;
    c*=.47+.53*max(0.,n.y);
    // Approximate pools on the level decks in local coordinates. The lamp rhythm
    // follows the same radius and roof height as the geometry.
    float radius=layoutData.x;
    bool roof=abs(metres.y-layoutData.y)<.2;
    float pitch=roof?radius*.61/4.4:radius/5.;
    float index=clamp(floor(abs(metres.x)/pitch+.5),roof?0.:1.,4.);
    vec2 delta=vec2(abs(metres.x)-index*pitch,roof?metres.z+.28:abs(metres.z)-2.42);
    float pool=1./(1.+dot(delta,delta));
    vec2 spec=delta+eye.xz*(roof?2.86:1.86)/max(.06,eye.y);
    float gleam=1./(1.+dot(spec,spec)*1.8);
    c+=vec3(.47,.185,.039)*(pool+.82*gleam*baseWetness)*(.29+grain)*max(n.y,0.);
    if(roof){
      vec2 bed=max(vec2(0.),abs(vec2(abs(metres.x)-(radius-6.),abs(metres.z)-portHalfDepth*.65))-vec2(4.3,1.9));
      float shade=min(dot(bed,bed),pow(max(0.,abs(metres.z+1.)-.55),2.)+max(0.,abs(metres.x)-radius*.305));
      c*=.36+.64*smoothstep(.0,.68,shade);
    }
 }else if(kind==57||kind==58){
    c=quayStone(uv);
    if(kind==58)c=quayBay(c,n);
 }else if(kind==11 || kind==12){
    vec3 grain=texture2D(masonryMap,uv/vec2(4.,6.)).rgb;
    float rib=abs(fract(metres.z/3.2)-.5);
    float groove=smoothstep(.018,.04+fwidth(rib),rib);
    vec3 stone=vec3(.16,.19,.32)*(.34+.68*grain.g);
    if(kind==11){
      // Stagger the ashlar joints on structural stone. Suppress unresolved
      // seams at distance and darken the returns beneath slabs.
      vec2 block=uv/vec2(1.46,.68);
      block.x+=.5*mod(floor(block.y),2.);
      vec2 joint=abs(fract(block)-.5);
      float edge=max(joint.x,joint.y);
      float seam=smoothstep(.454,.494+fwidth(edge),edge);
      stone*=vec3(.72,.79,.78)*(.76+.33*hash(floor(block)))*(1.-.73*seam);
      stone*=1.+.42*min(0.,n.y);
    }
    if(kind==12){
      stone*=.34+.66*groove;
      float lamp=pow(max(0.,n.y),3.)*smoothstep(.0,1.,abs(metres.z)/portHalfDepth);
      stone+=lamp*vec3(.62,.27,.078);
    }
    c=stone+vec3(.07,.105,.23)*max(0.,n.y)+vec3(.21,.095,.03)*pow(max(0.,n.y),6.);
 }else if(kind==52){
    // Local angular divisions and height along the flaring enamel section.
    vec2 g=galleryGrid;
    vec2 aa=min(vec2(.38),fwidth(g));
    vec2 edge=abs(fract(g)-.5);
    vec2 joint=smoothstep(.454-aa,.491+aa,edge);
    float seam=max(joint.x,joint.y);
    float brass=pow(max(0.,dot(reflect(-eye,n),normalize(vec3(.24,.65,.42)))),12.);
    float fleck=texture2D(masonryMap,metres.xy*.67).g;
    float rim=1.-abs(dot(n,eye));
    float glow=exp(-abs(g.x)*.58);
    vec3 enamel=vec3(.009,.051,.068)*(.6+fleck+.72*rim)+vec3(.18,.067,.018)*glow;
    float light=(1.-smoothstep(1.91,2.06,abs(g.x)))*(1.-smoothstep(4.91,5.04,g.y));
    vec3 lamp=vec3(1.85,.78,.203)*(.83+.29*fleck-.26*edge.x)*(.42+.58*exp(-g.x*g.x*.48));
    c=mix(mix(enamel,lamp,light),vec3(.29,.144,.052)*(.56+brass),seam);
 }else if(kind==10||kind==30||kind==40||kind==41||kind==51||kind==53||kind==54||kind==55||kind==56||kind==59){
    // The long facade wraps past 45 degrees. Keep room addresses continuous around each bend.
    if(kind==41||kind==40||kind==51)uv=metres.zy;
    // Moonport stone spandrels, brass reveals and recessed apartment lights.
    vec2 grid=uv/vec2(2.58,4.2);
    if(kind==40)grid=vec2(metres.z/3.3,(metres.y-layoutData.y)/3.4);
    if(kind==53||kind==54)grid=galleryGrid;
    // Divide the complete street return into whole rooms between structural piers.
    if(kind==51)grid.x=(metres.z/layoutData.x+1.)*.5*layoutData.y;
    // Tram-facing rooms use the actual distance between piers and start
    // at a balcony sill. End walls keep their own horizontal coordinate.
    bool tramSide=kind==56||(kind==55&&abs(n.x)>.5);
    if(tramSide)grid=vec2(metres.z/layoutData.x,(metres.y-layoutData.y)/4.2);
    if(kind==59)grid=vec2(abs(n.x)>.5?metres.z/3.:(metres.x+10.82)/2.58,(metres.y-layoutData.x)/layoutData.y);
    bool residential=kind==59||kind==30||kind==41||kind==51||kind==55||kind==56;
    vec2 pane=fract(grid)-.5;
    vec2 aa=min(fwidth(grid),vec2(.24));
    vec2 edge=abs(pane);
    vec2 mask=1.-smoothstep(vec2(.365,.31),vec2(.38,.33)+aa,edge);
    vec2 address=floor(grid)*13.2+floor((P.xz-metres.xz)*.34+.5);
    float lit=smoothstep(residential?.34:.65,residential?.72:.91,noise(address));
    if(kind==53||kind==54){
      lit=kind==54?.98:.56+.44*hash(address);
      mask=1.-smoothstep(vec2(.39,.33),vec2(.45,.39)+aa,edge);
    }
    // Group shop lights by frontage, then vary apartment glazing by address.
    if(kind==40){
      float shop=hash(vec2(floor(grid.x/3.),layoutData.x));
      lit=shop<.32?.065:shop<.8?.56:1.;
    }
    if(residential){
      float occupied=hash(address+floor(metres.xz*.052));
      lit*=.06+.81*smoothstep(.34,.66,occupied);
      if(hash(address+17.)>.936){
        mask=1.-smoothstep(vec2(.435,.382),vec2(.45,.4)+aa,edge);
        lit=.98;
      }
    }
    if(tramSide){
      // Quiet pairs of flats separate the occupied rooms. Preserve the
      // contrast of the train lights and the portals at either end.
      float suite=hash(floor(address/26.4));
      lit*=mix(.12,.78,smoothstep(.33,.64,suite));
      mask*=1.-smoothstep(vec2(.29,.252),vec2(.32,.288)+aa,edge);
    }
    vec3 stone=texture2D(masonryMap,uv/vec2(5.76,5.12)).rgb;
    vec3 base=vec3(.096,.126,.212)*(.31+stone.g*.46+.23*abs(n.x));
    base*=.69+.31*smoothstep(.0,.08,abs(pane.y-.42));
    if(residential){
      base*=vec3(.46,.51,.68);
      float depth=abs(pane.x);
      float side=smoothstep(.35,.39,depth)*(1.-smoothstep(.41,.44,depth));
      base+=vec3(.041,.045,.077)*side;
      base*=.51+.49*smoothstep(.31,.43,edge.y);
    }
    vec2 inset=pane-vec2(dot(eye,vec3(n.z,0.,-n.x)),eye.y)*.16;
    // Sample the recessed wall with derivatives from the uninterrupted facade.
    // Four tiles per axis, with a gutter so adjacent rooms never leak at the frame.
    float room=floor(hash(address)*16.);
    vec2 origin=vec2(mod(room,4.),floor(room*.25));
    vec2 st=(origin+clamp(inset*vec2(.98,1.14)+.5,.047,.953))*.25;
    vec3 inside=textureGrad(roomAtlas,st,dFdx(grid)*.25,dFdy(grid)*.25).rgb;
    float shade=.59+.41*smoothstep(-.32,.0,inset.y);
    base+=vec3(.18,.077,.029)*lit*max(0.,1.-length(pane)*1.48);
    vec3 window=mix(vec3(.006,.011,.029),inside*inside*vec3(2.03,1.19,.83)*shade,lit);
    vec2 frame=abs(edge-vec2(.385,.33));
    vec2 bevel=1.-smoothstep(vec2(.006),vec2(.019)+aa*.6,frame);
    base+=vec3(.024,.031,.056)*max(bevel.x,bevel.y);
    float sill=1.-smoothstep(.01,.038+aa.y,abs(pane.y+.405));
    base+=sill*vec3(.026,.036,.063)*(residential?.23:1.);
    float mullion=1.-smoothstep(.012,.024+aa.x,abs(pane.x+.115));
    window*=1.-.82*mullion;
    window+=vec3(.028,.039,.079)*(.35+edge.y);
    // A shadow under the reveal and a dim reflection carry across the unlit rooms.
    float insideEdge=min(.38-edge.x,.33-edge.y);
    window*=.52+.48*smoothstep(-.012,.09,insideEdge);
    window+=vec3(.034,.051,.095)*pow(1.-clamp(dot(n,eye),0.,1.),3.);
    if(kind==40 && mod(floor(grid.x),3.)==0.){
      // A full-height pair of glazed lobby doors with a central stile and two brass pulls.
      mask.y=1.-smoothstep(.31,.34+aa.y,pane.y);
      mask.x*=smoothstep(.007,.018+aa.x,edge.x);
      float handle=(1.-smoothstep(.004,.01+aa.x,abs(edge.x-.042)))*(1.-smoothstep(.055,.06+aa.y,abs(pane.y+.2)));
      window=mix(window,vec3(.84,.46,.12),handle);
    }
    c=mix(base,window,mask.x*mask.y*(1.-abs(n.y)));
 }else if(kind==1){
   vec2 panel=fract(uv*vec2(.73,.38));
   c=vec3(.92,.39,.093)*(.58+.42*panel.y)*smoothstep(.0,.11,panel.x);
 }else if(kind==2)c=vec3(2.4,.94,.18);
 else if(kind==4)c=vec3(3.,.054,.018)*(.15+.85*smoothstep(.6,.93,sin(time*3.)));
 else if(kind==5)c=vec3(2.4,2.2,1.74);
 else c=vec3(.062,.074,.115)*(.52+texture2D(masonryMap,uv*.18).r);
 // Tea metalwork stores the negative floor offset and local bay centre.
 if(layoutData.x<=teaPivot && kind!=14){
   vec3 q=metres+vec3(-teaPost,layoutData.x-teaPivot,-layoutData.y);
   vec3 l=vec3(mix(-1.47,2.39,smoothstep(-.86,.86,q.x)),2.88,0.)-q;
   float fall=1./(1.+.37*dot(l,l));
   float diffuse=max(0.,dot(n,normalize(l)));
   float highlight=pow(max(0.,dot(n,normalize(normalize(l)+eye))),22.);
   vec3 gold=vec3(1.,.442,.135);
   c*=vec3(.64,.62,.65)+gold*(.38+2.6*diffuse)*fall;
   // Warm return off the wood counter, cool fill from the celadon canopy.
   float counterSide=1.-smoothstep(-2.51,.94,q.x);
   float floorBounce=1./(1.+q.y*q.y*.46);
   c+=gold*(fall*(.07+highlight*1.35)+.09*diffuse);
   c+=vec3(.033,.087,.078)*max(n.y,0.)*(1.-counterSide*.69);
   c+=gold*(.07+.15*counterSide)*floorBounce*max(.16,-n.y);
   if(kind==49 && q.y>2.55){
     float radius=length(q.xz);
     float fan=cos(16.*atan(q.z,q.x));
     float radial=1./(1.+.69*radius*radius);
     c*=.53+.16*fan+.31*radial;
     c+=vec3(.012,.103,.071)*(.7+.24*fan)+gold*.36*radial;
   }
   if(kind==16 && n.y>.8){
     // Contact beneath each vessel and a shaded recess behind the shelf lip.
     vec2 vessel=vec2(metres.x+11.43,abs(q.z));
     float foot=min(length(vessel),min(length(vessel-vec2(0.,.57)),length(vessel-vec2(0.,1.79))));
     float recess=smoothstep(-12.94,-11.73,metres.x);
     c*= (.51+.49*recess)*(.28+.72*smoothstep(.08,.31,foot));
   }
   if(kind==13){
     vec3 r=reflect(-eye,n);
     float stripe=pow(max(0.,1.-abs(r.y-.15)),11.);
     c+=gold*(.12+1.17*stripe)*(.34+fall);
   }
 }
 // Carry the local glaze into the station without tinting lamps, rooms or brass.
 if((kind==15||kind==35||kind==52)&&coating.r>0.){
   vec3 tint=quarterTint[int(coating.r)-1];
   float weight=kind==35?.46:kind==52?.76:1.;
   vec3 pigment=c*(.55+1.15*tint)+tint*(kind==15?.12:.044);
   c=mix(c,pigment,districtStrength*weight);
 }
 gl_FragColor=vec4(fog(c),1.);
}
