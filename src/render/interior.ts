// The walk-in interior behind the door nearest the player. One reusable set of
// instance pools is rebuilt whenever the room changes. Geometry and shading use
// door-relative coordinates, so patterns do not slide when crossing a chunk.

import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

import { maxFittings, Room } from '../core/interior.ts'
import { sidewalkTop } from '../core/crosswalks.ts'
import { scenery } from '../core/config.ts'
import { Batch } from './batch.ts'
import { InteriorArt } from './interior-art.ts'
import { RoomBuilder, shops, type RoomPools } from './interior-room.ts'

/** Size of the rear wall sign canvas, in pixels. */
const signCanvasWidth = 1024
const signCanvasHeight = 256

// Room shader. Instance colours above 1 are emissive and skip lighting.
// `bounds` holds (left, width, depth, height) in door-relative metres and
// `footprints` the (x, z, half width, half depth) of each fitting for
// floor occlusion; its size and loop bound come from maxFittings in core/interior.ts.
const vertex = `
#define ROOM_GRADE
varying vec3 pos,n,paint;
void main(){
 vec4 p=instanceMatrix*vec4(position,1.);
 pos=p.xyz;
 n=normalize(mat3(instanceMatrix)*normal);
 paint=instanceColor;
 gl_Position=projectionMatrix*modelViewMatrix*p;
}`
const fragment = `
varying vec3 pos,n,paint;
uniform vec4 bounds;
uniform vec3 accent,lightTint;
uniform vec4 footprints[${maxFittings}];
uniform int count;
float hash(vec2 p){return fract(sin(dot(p,vec2(13.19,91.17)))*3571.8);}
void main(){
 vec3 c=paint;
 float value=max(c.r,max(c.g,c.b));
 if(value>1.){ gl_FragColor=vec4(c,1.);return; }
 float x=pos.x-bounds.x;
 float w=bounds.y,d=bounds.z,h=bounds.w;
 float wall=min(min(x,w-x),min(d-pos.z,pos.z));
 vec2 uv=abs(n.y)>.5?pos.xz:vec2(pos.x+pos.z,pos.y);
 float grain=hash(floor(uv*vec2(65.,430.)));
 c*=.91+.15*grain;
 float ao=.48+.52*smoothstep(.0,.62,min(pos.y+.05,wall+.05));
 if(pos.y<.024){
   vec2 tile=uv*vec2(3.3,.71);
   tile.y+=floor(tile.x)*.5;
   vec2 seam=abs(fract(tile)-.5);
   c*=.82+.26*hash(floor(tile));
   c*=1.-.42*smoothstep(.47,.5,max(seam.x,seam.y));
   ao=.48+.52*smoothstep(0.,.68,wall);
   for(int i=0;i<${maxFittings};i++){
     if(i>=count)break;
     vec4 f=footprints[i];
     float dist=length(max(abs(pos.xz-f.xy)-f.zw,0.));
     ao*=.28+.72*smoothstep(0.,.58,dist);
   }
 }else if(wall<.07)ao=.55+.45*smoothstep(.0,.8,pos.y);
 vec3 lamp=vec3(.39,.36,.35);
 for(int i=0;i<3;i++){
   vec3 l=vec3(bounds.x+w*.5,h-.25,d*(float(i)+.5)/3.)-pos;
   float falloff=1./(2.4+dot(l,l));
   float cone=smoothstep(.22,.94,l.y*inversesqrt(max(.001,dot(l,l))));
   lamp+=lightTint*(4.6+5.4*cone+4.*max(0.,dot(normalize(l),n)))*falloff;
 }
 // A warm task light picks out the till. Street bounce falls off across the floor.
 float rear=exp(-abs(d-pos.z)*.78);
 lamp+=accent*1.04*rear;
 vec3 task=vec3(bounds.x+w*.5,2.7,d-1.45)-pos;
 lamp+=vec3(1.6,1.27,.94)/(1.+dot(task,task));
 lamp+=vec3(.32,.51,.76)*exp(-pos.z*.64);
 lamp+=vec3(.28,.56,.95)*exp(-length(pos.xz)*.56);
 c*=lamp*ao*(.76+.24*n.y);
 c+=accent*.03*exp(-abs(h-pos.y-.19)*5.);
 gl_FragColor=vec4(c,1.);
}`

