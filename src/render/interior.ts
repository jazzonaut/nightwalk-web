import * as T from 'three'
import { Room, jamb, lintel } from '../core/interior.ts'
import { sidewalkTop } from '../core/crosswalks.ts'
import { scenery } from '../core/config.ts'
import { fraction } from '../core/seed.ts'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { InteriorArt } from './interiorArt.ts'
import { Batch } from './batch.ts'

// One reusable batch for the room by the player. Geometry and shading use
// door-relative coordinates, so patterns do not slide when crossing a chunk.
const vertex = `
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
uniform vec4 footprints[12];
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
   for(int i=0;i<12;i++){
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

const shops = {
  ramen: {
    title: 'Ramen',
    subtitle: 'ラーメン   /   NOODLE BAR',
    accent: 0xff7929,
    paint: 0x71352a,
    wood: 0xa2522d,
    print: 16,
  },
  repair: {
    title: 'Robot Repair',
    subtitle: 'ロボット修理工房   /   SERVICE',
    accent: 0x28cfff,
    paint: 0x234259,
    wood: 0x456576,
    print: 17,
  },
  pharmacy: {
    title: 'Tokyo Central',
    subtitle: 'クリニック薬局   /   PHARMACY',
    accent: 0x32dba6,
    paint: 0x30524d,
    wood: 0x496d68,
    print: 18,
  },
  hotel: {
    title: 'Capsule Hotel',
    subtitle: 'カプセルホテル   /   CHECK IN',
    accent: 0xc379ff,
    paint: 0x43274b,
    wood: 0x764559,
    print: 19,
  },
  records: {
    title: 'Record Shop',
    subtitle: 'レコードショップ   /   VINYL',
    accent: 0xff2382,
    paint: 0x522448,
    wood: 0x78304b,
    print: undefined,
  },
}
export class InteriorView {
  private batch: Batch
  private round: Batch
  private drum: Batch
  private leaf: Batch
  private glass: Batch
  private glazing = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    forceSinglePass: true,
    uniforms: { reflection: { value: 0 } },
    vertexShader: `varying vec3 eye,normalW; varying vec2 panel;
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
  private art: InteriorArt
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
      footprints: { value: Array.from({ length: 12 }, () => new T.Vector4()) },
    },
  })
  constructor(scene: T.Scene) {
    // Two wall units and two double-sided gondolas can hold over 400 three-piece cartons.
    this.batch = new Batch(scene, new T.BoxGeometry(), 1, 2048, this.material)
    this.batch.name = 'Walk-in interior'
    this.round = new Batch(scene, new RoundedBoxGeometry(1, 1, 1, 2, 0.17), 1, 80, this.material)
    // The ramen shop uses 144 bottle parts in addition to lights, bowls and stools.
    this.drum = new Batch(scene, new T.CylinderGeometry(0.5, 0.5, 1, 24), 1, 256, this.material)
    this.leaf = new Batch(scene, new T.SphereGeometry(0.5, 10, 8), 1, 160, this.material)
    this.art = new InteriorArt(scene)
    this.glass = new Batch(scene, new T.PlaneGeometry(), 1, 2, this.glazing)
    this.glass.name = 'Storefront glass'
    this.batch.add(this.round, this.drum, this.leaf, this.art, this.glass)
    this.canvas.width = 1024
    this.canvas.height = 256
    const map = new T.CanvasTexture(this.canvas)
    map.colorSpace = T.SRGBColorSpace
    this.label = new T.Mesh(
      new T.PlaneGeometry(),
      new T.MeshBasicMaterial({ map, toneMapped: false }),
    )
    this.label.rotation.y = Math.PI
    this.batch.add(this.label)
    this.batch.visible = false
  }
  update(r?: Room) {
    this.glazing.uniforms.reflection.value = scenery.interiors.glass_reflection
    if (this.current === r) return
    if (
      r &&
      this.current?.matches(r.door) &&
      this.current.block === r.block &&
      this.current.door.tenant === r.door.tenant
    ) {
      this.current = r
      return
    }
    this.glass.count = 0
    this.current = r
    const batch = this.batch
    batch.count = this.art.count = this.round.count = this.drum.count = this.leaf.count = 0
    batch.visible = !!r
    if (!r) return
    batch.position.set(r.door.x, sidewalkTop, r.door.z)
    batch.rotation.y = r.face
    const { left: a, right: b, height: h, depth: d } = r,
      w = b - a,
      m = (a + b) / 2
    const shop = r.venue === 'shop',
      home = r.venue === 'home'
    const seed = r.seed
    const tenant = r.door.tenant
    const style = tenant && shops[tenant]
    const records = tenant === 'records',
      pharmacy = tenant === 'pharmacy',
      ramen = tenant === 'ramen',
      repair = tenant === 'repair',
      hotel = tenant === 'hotel'
    const accent = style?.accent ?? (home ? 0xf3994e : 0x36d9cf)
    const paint = style?.paint ?? (home ? 0x655047 : 0x29414f)
    const wood = style?.wood ?? (home ? 0xa26340 : 0x82523c),
      dark = 0x201f2b,
      trim = 0xb8935a
    const glow = new T.Color(accent).multiplyScalar(1.6)
    const ivory = pharmacy || repair ? new T.Color(1.38, 2.34, 2.18) : new T.Color(2.4, 1.7, 1.04)
    const print = style?.print
    const u = this.material.uniforms
    u.bounds.value.set(a, w, d, h)
    u.accent.value.set(accent)
    u.lightTint.value.setRGB(1, 0.79, 0.6)
    if (style)
      u.lightTint.value.setRGB(0.75, 0.72, 0.71).add(u.accent.value.clone().multiplyScalar(0.34))
    if (pharmacy) u.lightTint.value.setRGB(0.39, 0.67, 0.62)
    u.count.value = r.fittings.length
    const p = new T.Vector3(),
      s = new T.Vector3(),
      c = new T.Color(),
      q = new T.Quaternion()
    const box = (
      x: number,
      y: number,
      z: number,
      width: number,
      height: number,
      depth: number,
      color: number | T.Color,
      tilt = 0,
    ) => {
      batch.put(
        p.set(x, y, z),
        s.set(width, height, depth),
        c.set(color),
        q.setFromAxisAngle(axis, tilt),
      )
    }
    const axis = new T.Vector3(0, 0, 1)
    const angles = new T.Euler()
    const shape = (
      pool: Batch,
      x: number,
      y: number,
      z: number,
      width: number,
      height: number,
      depth: number,
      color: number | T.Color,
      tilt = 0,
      yaw = 0,
      pitch = 0,
    ) => {
      pool.put(
        p.set(x, y, z),
        s.set(width, height, depth),
        c.set(color),
        q.setFromEuler(angles.set(pitch, yaw, tilt, 'YXZ')),
      )
    }
    const disc = (
      x: number,
      y: number,
      z: number,
      r: number,
      height: number,
      color: number | T.Color,
      pitch = 0,
    ) => shape(this.drum, x, y, z, r * 2, height, r * 2, color, 0, 0, pitch)
    const art = this.art
    const fabric = home ? [0xa44745, 0x365e5d, 0x9f5d36][seed % 3] : 0x344453
    const cream = 0xdec49a
    const plant = (x: number, y: number, z: number, size: number, tone: number) => {
      disc(x, y + 0.14 * size, z, 0.177 * size, 0.28 * size, tone)
      disc(x, y + 0.27 * size, z, 0.19 * size, 0.055 * size, trim)
      disc(x, y + 0.3 * size, z, 0.165 * size, 0.014 * size, dark)
      for (let i = 0; i < 14; i++) {
        const phi = i * 2.4 + (seed % 9)
        const angle = 0.15 + i * 0.074
        const len = size * (0.65 + 0.35 * fraction(i, seed))
        shape(
          this.leaf,
          x + Math.sin(angle) * Math.sin(phi) * len * 0.43,
          y + 0.27 * size + Math.cos(angle) * len * 0.43,
          z + Math.sin(angle) * Math.cos(phi) * len * 0.43,
          len * 0.16,
          len,
          0.048 * size,
          [0x53835c, 0x235947, 0x80a856][i % 3],
          0,
          phi,
          angle,
        )
      }
    }
    const cup = (x: number, y: number, z: number) => {
      disc(x, y + 0.072, z, 0.065, 0.144, cream)
      disc(x, y + 0.145, z, 0.055, 0.005, 0x462820)
      box(x + 0.073, y + 0.075, z, 0.04, 0.061, 0.015, cream)
    }
    // Recess every front cap behind the facade at local z=0. Keep the
    // inner wall faces aligned with the exit trim and the rear wall.
    const shell = (
      x: number,
      y: number,
      end: number,
      width: number,
      height: number,
      color: number | T.Color,
    ) => {
      const inset = 0.02
      box(x, y, (end + inset) / 2, width, height, end - inset, color)
    }
    shell(m, -0.038, d, w, 0.1, pharmacy ? 0x586e70 : home || ramen ? 0x955a37 : 0x5a4852)
    shell(m, h + 0.05, d, w, 0.1, dark)
    box(m, h / 2, d + 0.04, w, h, 0.08, paint)
    for (const side of [-1, 1]) {
      const edge = side < 0 ? a : b
      const width = Math.abs(edge) - jamb
      shell(edge + side * 0.035, h / 2, d, 0.07, h, paint)
      const pane = r.glass
      const inner = jamb + 0.22
      const outer = pane ? (side < 0 ? -pane.left : pane.right) : 0
      if (!pane || outer - inner < 0.4)
        shell((edge + side * jamb) / 2, h / 2, 0.14, width, h, paint)
      else {
        const { sill, head } = pane
        const span = outer - inner,
          height = head - sill
        const cx = (side * (inner + outer)) / 2,
          cy = (sill + head) / 2
        // The full-width wall contact remains solid outside the door.
        shell((side * (inner + jamb)) / 2, h / 2, 0.14, inner - jamb, h, dark)
        shell((side * (outer + Math.abs(edge))) / 2, h / 2, 0.14, Math.abs(edge) - outer, h, paint)
        shell(cx, sill / 2, 0.14, span, sill, wood)
        shell(cx, (head + h) / 2, 0.14, span, h - head, paint)
        for (const y of [sill, head]) box(cx, y, 0.076, span, 0.084, 0.22, dark)
        const panes = Math.ceil(span / 2.45)
        for (let i = 0; i <= panes; i++) {
          const x = side * (inner + (i * span) / panes)
          box(x, cy, 0.07, 0.067, height, 0.177, dark)
          box(x, cy, -0.025, 0.018, height - 0.084, 0.016, trim)
        }
        box(cx, sill + 0.048, 0.115, span - 0.067, 0.021, 0.27, trim)
        this.glass.put(p.set(cx, cy, 0.065), s.set(span, height, 1), c.set(0xffffff))
      }
      shell(edge - side * 0.025, 0.105, d, 0.052, 0.21, dark)
      shell(edge - side * 0.055, h - 0.18, d, 0.11, 0.035, glow)
      box(side * (jamb + 0.033), lintel / 2, 0.158, 0.066, lintel, 0.036, trim)
      for (let i = 1; i < d; i += 1.2) box(edge - side * 0.015, h / 2, i, 0.04, h, 0.034, dark)
    }
    shell(0, (h + lintel) / 2, 0.14, jamb * 2, h - lintel, paint)
    box(0, lintel + 0.05, 0.158, 1.48, 0.055, 0.08, ivory)
    // Backlit exit panel and small enamel plaques on the street-facing wall.
    box(0, lintel + 0.31, 0.16, 0.77, 0.3, 0.06, 0x155843)
    art.print(10, 0, lintel + 0.31, 0.196, 0.71, 0.235, 0, 0, 1.4)
    for (let x = a + 1, i = 0; x < b - 0.85; x += 1.65, i++) {
      if (Math.abs(x) < 1.56 || (r.glass && x + 0.6 > r.glass.left && x - 0.6 < r.glass.right))
        continue
      box(x, 1.65, 0.18, 1.11, 1.48, 0.06, dark)
      box(x, 1.65, 0.22, 1.04, 1.41, 0.035, cream)
      art.print(12 + ((i + seed) % 4), x, 1.65, 0.242, 0.956, 1.32, 0)
    }
    for (const side of [-1, 1]) {
      const edge = side < 0 ? a : b
      const frame = (z: number, width: number, height: number, y: number, id: number) => {
        box(edge - side * 0.067, y, z, 0.112, height + 0.16, width + 0.16, dark)
        box(edge - side * 0.128, y, z, 0.035, height + 0.095, width + 0.095, trim)
        art.print(id, edge - side * 0.15, y, z, width, height, (-side * Math.PI) / 2)
        box(edge - side * 0.23, y + height / 2 + 0.15, z, 0.11, 0.035, width * 0.64, trim)
        box(edge - side * 0.23, y + height / 2 + 0.128, z, 0.07, 0.016, width * 0.55, ivory)
      }
      if (Math.abs(edge) < 2) {
        const span = d * 0.235
        for (let i = -1; i <= 1; i++)
          frame(
            d * 0.51 + i * (span + 0.26),
            span,
            Math.min(h * 0.54, 2),
            h * 0.54,
            i === 0 && print ? print : 12 + ((seed + i + 5) % 4),
          )
      } else if (d > 7) {
        frame(
          d * 0.78,
          1.28,
          1.53,
          1.81,
          shop
            ? (print ?? 4 + ((seed + (side < 0 ? 1 : 3)) % 4))
            : home
              ? seed % 4
              : 12 + ((seed + side + 4) % 4),
        )
        frame(d * 0.204, 1.05, 1.34, 1.91, 12 + (seed % 4))
      }
    }
    box(0, 0.018, 0.72, 1.55, 0.012, 1.1, dark)
    if (home) {
      art.print(8, m, 0.021, d * 0.61, Math.min(5.4, w - 0.4), d * 0.69, 0, -Math.PI / 2, 0.52)
    }
    // Pendants are clear of head height and line up with ceiling light pools.
    for (let i = 0; i < 3; i++) {
      const z = (d * (i + 0.5)) / 3
      if (home || ramen) {
        const drop = Math.min(h - 2.68, 0.48 + i * 0.09)
        disc(m, h - drop / 2, z, 0.016, drop, dark)
        shape(
          this.leaf,
          m,
          h - drop,
          z,
          0.86,
          0.57,
          0.86,
          ramen ? glow : new T.Color(2.25, 1.2, 0.42),
        )
        for (let j = -3; j <= 3; j++)
          disc(
            m,
            h - drop + j * 0.067,
            z,
            0.437 * Math.sqrt(1 - ((j * 0.067) / 0.285) ** 2),
            0.009,
            wood,
          )
        disc(m, h - drop + 0.28, z, 0.11, 0.075, trim)
      } else if (hotel) {
        box(m, h - 0.055, z, w, 0.085, 0.074, dark)
        for (const sign of [-1, 0, 1]) {
          const x = m + sign * w * 0.31
          disc(x, h - 0.155, z, 0.018, 0.21, trim)
          disc(x, h - 0.32, z, 0.135, 0.234, dark)
          disc(x, h - 0.44, z, 0.125, 0.024, ivory)
        }
      } else {
        for (const side of [-1, 1])
          box(m + side * w * 0.23, h - 0.156, z, 0.017, 0.312, 0.017, dark)
        box(m, h - 0.32, z, w * 0.56, 0.104, 0.24, dark)
        box(m, h - 0.38, z, w * 0.55, 0.035, 0.18, records ? glow : ivory)
      }
    }
    // Timber battens behind the sign, ceramic courses in the kitchen,
    // brushed panels at the clinic and repair bench.
    const panel = pharmacy || repair || hotel
    const pitch = panel ? 1.22 : ramen ? 0.48 : 0.18
    const halfBay = home ? w * 0.5 : w * 0.29
    for (let i = m - halfBay + 0.08; i < m + halfBay; i += pitch)
      box(
        i,
        h * 0.5,
        d - 0.024,
        panel ? 0.024 : ramen ? 0.014 : 0.064,
        h,
        0.05,
        panel ? trim : wood,
      )
    if (ramen || pharmacy)
      for (let y = 0.4; y < h; y += ramen ? 0.23 : 0.8)
        box(m, y, d - 0.019, halfBay * 2, 0.016, 0.041, wood)
    if (shop) {
      box(m, h - 0.17, d - 0.46, Math.min(4, w - 0.3), 0.15, 0.8, dark)
      box(m, h - 0.254, d - 0.61, Math.min(3.7, w - 0.5), 0.019, 0.082, ivory)
    }
    if (home) {
      const span = Math.min(1.51, (w - 0.8) / 3)
      for (let k = -1; k <= 1; k++) {
        const x = m + k * (span + 0.09)
        box(x, 2.08, d - 0.096, span, 1.65, 0.08, dark)
        box(x, 2.08, d - 0.15, span - 0.055, 1.585, 0.04, cream)
        art.print((seed + 5 + k) % 4, x, 2.08, d - 0.177, span - 0.14, 1.49)
      }
    } else if (w >= 6.5) {
      for (const side of [-1, 1]) {
        const x = m + side * w * 0.353
        box(x, 1.91, d - 0.098, 1.39, 1.39, 0.08, dark)
        if (!shop && side > 0) {
          disc(x, 1.91, d - 0.164, 0.57, 0.084, trim, Math.PI / 2)
          disc(x, 1.91, d - 0.214, 0.522, 0.022, cream, Math.PI / 2)
          for (let i = 0; i < 12; i++) {
            const theta = (Math.PI * i) / 6
            box(
              x + 0.456 * Math.sin(theta),
              1.91 + 0.456 * Math.cos(theta),
              d - 0.231,
              0.026,
              0.079,
              0.015,
              dark,
              -theta,
            )
          }
          box(x + 0.144, 2.038, d - 0.247, 0.04, 0.409, 0.015, dark, -0.84)
          box(x - 0.092, 1.976, d - 0.25, 0.044, 0.255, 0.015, dark, 0.965)
        } else
          art.print(
            shop
              ? print && side < 0
                ? print
                : repair
                  ? 11
                  : records
                    ? 4 + ((seed + side + 5) % 4)
                    : (seed + 1) % 4
              : 11,
            x,
            1.91,
            d - 0.143,
            1.3,
            1.3,
          )
        box(x, 1.2, d - 0.14, 1.56, 0.057, 0.2, wood)
      }
    }
    this.label.visible = !home
    const signWidth = Math.min(3.65, w * 0.59)
    if (!home) box(m, 2.19, d - 0.086, signWidth + 0.1, 0.99, 0.078, dark)
    if (!home) box(m, 1.69, d - 0.127, signWidth, 0.025, 0.026, glow)
    const ctx = this.canvas.getContext('2d')!
    ctx.fillStyle = '#151521'
    ctx.fillRect(0, 0, 1024, 256)
    ctx.textAlign = 'center'
    ctx.fillStyle = '#fff1ce'
    ctx.font = 'bold 99px Georgia'
    ctx.fillText(style?.title ?? 'Northline', 512, 134)
    ctx.fillStyle = '#' + new T.Color(accent).getHexString()
    ctx.font = 'bold 29px Arial'
    ctx.fillText(style?.subtitle ?? 'D E S I G N    S T U D I O', 512, 204)
    this.label.material.map!.needsUpdate = true
    this.label.position.set(m, 2.19, d - 0.14)
    this.label.scale.set(signWidth, 0.96, 1)
    const covers = [0xe58953, 0x447b82, 0x523c60, 0xa83b48, 0xffcf8a, 0x284157]
    for (const [index, f] of r.fittings.entries()) {
      const { x, z, w: width, h: height, d: depth, kind, side } = f
      u.footprints.value[index].set(x, z, width / 2, depth / 2)
      if (kind === 'divider') {
        box(x, 0.386, z, width, 0.77, depth, wood)
        box(x, 0.79, z, width, 0.038, depth, trim)
        box(x, height - 0.05, z, width, 0.1, depth, dark)
        const n = Math.ceil(width / 0.17)
        for (let i = 0; i < n; i++)
          box(
            x + ((i + 0.5) / n - 0.5) * width,
            (height + 0.72) / 2,
            z,
            0.064,
            height - 0.8,
            depth * 0.84,
            wood,
          )
        box(x, height - 0.118, z, width, 0.018, 0.045, ivory)
      } else if (kind === 'bench') {
        box(x, 0.23, z, width, 0.42, depth, dark)
        shape(this.round, x + side * 0.36, 0.71, z, 0.17, 0.73, depth, wood)
        for (const k of [-1, 0, 1]) {
          const t = z + (k * depth) / 3
          shape(
            this.round,
            x - side * 0.05,
            0.48,
            t,
            width - 0.12,
            0.16,
            depth / 3 - 0.035,
            0x735573,
          )
          shape(this.round, x + side * 0.22, 0.76, t, 0.16, 0.56, depth / 3 - 0.035, 0x594260)
        }
        shape(this.round, x, 0.66, z + 0.91, 0.32, 0.26, 0.42, 0xe29c64, side * 0.16)
      } else if (kind === 'workbench') {
        box(x, 0.44, z, width - 0.12, 0.86, depth - 0.1, dark)
        box(x, height - 0.04, z, width, 0.08, depth, wood)
        for (let j = -2; j <= 2; j++) {
          const t = z + j * 0.584
          for (let i = 0; i < 3; i++) {
            box(x - side * 0.49, 0.2 + 0.24 * i, t, 0.095, 0.208, 0.55, 0x315574)
            box(x - side * 0.552, 0.23 + 0.24 * i, t, 0.03, 0.035, 0.22, trim)
          }
          box(x + side * 0.36, 1.6, t, 0.06, 1.16, 0.571, dark)
          for (let i = -1; i <= 1; i++) {
            const drop = 0.23 + 0.35 * fraction(seed, 60 + 3 * j + i)
            box(x + side * 0.31, 1.98 - drop / 2, t + i * 0.168, 0.042, drop, 0.046, trim)
            box(
              x + side * 0.31,
              1.98 - drop,
              t + i * 0.168,
              0.076,
              0.15,
              0.074,
              i ? 0xd97c40 : 0x7d9598,
            )
          }
        }
        box(x, 2.23, z, width, 0.093, depth, wood)
        box(x, 2.17, z, 0.08, 0.025, depth, ivory)
        for (const t of [z - 0.94, z + 0.71]) {
          box(x, height + 0.12, t, 0.38, 0.24, 0.44, 0x87878c)
          box(x - side * 0.197, height + 0.13, t, 0.032, 0.11, 0.318, dark)
          for (const v of [-1, 1])
            box(x - side * 0.221, height + 0.12, t + v * 0.1, 0.02, 0.054, 0.035, glow)
        }
      } else if (kind === 'bar') {
        const top = x + side * 0.21
        box(top, (height - 0.1) * 0.5, z, 0.51, height - 0.1, depth - 0.1, dark)
        box(top, height - 0.05, z, 0.72, 0.1, depth, wood)
        box(top - side * 0.34, height - 0.13, z, 0.022, 0.042, depth, glow)
        for (const t of [z - 0.54, z + 0.54]) {
          const stool = x - side * 0.36
          disc(stool, 0.03, t, 0.21, 0.05, trim)
          disc(stool, 0.34, t, 0.048, 0.64, dark)
          disc(stool, 0.67, t, 0.214, 0.09, 0xa63526)
          disc(top, height + 0.062, t, 0.135, 0.123, cream)
          disc(top, height + 0.125, t, 0.12, 0.008, 0xbb6628)
          for (const delta of [-0.014, 0.014])
            box(top, height + 0.137, t + delta, 0.338, 0.01, 0.01, wood)
          disc(top + side * 0.19, height + 0.112, t + 0.23, 0.052, 0.224, 0x7b1e15)
        }
      } else if (kind === 'shelf') {
        if (hotel || repair || ramen) {
          // Each unit faces the aisle. Hotel lockers and stacked sleeping
          // pods share their outside dimensions with the shelving.
          const front = x - (side * width) / 2
          box(x, height / 2, z, width * 0.92, height, depth - 0.04, dark)
          const columns = width > 1 ? 3 : 4,
            rows = width > 1 ? 2 : 3
          const pitch = depth / columns,
            rise = height / rows
          for (let j = 0; j < rows; j++)
            for (let k = 0; k < columns; k++) {
              const y = (j + 0.5) * rise,
                t = z - depth / 2 + (k + 0.5) * pitch
              box(front, y, t, 0.045, rise - 0.04, pitch - 0.035, wood)
              if (hotel) {
                box(front - side * 0.026, y, t, 0.027, rise - 0.107, pitch - 0.117, dark)
                box(front - side * 0.047, y + rise * 0.36, t, 0.015, 0.023, pitch * 0.7, glow)
                if (width < 1) {
                  box(front - side * 0.05, y - rise * 0.25, t, 0.051, 0.117, pitch * 0.8, cream)
                  box(front - side * 0.078, y - rise * 0.14, t + 0.19, 0.076, 0.107, 0.26, 0xc0a3cd)
                } else box(front - side * 0.07, y, t - 0.16, 0.05, 0.12, 0.038, trim)
              } else if (repair) {
                box(front - side * 0.04, y, t, 0.085, rise * 0.63, pitch * 0.73, 0x152a39)
                box(front - side * 0.092, y + 0.05, t, 0.036, rise * 0.26, pitch * 0.59, 0x447493)
                for (const delta of [-0.1, 0.1])
                  box(front - side * 0.12, y - 0.103, t + delta, 0.021, 0.038, 0.085, glow)
              } else {
                box(front - side * 0.04, y, t, 0.076, rise * 0.88, pitch * 0.93, 0x461e17)
                for (const delta of [-0.23, 0, 0.23]) {
                  disc(
                    front - side * 0.08,
                    y - 0.082,
                    t + delta,
                    0.085,
                    0.25,
                    delta === 0 ? 0x824b2e : cream,
                  )
                  disc(front - side * 0.08, y + 0.09, t + delta, 0.038, 0.1, trim)
                }
                box(front - side * 0.083, y - rise * 0.39, t, 0.23, 0.045, pitch, wood)
              }
            }
          box(x, height, z, width, 0.057, depth, wood)
          continue
        }
        if (records && width > 1) {
          // Open vinyl bins with individual sleeves. The front cover faces the entrance.
          box(x, 0.52, z, width, 1.01, depth, wood)
          box(x, 0.08, z, width + 0.03, 0.16, depth + 0.03, dark)
          for (let j = 0; j < 3; j++) {
            const u = x + (j - 1) * 0.356
            for (let k = 0; k < 14; k++) {
              const t = z - depth * 0.5 + 0.12 + 0.143 * k
              box(
                u,
                1.122,
                t,
                0.338,
                0.29 + 0.06 * fraction(j * 27 + k, seed),
                0.041,
                covers[(j + k + seed) % 6],
              )
              if (k % 5 === 0)
                art.print(4 + ((j + k + seed) % 4), u, 1.165, t - 0.024, 0.326, 0.285)
            }
            art.print(4 + ((j + seed) % 4), u, 0.656, z - depth / 2 - 0.018, 0.327, 0.327)
          }
          for (const sign of [-1, 1]) {
            const face = x + sign * (width / 2 + 0.006)
            for (let i = -1; i <= 1; i++)
              art.print(
                4 + ((seed + i + 5) % 4),
                face,
                0.573,
                z + i * 0.558,
                0.469,
                0.469,
                (sign * Math.PI) / 2,
              )
          }
          for (const side of [-1, 1])
            box(x + side * (width / 2 - 0.021), 1.05, z, 0.045, 0.35, depth - 0.04, wood)
          box(x, 1.02, z - depth / 2 - 0.01, width - 0.09, 0.034, 0.05, glow)
          continue
        }
        // Recess the carcass behind the exposed board ends. Both aisles
        // share one set of boards, with separate stock on each side.
        box(x, height / 2, z, width * 0.88, height, depth - 0.04, dark)
        const tiers = height > 2 ? 5 : 3
        const sides = width > 1 ? [-1, 1] : [side]
        for (let j = 0; j < tiers; j++) {
          const y = 0.12 + (j * (height - 0.16)) / tiers
          box(x, y, z, width, 0.055, depth, wood)
          for (const sign of sides) {
            const face = x - (sign * width) / 2
            for (let k = 0; k < Math.floor(depth / 0.14) - 1; k++) {
              const n = fraction(seed, Math.imul(index * 8192 + j * 53 + k, 2654435761))
              // Gaps, grouped stock and horizontal book stacks interrupt rows of spines.
              if (n < 0.09) continue
              if (!pharmacy && k % 7 === 1 && n > 0.67 && k + 3 < Math.floor(depth / 0.14) - 1) {
                for (let j = 0; j < 3; j++)
                  box(
                    face + sign * 0.116,
                    y + 0.063 + j * 0.066,
                    z - depth / 2 + 0.14 + (k + 1.5) * 0.14 + 0.012 * j,
                    0.28,
                    0.061,
                    0.48 - 0.02 * j,
                    covers[(seed + k + j) % 6],
                  )
                k += 3
                continue
              }
              const t = z - depth / 2 + 0.14 + k * 0.14
              if (pharmacy) {
                const bh = 0.145 + 0.041 * ((j + Math.floor(k / 4)) % 4) + 0.023 * n
                const band = [0x28bea7, 0x62a3ce, 0xee9570, 0x398378][(j + Math.floor(k / 5)) % 4]
                box(face + sign * 0.098, y + 0.03 + bh / 2, t, 0.196, bh, 0.126, 0x9bacac)
                box(face - sign * 0.004, y + 0.082, t, 0.01, 0.05, 0.123, band)
                box(face - sign * 0.004, y + 0.158, t, 0.01, 0.014, 0.087, dark)
                continue
              }
              const bh = 0.22 + 0.11 * n
              box(
                face + sign * 0.12,
                y + 0.03 + bh / 2,
                t,
                0.26,
                bh,
                0.128,
                covers[Math.floor(n * covers.length)],
              )
              box(face - sign * 0.014, y + 0.1, t, 0.012, 0.018, 0.104, trim)
            }
          }
        }
        box(x, height, z, width, 0.065, depth, wood)
        box(x, height - 0.053, z, width + 0.018, 0.023, depth, glow)
        if (pharmacy) {
          const front = z - depth / 2
          box(x, height * 0.5, front, width - 0.02, height, 0.043, wood)
          box(x, height * 0.55, front - 0.031, width * 0.59, 0.12, 0.024, glow)
          box(x, height * 0.55, front - 0.032, 0.12, width * 0.59, 0.024, glow)
          if (width > 1) continue
        }
        // Plants and face-out titles break up the rows of spines.
        plant(x, height + 0.04, z - depth * 0.34, 0.62, cream)
        if (records) {
          for (let j = 0; j < 3; j++) {
            box(x, height + 0.385, z + (j - 1) * 0.73, 0.075, 0.661, 0.66, dark)
            art.print(
              4 + ((j + seed) % 4),
              x - side * 0.043,
              height + 0.385,
              z + (j - 1) * 0.73,
              0.642,
              0.64,
              (-side * Math.PI) / 2,
            )
          }
        }
      } else if (kind === 'plant') {
        plant(x, 0, z, height * 0.94, side > 0 ? cream : 0x965238)
      } else if (kind === 'chair') {
        if (home) {
          shape(this.round, x, 0.33, z, width, 0.48, depth, fabric)
          shape(this.round, x + side * 0.441, 0.762, z, 0.253, 0.62, depth, fabric)
          for (const dir of [-1, 1])
            shape(this.round, x, 0.548, z + dir * 0.475, width, 0.438, 0.178, fabric)
          shape(this.round, x - side * 0.1, 0.55, z, 0.81, 0.18, 0.806, 0xc68c56)
          shape(this.round, x + side * 0.245, 0.755, z, 0.255, 0.41, 0.465, 0x407471, -side * 0.21)
        } else {
          disc(x, 0.22, z, 0.054, 0.36, dark)
          disc(x, 0.075, z, 0.29, 0.045, 0x425269)
          shape(this.round, x, 0.49, z, 0.6, 0.126, 0.57, 0x465166)
          shape(this.round, x, 0.791, z - 0.248, 0.57, 0.669, 0.11, dark)
          for (const v of [-1, 1]) {
            box(x + v * 0.274, 0.59, z, 0.048, 0.26, 0.052, dark)
            box(x + v * 0.274, 0.722, z, 0.063, 0.046, 0.316, 0x526178)
          }
        }
      } else if (kind === 'sofa') {
        shape(this.round, x, 0.234, z, width, 0.29, depth, fabric)
        for (const dir of [-1, 1]) {
          shape(this.round, x + dir * (width / 2 - 0.12), 0.454, z, 0.244, 0.523, depth, fabric)
          for (const dz of [-1, 1])
            disc(x + dir * (width / 2 - 0.218), 0.075, z + 0.298 * dz, 0.058, 0.15, wood)
        }
        for (const i of [-1, 0, 1]) {
          const cushion = (width - 0.52) / 3
          shape(
            this.round,
            x + cushion * i,
            0.418,
            z - 0.084,
            cushion - 0.014,
            0.171,
            0.654,
            fabric,
          )
          shape(
            this.round,
            x + cushion * i,
            0.647,
            z + 0.269,
            cushion - 0.014,
            0.608,
            0.253,
            fabric,
          )
          if (i)
            shape(
              this.round,
              x + width * 0.305 * i,
              0.695,
              z - 0.016,
              0.474,
              0.44,
              0.225,
              i < 0 ? trim : 0x447372,
              -i * 0.21,
            )
        }
      } else if (kind === 'table') {
        for (const dir of [-1, 1]) {
          for (const dz of [-1, 1])
            disc(
              x + dir * width * 0.405,
              height * 0.46,
              z + depth * 0.38 * dz,
              0.037,
              height * 0.92,
              trim,
            )
        }
        shape(this.round, x, height - 0.057, z, width, 0.114, depth, wood)
        for (let k = 0; k < 3; k++) {
          box(x - 0.45, height + 0.022 + k * 0.044, z, 0.36, 0.044, 0.46, covers[k])
        }
        art.print(12 + (seed % 4), x - 0.45, height + 0.134, z, 0.354, 0.45, 0, -Math.PI / 2)
        plant(x + 0.545, height, z + 0.08, 0.37, cream)
        cup(x + 0.126, height, z - 0.071)
      } else {
        const counter = kind === 'counter'
        if (counter) {
          box(x, 0.473, z, width - 0.11, 0.916, depth - 0.11, dark)
          for (let k = -width * 0.46; k < width * 0.46; k += 0.096)
            box(x + k, 0.462, z - depth * 0.46, 0.043, 0.813, 0.06, wood)
          box(x, height - 0.149, z - depth * 0.46, width * 0.94, 0.026, 0.043, glow)
        } else {
          for (const sign of [-1, 1]) {
            box(x + sign * width * 0.42, height * 0.45, z, 0.062, height * 0.9, depth * 0.85, dark)
            box(x + sign * width * 0.42, 0.045, z, 0.12, 0.09, depth * 0.91, dark)
          }
          box(x, height - 0.152, z, width * 0.9, 0.12, 0.196, dark)
        }
        box(x, height - 0.045, z, width, 0.09, depth, wood)
        const screenZ = z + (depth > 1 ? -0.318 : 0.036)
        box(x, height + 0.189, screenZ, 0.068, 0.37, 0.048, trim)
        box(x, height + 0.018, screenZ, 0.335, 0.027, 0.191, dark)
        box(x, height + 0.441, screenZ, 0.795, 0.478, 0.072, dark)
        art.print(
          counter ? (print ?? 5) : side < 0 ? 11 : 9,
          x,
          height + 0.441,
          screenZ - 0.042,
          0.766,
          0.445,
          Math.PI,
          0,
          1.26,
        )
        box(x, height + 0.015, screenZ - 0.29, 0.446, 0.03, 0.142, 0x323340)
        for (let j = 0; j < 4; j++)
          for (let i = 0; i < 13; i++)
            box(
              x + (i - 6) * 0.032,
              height + 0.034,
              screenZ - 0.335 + 0.031 * j,
              0.027,
              0.009,
              0.025,
              0x8195a1,
            )
        cup(x + 0.365, height, screenZ - 0.18)
        if (depth > 1) {
          plant(x - 0.22, height, z + 0.65, 0.52, cream)
          art.print(11, x + 0.16, height + 0.005, z + 0.39, 0.44, 0.51, 0, -Math.PI / 2)
          disc(x - 0.388, height + 0.04, z + 0.071, 0.121, 0.06, dark)
          box(x - 0.388, height + 0.32, z + 0.071, 0.033, 0.58, 0.033, trim)
          disc(x - 0.388, height + 0.626, z + 0.071, 0.143, 0.129, dark)
          disc(x - 0.388, height + 0.553, z + 0.071, 0.13, 0.015, ivory)
        } else {
          plant(x + width * 0.364, height, z, 0.52, cream)
          if (counter && records) {
            box(x - width * 0.31, height + 0.068, z, 0.68, 0.136, 0.5, dark)
            disc(x - width * 0.31, height + 0.148, z, 0.222, 0.016, 0x0c0a14)
            disc(x - width * 0.31, height + 0.16, z, 0.067, 0.009, accent)
            box(x - width * 0.31 + 0.211, height + 0.196, z, 0.016, 0.024, 0.29, trim)
          } else if (counter && repair) {
            const center = x - width * 0.31
            shape(this.round, center, height + 0.212, z, 0.53, 0.42, 0.427, 0xb2ccdb)
            box(center, height + 0.238, z - 0.21, 0.433, 0.191, 0.048, dark)
            for (const dx of [-0.104, 0.104])
              box(center + dx, height + 0.246, z - 0.242, 0.056, 0.076, 0.02, glow)
            disc(center, height + 0.48, z, 0.016, 0.13, dark)
            disc(center, height + 0.565, z, 0.045, 0.046, glow)
          } else if (counter && ramen) {
            for (let j = 0; j < 5; j++)
              disc(x - width * 0.33, height + 0.061 + j * 0.04, z, 0.154, 0.105, cream)
          } else if (counter && pharmacy) {
            for (let j = 0; j < 4; j++) {
              const px = x - width * 0.35 + j * 0.14
              disc(px, height + 0.096, z, 0.058, 0.19, 0xf5eee0)
              disc(px, height + 0.204, z, 0.053, 0.034, 0x298d88)
              disc(px, height + 0.085, z, 0.06, 0.05, 0x77cfc4)
            }
          } else {
            for (let j = 0; j < 4; j++)
              box(
                x - width * 0.33,
                height + 0.035 + j * 0.066,
                z,
                0.41,
                0.064,
                0.36,
                covers[(seed + j) % 6],
              )
          }
        }
      }
    }
    for (const pool of [batch, this.round, this.drum, this.leaf, this.art, this.glass]) pool.flush()
  }
}
