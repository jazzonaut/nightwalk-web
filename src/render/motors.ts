import type { CameraVolumes } from './visibility.ts'
import * as T from 'three'
import { core, roadTraffic as c, scenery, worldgen } from '../core/config.ts'
import { aspect, directions } from '../core/lanes.ts'
import { sidewalkTop } from '../core/crosswalks.ts'
import { laneHalf, localLinks } from '../core/streetPlan.ts'
import { type MotorTraffic, type Kind, type Motor } from '../core/motor.ts'
import type { Game } from '../core/game.ts'
import { commuter, Model } from './nightModels.ts'
import { Batch, uploadInstances } from './batch.ts'
import {
  cyclist,
  stopSign,
  motorModel,
  signalModel,
  platformModel,
  bayMark,
  worksModel,
} from './motorModels.ts'
import { shadowShader } from './shadows.ts'
import finish from './shaders/finish.glsl?raw'
import fade from './shaders/detail-fade.glsl?raw'
const doorTravel = 0.49
const range = c.fade_end + Math.max(...Object.values(c.fleet).map(([l]) => l))
const sprayTilt = new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), 0.58)
const V = T.Vector3,
  one = new V(1, 1, 1),
  white = new T.Color(1, 1, 1)
const cyan = new T.Color(0.06, 2.3, 3.3),
  gold = new T.Color(3.4, 1.22, 0.12)
