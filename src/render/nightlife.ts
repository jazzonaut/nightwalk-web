import * as T from 'three'
import type { World } from '../core/world.ts'
import { scenery, worldgen } from '../core/config.ts'
import { Batch } from './batch.ts'
import fade from './shaders/detail-fade.glsl?raw'
import { places, courierAt, walkAt, type Places } from './places.ts'
import { commuter, courier, dock, garden, parcel } from './nightModels.ts'
const V = T.Vector3,
  up = new V(0, 1, 0)
const vertex = `
  attribute float joint;
  varying vec3 P,N,tint;
  uniform float time;
  void main(){
    vec3 p=position;
    if(abs(joint)==1.){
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
 varying vec3 N,tint;
 uniform float activityEnd;
 void main(){
   fadeDetail(activityEnd);
   vec3 n=normalize(N);
   vec3 v=normalize(cameraPosition-P);
   float key=max(dot(n,normalize(vec3(-.37,.89,.47))),0.);
   float rim=pow(1.-clamp(abs(dot(n,v)),0.,1.),3.);
   vec3 light=(vec3(.24,.27,.41)+key*vec3(.72,.68,.6))*ambientScale;
   vec3 c=tint*light+rim*vec3(.026,.06,.105)+tint*flash*flashPower*.2;
   if(max(tint.x,max(tint.y,tint.z))>1.)c=tint;
   gl_FragColor=vec4(fog(c),1.);
 }`

export class Nightlife {
  private anchor = new V(Infinity, 0, 0)
  private cells?: World['cells']
  private batches: Record<'umbrella' | 'commuter' | 'garden' | 'courier' | 'dock' | 'parcel', Batch>
  private range = { value: 0 }
  private sites?: Places
  private shadows: Batch
  get shelters() {
    return this.sites?.shelters ?? []
  }
  readonly drones: T.Vector3[] = []
  private p = new V()
  private scale = new V()
  private tint = new T.Color()
  private rotation = new T.Quaternion()
  constructor(scene: T.Scene, uniforms: Record<string, T.IUniform>, shared: string) {
    const mat = new T.ShaderMaterial({
      vertexColors: true,
      side: T.DoubleSide,
      uniforms: { ...uniforms, activityEnd: this.range },
      vertexShader: vertex,
      fragmentShader: shared + fade + fragment,
    })
    const pool = (g: T.BufferGeometry, name: string) => {
      const batch = new Batch(scene, g, 1, 256, mat)
      batch.name = name
      return batch
    }
    this.batches = {
      commuter: pool(commuter(false), 'Waiting for transit'),
      umbrella: pool(commuter(true), 'Umbrellas'),
      garden: pool(garden(), 'Roof gardens'),
      courier: pool(courier(), 'Couriers'),
      dock: pool(dock(), 'Delivery pads'),
      parcel: pool(parcel(), 'Deliveries'),
    }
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
  invalidate() {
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
  update(world: World, eye: T.Vector3, time: number) {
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
      b.garden.count = b.dock.count = b.commuter.count = 0
      for (const p of this.sites.gardens)
        if (p.distanceToSquared(eye) < (end + model_step + 6) ** 2)
          this.put(b.garden, p.x, p.y, p.z)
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
    this.shadows.count = b.umbrella.count = b.courier.count = b.parcel.count = 0
    if (eye.y < end + 4)
      for (const p of this.sites.waiting)
        this.put(this.shadows, p.x - 0.46, p.y + 0.015, p.z + 0.81)
    if (eye.y < end + 4)
      for (const w of this.sites.walks) {
        const p = walkAt(w, time)
        if (this.p.set(p.x, p.y, p.z).distanceToSquared(eye) > (end + 3) ** 2) continue
        this.put(b.umbrella, p.x, p.y, p.z, p.yaw, p.stride, w.offset > 0.5 ? 1 : 0)
        this.put(this.shadows, p.x, p.y + 0.016, p.z, p.yaw)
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
    this.shadows.flush()
    b.umbrella.flush()
    b.courier.flush()
    b.parcel.flush()
  }
}
