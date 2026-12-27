// Island vegetation: the forest-floor litter texture, procedural pine and
// grass meshes, and the shared alpha-tested foliage material.

import * as T from 'three'

import { worldgen } from '../core/config.ts'
import { hash, Rng } from '../core/seed.ts'
import fade from './shaders/detail-fade.glsl?raw'

const V = T.Vector3
const turn = Math.PI * 2

/** Side length (pixels) of the square litter and foliage canvases. */
const tileSize = 512

/** Golden angle (radians), spreading pine boughs evenly around the trunk. */
const goldenAngle = 2.399963

/** Segments around each trunk ring; each ring has one extra vertex to close the UV seam. */
const trunkSegments = 12

/**
 * A repeating bed of short fallen needles, seed husks and rough gravel in
 * grey values. Mirrored wrapping lets the marks continue across the border.
 */
export function forestFloor() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = tileSize
  const context = canvas.getContext('2d')!
  const rng = new Rng(hash(worldgen.seed, 151))
  context.fillStyle = '#808080'
  context.fillRect(0, 0, tileSize, tileSize)
  for (let i = 0; i < 15000; i++) {
    const x = rng.range(0, tileSize),
      y = rng.range(0, tileSize)
    const angle = rng.range(0, turn)
    // Every fifth mark is a longer needle; the rest are grit.
    const length = i % 5 === 0 ? rng.range(6, 16) : rng.range(1, 4)
    const value = rng.int(210) + 23
    context.strokeStyle = 'rgb(' + value + ',' + value + ',' + value + ')'
    context.lineWidth = rng.range(0.75, 2.4)
    context.beginPath()
    context.moveTo(x, y)
    context.lineTo(x + Math.cos(angle) * length, y + Math.sin(angle) * length)
    context.stroke()
  }
  const texture = new T.CanvasTexture(canvas)
  texture.wrapS = texture.wrapT = T.MirroredRepeatWrapping
  texture.anisotropy = 4
  return texture
}

/**
 * Alpha mask for one foliage card. Grass is a fan of curved blades rising
 * from the bottom edge. A pine card is a single bough in local coordinates:
 * each offshoot carries overlapping sprays, with brighter new growth towards
 * the ends. Mips preserve the silhouette when a whole spray covers just a
 * few pixels.
 */
