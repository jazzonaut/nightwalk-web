import { fraction } from '../core/seed.ts'
import type { Room } from '../core/interior.ts'
import type { FootTraffic } from '../core/footTraffic.ts'
import { cleanerX, workerX, workerZ } from '../core/obstacles.ts'
import type { Pedestrians } from './pedestrians.ts'
import { castCityShadow, shadowShader } from './shadows.ts'
import * as T from 'three'
import type { World } from '../core/world.ts'
import { scenery, worldgen } from '../core/config.ts'
import { sidewalkTop } from './pavement.ts'
import { nightShift, shutterLip, truckX, truckZ } from './nightShift.ts'
import { Batch } from './batch.ts'
import finish from './shaders/finish.glsl?raw'
import fade from './shaders/detail-fade.glsl?raw'
import { places, courierAt, walkAt, type Places } from './places.ts'
import { counterTop, type Stall } from './architecture.ts'
import {
  entrance,
  shoppingBag,
  tableware,
  stopClock,
  commuter,
  courier,
  dock,
  garden,
  parcel,
} from './nightModels.ts'
const V = T.Vector3,
  up = new V(0, 1, 0)
function timetable() {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 384
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#11232a'
  ctx.fillRect(0, 0, 256, 384)
  ctx.fillStyle = '#efb25f'
  ctx.font = 'bold 34px Georgia'
  ctx.fillText('NIGHT LINE', 14, 45, 227)
  ctx.fillRect(16, 61, 224, 3)
  ctx.font = 'bold 20px monospace'
  ctx.fillText('RIVER  •  TRANSFER', 16, 94)
  ctx.fillStyle = '#9dcbc0'
  ctx.fillRect(16, 124, 3, 179)
  ctx.font = 'bold 19px monospace'
  for (const [i, label] of ['IRIS COURT', 'MARKET', 'SOUTH QUAY', 'FERRY'].entries()) {
    const y = 137 + i * 51
    ctx.fillRect(10, y - 12, 15, 15)
    ctx.fillText(label, 40, y)
    ctx.fillText('0' + (i + 3), 203, y)
  }
  ctx.fillStyle = '#d88139'
  ctx.fillRect(16, 323, 224, 44)
  ctx.fillStyle = '#161a1f'
  ctx.font = 'bold 24px monospace'
  ctx.fillText('N07   ALL NIGHT', 22, 353)
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  return map
}
const vertex = `
  attribute float joint;
  flat out float plate, crewRange;
  varying vec3 P,tint,local;
  centroid out vec3 N;
  uniform float time;
  void main(){
    vec3 p=position;local=position;plate=joint;
    crewRange=instanceColor.b;
    // Joint 10 rolls the shutter up. 11–12 encode sweep weights from
    // the jacket shoulder to the broom so both gloves stay on its shaft.
    if(instanceColor.g>0. && (joint==14.||joint==15.))p=vec3(0.);
    if(abs(joint)==13.)p.x+=sign(joint)*instanceColor.r*.646;
    else if(joint==10.) p.y+=instanceColor.g;
    else if(joint>=11.&&joint<=12.) p.x+=(joint-11.)*instanceColor.r;
    else if(abs(joint)==1.){
      // Swing from the hip. Shader motion follows distance along the crossing.
      float angle=joint*.43*instanceColor.r;
      p.y-=.81;
      p.yz=mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*p.yz;
      p.y+=.81;
      p.y-=.055*instanceColor.r*instanceColor.r;
    }else if(joint==6.){
      p.x+=.026*sin(time*1.63+position.z*4.+position.x)*max(0.,position.y-.9);
    }else if(joint==4.){
      vec2 hub=sign(p.xz)*vec2(.68,.57);
      float angle=time*22.*sign(hub.x*hub.y);
      p.xz=hub+mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*(p.xz-hub);
    }
    P=(instanceMatrix*vec4(p,1.)).xyz;
    N=mat3(instanceMatrix)*normal;
    tint=color;
    if(joint==5.){
      float underSeat=1.-smoothstep(.26,.78,abs(p.z+.53));
      tint*=1.-.78*underSeat*(1.-smoothstep(1.4,1.87,abs(p.x)));
      tint+=vec3(.19,.051,.012)*exp(-abs(p.z)*4.)*(1.-smoothstep(1.28,1.65,abs(p.x)));
      tint+=vec3(.01,.087,.12)*exp(-abs(abs(p.x)-2.4)*3.);
    }
    if(joint==3.)tint=mix(tint,tint.bgr,instanceColor.g);
    gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
  }`
