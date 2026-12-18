// Light trails, impact rings and spark fans for the occupied garage vehicle,
// drawn as one additive instanced batch.

import * as T from 'three'

import { core, roadTraffic, scenery, physics } from '../core/config.ts'
import { isGarageVehicle, type Motor } from '../core/motor.ts'
import { Batch } from './batch.ts'

const V = T.Vector3
const up = new V(0, 1, 0)
const { smoothstep } = T.MathUtils

/** HDR signature colour of each garage vehicle, used for sill light, trails and rings. */
const signatureColors = {
  drift: new T.Color(0.02, 1.25, 1.8),
  superbike: new T.Color(0.025, 1.65, 1.18),
  lowrider: new T.Color(2, 0.055, 0.44),
  monster: new T.Color(2, 0.38, 0.036),
  rocket: new T.Color(0.55, 0.085, 2),
  monowheel: new T.Color(0.06, 0.87, 2),
}

/** Spark colours: hot orange for tyre and landing sparks, gold for the lowrider hop. */
const hotSparks = new T.Color(3, 0.61, 0.05),
  goldSparks = new T.Color(2, 1.2, 0.18)

/** Shape IDs read by the fragment shader from instance matrix element 5. */
const shapeRibbon = 0,
  shapeRing = 1,
  shapeSpark = 2,
  shapeShockRing = 3

/** Ring buffer length for trail samples. */
const historySize = 64

/** Phase step (sqrt 2 - 1) and golden-angle step that scatter sparks without randomness. */
const sparkPhaseStep = 0.414213562,
  goldenAngle = 2.39996323

const createSample = () => ({ time: -Infinity, left: new V(), right: new V(), strength: 0 })

/** One recorded pair of trail emitter positions; `time` is in seconds. */
type Sample = ReturnType<typeof createSample>

/**
 * One draw for the occupied vehicle. Matrix columns carry a displacement axis,
 * ribbon width, shape, age and world origin. Both eyes use the same history.
 */
export class GarageEffects extends Batch {
  private vehicle?: Motor
  private kind?: Motor['kind']
  private lastTime = -Infinity
  private grounded = true
  private vertical = 0
  private pulseStart = -Infinity
  private pulseCenter = new V()
  private history = Array.from({ length: historySize }, createSample)
  private head = 0
  private sampleCount = 0

  // Per-frame scratch, reused to avoid allocation.
  private instanceTransform = new T.Matrix4()
  private tint = new T.Color()
  private trailLeft = new V()
  private trailRight = new V()
  private sparkPoint = new V()
  private shineScale = new V()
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

