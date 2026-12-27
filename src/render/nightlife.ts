/**
 * Street-life props drawn around the camera: sliding shop entrances, transit stop clocks, noodle
 * counter tableware,
 * roof gardens, courier drones and parcels, shopping bags, the night-shift refuse crew and soft
 * contact shadows. Also places walkers from foot traffic, crosswalk walks and interior tasks
 * through `Pedestrians` when the painted people are available.
 */
import * as T from 'three'
import { labels, printSize, streetPrint } from './textures/street-print.ts'

import { lastStop, van } from '../core/last-stop.ts'
import { dayPhase } from '../core/city-life.ts'
import { marketLayout } from '../core/market-terrace.ts'
import { streetElevation } from '../core/street-elevation.ts'
import { shopPower } from '../core/shop-hours.ts'
import { chestRise, sleepingCat } from './models/sleeping-cat.ts'
import coatUrl from './textures/ginger-tabby.webp?url'
import catVertex from './shaders/tabby.vert.glsl?raw'
import catFragment from './shaders/tabby.frag.glsl?raw'
import { catBed, lastStopModel, menuTexture, stools } from './models/last-stop.ts'
import { fallAngle } from '../core/pedestrian-motion.ts'
import { pedestrianSize } from '../core/wardrobe.ts'
import { cityCombat, scenery, worldgen } from '../core/config.ts'
import type { FootTraffic, Walker } from '../core/foot-traffic.ts'
import { taskPose, type Room } from '../core/interior.ts'
import { cleanerX, workerX, workerZ } from '../core/obstacles.ts'
import type { World } from '../core/world.ts'
import { counterTop, type Stall } from './architecture.ts'
import { PublicLife } from './public-life.ts'
import type { Waterways } from './waterways.ts'
import { Batch } from './batch.ts'
import {
  basketball,
  entrance,
  shoppingBag,
  tableware,
  stopClock,
  commuter,
  courier,
  dock,
  garden,
  parcel,
} from './night-models.ts'
import { nightShiftModel, shutterLip, truckX, truckZ } from './night-shift.ts'
import { sidewalkTop } from './pavement.ts'
import type { Pedestrians } from './pedestrians.ts'
import { places, courierAt, walkAt, type Places } from './places.ts'
import { castCityShadow, shadowShader } from './shadows.ts'
import fade from './shaders/detail-fade.glsl?raw'
import finish from './shaders/finish.glsl?raw'

const V = T.Vector3
const up = new V(0, 1, 0)
const fallAxis = new V(1, 0, 0)
const tilt = new T.Quaternion()

/** Maximum instances per prop batch; `Batch.put` silently drops any beyond this. */
const BATCH_CAPACITY = 256

/** Peak ankle reach in metres while an indoor visitor walks the aisle. */
const INDOOR_STRIDE = 0.22

/** Reach in metres that maps to a full leg swing on the legacy umbrella walker. */
const UMBRELLA_STRIDE = 0.36

type IndoorVisit = ReturnType<Room['visitor']>

const [guideX, guideY, guideWidth, guideHeight] = labels.directory

/**
 * Shared prop vertex shader. The model `joint` attribute selects an animation and instance colour
 * carries its parameters: r is the motion (stride, door opening or broom sweep), g an accent
 * (umbrella colour swap, active door, shutter lift) and b the crew fade distance in metres.
 */