const fragment = `
 varying vec3 tint,local;
 centroid in vec3 N;
 uniform float activityEnd;
 flat in float plate, crewRange;
 uniform sampler2D schedulePlate;
 void main(){
   if(plate==10.&&P.y>${(worldgen.roads.road_height + shutterLip).toFixed(4)}) discard;
   fadeDetail(crewRange>0.?crewRange:activityEnd);
   vec3 n=normalize(N);
   vec3 v=normalize(cameraPosition-P);
   float key=max(dot(n,normalize(vec3(-.37,.89,.47))),0.);
   float rim=pow(1.-clamp(abs(dot(n,v)),0.,1.),3.);
   vec3 light=(vec3(.24,.27,.41)+key*vec3(.72,.68,.6))*ambientScale;
   vec3 c=tint*light*skyExposure(P,n)+rim*vec3(.026,.06,.105)+tint*flash*flashPower*.2;
   c=finishSurface(c,n,v,faceMetres(local,normalize(N)),.18,1.);
   if(max(tint.x,max(tint.y,tint.z))>1.)c=tint;
   if(plate==14.){
     // Recessed lobby with a warm ceiling and threshold strips.
     float y=local.y;
     float wall=smoothstep(.4,.68,abs(local.x));
     c=vec3(.11,.055,.041)*(.55+.38*y+wall);
     c+=vec3(.93,.47,.21)*exp(-abs(y-2.12)*13.);
     c+=vec3(.48,.23,.08)*exp(-abs(y-.11)*24.);
     c*=1.-.6*step(.36,abs(local.x))*step(y,1.93);
   }
   if(plate==9.){
     // Warm spill under the lanterns. Grain runs along the counter.
     float grain=texture2D(aggregate,local.xz*vec2(.45,6.)/textureSpan).r;
     c+=tint*vec3(.77,.52,.3)*(.48+grain);
   }
   if(plate==8.&&n.y>.9){
     vec2 p=abs(local.xz);
     float aa=max(.001,fwidth(p.x)+fwidth(p.y));
     float edge=1.-smoothstep(.014,.014+aa,abs(p.y-1.1));
     float chevron=1.-smoothstep(.046,.046+aa,abs(p.x-.99-.34*p.y));
     float marking=max(edge,chevron*(1.-smoothstep(.46,.49,p.y)));
     float patina=texture2D(aggregate,local.xz/textureSpan*4.).r;
     c+=vec3(.083,.12,.14)*(.25+patina);
     c=mix(c,vec3(.67,.36,.093),marking*patina);
   }
   if(plate==7.&&local.z>.184){
    vec2 uv=(local.xy-vec2(0.,1.36))/vec2(.568,.827)+.5;
    c=texture2D(schedulePlate,uv).rgb*.93;
   }
   gl_FragColor=vec4(fog(c),1.);
 }`

