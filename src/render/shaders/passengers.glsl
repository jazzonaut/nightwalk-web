// Two seats per row, viewed through both panes. The far passenger is
// offset and softened behind the aisle. Coordinates are in metres.
flat in float seatsTaken;
vec3 passengers(vec3 glass, float row, float side, vec2 p) {
  if (seatsTaken == 0.) return glass;
  int pair = (int(seatsTaken) >> (2 * int(row))) & 3;
  if (pair == 0) return glass;
  bool nearSeat = (pair & (side > 0. ? 1 : 2)) != 0;
  float lean = sin(row * 8. + float(pair));
  p.x += nearSeat ? 0. : .095;
  p.y += .038 * lean;
  vec2 head = (p - vec2(.045 * lean, .0)) / vec2(.119,.15);
  vec2 coat = (p + vec2(.0,.34)) / vec2(.235,.191);
  float d = min(length(head),length(vec2(coat.x,max(coat.y,0.))));
  d = min(d, max(abs(p.x)*14.,abs(p.y+.16)*10.));
  float blur = clamp(length(fwidth(p))*5.,.05,.65);
  float figure = 1.-smoothstep(1.-blur,1.+blur,d);
  float halo = 1.-smoothstep(.08,.34,abs(p.x));
  vec3 lit = glass + vec3(.15,.078,.032)*halo*smoothstep(-.52,.04,p.y);
  return mix(lit,vec3(.012,.018,.029)+glass*.16,figure*(nearSeat?.96:.77));
}
