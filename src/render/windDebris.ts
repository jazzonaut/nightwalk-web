import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { core, scenery, worldgen } from '../core/config.ts'
import { roadsBetween } from '../core/roads.ts'
import { onStreet, onTable, laneHalf } from '../core/streetPlan.ts'
import { touchesChannel } from '../core/waterways.ts'
import { hash, Rng } from '../core/seed.ts'

const street = scenery.street
const floor = worldgen.roads.road_height
// Allow for sideways flutter, the folded sheet and a full upload interval.
const margin = 1
const wind = core.weather

function clearPath(X: number, Z: number, dx: number, dz: number) {
  const travel = street.wind_debris_travel_m
  if (
    touchesChannel(
      X - (dx * travel) / 2 - margin,
      Z - (dz * travel) / 2 - margin,
      X + (dx * travel) / 2 + margin,
      Z + (dz * travel) / 2 + margin,
    )
  )
    return false
  // Sample at most a metre apart along both edges of the swept strip.
  const steps = Math.ceil(travel + 2 * margin)
  for (let j = 0; j <= steps; j++) {
    const d = (j / steps - 0.5) * (travel + 2 * margin)
    for (const edge of [-margin, margin]) {
      const a = X + dx * d + dz * edge,
        b = Z + dz * d + dx * edge
      if (!onStreet(a, b) || onTable(a, b)) return false
    }
  }
  return true
}

// Each road has its own stream. A packet keeps its timing when it leaves
// the batch and returns, even across a world chunk boundary.
export function* debrisPaths(
  x: number,
  z: number,
  spacing = street.litter_spacing,
  chance = street.wind_debris_chance,
  previous = new Map<string, boolean>(),
  next = new Map<string, boolean>(),
) {
  const { wind_debris_range_m: range, wind_debris_travel_m: travel } = street
  const reach = range + travel / 2 + margin + 0.32 + scenery.visibility.model_step
  if (!chance || !(spacing >= 4)) return
  for (const across of [true, false]) {
    const along = across ? x : z,
      cross = across ? z : x
    const speed = across ? wind.wind_x : wind.wind_z
    if (!speed) continue
    for (const road of roadsBetween(cross - reach, cross + reach)) {
      const width = Math.min(road.half, laneHalf)
      for (let i = Math.ceil((along - reach) / spacing); i * spacing <= along + reach; i++) {
        for (const side of [-1, 1]) {
          const rng = new Rng(
            hash(worldgen.seed, road.position, i, Number(side > 0), Number(across), 0x57494e44),
          )
          if (rng.double() >= chance) continue
          const lateral = road.position + side * (width - margin) * rng.range(0.27, 0.98)
          const X = across ? i * spacing : lateral,
            Z = across ? lateral : i * spacing
          const dx = across ? 1 : 0,
            dz = 1 - dx
          // Only check newly entered strips. Drop entries outside the new batch.
          const key = X + ',' + Z + ',' + dx
          const dry = previous.get(key) ?? clearPath(X, Z, dx, dz)
          next.set(key, dry)
          if (!dry) continue
          const phase = rng.double(),
            period = (travel / Math.abs(speed)) * rng.range(2.4, 3.8)
          const count = 2 + rng.int(4)
          for (let k = 0; k < count; k++) {
            const paper = k === 0 && rng.double() < 0.58
            // Separate stream so changing a scrap never reseeds its neighbours.
            const seed = rng.double()
            const response = new Rng(hash(rng.state, k, 0x414952))
            yield [
              X,
              Z,
              dx * Math.sign(speed),
              dz * Math.sign(speed),
              phase + (k ? response.range(-0.105, 0.14) : 0),
              period * response.range(0.88, 1.15),
              seed,
              paper ? rng.int(8) : -1 - response.int(4),
            ]
          }
        }
      }
    }
  }
}