  /** Append one instance; rings lie flat, ribbons and sparks face the camera along `axis`. */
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
    const matrix = this.instanceTransform.identity().setPosition(origin)
    axis.toArray(matrix.elements, 0)
    matrix.elements[4] = width
    matrix.elements[5] = shape
    matrix.elements[6] = age
    this.putMatrix(matrix, this.tint.copy(tint).multiplyScalar(gain))
  }

  private ribbon(from: T.Vector3, to: T.Vector3, width: number, paint: T.Color, gain: number) {
    this.quad(from, this.delta.subVectors(to, from), width, shapeRibbon, 0, paint, gain)
  }

  /**
   * Draw both trail ribbons from the history to the current emitters in
   * `trailLeft` and `trailRight`, then record a new sample when one is due.
   */
  private trace(now: number, width: number, paint: T.Color, gain: number, strength: number) {
    const life = scenery.fleet.garage_trail_seconds
    let previous: Sample | undefined
    for (let i = 0; i < this.sampleCount; i++) {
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

    // Live segment from the newest sample to the emitters.
    const newest = this.history[this.head]
    if (this.sampleCount) {
      this.ribbon(newest.left, this.trailLeft, width, paint, gain * strength)
      this.ribbon(newest.right, this.trailRight, width, paint, gain * strength)
      if (now - newest.time < life / (historySize - 1)) return
    }

    this.head = (this.head + 1) % historySize
    this.sampleCount = Math.min(historySize, this.sampleCount + 1)
    const sample = this.history[this.head]
    sample.time = now
    sample.left.copy(this.trailLeft)
    sample.right.copy(this.trailRight)
    sample.strength = strength
  }

  /**
   * Evaluate ballistic streaks from their age, without spawning particles per frame.
   * A burst (`drift` false) flies out once over `age` 0-1; drift sparks loop continuously
   * and trail behind the vehicle's velocity.
   */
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
      const phase = (i * sparkPhaseStep) % 1
      const t = drift ? (age + phase) % 1 : age
      const angle = i * goldenAngle
      const radial = radius * (0.45 + 0.55 * phase)
      const dx = Math.cos(angle) * radial,
        dz = Math.sin(angle) * radial
      const rise = 0.5 * physics.movement.gravity * duration * duration * (0.4 + phase)
      const travel = drift ? t : 0.53 + t * 0.7
      this.sparkPoint.set(dx * travel, rise * t * (1 - t), dz * travel).add(center)
      this.delta.set(dx, rise * (1 - 2 * t), dz).multiplyScalar(0.04 + phase * 0.058)
      if (drift && this.vehicle?.free) {
        this.delta.addScaledVector(this.vehicle.free.velocity, -duration * 0.044)
        this.sparkPoint.addScaledVector(this.vehicle.free.velocity, -duration * t * 0.68)
      }
      this.quad(
        this.sparkPoint,
        this.delta,
        0.032 + 0.036 * phase,
        shapeSpark,
        t,
        paint,
        strength * (1 - t) ** 2 * 3,
      )
    }
  }

  /** Start a frame for the occupied vehicle (if any); resets history when it changes. */
  begin(car?: Motor) {
    this.count = 0
    if (car !== this.vehicle || car?.kind !== this.kind) {
      this.vehicle = car
      this.kind = car?.kind
      this.lastTime = -Infinity
    }
  }

  /**
   * Draw the effects for `vehicle` at its interpolated render transform. `time` is in
   * seconds, `fade` the detail fade, `shine` the batch that receives the road sill light
   * and `lag` the interpolation fraction between the previous and current position.
   */
  draw(
    vehicle: Motor,
    position: T.Vector3,
    rotation: T.Quaternion,
    time: number,
    fade: number,
    shine: Batch,
    lag: number,
  ) {
    if (vehicle !== this.vehicle || !isGarageVehicle(vehicle.kind)) return
    const free = vehicle.free,
      fleet = scenery.fleet,
      color = signatureColors[vehicle.kind]
    const gain = fade * fleet.garage_glow
    const ground = free?.surface ?? vehicle.p.y
    this.emitter.lerpVectors(vehicle.p, vehicle.prev, lag)
    const lift = Math.max(0, this.emitter.y - ground)
    const speed = smoothstep(vehicle.speed, 0, roadTraffic.speed_mps)
    const grounded = free?.touching ?? true
    const wash = gain / (1 + lift * lift)

    // Project the coloured sill light onto the road, never onto the airborne chassis.
    this.emitter.y = ground + 0.055
    this.heading.setFromAxisAngle(up, vehicle.yaw)
    this.shineScale.set(vehicle.width * 2, 1, vehicle.length * 1.33)
    if (wash > 0)
      shine.put(
        this.emitter,
        this.shineScale,
        this.tint.copy(color).multiplyScalar(wash * (vehicle.parked ? 1.35 : 2.1 + speed)),
        this.heading,
      )
    if (!free || !core.graphics.speed_effects || !gain) {
      this.lastTime = -Infinity
      return
    }

    this.detectPulse(vehicle, free, grounded, time)
    this.drawPulse(vehicle, time, gain, color)

    // Tyre sparks from both rear wheels while the drift car slides.
    if (vehicle.kind === 'drift' && grounded && free.slipping) {
      for (const side of [-1, 1]) {
        this.emitter
          .set(side * vehicle.width * 0.43, 0.05, -vehicle.length * 0.32)
          .applyQuaternion(rotation)
          .add(position)
        this.sparks(
          this.emitter,
          time / fleet.garage_trail_seconds,
          vehicle.width * 0.74,
          gain * speed,
          hotSparks,
          true,
        )
      }
    }

    // Twin tail-light trails, strengthened by wheelie pitch, airtime or drift charge.
    if (vehicle.kind === 'superbike' || vehicle.kind === 'monowheel' || vehicle.kind === 'drift') {
      const mono = vehicle.kind === 'monowheel',
        bike = vehicle.kind === 'superbike'
      const x = mono ? 0.14 : bike ? 0.135 : vehicle.width * 0.41
      const y = mono ? vehicle.height * 0.5 : bike ? 0.81 : 1.22
      const z = mono ? -0.94 : bike ? -0.99 : -vehicle.length * 0.5 + 0.12
      this.trailLeft.set(x, y, z).applyQuaternion(rotation).add(position)
      this.trailRight.set(-x, y, z).applyQuaternion(rotation).add(position)
      const charge = bike
        ? Math.min(1, Math.abs(vehicle.pitch) / roadTraffic.driving.superbike_pitch_rad)
        : mono
          ? Number(!grounded)
          : free.driftCharge
      this.trace(time, mono ? 0.17 : 0.115, color, gain, speed * (0.18 + 0.92 * charge))
    }
  }

  /**
   * Start an impact pulse on the vehicle's signature move: the lowrider hop,
   * a monster truck landing, or a monowheel take-off or bounce. A gap in frames
   * longer than the trail life resets the trail and any running pulse.
   */
  private detectPulse(
    vehicle: Motor,
    free: NonNullable<Motor['free']>,
    grounded: boolean,
    time: number,
  ) {
    if (time < this.lastTime || time - this.lastTime > scenery.fleet.garage_trail_seconds) {
      this.sampleCount = 0
      this.pulseStart = -Infinity
    } else {
      const takeoff = this.grounded && !grounded
      const landing = !this.grounded && grounded
      const bounce = !grounded && free.vertical - this.vertical > physics.jump.force * 0.5
      if (
        (vehicle.kind === 'lowrider' && takeoff) ||
        (vehicle.kind === 'monster' && landing && this.vertical < 0) ||
        (vehicle.kind === 'monowheel' && (takeoff || bounce))
      ) {
        this.pulseStart = time
        this.pulseCenter.copy(this.emitter)
        if (vehicle.kind === 'monowheel' && !takeoff) this.pulseCenter.y = vehicle.p.y + 0.06
      }
    }
    this.lastTime = time
    this.grounded = grounded
    this.vertical = free.vertical
  }

  /** Expanding ring and spark burst for a running pulse. */
  private drawPulse(vehicle: Motor, time: number, gain: number, color: T.Color) {
    const age = (time - this.pulseStart) / scenery.fleet.garage_pulse_seconds
    if (!(age < 1)) return
    const power = gain * (1 - age) ** 2
    const radius = vehicle.width * 0.5 + vehicle.length * (1 - (1 - age) ** 3)
    this.quad(
      this.pulseCenter,
      this.delta.setScalar(0),
      radius * 2,
      vehicle.kind === 'monster' ? shapeShockRing : shapeRing,
      age,
      color,
      power * 1.45,
    )
    this.sparks(
      this.pulseCenter,
      age,
      radius * 1.4,
      gain,
      vehicle.kind === 'monster' ? hotSparks : vehicle.kind === 'lowrider' ? goldSparks : color,
    )
  }
}