function foliageMap(grass: boolean) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = tileSize
  const context = canvas.getContext('2d')!
  const rng = new Rng(hash(worldgen.seed, 48, Number(grass)))
  context.lineCap = 'round'

  function stroke(
    fromX: number,
    fromY: number,
    toX: number,
    toY: number,
    width: number,
    light: number,
  ) {
    context.strokeStyle = 'rgb(' + light + ',' + light + ',' + light + ')'
    context.lineWidth = width
    context.beginPath()
    context.moveTo(fromX, fromY)
    context.lineTo(toX, toY)
    context.stroke()
  }

  if (grass) {
    // 130 blades, each drawn as six tapering, brightening segments.
    for (let i = 0; i < 130; i++) {
      const root = rng.range(140, 372)
      const lean = (root - 256) * 0.9 + rng.range(-90, 90)
      const rise = rng.range(125, 485) * (1 - Math.abs(lean) / 550)
      for (let j = 0; j < 6; j++) {
        const t = j / 6,
          next = (j + 1) / 6
        stroke(
          root + lean * t * t,
          tileSize - rise * t,
          root + lean * next * next,
          tileSize - rise * next,
          8 - 7 * t,
          70 + 140 * t + rng.range(0, 35),
        )
      }
    }
  } else {
    // Central spine, then 23 alternating offshoots shortening towards the tip.
    stroke(256, 512, 256, 32, 10, 90)
    for (let i = 0; i < 23; i++) {
      const t = (i + rng.double()) / 23
      const y = 489 - 439 * t
      const side = i % 2 ? 1 : -1
      const dx = side * (1 - t ** 2) * rng.range(110, 209)
      const dy = -Math.min(y - 24, rng.range(76, 165))
      stroke(256, y, 256 + dx, y + dy, 6, 115)
      // 14 sprays along each offshoot, alternating sides, five needles each.
      for (let j = 0; j < 14; j++) {
        const along = j / 14,
          sprayX = 256 + along * dx,
          sprayY = y + along * dy
        const sprayAngle = Math.atan2(dy, dx) + (j % 2 ? 1 : -1) * rng.range(0.3, 1.15)
        const length = rng.range(28, 68) * (1 - 0.55 * t)
        const light = rng.range(90, 170) + 65 * along
        for (let k = -2; k <= 2; k++) {
          const angle = sprayAngle + k * 0.16
          stroke(
            sprayX,
            sprayY,
            sprayX + Math.cos(angle) * length,
            sprayY + Math.sin(angle) * length,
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

/**
 * Unit-height plant mesh with `position`, `uv` and a per-vertex `shade`
 * attribute (negative values mark bark). A pine is a tapered trunk with 82
 * fronds spiralling up it; grass is a clump of five upright blades. Each
 * frond bends across its spine as well as along the branch, which leaves
 * the crown open between limbs from below and from above.
 */
export function islandPlant(grass: boolean) {
  const rng = new Rng(hash(worldgen.seed, 48))
  const points: number[] = [],
    uvs: number[] = [],
    shade: number[] = [],
    indices: number[] = []
  const vertex = (p: T.Vector3, u: number, v: number, lightness: number) => {
    points.push(p.x, p.y, p.z)
    uvs.push(u, v)
    shade.push(lightness)
  }
  const quad = (a: number, b: number, c: number, d: number) => indices.push(a, b, c, b, d, c)

  if (!grass) {
    // Flared root collar, tapered leader: [height, radius] in metres.
    const rings = [
      [-0.12, 0.044],
      [0.015, 0.032],
      [0.12, 0.021],
      [0.5, 0.013],
      [0.98, 0.002],
    ]
    const ringStride = trunkSegments + 1
    for (const [ring, [y, ringRadius]] of rings.entries()) {
      for (let j = 0; j <= trunkSegments; j++) {
        const angle = (turn * j) / trunkSegments,
          index = shade.length
        const radius = ringRadius * (1 + 0.12 * Math.sin(5 * angle))
        vertex(
          new V(Math.cos(angle) * radius, y, Math.sin(angle) * radius),
          j / trunkSegments,
          y,
          -(0.7 + 0.28 * Math.cos(angle)),
        )
        if (ring && j) quad(index - ringStride - 1, index - ringStride, index - 1, index)
      }
    }
  }

  // Each frond is a 3x3 vertex grid: rows run out along the branch, columns across it.
  const count = grass ? 5 : 82
  for (let j = 0; j < count; j++) {
    const t = j / count
    const angle = j * goldenAngle + rng.range(-0.21, 0.21)
    const axis = new V(Math.cos(angle), 0, Math.sin(angle))
    const cross = new V(-axis.z, 0, axis.x)
    const baseY = grass ? -0.12 : 0.27 + t * 0.71 + rng.range(-0.016, 0.016)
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
        const index = shade.length
        const p = axis
          .clone()
          .multiplyScalar(length * u)
          .addScaledVector(cross, width * side)
        p.y =
          baseY +
          rise * u +
          width * (side * twist * 0.55 - Math.abs(side) * 0.46) -
          (row === 1 ? length * 0.11 : 0)
        if (grass) p.y = baseY + rise * u
        vertex(p, (side + 1) / 2, u, light * (0.36 + 0.64 * u))
        if (row && side > -1) quad(index - 4, index - 3, index - 1, index)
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

/**
 * Double-sided instanced material for `islandPlant` meshes. `atmosphereShader`
 * is the common fragment prelude (fog, noise); `end` is the fade-out distance in
 * metres, exposed as the `plantEnd` uniform so it can be changed live.
 */
export function plantMaterial(
  atmosphereShader: string,
  uniforms: Record<string, T.IUniform>,
  end: number,
  grass: boolean,
  leaves = foliageMap(grass),
) {
  return new T.ShaderMaterial({
    defines: { NATURAL_TERRAIN: 1 },
    uniforms: { ...uniforms, leaves: { value: leaves }, plantEnd: { value: end } },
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
      atmosphereShader +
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
