import * as T from 'three'
import { hash, Rng } from '../core/seed.ts'
import { worldgen } from '../core/config.ts'
import fade from './shaders/detail-fade.glsl?raw'

const V = T.Vector3
const turn = Math.PI * 2
// A repeating bed of short fallen needles, seed husks and rough gravel.
// Mirror the tile so the little marks continue across the border.
export function forestFloor() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 512
  const ctx = canvas.getContext('2d')!
  const rng = new Rng(hash(worldgen.seed, 151))
  ctx.fillStyle = '#808080'
  ctx.fillRect(0, 0, 512, 512)
  for (let i = 0; i < 15000; i++) {
    const x = rng.range(0, 512),
      y = rng.range(0, 512)
    const angle = rng.range(0, turn)
    const length = i % 5 === 0 ? rng.range(6, 16) : rng.range(1, 4)
    const value = rng.int(210) + 23
    ctx.strokeStyle = 'rgb(' + value + ',' + value + ',' + value + ')'
    ctx.lineWidth = rng.range(0.75, 2.4)
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + Math.cos(angle) * length, y + Math.sin(angle) * length)
    ctx.stroke()
  }
  const texture = new T.CanvasTexture(canvas)
  texture.wrapS = texture.wrapT = T.MirroredRepeatWrapping
  texture.anisotropy = 4
  return texture
}
// A single bough in local coordinates. Each offshoot carries overlapping
// sprays, with brighter new growth towards the ends. Mips preserve the
// silhouette when a whole spray covers just a few pixels.
function foliageMap(grass: boolean) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 512
  const ctx = canvas.getContext('2d')!
  const rng = new Rng(hash(worldgen.seed, 48, Number(grass)))
  ctx.lineCap = 'round'
  function stroke(x: number, y: number, X: number, Y: number, width: number, light: number) {
    ctx.strokeStyle = 'rgb(' + light + ',' + light + ',' + light + ')'
    ctx.lineWidth = width
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(X, Y)
    ctx.stroke()
  }
  if (grass) {
    for (let i = 0; i < 130; i++) {
      const root = rng.range(140, 372)
      const lean = (root - 256) * 0.9 + rng.range(-90, 90)
      const rise = rng.range(125, 485) * (1 - Math.abs(lean) / 550)
      for (let j = 0; j < 6; j++) {
        const t = j / 6,
          u = (j + 1) / 6
        stroke(
          root + lean * t * t,
          512 - rise * t,
          root + lean * u * u,
          512 - rise * u,
          8 - 7 * t,
          70 + 140 * t + rng.range(0, 35),
        )
      }
    }
  } else {
    stroke(256, 512, 256, 32, 10, 90)
    for (let i = 0; i < 23; i++) {
      const t = (i + rng.double()) / 23
      const y = 489 - 439 * t
      const side = i % 2 ? 1 : -1
      const dx = side * (1 - t ** 2) * rng.range(110, 209)
      const dy = -Math.min(y - 24, rng.range(76, 165))
      stroke(256, y, 256 + dx, y + dy, 6, 115)
      for (let j = 0; j < 14; j++) {
        const u = j / 14,
          x = 256 + u * dx,
          v = y + u * dy
        const a = Math.atan2(dy, dx) + (j % 2 ? 1 : -1) * rng.range(0.3, 1.15)
        const length = rng.range(28, 68) * (1 - 0.55 * t)
        const light = rng.range(90, 170) + 65 * u
        for (let k = -2; k <= 2; k++) {
          const angle = a + k * 0.16
          stroke(
            x,
            v,
            x + Math.cos(angle) * length,
            v + Math.sin(angle) * length,
            4.6 - Math.abs(k),
            light + 8 * k,
          )
        }
      }
    }
  }
  const map = new T.CanvasTexture(canvas)
  map.anisotropy = 4
  return map
}