/**
 * Renders the room the player is in or looking into, as one hierarchy
 * placed at the door. Pools are reused for every room.
 */
export class InteriorView {
  /** Box pool and parent of every other pool, placed and turned to the door. */
  private boxes: Batch
  private roundedBoxes: Batch
  private cylinders: Batch
  private leaves: Batch
  private glass: Batch
  private art: InteriorArt
  private pools: RoomPools

  /** Translucent storefront reflection drawn over each window pane. */
  private glazing = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    forceSinglePass: true,
    uniforms: { reflection: { value: 0 } },
    vertexShader: `#define ROOM_GRADE
varying vec3 eye,normalW; varying vec2 panel;
    void main(){
      vec4 p=modelMatrix*instanceMatrix*vec4(position,1.);
      eye=cameraPosition-p.xyz;normalW=mat3(modelMatrix)*normal;panel=uv;
      gl_Position=projectionMatrix*viewMatrix*p;
    }`,
    fragmentShader: `uniform float reflection; varying vec3 eye,normalW; varying vec2 panel;
    void main(){
      vec3 ray=normalize(eye);
      float edge=pow(1.-abs(dot(normalW,ray)),3.);
      float sky=smoothstep(-.32,.16,-ray.y);
      float streak=smoothstep(.94,1.,cos(panel.x*8.+panel.y*2.+ray.x*3.+ray.z*5.));
      vec3 tint=mix(vec3(.05,.12,.15),vec3(.28,.51,.7),sky);
      gl_FragColor=vec4(tint,reflection*(.13+.58*edge+.075*streak));
    }`,
  })
  private label: T.Mesh<T.PlaneGeometry, T.MeshBasicMaterial>
  private canvas = document.createElement('canvas')
  private current?: Room

  private material = new T.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms: {
      bounds: { value: new T.Vector4() },
      accent: { value: new T.Color() },
      lightTint: { value: new T.Color() },
      count: { value: 0 },
      footprints: { value: Array.from({ length: maxFittings }, () => new T.Vector4()) },
    },
  })

  constructor(scene: T.Scene) {
    // Two wall units and two double-sided gondolas can hold over 400 three-piece cartons.
    this.boxes = new Batch(scene, new T.BoxGeometry(), 1, 2048, this.material)
    this.boxes.name = 'Walk-in interior'
    this.roundedBoxes = new Batch(
      scene,
      new RoundedBoxGeometry(1, 1, 1, 2, 0.17),
      1,
      80,
      this.material,
    )
    // The ramen shop's shelves use 144 jar parts in addition to lights, bowls and stools.
    this.cylinders = new Batch(
      scene,
      new T.CylinderGeometry(0.5, 0.5, 1, 24),
      1,
      256,
      this.material,
    )
    this.leaves = new Batch(scene, new T.SphereGeometry(0.5, 10, 8), 1, 160, this.material)
    this.art = new InteriorArt(scene)
    this.glass = new Batch(scene, new T.PlaneGeometry(), 1, 2, this.glazing)
    this.glass.name = 'Storefront glass'
    this.boxes.add(this.roundedBoxes, this.cylinders, this.leaves, this.art, this.glass)
    this.pools = {
      boxes: this.boxes,
      roundedBoxes: this.roundedBoxes,
      cylinders: this.cylinders,
      leaves: this.leaves,
      art: this.art,
      glass: this.glass,
    }

    this.canvas.width = signCanvasWidth
    this.canvas.height = signCanvasHeight
    const map = new T.CanvasTexture(this.canvas)
    map.colorSpace = T.SRGBColorSpace
    this.label = new T.Mesh(
      new T.PlaneGeometry(),
      new T.MeshBasicMaterial({ map, toneMapped: false }),
    )
    // The label has a separate transform on the rear wall, far from the door.
    this.label.material.onBeforeCompile = (shader) => {
      shader.vertexShader = '#define ROOM_GRADE\n' + shader.vertexShader
    }
    this.label.rotation.y = Math.PI
    this.boxes.add(this.label)
    this.boxes.visible = false
  }

  /**
   * Show `room`, or hide the interior when undefined. Rebuilds only when the
   * room changes. A new Room for the same door, block and tenant is adopted
   * without rebuilding, since it would produce identical geometry.
   */
  update(room?: Room) {
    this.glazing.uniforms.reflection.value = scenery.interiors.glass_reflection
    if (this.current === room) return
    if (
      room &&
      this.current?.matches(room.door) &&
      this.current.block === room.block &&
      this.current.door.tenant === room.door.tenant
    ) {
      this.current = room
      return
    }

    this.current = room
    const boxes = this.boxes
    for (const pool of Object.values(this.pools)) pool.count = 0
    boxes.visible = !!room
    if (!room) return
    boxes.position.set(room.door.x, sidewalkTop, room.door.z)
    boxes.rotation.y = room.face

    const tenant = room.door.tenant
    const style = tenant ? shops[tenant] : undefined
    const builder = new RoomBuilder(room, this.pools, style)
    const roomWidth = room.right - room.left
    const middle = (room.left + room.right) / 2
    const home = room.venue === 'home'

    const uniforms = this.material.uniforms
    uniforms.bounds.value.set(room.left, roomWidth, room.depth, room.height)
    uniforms.accent.value.set(builder.accent)
    uniforms.lightTint.value.setRGB(1, 0.79, 0.6)
    if (style)
      uniforms.lightTint.value
        .setRGB(0.75, 0.72, 0.71)
        .add(uniforms.accent.value.clone().multiplyScalar(0.34))
    if (tenant === 'pharmacy') uniforms.lightTint.value.setRGB(0.39, 0.67, 0.62)
    uniforms.count.value = room.fittings.length

    builder.buildShell()
    builder.buildWallArt()
    builder.buildCeilingLights()
    builder.buildRearWall()

    // Lit sign on the rear wall, except in homes.
    this.label.visible = !home
    const signWidth = Math.min(3.65, roomWidth * 0.59)
    builder.buildSignBoard(signWidth)
    this.paintSign(
      style?.title ?? 'Northline',
      style?.subtitle ?? 'D E S I G N    S T U D I O',
      builder.accent,
    )
    this.label.position.set(middle, 2.19, room.depth - 0.14)
    this.label.scale.set(signWidth, 0.96, 1)

    for (const [index, fitting] of room.fittings.entries()) {
      uniforms.footprints.value[index].set(fitting.x, fitting.z, fitting.w / 2, fitting.d / 2)
      builder.buildFitting(fitting, index)
    }

    for (const pool of Object.values(this.pools)) pool.flush()
  }

  /** Redraw the sign canvas: a serif title over an accent-coloured subtitle. */
  private paintSign(title: string, subtitle: string, accent: number) {
    const ctx = this.canvas.getContext('2d')!
    ctx.fillStyle = '#151521'
    ctx.fillRect(0, 0, signCanvasWidth, signCanvasHeight)
    ctx.textAlign = 'center'
    ctx.fillStyle = '#fff1ce'
    ctx.font = 'bold 99px Georgia'
    ctx.fillText(title, 512, 134)
    ctx.fillStyle = '#' + new T.Color(accent).getHexString()
    ctx.font = 'bold 29px Arial'
    ctx.fillText(subtitle, 512, 204)
    this.label.material.map!.needsUpdate = true
  }
}