export class Nightlife {
  private anchor = new V(Infinity, 0, 0)
  private cells?: World['cells']
  private batches: Record<
    | 'entry'
    | 'bag'
    | 'stop'
    | 'umbrella'
    | 'commuter'
    | 'garden'
    | 'courier'
    | 'dock'
    | 'parcel'
    | 'tableware',
    Batch
  >
  private range = { value: 0 }
  private sites?: Places
  private crew: Batch
  private crewRadius: number
  private shadows: Batch
  get shelters() {
    return this.sites?.shelters ?? []
  }
  readonly drones: T.Vector3[] = []
  private visitor = new V()
  private feet = { reach: 0, lift: 0 }
  private p = new V()
  private scale = new V()
  private tint = new T.Color()
  private rotation = new T.Quaternion()
  constructor(scene: T.Scene, uniforms: Record<string, T.IUniform>, shared: string) {
    const mat = new T.ShaderMaterial({
      vertexColors: true,
      side: T.DoubleSide,
      uniforms: { ...uniforms, activityEnd: this.range, schedulePlate: { value: timetable() } },
      vertexShader: vertex,
      fragmentShader: shared + shadowShader + finish + fade + fragment,
    })
    const pool = (g: T.BufferGeometry, name: string) => {
      const batch = new Batch(scene, g, 1, 256, mat)
      batch.name = name
      return batch
    }
    this.batches = {
      entry: pool(entrance(), 'Sliding entrances'),
      bag: pool(shoppingBag(), 'Shopping bags'),
      tableware: pool(tableware(), 'Noodle service'),
      stop: pool(stopClock(), 'Transit clocks'),
      commuter: pool(commuter(false), 'Waiting for transit'),
      umbrella: pool(commuter(true), 'Umbrellas'),
      garden: pool(garden(), 'Roof gardens'),
      courier: pool(courier(), 'Couriers'),
      dock: pool(dock(), 'Delivery pads'),
      parcel: pool(parcel(), 'Deliveries'),
    }
    castCityShadow(this.batches.garden)
    castCityShadow(this.batches.stop)
    castCityShadow(this.batches.dock)
    const crew = nightShift()
    crew.computeBoundingSphere()
    const sphere = crew.boundingSphere!
    this.crewRadius = sphere.radius + sphere.center.length()
    this.crew = pool(crew, 'Municipal collection')
    this.shadows = new Batch(
      scene,
      new T.PlaneGeometry(1.12, 1.28).rotateX(-Math.PI / 2),
      1,
      256,
      new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { ...uniforms, activityEnd: this.range },
        vertexShader: `
          varying vec2 st;
          varying vec3 P;
          void main(){
            st=uv;
            P=(instanceMatrix*vec4(position,1.)).xyz;
            gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
          }`,
        fragmentShader: `
          varying vec3 P;
          varying vec2 st;
          uniform vec3 detailEye;
          uniform float activityEnd,detailFadeStart;
          void main(){
            float near=1.-smoothstep(activityEnd*detailFadeStart,activityEnd,distance(P,detailEye));
            gl_FragColor=vec4(0.,0.,.004,near*.7*(1.-smoothstep(.03,.5,length(st-.5))));
          }`,
      }),
    )
  }
  private truckOnly = false
  updateCrew(stops: readonly T.Vector3[], eye: T.Vector3, time: number, people?: Pedestrians) {
    if (people && !this.truckOnly) {
      this.crew.geometry.dispose()
      this.crew.geometry = nightShift(false)
      this.truckOnly = true
    }
    const range = scenery.visibility.facade_end
    const reach = range + this.crewRadius
    this.crew.count = 0
    for (const p of stops) {
      if ((eye.x - p.x) ** 2 + (eye.z - p.z) ** 2 > reach * reach) continue
      const phase = T.MathUtils.euclideanModulo(time / scenery.blocks.night_cycle_seconds + p.y, 1)
      const active =
        T.MathUtils.smoothstep(phase, 0.25, 0.33) - T.MathUtils.smoothstep(phase, 0.69, 0.77)
      const z = p.z + workerZ
      const x = people ? cleanerX(p.x, z) : p.x + workerX
      people?.clean(
        this.p.set(x, sidewalkTop, z),
        this.rotation.setFromAxisAngle(up, Math.PI),
        0.22 * Math.sin(time * 3) * active,
      )
      this.shadows.put(
        this.p.set(x, sidewalkTop + 0.015, z),
        this.scale.setScalar(1),
        this.tint,
        this.rotation.identity(),
      )
      this.shadows.put(
        this.p.set(p.x + truckX, worldgen.roads.road_height + 0.015, p.z + truckZ),
        this.scale.set(8.6, 1, 2.7),
        this.tint,
        this.rotation.identity(),
      )
      this.crew.put(
        this.p.set(p.x, 0, p.z),
        this.scale.setScalar(1),
        this.tint.setRGB(0.22 * Math.sin(time * 3) * active, active * 0.86, range),
        this.rotation.identity(),
      )
    }
    this.shadows.flush()
    this.crew.flush()
  }
  private stalls?: Stall[]
  setCounters(stalls: Stall[], eye: T.Vector3) {
    // Architecture replaces this list only when the camera crosses a detail step.
    if (this.stalls === stalls) return
    this.stalls = stalls
    const batch = this.batches.tableware
    batch.count = 0
    // Include the end of the counter and camera travel before the next upload.
    const { model_end, architecture_step } = scenery.visibility
    const radius = Math.min(model_end, scenery.blocks.activity_range) + architecture_step + 2
    for (const pos of stalls)
      if (pos.distanceToSquared(eye) <= radius * radius)
        this.put(batch, pos.x, counterTop, pos.z, pos.yaw)
    batch.flush()
  }
  invalidate() {
    this.stalls = undefined
    this.sites = undefined
  }
  private put(
    batch: Batch,
    x: number,
    y: number,
    z: number,
    yaw = 0,
    stride = 0,
    blue = 0,
    size = 1,
  ) {
    batch.put(
      this.p.set(x, y, z),
      this.scale.setScalar(
        batch === this.batches.umbrella || batch === this.batches.commuter || batch === this.shadows
          ? scenery.street.pedestrian_scale
          : size,
      ),
      this.tint.setRGB(stride, blue, 0),
      this.rotation.setFromAxisAngle(up, yaw),
    )
  }
  update(
    world: World,
    eye: T.Vector3,
    time: number,
    walkTime = time,
    people?: Pedestrians,
    foot?: FootTraffic,
    room?: Room,
  ) {
    const { model_end, model_step } = scenery.visibility
    const end = (this.range.value = Math.min(model_end, scenery.blocks.activity_range))
    const b = this.batches
    if (
      !this.sites ||
      this.cells !== world.cells ||
      this.anchor.distanceToSquared(eye) >= model_step ** 2
    ) {
      this.cells = world.cells
      this.anchor.copy(eye)
      // Reserve one full street half-width for the ends of moving routes.
      this.sites = places(world, eye, end + model_step + worldgen.roads.major_width)
      b.stop.count = 0
      for (const p of this.sites.shelters) {
        if (p.distanceToSquared(eye) < (end + model_step + 4) ** 2)
          this.put(b.stop, p.x - 0.69, p.y, p.z + 1.81, -Math.PI / 2)
      }
      b.stop.flush()
      b.garden.count = b.dock.count = b.commuter.count = 0
      for (const p of this.sites.gardens)
        if (p.distanceToSquared(eye) < (end + model_step + 6) ** 2)
          this.put(b.garden, p.x, p.y, p.z)
      if (!people)
        for (const p of this.sites.waiting)
          if (p.distanceToSquared(eye) < (end + model_step + 4) ** 2)
            this.put(b.commuter, p.x - 0.46, p.y, p.z + 0.81, -1.4)
      for (const r of this.sites.routes)
        if (Math.abs(r.y - eye.y) < end + model_step + 4) {
          this.put(b.dock, r.left, r.y, r.z, Math.PI / 2)
          this.put(b.dock, r.right, r.y, r.z, -Math.PI / 2)
        }
      b.garden.flush()
      b.dock.flush()
      b.commuter.flush()
    }
    b.entry.count = b.bag.count = 0
    if (foot)
      for (const stop of foot.entrances) {
        const door = stop.door!
        if (this.p.set(door.x, sidewalkTop, door.z).distanceToSquared(eye) > (end + 3) ** 2)
          continue
        const active = room?.matches(door)
        this.put(
          b.entry,
          door.x,
          sidewalkTop,
          door.z,
          stop.face! + Math.PI,
          Math.max(stop.opening ?? 0, active ? room!.opening : 0),
          active ? 1 : 0,
        )
      }
    b.entry.flush()
    if (people && room?.venue === 'shop') {
      const counter = room.fittings.find((f) => f.kind === 'counter')
      if (counter) {
        const phase = walkTime * scenery.interiors.staff_radians_per_second
        const variant = fraction(room.block.seed, 509)
        room.world(
          counter.x + counter.w * scenery.interiors.staff_travel_fraction,
          0,
          counter.z + counter.d / 2 + 0.39,
          this.p,
        )
        const glance = Math.atan2(eye.x - this.p.x, eye.z - this.p.z) - room.face - Math.PI
        const look = T.MathUtils.clamp(Math.atan2(Math.sin(glance), Math.cos(glance)), -0.6, 0.6)
        people.walk(
          this.p,
          this.rotation.setFromAxisAngle(up, room.face + Math.PI),
          0,
          0,
          variant,
          look * 0.7 + 0.14 * Math.sin(phase),
          walkTime,
          true,
          Math.max(0, Math.sin(phase * 2)) * 0.82,
        )
      }
    }
    this.shadows.count = b.umbrella.count = b.courier.count = b.parcel.count = 0
    if (eye.y < end + 4)
      for (const p of this.sites.waiting) {
        people?.wait(
          this.p.set(p.x - 0.46, p.y, p.z + 0.81),
          this.rotation.setFromAxisAngle(up, -1.4),
        )
        this.put(this.shadows, p.x - 0.46, p.y + 0.015, p.z + 0.81)
      }
    if (eye.y < end + 4)
      for (const w of this.sites.walks) {
        if (foot && !w.raised && foot.covers(w)) continue
        const p = walkAt(w, walkTime, this.feet)
        if (this.p.set(p.x, p.y, p.z).distanceToSquared(eye) > (end + 3) ** 2) continue
        if (people)
          people.walk(
            this.p,
            this.rotation.setFromAxisAngle(up, p.yaw),
            this.feet.reach,
            this.feet.lift,
            w.offset,
            0,
            walkTime,
          )
        else this.put(b.umbrella, p.x, p.y, p.z, p.yaw, p.stride, w.offset > 0.5 ? 1 : 0)
        this.put(this.shadows, p.x, p.y + 0.016, p.z, p.yaw)
      }
    if (foot && eye.y < end + 4)
      for (const w of foot.walkers) {
        if (w.indoors && (!room || !w.from.door || !room.matches(w.from.door))) continue
        const indoor = w.indoors ? room!.visitor(w, this.visitor) : undefined
        const pose = indoor ? this.visitor : (w.threshold ?? w.p)
        const yaw = indoor?.yaw ?? w.yaw
        const reach = indoor?.moving ? 0.22 * Math.sin(indoor.phase) : w.reach
        if (pose.distanceToSquared(eye) > (end + 3) ** 2 || scenery.street.pedestrian_chance === 0)
          continue
        if (people)
          people.walk(
            pose,
            this.rotation.setFromAxisAngle(up, yaw),
            reach,
            indoor?.moving ? Math.cos(indoor.phase) : w.lift,
            w.variant,
            w.look,
            walkTime,
            !!w.threshold ||
              w.delivery ||
              w.shopping ||
              (!w.next &&
                (w.from.visit === 'shelter' ||
                  (!!w.from.platform && w.from.platform.line !== 'taxi'))),
            w.delivery && !w.returning
              ? 1.45
              : w.status === 'performing'
                ? 0.5 + 0.5 * Math.sin(walkTime * 6)
                : !w.next && w.from.visit === 'kiosk'
                  ? Math.sin(Math.PI * Math.min(1, w.rest))
                  : w.gesture,
          )
        else this.put(b.umbrella, pose.x, pose.y, pose.z, yaw, reach / 0.36, w.variant)
        if (w.shopping || (w.delivery && !w.returning)) {
          const size = scenery.street.pedestrian_scale
          const parcel = w.delivery
          const offset = this.p
            .set(parcel ? 0 : -0.32, parcel ? 1.1 : 0.56, parcel ? 0.36 : reach * 0.45)
            .multiplyScalar(size)
            .applyAxisAngle(up, yaw)
            .add(pose)
          this.put(
            parcel ? b.parcel : b.bag,
            offset.x,
            offset.y,
            offset.z,
            yaw,
            0,
            0,
            size * (parcel ? 0.77 : 1),
          )
        }
        this.put(this.shadows, pose.x, pose.y + 0.016, pose.z, w.yaw)
      }
    if (foot)
      for (const e of foot.exchanges.values()) {
        if (e.p.distanceToSquared(eye) > (end + 3) ** 2) continue
        const phase = e.elapsed * Math.PI * 4
        if (people)
          people.walk(
            e.p,
            this.rotation.setFromAxisAngle(up, e.yaw),
            0.2 * Math.sin(phase),
            Math.cos(phase),
            e.variant,
            0,
            walkTime,
            true,
          )
        else this.put(b.umbrella, e.p.x, e.p.y, e.p.z, e.yaw, Math.sin(phase), e.variant)
      }
    this.drones.length = 0
    for (const r of this.sites.routes) {
      if (Math.abs(r.y - eye.y) > end + 4) continue
      const p = courierAt(r, time)
      if (this.p.set(p.x, p.y, p.z).distanceToSquared(eye) > (end + 2) ** 2) continue
      this.put(b.courier, p.x, p.y, p.z, p.yaw)
      this.drones.push(this.p.clone())
      if (p.load > 0.001) this.put(b.parcel, p.x, p.y - 0.389, p.z, p.yaw, 0, 0, p.load)
    }
    b.umbrella.flush()
    b.courier.flush()
    b.parcel.flush()
    b.bag.flush()
  }
}
