// River ferry renderer: pools a group per visible boat and shades hulls and fittings with the
// shared city lighting plus hull lettering.

import * as T from 'three'

import fade from './shaders/detail-fade.glsl?raw'
import finish from './shaders/finish.glsl?raw'

import { ferryModel, finishId } from './ferry-model.ts'

/** Hull lettering atlas: the line name on the top half and the destination board below. */
function paintwork() {
  const sheet = document.createElement('canvas')
  sheet.width = 1024
  sheet.height = 256
  const context = sheet.getContext('2d')!
  context.fillStyle = 'white'
  context.textAlign = 'center'
  context.font = 'bold 82px Georgia'
  context.fillText('◆   N I G H T   L I N E    ·    07   ◆', 512, 95, 950)
  context.lineWidth = 4
  context.strokeStyle = 'white'
  context.strokeRect(9, 7, 1006, 114)
  context.font = 'bold 95px monospace'
  context.fillText('07   SOUTH QUAY', 512, 223, 950)
  return new T.CanvasTexture(sheet)
}

/**
 * Ferry fragment shader body. `part` holds a `finishId`; the cabin glass draws a parallax
 * row of passengers, and painted hull sides get salt bloom, rivets and lamp spill.
 */
const ferryFragment = `
uniform sampler2D insignia;
uniform float boatEnd,squareEnd;
varying vec3 N,local,paint;
varying vec2 st;
flat in float part;
void main(){
 #ifdef FITTINGS
 fadeDetail(min(squareEnd,boatEnd));
 #else
 fadeDetail(boatEnd);
 #endif
 vec3 n=normalize(N),v=normalize(cameraPosition-P);
 vec2 uv=faceMetres(local,n);
 float key=max(0.,dot(n,normalize(vec3(-.48,.84,.32))));
 vec3 c=paint*(.26+.51*key)*vec3(.65,.78,1.)*ambientScale;
 c+=paint*flashPower*flash*boltLight*.28;
 c=finishSurface(c,n,v,uv,part==${finishId.tyre}.?.04:.49,1.);
 c+=lampLight(n,v,paint,.42,.35);
 float y=local.y;
 if(part==${finishId.brass}.)c=foundryBrass(uv,n,v);
 else if(part==${finishId.lamp}.)c=paint*2.;
 else if(part==${finishId.letter}.||part==${finishId.board}.){
   bool destination=part==${finishId.board}.;
   float ink=texture2D(insignia,vec2(st.x,.5*st.y+(destination?0.:.5))).r;
   c=vec3(.007,.021,.041)+ink*paint*(destination?1.72:1.69);
 }else if(part==${finishId.cabin}.||part==${finishId.glass}.){
   vec3 r=reflect(-v,n);
   float grazing=pow(1.-clamp(dot(n,v),0.,1.),3.);
   vec2 glass=vec2(abs(n.x)>.5?local.z:local.x,y);
   vec2 behind=glass-.35*vec2(abs(n.x)>.5?v.z:v.x,v.y)/max(.32,dot(n,v));
   float light=.5+.5*cos(behind.x*3.14159);
   c=vec3(.009,.037,.069)+vec3(.05,.19,.26)*light;
   if(part==${finishId.cabin}.){
     // Parallax row of passengers, seat backs and ceiling light coves.
     float id=floor(behind.x+.5);
     float seed=hash(vec2(id,n.x+n.z*3.));
     vec2 p=vec2(behind.x-id,behind.y-2.46+.13*seed);
     float head=length((p-vec2(.06*sin(time*.6+id),0.))*vec2(1.08,.93))-.127;
     float body=length((p+vec2(0.,.42))*vec2(.83,.58))-.184;
     float person=step(.51,seed)*(1.-smoothstep(-.013,.018,min(head,body)));
     float seat=(1.-smoothstep(.28,.33,abs(p.x)))*(1.-smoothstep(2.09,2.14,behind.y));
     float inside=(1.-.9*person)*(1.-.74*seat)*(.36+.42*light+.2*seed);
     c+=paint*inside*(.52+.59*smoothstep(1.96,2.9,y));
     c+=vec3(1.,.57,.23)*(1.-smoothstep(.02,.05,abs(behind.y-2.89)));
   }
   float skyline=pow(max(0.,1.-abs(r.y-.12)),9.);
   c=mix(c,vec3(.07,.18,.29),.76*grazing);
   c+=vec3(.07,.22,.33)*skyline*(.3+.7*noise(r.xz*22.));
   c+=vec3(.57,.07,.32)*smoothstep(.92,1.,cos(19.*r.z+4.*r.x))*skyline;
 }else{
   // Salt bloom along the boot stripe and streaks below the gunwale.
   if(part==${finishId.paint}.&&y<.77){
    float salt=texture2D(aggregate,uv*vec2(1.3,.21)).r;
    c+=vec3(.005,.24,.27)*(1.-smoothstep(.05,.061,abs(y-.52)));
    c+=surfaceWear*vec3(.18,.145,.105)*smoothstep(.43,.81,salt)*(1.-smoothstep(.08,.44,y));
    c*=.25+.75*smoothstep(-.04,.26,y);
   }
   if(part==${finishId.deck}.&&n.y>.5){
    vec2 d=max(abs(local.xz)-vec2(1.72,4.1),0.);
    c*=.22+.65*smoothstep(.0,.55,length(d));
    c+=vec3(.29,.11,.026)*exp(-3.*length(d));
   }
   if(part==${finishId.paint}.&&abs(n.y)<.25&&y<1.82){
     float pin=length(vec2(mod(uv.x,.24)-.12,mod(y,.43)-.215));
     float aa=max(.001,fwidth(uv.x));
     c+=vec3(.19,.092,.044)*(1.-smoothstep(.012,.019+aa,pin))*(1.-smoothstep(.02,.08,aa));
     c*=.62+.38*smoothstep(.0,.019+aa,abs(mod(uv.x,1.44)-.72));
   }
   float cabinSpill=exp(-abs(y-2.74)*2.8);
   c+=vec3(.25,.092,.025)*cabinSpill;
   c+=mix(vec3(.018,.33,.17),vec3(.49,.027,.01),step(0.,local.x))*exp(-4.*length(vec3(abs(local.x)-1.19,y-4.65,local.z)));
 }
 gl_FragColor=vec4(fog(c),1.);
}`