function servicePaint(kind: Kind) {
  if (kind === 'taxi' || kind === 'bus' || kind === 'rescue' || kind === 'sweeper')
    return scenery.fleet[`${kind}_paint`]
}
function atlas() {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 640
  const ctx = canvas.getContext('2d')!
  ctx.textAlign = 'center'
  ctx.font = 'bold 89px monospace'
  for (const [i, label] of ['N07 LINE', 'TAXI', 'NW 817', 'STOP', 'A02 AIR'].entries()) {
    ctx.fillStyle = i === 3 ? '#b32027' : i === 2 ? '#fde7c3' : '#100f1a'
    ctx.fillRect(0, i * 128, 512, 128)
    ctx.fillStyle = i === 4 ? '#65fff6' : i === 3 ? '#ffffff' : i === 2 ? '#1b1a26' : '#ffbc60'
    ctx.fillText(label, 256, 96 + i * 128)
  }
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  return map
}
const vertex = `
// state stores lamp mode, indicator side, wheel travel and door opening.
// Label is either atlas UV or wheel centre in the local YZ plane.
attribute float joint;
attribute vec2 label;
attribute vec4 state;
attribute vec4 springs;
attribute vec4 dents;
attribute vec2 panel;
varying vec2 uvSign;
varying vec3 P,N,tint,local;
flat out float part;
uniform float motorTime, crushFraction;
void main(){
 part=joint;local=position;uvSign=label;
 vec3 p=position;
 tint=color;
 if(abs(joint)==8.)p.z+=sign(joint)*state.w*${doorTravel};
 if(joint==1.)tint*=instanceColor;
 if(joint==7.){
 float theta=state.z/label.x;
 p.yz=label+mat2(cos(theta),sin(theta),-sin(theta),cos(theta))*(p.yz-label);
   vec2 axle=label.y>0.?springs.zw:springs.xy;
   p.y+=p.x>0.?axle.y:axle.x;
 }else if(any(greaterThan(dents,vec4(0.)))){
   vec2 hit=vec2(panel.x>0.?dents.w:dents.z,panel.y>0.?dents.x:dents.y);
   vec2 crush=hit*smoothstep(vec2(.32),vec2(1.),abs(panel));
   float damage=max(crush.x,crush.y);
   p.xz*=1.-crush*crushFraction;
   p.y*=1.-damage*crushFraction*(.5+.5*sin(19.*p.x+13.*p.z));
   tint*=1.-damage*.65;
 }
 if(joint==3.)tint=state.x<0.?vec3(.082):vec3(2.9,3.3,3.8);
 if(joint==4.)tint=vec3(1.7,.027,.01)*(state.x<0.?.1:1.+min(state.x,1.)*1.8);
 if(joint==5.){
 float side=-sign(p.x);
 float phase=fract(motorTime*${c.indicator_hz.toFixed(3)})-.3*abs(p.x);
 tint*=(state.y==side||state.y==2.)&&phase>0.&&phase<.52?.5+phase*2.:.022;
 }
 if(joint==9.)tint=state.x==2.?vec3(2.1,2.3,2.6):vec3(.12);
 if(joint==6.)tint*=step(0.,sin(motorTime*11.)*sign(p.x))+.08;
 if(joint>=20.)tint*=joint==state.x?1.:.012;
 P=(instanceMatrix*vec4(p,1.)).xyz;
 N=mat3(instanceMatrix)*normal;
 gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
}`
const fragment = `
varying vec3 N,tint,local;
varying vec2 uvSign;
flat in float part;
uniform sampler2D plates;
void main(){
 fadeDetail(${c.fade_end.toFixed(2)});
 vec3 n=normalize(N),v=normalize(cameraPosition-P);
 vec3 r=reflect(-v,n);
 float edge=pow(1.-clamp(dot(n,v),0.,1.),3.);
 vec3 color=tint*ambientScale*(vec3(.33,.33,.48)+max(dot(n,normalize(vec3(.4,.89,-.32))),0.)*.86)*skyExposure(P,n);
 color=finishSurface(color,n,v,faceMetres(local,n),.47,1.);
 if(part==1.||part==2.){
 float band=pow(max(0.,1.-abs(r.y-.09)),9.);
 vec3 neon=mix(vec3(.84,.17,.23),vec3(.07,.57,.76),.5+.5*sin(7.*r.x+P.x*.19+P.z*.13));
 color+=neon*(band+.16+edge)*(.14+(part==2.?.35:.0));
 }
 if(max(tint.r,max(tint.g,tint.b))>1.)color=tint;
 if(part>=10.&&part<=14.)color=texture2D(plates,vec2(uvSign.x,(14.-part+uvSign.y)/5.)).rgb*(part>=12.&&part<14.?.9:2.7);
 gl_FragColor=vec4(fog(color),1.);
}`
function robot() {
  const m = new Model()
  m.box(0, 0.46, 0, 0.69, 0.54, 0.89, 0xd5a662)
  m.box(0, 0.61, 0, 0.71, 0.14, 0.91, 0x131124)
  m.box(0, 0.62, 0.46, 0.36, 0.061, 0.03, cyan)
  for (const s of [-1, 1])
    for (const z of [-0.27, 0.27])
      m.part(
        new T.CylinderGeometry(0.17, 0.17, 0.125, 10).rotateZ(Math.PI / 2),
        0x171624,
        s * 0.335,
        0.17,
        z,
      )
  return m.finish()
}
export class Motors {
  pools = new Map<string, Batch>()
  private crush = { value: scenery.fleet.crush_fraction }
  private clock = { value: 0 }
  private shine: Batch
  private shade: Batch
  private trails: Batch
  private jets: Batch
  private links: ReturnType<typeof localLinks> extends Generator<infer L> ? L[] : never = []
  private center = new V(Infinity, 0, Infinity)
  constructor(scene: T.Scene, air: { shader: string; uniforms: Record<string, T.IUniform> }) {
    const mat = new T.ShaderMaterial({
      vertexColors: true,
      uniforms: {
        ...air.uniforms,
        detailFadeStart: { value: c.fade_start / c.fade_end },
        motorTime: this.clock,
        crushFraction: this.crush,
        plates: { value: atlas() },
      },
      vertexShader: vertex,
      fragmentShader: air.shader + shadowShader + finish + fade + fragment,
    })
    const add = (name: string, g: T.BufferGeometry) => {
      const size = c.capacity * 4
      for (const key of ['state', 'springs', 'dents'])
        g.setAttribute(key, new T.InstancedBufferAttribute(new Float32Array(size * 4), 4))
      const pos = g.attributes.position
      const panel = new T.BufferAttribute(new Float32Array(pos.count * 2), 2)
      const dims = c.fleet[name as Kind]
      if (dims)
        for (let i = 0; i < pos.count; i++)
          panel.setXY(i, (2 * pos.getX(i)) / dims[1], (2 * pos.getZ(i)) / dims[0])
      g.setAttribute('panel', panel)
      if (!g.attributes.label)
        g.setAttribute(
          'label',
          new T.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2),
        )
      g.computeBoundingSphere()
      const batch = new Batch(scene, g, 1, size, mat)
      batch.name = name
      this.pools.set(name, batch)
    }
    for (const k of Object.keys(c.fleet)) add(k, motorModel(k as Kind))
    add('stopSign', stopSign())
    add('signal', signalModel())
    for (const air of [false, true]) {
      add(air ? 'skyStop' : 'busStop', platformModel(air))
      add(air ? 'skyMark' : 'busMark', bayMark(air))
    }
    add('works', worksModel())
    add('rider', commuter(false))
    add('robot', robot())
    add('cycle', cyclist())
    const shape = (g: T.BufferGeometry) => {
      const m = new Model()
      m.joint = 1
      m.part(g, white, 0, 0, 0)
      return g
    }
    add('parcel', shape(new T.OctahedronGeometry(0.42)))
    add('gate', shape(new T.TorusGeometry(2.35, 0.065, 6, 40)))
    const patch = (dark: boolean, mist = false) =>
      new Batch(
        scene,
        new T.PlaneGeometry().rotateX(-Math.PI / 2),
        1,
        c.capacity * 8,
        new T.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          side: T.DoubleSide,
          blending: dark ? T.NormalBlending : T.AdditiveBlending,
          vertexShader: `varying vec2 q; varying vec3 tint;void main(){q=uv*2.-1.; tint=instanceColor;gl_Position=projectionMatrix*viewMatrix*instanceMatrix*vec4(position,1.);}`,
          fragmentShader: `varying vec2 q; varying vec3 tint;void main(){float a=1.-smoothstep(.15,1.,dot(q,q));gl_FragColor=vec4(tint,a*${dark ? '.74' : mist ? '.11' : '.088'});}`,
        }),
      )
    this.shine = patch(false)
    this.shade = patch(true)
    this.trails = patch(false, true)
    // Two camera-facing ribbons share the player's interpolated chassis transform.
    this.jets = new Batch(
      scene,
      new T.PlaneGeometry(),
      1,
      2,
      new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: T.DoubleSide,
        forceSinglePass: true,
        blending: T.AdditiveBlending,
        uniforms: { motorTime: this.clock },
        vertexShader: `
        varying vec2 plume;
        varying float energy;
        void main(){
          vec3 nozzle=instanceMatrix[3].xyz, axis=-instanceMatrix[2].xyz;
          vec3 side=cross(cameraPosition-nozzle,axis);
          side/=max(.0001,length(side));
          vec3 p=nozzle+axis*uv.y+side*position.x*length(instanceMatrix[0].xyz);
          plume=vec2(uv.x*2.-1.,uv.y);
          energy=instanceColor.r;
          gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
        }`,
        fragmentShader: `
        varying vec2 plume;
        varying float energy;
        uniform float motorTime;
        void main(){
          float y=plume.y, t=motorTime;
          float wave=sin(23.*y-35.*t)+.5*sin(45.*y-53.*t);
          float x=plume.x+.05*y*wave;
          float radius=abs(x)/(.52+.48*(1.-y)+.08*wave);
          float flame=1.-smoothstep(.05,1.,y+radius*.47);
          float core=exp(-36.*radius*radius)*flame;
          float halo=exp(-5.*x*x)*(1.-y);
          vec3 tint=mix(vec3(.005,.85,1.),vec3(.38,.018,1.),smoothstep(.22,.72,y+abs(x)));
          vec3 light=tint*(halo*.32+exp(-10.*radius*radius)*flame*3.);
          light+=vec3(1.6,3.,5.)*core*core;
          // Short streaks diverge from the jet as they cool.
          for(int i=0;i<6;i++){
            float seed=float(i)*.618;
            float age=fract(t*(2.6+seed*.23)+seed);
            float spread=(.34+.48*fract(seed*2.3))*(mod(float(i),2.)*2.-1.);
            vec2 delta=vec2(plume.x-spread*(.25+.75*y), y-age);
            delta*=vec2(45.,13.);
            light+=vec3(.22,.72,1.)*exp(-dot(delta,delta))*sin(age*3.14159);
          }
          gl_FragColor=vec4(light*energy,1.);
        }`,
      }),
    )
  }
  update(t: MotorTraffic, eye: T.Vector3, g: Game, lag: number, view: CameraVolumes) {
    const bounds = new T.Sphere(),
      position = new V(),
      sprayRotation = new T.Quaternion()
    this.crush.value = scenery.fleet.crush_fraction
    const time = (this.clock.value = t.time)
    for (const b of this.pools.values()) b.count = 0
    this.shine.count = this.shade.count = this.trails.count = this.jets.count = 0
    const rot = new T.Quaternion(),
      angles = new T.Euler(),
      loc = new V(),
      size = new V(),
      paint = new T.Color()
    const orient = (yaw: number, pitch = 0) => rot.setFromEuler(angles.set(pitch, yaw, 0, 'YXZ'))
    const put = (
      key: string,
      p: T.Vector3,
      color = white,
      a = 0,
      b = 0,
      d = 0,
      e = 0,
      car?: Motor,
    ) => {
      const batch = this.pools.get(key)!
      if (batch.count >= batch.instanceMatrix.count) return
      bounds.copy(batch.geometry.boundingSphere!)
      bounds.center.applyQuaternion(rot).add(p)
      bounds.radius += doorTravel + (car?.free ? c.driving.travel_m : 0)
      if (!view.intersects(bounds) || bounds.distanceToPoint(eye) > c.fade_end) return
      batch.geometry.attributes.state.setXYZW(batch.count, a, b, d, e)
      if (car) {
        const wheels = car.free?.wheels,
          dents = car.dents
        batch.geometry.attributes.springs.setXYZW(
          batch.count,
          wheels?.[0] ?? 0,
          wheels?.[1] ?? 0,
          wheels?.[2] ?? 0,
          wheels?.[3] ?? 0,
        )
        batch.geometry.attributes.dents.setXYZW(batch.count, dents[0], dents[1], dents[2], dents[3])
      }
      batch.put(p, one, color, rot)
    }

    for (const group of [t.cars, t.express.cars, t.parked])
      for (const v of group) {
        const dist = eye.distanceTo(v.p)
        if (dist > range) continue
        const pos = position.lerpVectors(v.p, v.prev, lag)
        const yaw =
          v.yaw + Math.atan2(Math.sin(v.lastYaw - v.yaw), Math.cos(v.lastYaw - v.yaw)) * lag
        const suspension = v.free
        if (suspension) {
          rot.copy(suspension.orientation).slerp(suspension.previousOrientation, lag)
          // Model origins are at tyre level. Rotate about the chassis centre.
          pos.y += v.height / 2
          pos.add(loc.set(0, -v.height / 2, 0).applyQuaternion(rot))
        } else orient(yaw, v.pitch)
        const point = (x: number, y: number, z: number) =>
          loc.set(x, y, z).applyQuaternion(rot).add(pos)
        const indicator =
          v.changingAt !== undefined ? (v.inner ? 1 : -1) : v.indicator === 3 ? -1 : v.indicator
        const door = Math.min(
          1,
          Math.min(v.dwell, c.dwell_seconds - v.dwell) / scenery.fleet.door_seconds,
        )
        put(
          v.kind,
          pos,
          paint.set(
            servicePaint(v.kind) ??
              scenery.fleet.paint[Math.abs(v.id) % scenery.fleet.paint.length],
          ),
          v.parked ? -1 : v.step < 0 ? 2 : +v.brake,
          v.parked
            ? t.bays.some((b) => b.lane === v.lane && b.kind === 'fault')
              ? 2
              : 0
            : v.dwell
              ? 2
              : indicator,
          v.distance,
          door,
          v,
        )
        const fade = 1 - T.MathUtils.smoothstep(dist, c.fade_start, c.fade_end)
        const boost = v === g.street.seat?.car ? g.street.nitro : 0
        const energy = boost > 0 ? fade * scenery.fleet.nitro_glow * Math.sqrt(boost) : 0
        const jetLength = scenery.fleet.nitro_length_m * (0.3 + 0.7 * boost)
        const rear = -v.length * 0.5 * (1 - v.dents[1] * this.crush.value)
        if (energy > 0) {
          for (const side of [-1, 1]) {
            const pulse = 1 + 0.08 * Math.sin(41 * time + side)
            this.jets.put(
              point(side * v.width * 0.3, 0.32, rear),
              size.set(scenery.fleet.nitro_width_m * pulse, 1, jetLength * pulse),
              paint.setScalar(energy),
              rot,
            )
          }
        }
        if (suspension) {
          orient(yaw)
          pos.lerpVectors(v.p, v.prev, lag)
          pos.y = suspension.surface
        }
        if (energy > 0)
          this.shine.put(
            point(0, 0.05, rear - jetLength / 2),
            size.set(v.width + 2 * scenery.fleet.nitro_width_m, 1, 2 * jetLength),
            paint.setRGB(0.25, 0.9, 3.2).multiplyScalar(energy),
            rot,
          )
        if (fade > 0) {
          this.shade.put(
            point(0, 0.037, 0),
            size.set(v.width * 1.52 * fade, 1, v.length * 1.32 * fade),
            paint.set(0x030312),
            rot,
          )
          if (!v.parked && (!suspension || suspension.grounded > 0))
            for (const side of [-1, 1]) {
              this.shine.put(
                point(side * v.width * 0.28, 0.044, v.length * 0.5 + 2.16),
                size.set(3.9, 1, 9.8),
                paint.setRGB(0.45, 0.63, 0.85).multiplyScalar(fade),
                rot,
              )
              this.shine.put(
                point(side * v.width * 0.3, 0.048, -v.length * 0.5 - 0.5),
                size.set(1.7, 1, 3.1),
                paint.setRGB(v.brake ? 1.75 : 0.69, 0.016, 0.004).multiplyScalar(fade),
                rot,
              )
              if (t.rain > 0 && v.speed > 1) {
                const spray = point(side * v.width * 0.45, 0.31, -v.length * 0.48 - 0.32)
                const q = sprayRotation.multiplyQuaternions(rot, sprayTilt)
                this.trails.put(
                  spray,
                  size.set(0.85, 1, 2.2),
                  paint
                    .setRGB(0.51, 0.64, 0.77)
                    .multiplyScalar((t.rain * fade * v.speed) / c.speed_mps),
                  q,
                )
              }
            }
        }
        if (v.dwell > 0 && v.kind === 'bus') {
          const f = 1 - v.dwell / c.dwell_seconds
          if (f < 0.84) put('rider', point(-3.1 + 2 * f, 0, 3.55))
        }
        if (v.cargo && (core.ui.parcel_markers || g.street.courier === v)) {
          orient(time * 1.6)
          put(
            'parcel',
            loc
              .copy(pos)
              .add(
                new V(
                  0,
                  v.height + 1 + 0.15 * Math.sin(time * scenery.fleet.marker_radians_per_second),
                  0,
                ),
              ),
            gold,
          )
        }
      }
    for (const l of t.stops) {
      const p = l.point(l.length, loc, 1)
      if (eye.distanceTo(p) > range) continue
      orient(Math.atan2(-l.X, -l.Z))
      p.x -= (c.parking_clearance + 0.42) * l.Z
      p.z += (c.parking_clearance + 0.42) * l.X
      put('stopSign', p)
    }
    for (const n of t.signals) {
      if (Math.hypot(n.x - eye.x, n.z - eye.z) > range) continue
      for (let d = 0; d < 4; d++) {
        if (!(n.mask & directions[d])) continue
        const x = [1, 0, -1, 0][d],
          z = [0, 1, 0, -1][d]
        const half = n.col.half === worldgen.roads.major_width / 2 ? laneHalf : n.col.half
        const p = new V(
          n.x + (x + z) * (half + 0.44),
          worldgen.roads.road_height,
          n.z + (z - x) * (n.row.half + 0.44),
        )
        orient(Math.atan2(x, z))
        const light = aspect(n, d, time)
        put('signal', p, white, light === 'red' ? 20 : light === 'amber' ? 21 : 22)
        const amount = 1 - T.MathUtils.smoothstep(eye.distanceTo(p), c.fade_start, c.fade_end)
        if (amount > 0)
          this.shine.put(
            p.add(new V(-x * 1.6, 0.053, -z * 1.6)),
            size.set(4, 1, 6),
            paint
              .set(light === 'red' ? 0xf81914 : light === 'green' ? 0x17f7ae : 0xffaa14)
              .multiplyScalar(amount * 0.54),
            rot,
          )
      }
    }
    const guided = t === g.street.traffic ? g.street.guide(g.p) : undefined
    for (const stop of t.transit.platforms) {
      if (eye.distanceTo(stop.p) > range) continue
      const air = stop.line === 'A02'
      orient(Math.atan2(stop.lane.X, stop.lane.Z))
      put(air ? 'skyMark' : 'busMark', stop.p)
      put(air ? 'skyStop' : 'busStop', stop.kerb)
      const shuttle = air ? t.transit.shuttles.find((s) => s.at?.id === stop.id) : undefined
      const bus =
        !air && t.cars.find((v) => v.kind === 'bus' && v.dwell > 0 && v.lane.key === stop.lane.key)
      if (!bus && !shuttle) {
        const pos = loc.set(0.09, 0, 1.38).applyQuaternion(rot).add(stop.kerb)
        orient(Math.atan2(stop.lane.Z, -stop.lane.X))
        put('rider', pos)
      }
      if (guided?.id === stop.id) {
        orient(time)
        put(
          'parcel',
          loc
            .copy(stop.kerb)
            .add(
              new V(0, 4.3 + 0.12 * Math.sin(time * scenery.fleet.marker_radians_per_second), 0),
            ),
          air ? cyan : gold,
        )
      }
    }
    for (const { lane, kind, p } of t.bays) {
      if (eye.distanceTo(p) > range) continue
      orient(Math.atan2(lane.X, lane.Z))

      if (kind === 'works')
        for (const z of [-3, 3]) put('works', loc.set(0, 0, z).applyQuaternion(rot).add(p))
      if (kind === 'loading') {
        const f = Math.sin(time * 0.75)
        put(
          'rider',
          loc
            .set(-1.62 - 0.47 * f, 0.22, -3.84)
            .applyQuaternion(rot)
            .add(p),
        )
        put(
          'parcel',
          loc
            .set(-1.62 - 0.47 * f, 1.24, -3.46)
            .applyQuaternion(rot)
            .add(p),
          paint.set(0xc18f5c),
        )
      }
    }
    if (Math.hypot(eye.x - this.center.x, eye.z - this.center.z) > worldgen.chunks.size / 2) {
      this.center.copy(eye)
      this.links = [...localLinks(eye.x, eye.z, c.radius)].filter((l) => !l.span)
    }
    for (const l of this.links) {
      const t0 = (time * 2 * Math.PI) / c.cycle_seconds + l.axis + l.start
      const along = (l.start + l.end) / 2 + Math.sin(t0) * ((l.end - l.start) / 2 - 3)
      orient(
        (l.across ? Math.PI / 2 : 0) + Math.PI * T.MathUtils.smoothstep(-Math.cos(t0), -0.2, 0.2),
      )
      put(
        (l.axis + l.start) % 3 === 0 ? 'cycle' : 'robot',
        loc.set(l.across ? along : l.axis, sidewalkTop, l.across ? l.axis : along),
      )
    }
    if (t === g.street.traffic && g.street.goal) {
      const p = g.street.goal
      orient(Math.atan2(eye.x - p.x, eye.z - p.z))
      put(
        'gate',
        loc.copy(p).add(new V(0, g.street.courier ? 4.8 : 2.4, 0)),
        g.street.courier ? gold : cyan,
      )
    }
    for (const b of this.pools.values()) {
      b.flush()
      for (const key of ['state', 'springs', 'dents'])
        uploadInstances(b.geometry.attributes[key] as T.BufferAttribute, b.count)
    }
    this.shine.flush()
    this.shade.flush()
    this.trails.flush()
    this.jets.flush()
  }
}