const varyings = (direction: 'out' | 'in') => `
varying vec2 st;
varying float opacity;
flat ${direction} float sheet, variety, contact;
`
const vertexShader =
  varyings('out') +
  `
attribute vec4 lane, gust;
uniform float time,detailFadeStart;
uniform vec3 detailEye;
uniform vec4 footfall;
uniform float debrisTravel,debrisLift,debrisRange;
varying vec3 P;
mat2 turn(float a){return mat2(cos(a),sin(a),-sin(a),cos(a));}
// One gust has a quick onset and a longer tail. The next can catch a
// different edge of the scrap, even on a route with the same prevailing wind.
float puff(float t,float start,float peak,float end){
  return smoothstep(start,peak,t)*(1.-smoothstep(peak,end,t));
}
void main(){
  float clock=time/gust.y+gust.x;
  float phase=fract(clock);
  float seed=gust.z;
  vec4 r=fract(vec4(seed)*vec4(13.17,29.43,41.83,87.31)
             +floor(clock)*vec4(.618,.414,.732,.287));
  // A new scrap enters only at zero opacity.
  bool paper=gust.w>=0.;
  sheet=paper?mod(gust.w+floor(clock)*3.,8.):-1.-mod(-gust.w-1.+floor(clock),4.);
  variety=r.w;
  st=uv;
  float angle=6.283185*seed;
  float delay=.065+.13*r.x;
  float u=clamp((phase-delay)/(.58+.19*r.y),0.,1.);
  float peak=.22+.28*r.z;
  float blast=puff(u,.03,peak,.58+.14*r.x);
  float eddy=puff(u,.49,.66+.13*r.x,.99);
  // Damp paper mostly skids. Light dry leaves catch a second updraft.
  float freedom=paper ? .12+.55*r.y : .23+.77*r.w;
  float drift=smoothstep(0.,.54+.27*r.x,u);
  float run=mix(drift,smoothstep(.43,.98,u),.10+.4*r.z);
  float carry=.46+.54*r.y;
  float along=(run-.5)*carry+(1.-carry)*(r.w-.5);
  float wave=angle+u*(7.+6.*r.y);
  float lift=freedom*(blast*(.18+.78*r.x)+eddy*(.06+.61*r.z));
  float h=lift*debrisLift;
  float air=smoothstep(.0,.17,h);
  float sway=.31*(r.y-.5)+.27*sin(angle+run*4.)+.23*air*sin(wave);
  vec2 axis=lane.zw;
  vec2 center=lane.xy+axis*(along*debrisTravel)+vec2(-axis.y,axis.x)*sway;
  if(footfall.w>=0.&&footfall.w<.68&&abs(footfall.y-${floor.toFixed(5)})<.36){
    vec2 delta=center-footfall.xz;
    float kick=(1.-smoothstep(.16,.92,length(delta)))*sin(3.141593*footfall.w/.68);
    center+=.32*kick*delta/max(.08,length(delta));
    h+=.16*kick;
  }
  float size=paper ? .29+.17*seed : .115+.135*seed;
  float yaw=angle+(r.z-.5)*run*(paper?4.:10.)+.48*blast*sin(wave);
  contact=position.z<0.?1.:0.;
  vec3 p=vec3(position.x,0.,position.y);
  if(contact>.5){
    p.xz*=size*(1.12+2.*h);
  }else{
    // Curl around an off-centre crease. The free tip flexes with the wind.
    float curl=paper?.16+.29*r.x:.24+.37*r.z;
    p.x*=paper?.68+.4*r.w:.63+.48*r.y;
    p.y=abs(p.x+.09*p.z)*curl+p.z*p.z*(.16+.28*r.w);
    p.y+=p.z*p.z*air*.24*sin(wave*2.3+4.*p.z);
    float tilt=air*(.6*sin(wave)+.46*cos(wave*1.8));
    p.xy=turn(tilt)*p.xy;
    // Complete whole turns rather than rewinding the rotation on landing.
    float impulse=debrisLift*freedom*(.18+.78*r.x);
    float flips=step(paper?.44:.31,impulse)*sign(r.y-.5);
    float roll=flips*6.283185*smoothstep(.04+.1*r.z,.56+.12*r.x,u);
    roll+=air*(paper?.32:.72)*sin(wave*1.8+angle);
    p.yz=turn(roll+.41*air*cos(wave*1.41))*p.yz;
    p.xz=turn(yaw)*p.xz;
    p*=size;
    p.y+=max(h,.5*size*abs(sin(roll)));
    p.y=max(.004,p.y);
  }
  P=vec3(center.x,${floor.toFixed(5)}+.009,center.y)+p;
  float dist=distance(P,detailEye);
  opacity=(1.-smoothstep(detailFadeStart*debrisRange,debrisRange,dist))
          *smoothstep(0.,delay,phase)*(1.-smoothstep(.84,1.,phase));
  if(contact>.5)opacity*=.57*(1.-smoothstep(0.,.34,h));
  gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
}`

