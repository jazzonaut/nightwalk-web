// Camera-facing turbulent smoke and flame, plus ballistic fragments after a car breaks up.
import * as T from 'three'
import { cityCombat, roadTraffic, worldgen } from '../core/config.ts'
import type { MotorTraffic } from '../core/motor.ts'
import { Batch } from './batch.ts'
import noise from './shaders/noise.glsl?raw'
import wave from './shaders/pressure-wave.glsl?raw'
import plume from './shaders/vehicle-fire.glsl?raw'

const { driving } = roadTraffic
const p = new T.Vector3(),
  size = new T.Vector3(),
  packed = new T.Color(),
  centre = new T.Vector3()
const chip = new T.Color('#252330'),
  ember = new T.Color('#ff7625').multiplyScalar(4)
const rotation = new T.Quaternion(),
  axis = new T.Vector3()
const fract = (x: number) => x - Math.floor(x)
const puffs = 18,
  fragments = 36,
  sparks = 96
const tail = new T.Vector3(),
  velocity = new T.Vector3(),
  tint = new T.Color()
const white = new T.Color('#ffe8a6').multiplyScalar(8)
const glass = new T.Color('#a0ddff').multiplyScalar(2)
const flat = new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), -Math.PI / 2)

/** Shared batches for combustion, debris, luminous trails and road pressure fronts. */
export class VehicleFire {
  private readonly clouds: Batch
  private readonly debris: Batch
  private readonly streaks: Batch
  private readonly waves: Batch
  constructor(scene: T.Scene) {
    // Instance scale packs billboard width, height and opacity. Colour carries
    // the temperature and noise coordinates for both physical camera passes.
    this.clouds = new Batch(
      scene,
      new T.PlaneGeometry(),
      1,
      roadTraffic.capacity * (puffs + fragments),
      new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        vertexShader: `
        varying vec2 st;
        varying vec4 state;
        void main(){
          vec4 v=viewMatrix*instanceMatrix[3];
          v.xy+=position.xy*vec2(instanceMatrix[0].x,instanceMatrix[1].y);
          st=uv*2.-1.;
          state=vec4(instanceColor,instanceMatrix[2].z);
          gl_Position=projectionMatrix*v;
        }`,
        fragmentShader: noise + plume,
      }),
    )
    this.waves = new Batch(
      scene,
      new T.PlaneGeometry(),
      1,
      roadTraffic.capacity,
      new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
        vertexShader: `
        varying vec2 st;
        varying vec3 state;
        void main(){
          st=uv*2.-1.;
          state=instanceColor;
          gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
        }`,
        fragmentShader: noise + wave,
      }),
    )
    this.streaks = new Batch(
      scene,
      new T.BoxGeometry(),
      1,
      roadTraffic.capacity * sparks,
      new T.MeshBasicMaterial({
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
      }),
    )
    this.streaks.renderOrder = 2
    this.debris = new Batch(scene, new T.BoxGeometry(), 1, roadTraffic.capacity * fragments)
  }

  /** Sample interpolated cars and detached explosions on the same simulation clock. */
  draw(traffic: MotorTraffic, eye: T.Vector3, lag: number) {
    this.clouds.count = this.debris.count = this.streaks.count = this.waves.count = 0
    for (const fleet of [traffic.cars, traffic.parked, traffic.express.cars]) {
      for (const car of fleet) {
        if (car.damage < driving.smoke_damage_fraction) continue
        centre.lerpVectors(car.p, car.prev, lag)
        centre.y += car.height * 0.74
        const forward = car.length * 0.28
        centre.x += Math.sin(car.yaw) * forward
        centre.z += Math.cos(car.yaw) * forward
        const fade = this.fade(eye)
        if (!fade) continue
        const width = car.width
        for (let i = 0; i < puffs; i++) {
          const flame = car.burning && i >= puffs / 2
          // Keep lane hashes small enough for float noise and stagger each half of the plume.
          const cycle = traffic.time * (flame ? 3 : 0.8) + (i * 2) / puffs + (car.id % 317)
          const age = fract(cycle)
          const angle = i * 2.4 + Math.floor(cycle)
          const spread = width * (flame ? 0.33 : 0.16) * (1 - age * 0.5)
          p.copy(centre)
          p.x += Math.cos(angle) * spread + age * age * width * 0.4
          p.z += Math.sin(angle) * spread
          p.y += age * width * (flame ? 1.1 : car.burning ? 2.8 : 1.65)
          const radius = width * (flame ? 0.76 - age * 0.5 : 0.5 + age)
          const alpha = fade * Math.sin(Math.PI * age) * (flame ? 0.94 : 0.48)
          size.set(radius, radius * (flame ? 1.95 : 1), alpha)
          packed.setRGB(flame ? 0.83 - age * 0.58 : 0, angle, age)
          this.clouds.put(p, size, packed)
        }
      }
    }
    for (const hit of traffic.crashes) {
      centre.copy(hit.p)
      const fade = this.fade(eye)
      if (!fade) continue
      const t = traffic.time - hit.time
      const age = t / (cityCombat.impact_s * 3)
      this.shower(t, age, hit.time, fade, hit.power, hit.normal)
      for (let i = 0; i < puffs / 2; i++) {
        const angle = (hit.time % 317) + 2.4 * i
        const reach = hit.power * (0.3 + age * 3)
        p.copy(centre).addScaledVector(hit.normal, reach * 0.4)
        p.x += Math.cos(angle) * reach
        p.z += Math.sin(angle) * reach
        p.y += age * 2
        const span = (0.8 + age * 3) * hit.power
        size.set(span, span, fade * (1 - age) ** 2 * 0.65)
        packed.setRGB(Math.exp(-age * 19), angle, age)
        this.clouds.put(p, size, packed)
      }
    }
    for (const blast of traffic.explosions) {
      centre.copy(blast.p)
      const fade = this.fade(eye)
      if (fade)
        this.explode(
          (traffic.time - blast.time) / driving.explosion_s,
          blast.width,
          blast.id % 317,
          blast.floor,
          fade,
        )
    }
    this.waves.flush()
    this.streaks.flush()
    this.clouds.flush()
    this.debris.flush()
  }

  private fade(eye: T.Vector3) {
    return (
      1 -
      T.MathUtils.smoothstep(centre.distanceTo(eye), roadTraffic.fade_start, roadTraffic.fade_end)
    )
  }

  private explode(age: number, width: number, seed: number, floor: number, fade: number) {
    const t = age * driving.explosion_s
    const waveAge = t / (cityCombat.impact_s * 2)
    if (waveAge < 1 && centre.y - floor < width) {
      p.copy(centre)
      p.y = floor + worldgen.roads.road_height + 0.012
      size.setScalar(driving.blast_radius_m * 2)
      this.waves.put(p, size, packed.setRGB(waveAge, fade, seed), flat)
    }
    this.shower(t, age, seed, fade, 1)
    // Lead the fireball with a short overexposed core.
    if (t < cityCombat.impact_s) {
      const flash = 1 - t / cityCombat.impact_s
      const span = width * (3 + 2 * flash)
      this.clouds.put(centre, size.set(span, span, flash ** 2 * fade), packed.setRGB(3, seed, age))
    }
    const expansion = 1 - Math.exp(-age * 19)
    for (let i = 0; i < puffs; i++) {
      const angle = i * 2.4 + seed
      const reach = width * 1.5 * expansion * fract(i * Math.SQRT2)
      p.copy(centre)
      p.x += reach * Math.cos(angle)
      p.z += reach * Math.sin(angle)
      p.y += width * (age * 3.1 + expansion * 1.65 * fract(i * Math.sqrt(3)))
      const diameter = width * (1 + expansion * 1.8 + age)
      const heat =
        (1 - T.MathUtils.smoothstep(age, 0.035, 0.28 + 0.17 * fract(i * Math.SQRT2))) *
        (1 - expansion * 0.62 * fract(i * Math.SQRT2))
      size.set(diameter, diameter, fade * (1 - age) ** 2)
      packed.setRGB(heat, angle, age)
      this.clouds.put(p, size, packed)
    }
    for (let i = 0; i < fragments; i++) {
      const angle = i * 2.4 + seed
      const speed = cityCombat.vehicle_spark_speed_mps * (1 + 1.6 * fract(i * Math.SQRT2))
      axis.set(Math.cos(angle), 0.28 + fract(i * Math.sqrt(3)), Math.sin(angle))
      p.copy(centre).addScaledVector(axis, speed * t)
      p.y -= (cityCombat.gravity_mps2 * t * t) / 2
      if (p.y < floor) continue
      // A broken column of incandescent gas follows the largest ejecta.
      if (i % 4 === 0 && age < 0.72) {
        for (let j = 0; j < 5; j++) {
          const time = Math.max(0, t - (j * cityCombat.impact_s) / 11)
          tail.copy(centre).addScaledVector(axis, time * speed)
          tail.y -= (cityCombat.gravity_mps2 * time * time) / 2
          const span = width * (0.39 + 0.13 * j) * (1 - age)
          size.set(span, span, fade * (1 - age / 0.72) * (1 - j / 6))
          packed.setRGB(Math.max(0, 1.25 - j * 0.27 - age * 1.7), angle + j, age)
          this.clouds.put(tail, size, packed)
        }
      }
      rotation.setFromAxisAngle(axis.normalize(), angle + t * speed)
      const hot = i % 3 !== 0
      const span = width * (hot ? 0.075 : 0.27) * fade * (1 - age)
      size.set(span, span * 0.27, span * (hot ? 0.25 : 0.7))
      this.debris.put(p, size, hot ? ember : chip, rotation)
    }
  }
  // Sample the same ballistic curve at the spark head and shutter tail.
  private shower(
    t: number,
    age: number,
    seed: number,
    fade: number,
    power: number,
    normal?: T.Vector3,
  ) {
    const gravity = cityCombat.gravity_mps2
    const count = Math.ceil(sparks * power)
    for (let i = 0; i < count; i++) {
      const angle = seed + i * 2.4
      const speed =
        cityCombat.vehicle_spark_speed_mps * (1 + 3 * fract((i + 1) * Math.SQRT2)) * power
      const life = 0.28 + 0.72 * fract((i + 1) * Math.sqrt(5))
      if (age >= life) continue
      velocity.set(Math.cos(angle), fract((i + 1) * Math.sqrt(3)) + 0.04, Math.sin(angle))
      if (normal) velocity.addScaledVector(normal, 0.55)
      velocity.multiplyScalar(speed)
      p.copy(centre).addScaledVector(velocity, t)
      p.y -= (gravity * t * t) / 2
      const strength = fade * (1 - age / life)
      if (normal && i % 4 === 0) {
        axis.copy(velocity).normalize()
        rotation.setFromAxisAngle(axis, angle + t * speed)
        const span = power * strength * 0.18
        this.debris.put(p, size.set(span, span * 0.45, span * 0.1), i % 8 ? glass : chip, rotation)
      } else {
        const shutter = Math.min(t, cityCombat.impact_s / 7)
        tail.copy(p).addScaledVector(velocity, -shutter)
        tail.y += gravity * shutter * (t - shutter / 2)
        tint
          .copy(white)
          .lerp(ember, Math.min(1, 0.4 + age / life))
          .multiplyScalar(strength)
        this.streaks.link(tail, p, 0.036 * power * Math.sqrt(strength), tint)
      }
    }
  }
}
