import * as T from 'three'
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
  const reach = range + travel / 2 + margin + scenery.visibility.model_step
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
            yield [
              X,
              Z,
              dx * Math.sign(speed),
              dz * Math.sign(speed),
              phase + 0.036 * k,
              period,
              rng.double(),
              paper ? rng.int(8) : -1,
            ]
          }
        }
      }
    }
  }
}

const vertexShader = `
attribute vec4 lane, gust;
uniform float time,detailFadeStart;
uniform vec3 detailEye;
uniform float debrisTravel,debrisLift,debrisRange;
varying vec3 P;
varying vec2 st;
varying float sheet, opacity, shade;
mat2 turn(float a){return mat2(cos(a),sin(a),-sin(a),cos(a));}
void main(){
  float seed=gust.z,angle=seed*6.283185;
  sheet=gust.w;
  st=uv;
  float phase=fract(time/gust.y+gust.x);
  // Smooth launch, two diminishing hops, then a slide and a rest.
  float u=clamp((phase-.09)/.69,0.,1.);
  float run=smoothstep(0.,1.,u);
  float arc=abs(sin(6.283185*u));
  float hop=arc*(1.-.72*u)*(.36+.64*seed);
  float air=smoothstep(0.,.18,hop);
  vec2 axis=lane.zw;
  float sway=.36*sin(angle+run*5.)+.23*air*sin(angle+u*11.);
  vec2 center=lane.xy+axis*(.6*(seed-.5)+(run-.5)*(debrisTravel-.6))+vec2(-axis.y,axis.x)*sway;
  float h=hop*debrisLift;
  float size=(sheet<0.?.19:.39)*(.8+.5*seed);
  vec3 p=vec3(position.x,abs(position.x)*.22+position.y*position.y*.25,position.y);
  p.y*=.65+.35*sin(angle+u*26.);
  p.yz=turn(air*(angle+u*9.)+.13*sin(angle))*p.yz;
  p.xz=turn(angle+run*(4.+6.*seed))*p.xz;
  p*=size;
  p.y=max(-h,p.y);
  P=vec3(center.x,${floor.toFixed(5)}+.018+h,center.y)+p;
  float dist=distance(P,detailEye);
  float endM=debrisRange;
  opacity=(1.-smoothstep(detailFadeStart*endM,endM,dist))*smoothstep(0.,.08,phase)*(1.-smoothstep(.84,.98,phase));
  shade=(.78+.22*sin(angle+u*13.))*(.76+.24*uv.x);
  gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
}`
const fragment = `
uniform sampler2D roadDecals;
varying vec2 st;
varying float sheet,opacity,shade;
void main(){
  vec3 color;
  float alpha=opacity;
  if(sheet>=0.){
    vec2 tile=vec2(mod(sheet,4.),floor(sheet/4.));
    vec4 tex=texture2D(roadDecals,(tile+st)*.25);
    color=tex.rgb*vec3(.55,.58,.72)+vec3(.019,.02,.028);
    alpha*=tex.a;
  }else{
    vec2 q=st*2.-1.;
    float edge=.51*(1.-q.y*q.y)-abs(q.x+.07*sin(q.y*3.));
    float aa=max(.012,fwidth(edge));
    alpha*=smoothstep(-aa,aa,edge);
    color=mix(vec3(.26,.074,.022),vec3(.47,.255,.061),shade);
    color*=.65+.35*st.y+.35*(1.-smoothstep(.01,.05+aa,abs(q.x)));
  }
  gl_FragColor=vec4(fog(color*shade*ambientScale+color*flashPower*flash*.17),alpha);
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
    const plane = new T.PlaneGeometry(1, 1, 2, 4)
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
      Math.abs(eye.y - floor) > range + lift + margin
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