/** Passes the finish ID, hull-local position and world position to the fragment stage. */
const ferryVertex = `
 attribute float kind;
 flat out float part;
 varying vec3 N,P,local,paint;
 varying vec2 st;
 void main(){
 part=kind;st=uv;local=position;paint=color;
 N=mat3(modelMatrix)*normal;
 P=(modelMatrix*vec4(position,1.)).xyz;
 gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
 }`

type Boat = { boat: T.Group; hull: T.Mesh; detail: T.Mesh }

/**
 * Draws the river ferries. Call `begin()`, then `place()` once per visible ferry, then
 * `flush()` each frame. Boats are pooled and reuse both geometries and both materials, so
 * nothing is allocated per frame once the pool is warm. Each fittings mesh's bounding
 * sphere includes its full silhouette for the distance cull.
 */
export class RiverFleet {
  /** Positions of passenger ferries placed this frame, for funnel smoke. Reused objects. */
  readonly exhaust: T.Vector3[] = []

  private passenger = ferryModel()
  private freight = ferryModel(true)
  /** [hull material, fittings material]; they share one uniform object. */
  private materials: T.ShaderMaterial[]
  private pool: Boat[] = []
  private used = 0

  /**
   * `lighting` is the shared city lighting GLSL prefix and `uniforms` its uniforms; they
   * must provide `boatEnd` and `squareEnd` fade distances in metres.
   */
  constructor(
    private scene: T.Scene,
    lighting: string,
    uniforms: Record<string, T.IUniform>,
  ) {
    const live = { ...uniforms, insignia: { value: paintwork() } }
    this.passenger.fittings.computeBoundingSphere()
    this.freight.fittings.computeBoundingSphere()
    this.materials = [false, true].map(
      (fittings) =>
        new T.ShaderMaterial({
          uniforms: live,
          vertexColors: true,
          defines: fittings ? { FITTINGS: 1 } : {},
          vertexShader: ferryVertex,
          fragmentShader: lighting + fade + finish + ferryFragment,
        }),
    )
  }

  /** Starts a frame: forgets the boats placed last frame. */
  begin() {
    this.used = 0
    this.exhaust.length = 0
  }

  /**
   * Shows a ferry with its origin at (x, y, z) in metres. Fittings are hidden once the
   * camera at `eye` is beyond the fittings fade distance plus the mesh's extent.
   */
  place(x: number, y: number, z: number, eye: T.Vector3, cargo: boolean) {
    const models = cargo ? this.freight : this.passenger
    if (!this.pool[this.used]) {
      const boat = new T.Group()
      const hull = new T.Mesh(models.main, this.materials[0])
      const detail = new T.Mesh(models.fittings, this.materials[1])
      boat.add(hull, detail)
      this.scene.add(boat)
      this.pool.push({ boat, hull, detail })
    }

    const { boat, hull, detail } = this.pool[this.used++]
    boat.visible = true
    boat.position.set(x, y, z)
    boat.name = cargo ? 'Quay freight' : 'Night Line 07'
    if (!cargo) this.exhaust.push(boat.position)
    hull.geometry = models.main
    detail.geometry = models.fittings

    const sphere = detail.geometry.boundingSphere!
    detail.visible =
      eye.distanceTo(boat.position) <=
      this.materials[1].uniforms.squareEnd.value + sphere.radius + sphere.center.length()
  }

  /** Hides pooled boats that were not placed this frame. */
  flush() {
    for (let i = this.used; i < this.pool.length; i++) this.pool[i].boat.visible = false
  }
}
