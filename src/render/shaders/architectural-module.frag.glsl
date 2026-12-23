// UV0 addresses the Cycles light atlas. UV1 carries metallic and emission coefficients.
uniform sampler2D irradiance;
varying vec3 worldNormal,pigment;
varying vec4 maps;
varying vec3 localPosition;
varying float weight;
void main(){
    if(weight<=coverageNoise())discard;
    vec3 V=normalize(cameraPosition-P),N=normalize(worldNormal);
    if(dot(V,N)<0.)N=-N;
    vec2 metres=faceMetres(P,N);
    float metal=maps.z;
    vec3 base=pigment*(.23+.2*metal);
    #ifdef BAKED
      // Unmapped fittings use the exporter's (0,1) sentinel in glTF coordinates.
      if(maps.x>.0001){
        vec3 baked=texture2D(irradiance,maps.xy).rgb;
        base=baked*1.14+base*.42;
      }
      #ifdef SALON
      // Light reflected from the row of downlights onto the fluted shell and the jambs.
      vec3 p=localPosition;
      vec3 fan=vec3(.39*p.x,p.y-3.85,p.z+.99);
      vec3 lamp=vec3(abs(p.x)-2.03,p.y-2.25,p.z+.6);
      float wash=exp(-1.5*dot(fan,fan))+ .78*exp(-2.2*dot(lamp,lamp));
      base+=vec3(.54,.18,.04)*wash;
      #endif
    #else
      float leaf=step(pigment.r,pigment.g)*step(pigment.b,pigment.g);
      base+=pigment*leaf*(.31+.39*abs(N.y));
    #endif
    vec3 c=architecturalFinish(base,N,V,metres,metal,.53);
    c+=pigment*maps.w*.68;
    c+=flashPower*flash*boltLight*.022*max(0.,dot(N,stormDirection));
    gl_FragColor=vec4(fog(c),1.);
}