// Each frond bends across its spine as well as along the branch. This
// leaves the crown open between limbs from below and from above.
export function islandPlant(grass: boolean) {
  const rng = new Rng(hash(worldgen.seed, 48))
  const points: number[] = [],
    uvs: number[] = [],
    shade: number[] = [],
    indices: number[] = []
  const vertex = (p: T.Vector3, u: number, v: number, c: number) => {
    points.push(p.x, p.y, p.z)
    uvs.push(u, v)
    shade.push(c)
  }
  const quad = (a: number, b: number, c: number, d: number) => indices.push(a, b, c, b, d, c)
  if (!grass) {
    // Flared root collar, tapered leader. Negative shade marks bark.
    const rings = [
      [-0.12, 0.044],
      [0.015, 0.032],
      [0.12, 0.021],
      [0.5, 0.013],
      [0.98, 0.002],
    ]
    for (const [i, [y, r]] of rings.entries()) {
      for (let j = 0; j <= 12; j++) {
        const a = (turn * j) / 12,
          k = shade.length
        const radius = r * (1 + 0.12 * Math.sin(5 * a))
        vertex(
          new V(Math.cos(a) * radius, y, Math.sin(a) * radius),
          j / 12,
          y,
          -(0.7 + 0.28 * Math.cos(a)),
        )
        if (i && j) quad(k - 14, k - 13, k - 1, k)
      }
    }
  }
  const count = grass ? 5 : 82
  for (let j = 0; j < count; j++) {
    const t = j / count
    const angle = j * 2.399963 + rng.range(-0.21, 0.21) // golden angle
    const axis = new V(Math.cos(angle), 0, Math.sin(angle))
    const cross = new V(-axis.z, 0, axis.x)
    const h = grass ? -0.12 : 0.27 + t * 0.71 + rng.range(-0.016, 0.016)
    const length = grass
      ? rng.range(0.18, 0.43)
      : (0.025 + 0.255 * (1 - t) ** 0.78) * rng.range(0.69, 1.15)
    const width = grass ? 0.66 : length * rng.range(0.36, 0.71)
    const rise = grass ? rng.range(0.76, 1.1) : 0.036 - length * rng.range(0.12, 0.72)
    const twist = rng.range(-0.85, 0.85)
    const light = rng.range(0.67, 1.18)
    for (let row = 0; row <= 2; row++) {
      const u = row / 2
      for (let side = -1; side <= 1; side++) {
        const k = shade.length
        const p = axis
          .clone()
          .multiplyScalar(length * u)
          .addScaledVector(cross, width * side)
        p.y =
          h +
          rise * u +
          width * (side * twist * 0.55 - Math.abs(side) * 0.46) -
          (row === 1 ? length * 0.11 : 0)
        if (grass) p.y = h + rise * u
        vertex(p, (side + 1) / 2, u, light * (0.36 + 0.64 * u))
        if (row && side > -1) quad(k - 4, k - 3, k - 1, k)
      }
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2))
  geometry.setAttribute('shade', new T.Float32BufferAttribute(shade, 1))
  geometry.setIndex(indices)
  return geometry
}
export function plantMaterial(
  shared: string,
  uniforms: Record<string, T.IUniform>,
  end: number,
  grass: boolean,
) {
  return new T.ShaderMaterial({
    uniforms: { ...uniforms, leaves: { value: foliageMap(grass) }, plantEnd: { value: end } },
    side: T.DoubleSide,
    vertexShader: `
 varying vec3 P,tint;
 varying vec2 st;
 varying float lightness;
 attribute float shade;
 void main(){
 P=(instanceMatrix*vec4(position,1.)).xyz;
 tint=instanceColor;
 st=uv;
 lightness=shade;
 gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
 }`,
    fragmentShader:
      shared +
      fade +
      `
 varying vec3 tint;
 varying vec2 st;
 varying float lightness;
 uniform sampler2D leaves,aggregate;
 uniform float plantEnd;
 void main(){
 vec4 spray=texture2D(leaves,st);
 float bark=texture2D(aggregate,st*vec2(2.,.68)).r;
 fadeDetail(plantEnd);
 vec3 color;
 if(lightness<0.){
 float furrow=noise(st*vec2(41.,5.));
 color=vec3(.093,.055,.046)*clamp(-lightness,0.,1.)*(.23+.85*furrow+.6*bark);
 }else{
 if(spray.a<.31)discard;
 float tip=clamp(st.y,0.,1.);
 color=tint*(.14+2.2*spray.r)*clamp(lightness,.05,1.3);
 color*=mix(vec3(.42,.57,.75),vec3(1.62,1.18,.91),tip);
 }
 gl_FragColor=vec4(fog(color),1.);
 }`,
  })
}
