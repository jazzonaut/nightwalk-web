// Hash-based 2D value noise. Both functions return values in [0, 1).
float hash(vec2 p){
vec3 a=fract(p.xyx*vec3(.1031,.1030,.0973));
a+=dot(a,a.yzx+33.33);return fract((a.x+a.y)*a.z);}
float noise(vec2 p){
vec2 a=floor(p),f=fract(p);f=f*f*(3.-2.*f);
return mix(mix(hash(a),hash(a+vec2(1,0)),f.x),mix(hash(a+vec2(0,1)),hash(a+1.),f.x),f.y);}