const fragment =
  varyings('in') +
  `
uniform sampler2D roadDecals;
uniform vec3 shadowLight;
void main(){
  vec2 q=st*2.-1.;
  if(contact>.5){
    gl_FragColor=vec4(.001,.001,.003,opacity*(1.-smoothstep(.04,.92,dot(q,q))));
    return;
  }
  vec3 color;
  float alpha=opacity;
  if(sheet>=0.){
    vec2 tile=vec2(mod(sheet,4.),floor(sheet/4.));
    vec4 tex=texture2D(roadDecals,(tile+st)*.25);
    color=tex.rgb*mix(vec3(.45,.53,.67),vec3(.76,.66,.54),variety)+vec3(.025);
    alpha*=tex.a;
  }else{
    // Bent stem, asymmetric blade, torn margins and branching veins.
    float t=clamp((q.y+.76)/1.76,0.,1.);
    float vein=q.x+.2*(variety-.5)*sin(t*4.);
    float blade=4.*t*(1.-t);
    float width=sheet== -1.?.34*blade:sheet== -2.?.74*blade*(1.35-t):
       sheet== -3.?.65*blade*(.8+.2*cos(t*21.)):.63*blade*(.5+t);
    float notch=.045*abs(sin(t*36.+sign(vein)*variety*12.))*blade;
    float edge=max(width-notch-abs(vein),min(.021-abs(vein),.45-t));
    float aa=max(.012,fwidth(edge));
    alpha*=smoothstep(-aa,aa,edge);
    vec3 base=mix(vec3(.125,.045,.018),vec3(.54,.253,.052),variety);
    if(sheet== -2.)base=mix(base,vec3(.33,.063,.021),.66);
    if(sheet== -4.)base=mix(base,vec3(.124,.132,.039),.72);
    float rib=abs(fract(t*6.-abs(vein)*1.6)-.5);
    color=base*(.71+.29*t+.32*(1.-smoothstep(.01,.045+aa,abs(vein)))+
       .14*(1.-smoothstep(.015,.08,rib))*(1.-smoothstep(.02,.14,aa)));
  }
  vec3 n=normalize(cross(dFdx(P),dFdy(P)));
  if(n.y<0.)n=-n;
  float sky=.51+.49*abs(dot(n,shadowLight));
  vec3 lit=color*(sky*ambientScale+flashPower*flash*.17);
  lit+=lampLight(n,normalize(cameraPosition-P),color,.86,.05);
  gl_FragColor=vec4(fog(lit),alpha);
}`
export class WindDebris {
  private mesh: T.Mesh<T.InstancedBufferGeometry, T.ShaderMaterial>
  private anchor = new T.Vector3(Infinity, 0, 0)
  private checked = new Map<string, boolean>()
  private dimensions = {
    debrisRange: { value: 0 },
    debrisLift: { value: 0 },
    debrisTravel: { value: 0 },
  }
  private step = 0
  private spacing = 0
  private chance = -1
  constructor(scene: T.Scene, uniforms: Record<string, T.IUniform>, shared: string) {
    // A negative local Z marks the contact quad. Draw it first in the same batch.
    const plane = mergeGeometries([
      new T.PlaneGeometry().translate(0, 0, -1),
      new T.PlaneGeometry(1, 1, 4, 6),
    ])!
    const geometry = new T.InstancedBufferGeometry()
    geometry.index = plane.index
    geometry.setAttribute('position', plane.attributes.position)
    geometry.setAttribute('uv', plane.attributes.uv)
    const material = new T.ShaderMaterial({
      uniforms: { ...uniforms, ...this.dimensions },
      vertexShader,
      fragmentShader: shared + fragment,
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      forceSinglePass: true,
    })
    this.mesh = new T.Mesh(geometry, material)
    this.mesh.name = 'Windblown leaves and paper'
    this.mesh.frustumCulled = false
    this.mesh.visible = false
    scene.add(this.mesh)
  }
  update(eye: T.Vector3) {
    const { litter_spacing: spacing, wind_debris_chance: chance } = street
    const mesh = this.mesh
    const {
      wind_debris_range_m: range,
      wind_debris_travel_m: travel,
      wind_debris_lift_m: lift,
    } = street
    const dims = this.dimensions
    dims.debrisLift.value = lift
    if (
      !core.graphics.wind_debris_enabled ||
      !chance ||
      Math.abs(eye.y - floor) > range + lift + margin + 0.16
    ) {
      mesh.visible = false
      return
    }
    const g = mesh.geometry
    if (
      range !== dims.debrisRange.value ||
      travel !== dims.debrisTravel.value ||
      this.step !== scenery.visibility.model_step ||
      this.spacing !== spacing ||
      this.chance !== chance ||
      this.anchor.distanceToSquared(eye) >= scenery.visibility.model_step ** 2
    ) {
      this.anchor.copy(eye)
      this.spacing = spacing
      this.chance = chance
      this.step = scenery.visibility.model_step
      if (travel !== dims.debrisTravel.value) this.checked.clear()
      dims.debrisRange.value = range
      dims.debrisTravel.value = travel
      const next = new Map<string, boolean>()
      const paths = Array.from(debrisPaths(eye.x, eye.z, spacing, chance, this.checked, next))
      this.checked = next
      let lane = g.getAttribute('lane'),
        gust = g.getAttribute('gust')
      if (!lane || lane.count < paths.length) {
        const capacity = T.MathUtils.ceilPowerOfTwo(Math.max(paths.length, 1))
        if (lane) g.dispose()
        lane = new T.InstancedBufferAttribute(new Float32Array(4 * capacity), 4)
        gust = new T.InstancedBufferAttribute(new Float32Array(4 * capacity), 4)
        g.setAttribute('lane', lane)
        g.setAttribute('gust', gust)
      }
      paths.forEach(([x, z, dx, dz, phase, period, seed, tile], i) => {
        lane.setXYZW(i, x, z, dx, dz)
        gust.setXYZW(i, phase, period, seed, tile)
      })
      lane.needsUpdate = gust.needsUpdate = true
      g.instanceCount = paths.length
    }
    mesh.visible = g.instanceCount > 0
  }
}
