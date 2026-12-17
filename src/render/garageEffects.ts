import * as T from 'three'
import { core, roadTraffic, scenery, physics } from '../core/config.ts'
import { isGarageVehicle, type Motor } from '../core/motor.ts'
import { Batch } from './batch.ts'

const V = T.Vector3
const up = new V(0, 1, 0)
const { smoothstep } = T.MathUtils
const paints = {
  drift: new T.Color(0.02, 1.25, 1.8),
  superbike: new T.Color(0.025, 1.65, 1.18),
  lowrider: new T.Color(2, 0.055, 0.44),
  monster: new T.Color(2, 0.38, 0.036),
  rocket: new T.Color(0.55, 0.085, 2),
  monowheel: new T.Color(0.06, 0.87, 2),
}
const hot = new T.Color(3, 0.61, 0.05),
  gold = new T.Color(2, 1.2, 0.18)
const historySize = 64
const sample = () => ({ time: -Infinity, left: new V(), right: new V(), strength: 0 })
type Sample = ReturnType<typeof sample>

// One draw for the occupied vehicle. Matrix columns carry a displacement,
// ribbon width, shape, age and world origin. Both eyes use the same history.
export class GarageEffects extends Batch {
  private car?: Motor
  private kind?: Motor['kind']
  private last = -Infinity
  private grounded = true
  private vertical = 0
  private pulseStart = -Infinity
  private pulseCenter = new V()
  private history = Array.from({ length: historySize }, sample)
  private head = 0
  private countSamples = 0
  private matrixData = new T.Matrix4()
  private tint = new T.Color()
  private a = new V()
  private b = new V()
  private emitter = new V()
  private heading = new T.Quaternion()
  private delta = new V()
  constructor(scene: T.Scene) {
    super(
      scene,
      new T.PlaneGeometry(),
      1,
      2 * historySize + 128,
      new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
        side: T.DoubleSide,
        forceSinglePass: true,
        vertexShader: `
    varying vec2 q;
    varying vec3 light;
    flat out vec2 style;
    void main(){
     vec3 origin=instanceMatrix[3].xyz, axis=instanceMatrix[0].xyz;
     float width=instanceMatrix[1].x;
     style=instanceMatrix[1].yz;
     light=instanceColor;
     q=uv*2.-1.;
     vec3 p;
     if(style.x==1.||style.x==3.){
       p=origin+vec3(position.x,0.,position.y)*width;
     }else{
       vec3 crossAxis=cross(cameraPosition-origin,axis);
       vec3 side=crossAxis/max(length(crossAxis),.00001);
       p=origin+axis*uv.y+side*width*position.x;
     }
     gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
    }`,
        fragmentShader: `
    varying vec2 q;
    varying vec3 light;
    flat in vec2 style;
    void main(){
     float x=abs(q.x), age=style.y;
     float energy;
     if(style.x==1.||style.x==3.){
       float r=length(q);
       float angle=atan(q.y,q.x);
       float ripple=.71+.29*sin(17.*angle+age*8.)*sin(7.*angle-age*11.);
       // A broken pressure front for the truck, concentric ripples for lighter vehicles.
       if(style.x==3.) r+=.036*sin(angle*13.+sin(31.*angle))+.025*cos(47.*angle);
       float d=abs(r-.82);
       float rim=1.-smoothstep(.008,.02+fwidth(r),d);
       float wave=exp(-d*17.)+.46*exp(-abs(r-.66)*56.);
       energy=(rim+wave*.62)*ripple*(1.-smoothstep(.92,1.,r));
     }else if(style.x==2.){
       energy=exp(-5.*x*x)*smoothstep(-1.,.35,q.y)*(1.-smoothstep(.75,1.,q.y));
     }else{
       energy=exp(-7.*x*x)*.38+exp(-95.*x*x)*1.4;
     }
     gl_FragColor=vec4(light*energy,1.);
    }`,
      }),
    )
    this.name = 'Garage light trails and impacts'
  }
  private quad(
    origin: T.Vector3,
    axis: T.Vector3,
    width: number,
    shape: number,
    age: number,
    tint: T.Color,
    gain: number,
  ) {
    if (gain <= 0) return
    const m = this.matrixData.identity().setPosition(origin)
    axis.toArray(m.elements, 0)
    m.elements[4] = width
    m.elements[5] = shape
    m.elements[6] = age
    this.putMatrix(m, this.tint.copy(tint).multiplyScalar(gain))
  }
  private ribbon(a: T.Vector3, b: T.Vector3, width: number, paint: T.Color, gain: number) {
    this.quad(a, this.delta.subVectors(b, a), width, 0, 0, paint, gain)
  }
  private trace(now: number, width: number, paint: T.Color, gain: number, strength: number) {
    const life = scenery.fleet.garage_trail_seconds
    let previous: Sample | undefined
    for (let i = 0; i < this.countSamples; i++) {
      const item = this.history[(this.head - i + historySize) % historySize]
      const age = (now - item.time) / life
      if (age >= 1) break
      if (previous) {
        const energy = gain * previous.strength * (1 - age) ** 2
        this.ribbon(item.left, previous.left, width, paint, energy)
        this.ribbon(item.right, previous.right, width, paint, energy)
      }
      previous = item
    }
    const newest = this.history[this.head]
    if (this.countSamples) {
      this.ribbon(newest.left, this.a, width, paint, gain * strength)
      this.ribbon(newest.right, this.b, width, paint, gain * strength)
      if (now - newest.time < life / (historySize - 1)) return
    }
    this.head = (this.head + 1) % historySize
    this.countSamples = Math.min(historySize, this.countSamples + 1)
    const point = this.history[this.head]
    point.time = now
    point.left.copy(this.a)
    point.right.copy(this.b)
    point.strength = strength
  }
  // Evaluate ballistic streaks from their age, without spawning particles per frame.
  private sparks(
    center: T.Vector3,
    age: number,
    radius: number,
    strength: number,
    paint: T.Color,
    drift = false,
  ) {
    const count = drift ? 18 : 48
    const duration = drift ? scenery.fleet.garage_trail_seconds : scenery.fleet.garage_pulse_seconds
    for (let i = 0; i < count; i++) {
      // Golden-angle distribution, with a separate sequence for particle speeds.
      const phase = (i * 0.414213562) % 1
      const t = drift ? (age + phase) % 1 : age
      const angle = i * 2.39996323
      const radial = radius * (0.45 + 0.55 * phase)
      const dx = Math.cos(angle) * radial,
        dz = Math.sin(angle) * radial
      const rise = 0.5 * physics.movement.gravity * duration * duration * (0.4 + phase)
      const travel = drift ? t : 0.53 + t * 0.7
      this.a.set(dx * travel, rise * t * (1 - t), dz * travel).add(center)
      this.delta.set(dx, rise * (1 - 2 * t), dz).multiplyScalar(0.04 + phase * 0.058)
      if (drift && this.car?.free) {
        this.delta.addScaledVector(this.car.free.velocity, -duration * 0.044)
        this.a.addScaledVector(this.car.free.velocity, -duration * t * 0.68)
      }
      this.quad(this.a, this.delta, 0.032 + 0.036 * phase, 2, t, paint, strength * (1 - t) ** 2 * 3)
    }
  }
  begin(car?: Motor) {
    this.count = 0
    if (car !== this.car || car?.kind !== this.kind) {
      this.car = car
      this.kind = car?.kind
      this.last = -Infinity
    }
  }
  draw(
    v: Motor,
    pos: T.Vector3,
    rot: T.Quaternion,
    time: number,
    fade: number,
    shine: Batch,
    lag: number,
  ) {
    if (v !== this.car || !isGarageVehicle(v.kind)) return
    const f = v.free,
      cfg = scenery.fleet,
      color = paints[v.kind]
    const gain = fade * cfg.garage_glow
    const ground = f?.surface ?? v.p.y
    this.emitter.lerpVectors(v.p, v.prev, lag)
    const lift = Math.max(0, this.emitter.y - ground)
    const speed = smoothstep(v.speed, 0, roadTraffic.speed_mps)
    const grounded = f?.touching ?? true
    const pulseLife = cfg.garage_pulse_seconds
    const wash = gain / (1 + lift * lift)
    // Project the coloured sill light onto the road, never onto the airborne chassis.
    this.emitter.y = ground + 0.055
    this.heading.setFromAxisAngle(up, v.yaw)
    this.b.set(v.width * 2, 1, v.length * 1.33)
    if (wash > 0)
      shine.put(
        this.emitter,
        this.b,
        this.tint.copy(color).multiplyScalar(wash * (v.parked ? 1.35 : 2.1 + speed)),
        this.heading,
      )
    if (!f || !core.graphics.speed_effects || !gain) {
      this.last = -Infinity
      return
    }
    if (time < this.last || time - this.last > cfg.garage_trail_seconds) {
      this.countSamples = 0
      this.pulseStart = -Infinity
    } else {
      const takeoff = this.grounded && !grounded
      const landing = !this.grounded && grounded
      const bounce = !grounded && f.vertical - this.vertical > physics.jump.force * 0.5
      if (
        (v.kind === 'lowrider' && takeoff) ||
        (v.kind === 'monster' && landing && this.vertical < 0) ||
        (v.kind === 'monowheel' && (takeoff || bounce))
      ) {
        this.pulseStart = time
        this.pulseCenter.copy(this.emitter)
        if (v.kind === 'monowheel' && !takeoff) this.pulseCenter.y = v.p.y + 0.06
      }
    }
    this.last = time
    this.grounded = grounded
    this.vertical = f.vertical
    const age = (time - this.pulseStart) / pulseLife
    if (age < 1) {
      const power = gain * (1 - age) ** 2
      const radius = v.width * 0.5 + v.length * (1 - (1 - age) ** 3)
      this.quad(
        this.pulseCenter,
        this.delta.setScalar(0),
        radius * 2,
        v.kind === 'monster' ? 3 : 1,
        age,
        color,
        power * 1.45,
      )
      this.sparks(
        this.pulseCenter,
        age,
        radius * 1.4,
        gain,
        v.kind === 'monster' ? hot : v.kind === 'lowrider' ? gold : color,
      )
    }
    if (v.kind === 'drift' && grounded && f.slipping) {
      for (const side of [-1, 1]) {
        this.emitter
          .set(side * v.width * 0.43, 0.05, -v.length * 0.32)
          .applyQuaternion(rot)
          .add(pos)
        this.sparks(
          this.emitter,
          time / cfg.garage_trail_seconds,
          v.width * 0.74,
          gain * speed,
          hot,
          true,
        )
      }
    }
    if (v.kind === 'superbike' || v.kind === 'monowheel' || v.kind === 'drift') {
      const mono = v.kind === 'monowheel',
        bike = v.kind === 'superbike'
      const x = mono ? 0.14 : bike ? 0.135 : v.width * 0.41
      const y = mono ? v.height * 0.5 : bike ? 0.81 : 1.22
      const z = mono ? -0.94 : bike ? -0.99 : -v.length * 0.5 + 0.12
      this.a.set(x, y, z).applyQuaternion(rot).add(pos)
      this.b.set(-x, y, z).applyQuaternion(rot).add(pos)
      const charge = bike
        ? Math.min(1, Math.abs(v.pitch) / roadTraffic.driving.superbike_pitch_rad)
        : mono
          ? Number(!grounded)
          : f.driftCharge
      this.trace(time, mono ? 0.17 : 0.115, color, gain, speed * (0.18 + 0.92 * charge))
    }
  }
}