const vertex = `
  #define ANCHORED_GRADE
  attribute float joint;
  flat out float plate, crewRange;
  varying vec3 P,tint,local;
  centroid out vec3 N;
  uniform float time, rainFilm;
  void main(){
    vec3 p=position;local=position;plate=joint;
    crewRange=instanceColor.b;
    // Joint 10 lifts the shutter. 11-12 encode sweep weights from
    // the jacket shoulder to the broom so both gloves stay on its shaft.
    if(instanceColor.g>0. && (joint==14.||joint==15.))p=vec3(0.);
    // Hide the kitchen fittings when the editor disables takeaway counters.
    if(instanceColor.r<0. && (joint==16.||(joint==9.&&p.z<0.)))p=vec3(0.);
    if(joint==17.){
      // One drip at a time, accelerating under gravity from the pipe lip.
      float drop=mod(time,.66);
      p.y-=4.905*drop*drop;
      if(drop>.21)p=vec3(0.);
      if(rainFilm<=0.)p=vec3(0.);
    }
    else if(abs(joint)==13.)p.x+=sign(joint)*instanceColor.r*.646;
    else if(joint==10.) p.y+=instanceColor.g;
    else if(joint>=11.&&joint<=12.) p.x+=(joint-11.)*instanceColor.r;
    else if(abs(joint)==1.){
      // Swing each leg about the hip; r is the signed stride fraction.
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

/** Shared prop fragment shader; `plate` (the joint) selects special surfaces. */
const fragment = `
 varying vec3 tint,local;
 centroid in vec3 N;
 uniform float activityEnd;
 flat in float plate, crewRange;
 uniform sampler2D serviceGuide,lastMenu;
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
   if(plate==16.) {
     vec2 uv=(local.xy-vec2(4.44,1.58))/vec2(-.61,.8)+.5;
     c=texture2D(lastMenu,uv).rgb*vec3(1.22,.93,.72);
   }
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
    uv=(vec2(${guideX}.0,${printSize - guideY - guideHeight}.0)+uv*vec2(${guideWidth}.0,${guideHeight}.0))/${printSize}.0;
    c=texture2D(serviceGuide,uv).rgb*.93;
   }
   gl_FragColor=vec4(fog(c),1.);
 }`

/** Whether a walker should keep their umbrella down (indoors, under cover or carrying goods). */
function isSheltered(walker: Walker, indoor: IndoorVisit | undefined) {
  return (
    !!indoor ||
    !!walker.threshold ||
    walker.delivery ||
    walker.shopping ||
    (!walker.next &&
      (walker.from.visit === 'shelter' ||
        (!!walker.from.platform && walker.from.platform.line !== 'taxi')))
  )
}

/** Free sleeve lift in radians: parcel carry, busking, kiosk reach or the walker's own gesture. */
function walkerGesture(walker: Walker, indoor: IndoorVisit | undefined, walkTime: number) {
  if (walker.delivery && !walker.returning) return 1.45
  if (walker.status === 'performing') return 0.5 + 0.5 * Math.sin(walkTime * 6)
  if (!walker.next && (walker.from.visit === 'kiosk' || walker.from.visit === 'stall'))
    return Math.sin(Math.PI * Math.min(1, walker.rest))
  return indoor?.gesture ?? walker.gesture
}

/** Owns the street prop batches and refreshes them around the camera each frame. */
export class Nightlife {
  /** Camera position at the last site refresh. */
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
    | 'ball'
    | 'tableware',
    Batch
  >
  /** Shared `activityEnd` uniform: prop draw distance in metres. */
  private activityEnd = { value: 0 }
  private sites?: Places
  private publicLife = new PublicLife()
  private crew: Batch
  private corner: Batch
  private cat: T.Mesh
  private catReach: number
  private cornerReach: number
  /** Crew model reach from its origin in metres, for culling. */
  private crewRadius: number
  /** Soft contact shadows under people and the refuse truck. */
  private shadows: Batch
  /** Whether the crew model has dropped its built-in cleaner for a painted one. */
  private truckOnly = false
  /** Last stall list uploaded, to skip unchanged counters. */
  private stalls?: Stall[]

  /** Courier drone positions this frame, for the soundscape. */
  readonly drones: T.Vector3[] = []

  // Scratch values reused for every instance.
  private visitor = new V()
  private feet = { reach: 0, lift: 0 }
  private position = new V()
  private scale = new V()
  private tint = new T.Color()
  private rotation = new T.Quaternion()

  /** Transit shelters near the camera, for the soundscape. */
  get shelters() {
    return this.sites?.shelters ?? []
  }

  constructor(
    scene: T.Scene,
    uniforms: Record<string, T.IUniform>,
    atmosphereShader: string,
    textures: T.TextureLoader,
  ) {
    const material = new T.ShaderMaterial({
      vertexColors: true,
      side: T.DoubleSide,
      uniforms: {
        ...uniforms,
        activityEnd: this.activityEnd,
        serviceGuide: { value: streetPrint() },
        lastMenu: { value: menuTexture() },
      },
      vertexShader: vertex,
      fragmentShader: atmosphereShader + shadowShader + finish + fade + fragment,
    })
    // Tableware already includes the counter's exact floor adjustment.
    // Keep the parcel atlas from lifting it again near a building.
    const counterMaterial = new T.ShaderMaterial({
      defines: { RIGID_GRADE: 1 },
      vertexColors: true,
      side: T.DoubleSide,
      uniforms: material.uniforms,
      vertexShader: vertex,
      fragmentShader: material.fragmentShader,
    })
    const createBatch = (geometry: T.BufferGeometry, name: string, surface = material) => {
      const batch = new Batch(scene, geometry, 1, BATCH_CAPACITY, surface)
      batch.name = name
      return batch
    }

    // Insertion order fixes scene add (and so draw) order.
    this.batches = {
      entry: createBatch(entrance(), 'Sliding entrances'),
      bag: createBatch(shoppingBag(), 'Shopping bags'),
      tableware: createBatch(tableware(), 'Noodle service', counterMaterial),
      stop: createBatch(stopClock(), 'Transit clocks'),
      commuter: createBatch(commuter(false), 'Waiting for transit'),
      umbrella: createBatch(commuter(true), 'Umbrellas'),
      garden: createBatch(garden(), 'Roof gardens'),
      courier: createBatch(courier(), 'Couriers'),
      dock: createBatch(dock(), 'Delivery pads'),
      parcel: createBatch(parcel(), 'Deliveries'),
      ball: createBatch(basketball(), 'Street basketballs'),
    }
    castCityShadow(this.batches.garden)
    castCityShadow(this.batches.stop)
    castCityShadow(this.batches.dock)

    const corner = lastStopModel()
    corner.computeBoundingSphere()
    this.cornerReach = corner.boundingSphere!.radius + corner.boundingSphere!.center.length()
    this.corner = new Batch(scene, corner, 1, 1, material)
    this.corner.name = 'Last Stop'
    this.corner.frustumCulled = true
    const coat = textures.load(coatUrl)
    coat.colorSpace = T.SRGBColorSpace
    coat.anisotropy = 4
    this.cat = new T.Mesh(
      sleepingCat(),
      new T.ShaderMaterial({
        vertexColors: true,
        uniforms: {
          ...uniforms,
          activityEnd: this.activityEnd,
          chestRise: { value: chestRise },
          coat: { value: coat },
        },
        vertexShader: catVertex,
        fragmentShader: atmosphereShader + fade + catFragment,
      }),
    )
    this.cat.geometry.computeBoundingSphere()
    const bounds = this.cat.geometry.boundingSphere!
    // Include the full chest movement at the edge of the viewing volume.
    bounds.radius += chestRise
    this.catReach = bounds.radius + bounds.center.length()
    this.cat.name = 'Sleeping tabby'
    this.cat.rotation.y = -Math.PI / 2
    this.cat.visible = false
    scene.add(this.cat)

    const crew = nightShiftModel()
    crew.computeBoundingSphere()
    const sphere = crew.boundingSphere!
    this.crewRadius = sphere.radius + sphere.center.length()
    this.crew = createBatch(crew, 'Municipal collection')

    // Contact shadow decal: a dark radial blot that fades with the activity range.
    this.shadows = new Batch(
      scene,
      new T.PlaneGeometry(1.12, 1.28).rotateX(-Math.PI / 2),
      1,
      BATCH_CAPACITY,
      new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { ...uniforms, activityEnd: this.activityEnd },
        vertexShader: `
          #define CONTACT_GRADE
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

  /**
   * Draw the refuse crew at each collection stop within facade range. Each stop's `y` holds its
   * phase offset within the night cycle. When `people` is given the cleaner is drawn as a painted
   * pedestrian and the crew model is swapped once for its truck-only variant.
   */
  updateCrew(stops: readonly T.Vector3[], eye: T.Vector3, time: number, people?: Pedestrians) {
    if (people && !this.truckOnly) {
      this.crew.geometry.dispose()
      this.crew.geometry = nightShiftModel(false)
      this.truckOnly = true
    }
    const range = scenery.visibility.facade_end
    const reach = range + this.crewRadius
    this.crew.count = 0
    for (const stop of stops) {
      if ((eye.x - stop.x) ** 2 + (eye.z - stop.z) ** 2 > reach * reach) continue

      // Work between roughly 25% and 77% of the cycle, easing in and out.
      const phase = T.MathUtils.euclideanModulo(
        time / scenery.blocks.night_cycle_seconds + stop.y,
        1,
      )
      const active =
        T.MathUtils.smoothstep(phase, 0.25, 0.33) - T.MathUtils.smoothstep(phase, 0.69, 0.77)
      const sweep = 0.22 * Math.sin(time * 3) * active

      const z = stop.z + workerZ
      const x = people ? cleanerX(stop.x, z) : stop.x + workerX
      people?.clean(
        this.position.set(x, sidewalkTop, z),
        this.rotation.setFromAxisAngle(up, Math.PI),
        sweep,
      )
      this.shadows.put(
        this.position.set(x, sidewalkTop + 0.015, z),
        this.scale.setScalar(1),
        this.tint,
        this.rotation.identity(),
      )
      // Stretch the decal under the refuse truck.
      this.shadows.put(
        this.position.set(stop.x + truckX, worldgen.roads.road_height + 0.015, stop.z + truckZ),
        this.scale.set(8.6, 1, 2.7),
        this.tint,
        this.rotation.identity(),
      )
      this.crew.put(
        this.position.set(stop.x, 0, stop.z),
        this.scale.setScalar(1),
        this.tint.setRGB(sweep, active * 0.86, range),
        this.rotation.identity(),
      )
    }
    this.shadows.flush()
    this.crew.flush()
  }

  /** Place noodle-bar tableware on nearby counters. Skips work if the stall list is unchanged. */
  setCounters(stalls: Stall[], eye: T.Vector3) {
    // Architecture replaces this list only when the camera crosses a detail step.
    if (this.stalls === stalls) return
    this.stalls = stalls
    const batch = this.batches.tableware
    batch.count = 0
    // Include the end of the counter and camera travel before the next upload.
    const { model_end, architecture_step } = scenery.visibility
    const radius = Math.min(model_end, scenery.blocks.activity_range) + architecture_step + 2
    for (const stall of stalls)
      if (stall.distanceToSquared(eye) <= radius * radius)
        this.put(
          batch,
          stall.x,
          (stall.vendor === undefined ? counterTop : marketLayout.counterTop) +
            (stall.datum === undefined ? 0 : stall.datum - streetElevation(stall.x, stall.z)),
          stall.z,
          stall.yaw,
        )
    batch.flush()
  }

  /** Force the next update to rebuild sites and counters (e.g. after the world changes). */
  invalidate() {
    this.stalls = undefined
    this.sites = undefined
  }

  /**
   * Append one instance. `motion` and `accent` fill the instance colour's red and green channels
   * (see the vertex shader). People-sized batches use the pedestrian scale instead of `size`.
   */
  private put(
    batch: Batch,
    x: number,
    y: number,
    z: number,
    yaw = 0,
    motion = 0,
    accent = 0,
    size = 1,
  ) {
    batch.put(
      this.position.set(x, y, z),
      this.scale.setScalar(
        batch === this.batches.umbrella || batch === this.batches.commuter || batch === this.shadows
          ? scenery.street.pedestrian_scale
          : size,
      ),
      this.tint.setRGB(motion, accent, 0),
      this.rotation.setFromAxisAngle(up, yaw),
    )
  }

  /**
   * Refresh all per-frame street props and people. `time` drives couriers; `walkTime` (seconds)
   * drives walkers so they can pause independently. Without `people` the legacy umbrella and
   * commuter models stand in for painted pedestrians.
   */
  update(
    world: World,
    eye: T.Vector3,
    time: number,
    walkTime = time,
    people?: Pedestrians,
    foot?: FootTraffic,
    room?: Room,
    seats: Waterways['seats'] = [],
  ) {
    const { model_end } = scenery.visibility
    const end = (this.activityEnd.value = Math.min(model_end, scenery.blocks.activity_range))
    const sites = this.refreshSites(world, eye, end, people)
    const batches = this.batches

    this.placeEntrances(eye, end, foot, room)
    this.shadows.count = batches.umbrella.count = batches.courier.count = batches.parcel.count = 0
    batches.ball.count = 0
    if (people)
      this.publicLife.draw(people, batches.ball, this.shadows, sites, seats, eye, end, walkTime)
    batches.ball.flush()
    this.placeCorner(world, eye, end, time, people)
    if (people && this.stalls && scenery.street.pedestrian_chance > 0)
      for (const stall of this.stalls) {
        if (stall.vendor === undefined || stall.distanceToSquared(eye) > (end + 2) ** 2) continue
        const phase = stall.vendor * 2 * Math.PI + walkTime * (1 + stall.vendor)
        const serve = Math.max(0, Math.sin(phase))
        this.position.set(stall.x - 1.08 * Math.sin(stall.yaw), 0.48, stall.z)
        if (stall.datum !== undefined)
          this.position.y += stall.datum - streetElevation(this.position.x, this.position.z)
        this.rotation.setFromAxisAngle(up, stall.yaw + 0.24 * Math.cos(phase))
        people.walk(
          this.position,
          this.rotation,
          0,
          0,
          stall.vendor,
          0.31 * Math.sin(phase * 0.6),
          walkTime,
          true,
          0.24 + 0.91 * serve,
          'tea',
        )
      }
    if (people && room && scenery.street.pedestrian_chance > 0)
      this.placeRoomTasks(people, room, walkTime)
    if (eye.y < end + 4) this.placeWaiting(sites, people)
    if (eye.y < end + 4) this.placeCrossingWalks(sites, eye, end, walkTime, people, foot)
    if (foot && (foot.fallen.length || eye.y < end + 4))
      this.placeFootTraffic(foot, eye, end, walkTime, people, room)
    if (foot) this.placeExchanges(foot, eye, end, walkTime, people)
    this.placeCouriers(sites, eye, end, time)

    batches.umbrella.flush()
    batches.courier.flush()
    batches.parcel.flush()
    batches.bag.flush()
  }

  /**
   * Re-query nearby places once the camera has moved a model step (or the world changed) and
   * re-upload the static props: clocks, gardens, waiting commuters and delivery pads.
   */
  private refreshSites(world: World, eye: T.Vector3, end: number, people?: Pedestrians) {
    const { model_step } = scenery.visibility
    if (
      this.sites &&
      this.cells === world.cells &&
      this.anchor.distanceToSquared(eye) < model_step ** 2
    )
      return this.sites

    const batches = this.batches
    this.cells = world.cells
    this.anchor.copy(eye)
    // Reserve one full street half-width for the ends of moving routes.
    const sites = (this.sites = places(world, eye, end + model_step + worldgen.roads.major_width))

    batches.stop.count = 0
    for (const shelter of sites.shelters) {
      if (shelter.distanceToSquared(eye) < (end + model_step + 4) ** 2)
        this.put(batches.stop, shelter.x - 0.69, shelter.y, shelter.z + 1.81, -Math.PI / 2)
    }
    batches.stop.flush()

    batches.garden.count = batches.dock.count = batches.commuter.count = 0
    for (const garden of sites.gardens)
      if (garden.distanceToSquared(eye) < (end + model_step + 6) ** 2)
        this.put(batches.garden, garden.x, garden.y, garden.z, garden.across ? Math.PI / 2 : 0)
    if (!people)
      for (const spot of sites.waiting)
        if (spot.distanceToSquared(eye) < (end + model_step + 4) ** 2)
          this.put(batches.commuter, spot.x - 0.46, spot.y, spot.z + 0.81, -1.4)
    for (const route of sites.routes)
      if (Math.abs(route.y - eye.y) < end + model_step + 4) {
        this.put(batches.dock, route.left, route.y, route.z, Math.PI / 2)
        this.put(batches.dock, route.right, route.y, route.z, -Math.PI / 2)
      }
    batches.garden.flush()
    batches.dock.flush()
    batches.commuter.flush()
    return sites
  }

  /** Sliding doors at shop entrances; the door into the open interior is held open. */
  private placeEntrances(eye: T.Vector3, end: number, foot?: FootTraffic, room?: Room) {
    const batches = this.batches
    batches.entry.count = batches.bag.count = 0
    if (foot)
      for (const stop of foot.entrances) {
        const door = stop.door!
        if (this.position.set(door.x, sidewalkTop, door.z).distanceToSquared(eye) > (end + 3) ** 2)
          continue
        const active = room?.matches(door)
        this.put(
          batches.entry,
          door.x,
          sidewalkTop,
          door.z,
          stop.face! + Math.PI,
          Math.max(stop.opening ?? 0, active ? room!.opening : 0),
          active ? 1 : 0,
        )
      }
    batches.entry.flush()
  }

  /** Staff working inside the open interior. */
  private placeRoomTasks(people: Pedestrians, room: Room, walkTime: number) {
    const position = this.position
    for (const task of room.tasks) {
      const pose = taskPose(task, walkTime, position)
      room.world(position.x, 0, position.z, position)
      people.walk(
        position,
        this.rotation.setFromAxisAngle(up, room.face + pose.yaw),
        pose.step,
        pose.lift,
        task.variant,
        pose.look,
        walkTime,
        true,
        pose.gesture,
      )
      this.put(this.shadows, position.x, position.y + 0.026, position.z, room.face + pose.yaw)
    }
  }

  /** The counter stays open after the record shop closes. The two diners turn towards
   * one another between bites, then follow the sound from the upstairs window. */
  private placeCorner(
    world: World,
    eye: T.Vector3,
    end: number,
    time: number,
    people?: Pedestrians,
  ) {
    const site = lastStop(world)
    this.cat.visible = false
    const batch = this.corner
    batch.count = 0
    if (site && eye.distanceToSquared(site.origin) < (end + this.cornerReach) ** 2) {
      const { x, y, z } = site.origin
      this.cat.position.copy(site.origin).add(catBed)
      this.cat.visible = eye.distanceToSquared(this.cat.position) < (end + this.catReach) ** 2
      let serving = false
      if (this.stalls)
        for (const stall of this.stalls)
          if (stall.distanceToSquared(site.counter) < 0.01) {
            serving = true
            break
          }
      this.put(batch, x, y, z, 0, serving ? 0 : -1)
      this.shadows.put(
        this.position.set(x + van.x, y + 0.018, z + van.z),
        this.scale.set(2.55, 1, 5.48),
        this.tint,
        this.rotation.identity(),
      )
      this.put(this.shadows, this.cat.position.x, y + 0.017, this.cat.position.z)
      this.put(this.shadows, x - 0.8, y + 0.016, z + 5.54)
      if (serving)
        for (const stool of stools) this.put(this.shadows, x + stool.x, y + 0.018, z + stool.z)
      if (serving && people && scenery.street.pedestrian_chance > 0) {
        const [, first, second] = stools
        const late = 1 - shopPower(site.closure, dayPhase(time))
        const glance = Math.sin(time * 0.49)
        const reply = Math.sin(time * 0.49 - 1.1)
        this.rotation.identity()
        people.resident(
          this.position.set(x + first.x, y, z + first.z),
          this.rotation,
          0.18,
          0.39 * glance - 0.29 * late,
          time,
          0.82 + 0.42 * Math.max(0, Math.sin(time * 1.6)),
          first.h,
          0.22,
        )
        people.resident(
          this.position.set(x + second.x, y, z + second.z),
          this.rotation,
          0.67,
          -0.36 * reply - 0.31 * late,
          time,
          0.74 + 0.38 * Math.max(0, reply),
          second.h,
          0.22,
        )
        people.walk(
          this.position.set(x + 3.57, y, z - 1.05),
          this.rotation.setFromAxisAngle(up, Math.PI + 0.38 * glance),
          0,
          0,
          0.49,
          0.35 * reply,
          time,
          true,
          0.4 + 0.82 * Math.max(0, glance),
          'tea',
        )
      }
    }
    batch.flush()
  }

  /** Passengers standing at transit stops. */
  private placeWaiting(sites: Places, people?: Pedestrians) {
    for (const spot of sites.waiting) {
      people?.wait(
        this.position.set(spot.x - 0.46, spot.y, spot.z + 0.81),
        this.rotation.setFromAxisAngle(up, -1.4),
      )
      this.put(this.shadows, spot.x - 0.46, spot.y + 0.015, spot.z + 0.81)
    }
  }

  /** Scripted walks over crossings and raised paths not already covered by foot traffic. */
  private placeCrossingWalks(
    sites: Places,
    eye: T.Vector3,
    end: number,
    walkTime: number,
    people?: Pedestrians,
    foot?: FootTraffic,
  ) {
    for (const walk of sites.walks) {
      if (foot && (walk.shopping || (!walk.raised && foot.covers(walk)) || foot.crossingDown(walk)))
        continue
      const pose = walkAt(walk, walkTime, this.feet)
      if (this.position.set(pose.x, pose.y, pose.z).distanceToSquared(eye) > (end + 3) ** 2)
        continue
      if (people)
        people.walk(
          this.position,
          this.rotation.setFromAxisAngle(up, pose.yaw),
          this.feet.reach,
          this.feet.lift,
          walk.offset,
          0,
          walkTime,
          false,
          0,
          undefined,
          walk.raised ? undefined : 'street',
        )
      else
        this.put(
          this.batches.umbrella,
          pose.x,
          pose.y,
          pose.z,
          pose.yaw,
          pose.stride,
          walk.offset > 0.5 ? 1 : 0,
        )
      this.put(this.shadows, pose.x, pose.y + 0.016, pose.z, pose.yaw)
    }
  }

  /** Simulated walkers, including visitors inside the open interior and their bags or parcels. */
  private placeFootTraffic(
    foot: FootTraffic,
    eye: T.Vector3,
    end: number,
    walkTime: number,
    people?: Pedestrians,
    room?: Room,
  ) {
    const batches = this.batches
    // Tip about the feet, settle on the torso and leave the pedestrian out of active traffic.
    for (const body of foot.fallen) {
      if (body.p.distanceToSquared(eye) > (end + 3) ** 2) continue
      if (body.ragdoll && people) {
        const rig = body.ragdoll
        people.ragdoll(rig, body.variant)
        this.put(this.shadows, rig.centre.x, rig.floor + 0.016, rig.centre.z, body.yaw)
        continue
      }
      const progress = body.elapsed / cityCombat.pedestrian_fall_s
      const angle = fallAngle(body)
      const size = pedestrianSize(body.variant, this.scale)
      const pose = this.position.copy(body.p)
      pose.y += (Math.sin(angle) * cityCombat.depth_m * size.z) / 2
      this.rotation.setFromAxisAngle(up, body.yaw).multiply(tilt.setFromAxisAngle(fallAxis, angle))
      if (people) {
        const brace = Math.sin(Math.PI * progress)
        people.walk(
          pose,
          this.rotation,
          INDOOR_STRIDE * brace,
          brace,
          body.variant,
          0,
          0,
          true,
          brace,
        )
      } else batches.umbrella.put(pose, size, this.tint.setRGB(0, body.variant, 0), this.rotation)
      this.put(this.shadows, body.p.x, (body.motion?.floor ?? body.p.y) + 0.016, body.p.z, body.yaw)
    }

    if (eye.y >= end + 4) return
    for (const walker of foot.walkers) {
      if (walker.indoors && (!room || !walker.from.door || !room.matches(walker.from.door)))
        continue
      const indoor = walker.indoors ? room!.visitor(walker, this.visitor) : undefined
      const pose = indoor ? this.visitor : (walker.threshold ?? walker.p)
      const yaw = indoor?.yaw ?? walker.yaw
      const reach = indoor?.moving ? INDOOR_STRIDE * Math.sin(indoor.phase) : walker.reach
      if (pose.distanceToSquared(eye) > (end + 3) ** 2 || scenery.street.pedestrian_chance === 0)
        continue

      if (people)
        people.walk(
          pose,
          this.rotation.setFromAxisAngle(up, yaw),
          reach,
          indoor?.moving ? Math.cos(indoor.phase) : walker.lift,
          walker.variant,
          walker.look,
          walkTime,
          isSheltered(walker, indoor),
          walkerGesture(walker, indoor, walkTime),
          undefined,
          indoor || walker.threshold
            ? undefined
            : (walker.from.market ??
                walker.next?.market ??
                walker.from.lake ??
                walker.next?.lake ??
                'street'),
        )
      else
        this.put(
          batches.umbrella,
          pose.x,
          pose.y,
          pose.z,
          yaw,
          reach / UMBRELLA_STRIDE,
          walker.variant,
        )

      // Shopping bag at the side, or a parcel held in front, both scaled with the body.
      if (walker.shopping || (walker.delivery && !walker.returning)) {
        const size = scenery.street.pedestrian_scale
        const isParcel = walker.delivery
        const offset = this.position
          .set(isParcel ? 0 : -0.32, isParcel ? 1.1 : 0.56, isParcel ? 0.36 : reach * 0.45)
          .multiplyScalar(size)
          .applyAxisAngle(up, yaw)
          .add(pose)
        // The carried item's anchor is offset from the person on the slope.
        if (!indoor && !walker.threshold)
          offset.y += streetElevation(pose.x, pose.z) - streetElevation(offset.x, offset.z)
        this.put(
          isParcel ? batches.parcel : batches.bag,
          offset.x,
          offset.y,
          offset.z,
          yaw,
          0,
          0,
          size * (isParcel ? 0.77 : 1),
        )
      }
      this.put(this.shadows, pose.x, pose.y + 0.016, pose.z, walker.yaw)
    }
  }

  /** Passengers stepping between the kerb and a stopped vehicle. */
  private placeExchanges(
    foot: FootTraffic,
    eye: T.Vector3,
    end: number,
    walkTime: number,
    people?: Pedestrians,
  ) {
    for (const exchange of foot.exchanges.values()) {
      if (exchange.p.distanceToSquared(eye) > (end + 3) ** 2) continue
      const phase = exchange.elapsed * Math.PI * 4
      if (people)
        people.walk(
          exchange.p,
          this.rotation.setFromAxisAngle(up, exchange.yaw),
          0.2 * Math.sin(phase),
          Math.cos(phase),
          exchange.variant,
          0,
          walkTime,
          true,
          0,
          undefined,
          'street',
        )
      else
        this.put(
          this.batches.umbrella,
          exchange.p.x,
          exchange.p.y,
          exchange.p.z,
          exchange.yaw,
          Math.sin(phase),
          exchange.variant,
        )
    }
  }

  /** Courier drones on their delivery routes, with any parcel slung 0.389 m below. */
  private placeCouriers(sites: Places, eye: T.Vector3, end: number, time: number) {
    const batches = this.batches
    this.drones.length = 0
    for (const route of sites.routes) {
      if (Math.abs(route.y - eye.y) > end + 4) continue
      const drone = courierAt(route, time)
      if (this.position.set(drone.x, drone.y, drone.z).distanceToSquared(eye) > (end + 2) ** 2)
        continue
      this.put(batches.courier, drone.x, drone.y, drone.z, drone.yaw)
      this.drones.push(this.position.clone())
      if (drone.load > 0.001)
        this.put(batches.parcel, drone.x, drone.y - 0.389, drone.z, drone.yaw, 0, 0, drone.load)
    }
  }
}
