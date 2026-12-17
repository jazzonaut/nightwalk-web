import * as T from 'three'
import { Batch } from './batch.ts'
import { fraction } from '../core/seed.ts'

// Original prints, textiles and screen graphics share a single atlas. The
// inset on each tile keeps adjacent prints out of the filtered borders.
function artwork() {
  const canvas = document.createElement('canvas')
  const size = 384
  canvas.width = 4 * size
  canvas.height = 5 * size
  const ctx = canvas.getContext('2d')!
  const palettes = [
    ['#122637', '#405a68', '#c76b51', '#ffc277', '#ffedca'],
    ['#171733', '#494985', '#cf4f73', '#ff9260', '#fff1ca'],
    ['#092335', '#126975', '#45ad9d', '#e8bc71', '#f8e9c9'],
    ['#241430', '#532459', '#b44675', '#f08a71', '#fbd7aa'],
  ]
  const disc = (x: number, y: number, r: number, color: string) => {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.arc(x, y, r, 0, 2 * Math.PI)
    ctx.fill()
  }
  for (let i = 0; i < 20; i++) {
    ctx.save()
    ctx.translate((i % 4) * size, Math.floor(i / 4) * size)
    ctx.beginPath()
    ctx.rect(0, 0, size, size)
    ctx.clip()
    const [night, shade, medium, sun, paper] = palettes[i % 4]
    ctx.fillStyle = night
    ctx.fillRect(0, 0, size, size)
    if (i >= 16) {
      const index = i - 16
      const ink = ['#ffb956', '#69e9ff', '#62ffcc', '#ecc2ff'][index]
      ctx.fillStyle = ['#791a17', '#063459', '#074138', '#372052'][index]
      ctx.fillRect(0, 0, size, size)
      ctx.strokeStyle = ink
      ctx.lineWidth = 5
      ctx.strokeRect(14, 14, 356, 356)
      ctx.fillStyle = ink
      ctx.textAlign = 'center'
      ctx.font = 'bold 38px sans-serif'
      ctx.fillText(['RAMEN', 'ROBOT LAB', 'PHARMACY', 'CAPSULE'][index], 192, 332)
      if (i === 16) {
        ctx.beginPath()
        ctx.arc(192, 151, 109, 0, Math.PI)
        ctx.fill()
        ctx.fillRect(138, 256, 108, 10)
        for (let x = 142; x <= 242; x += 50) {
          ctx.beginPath()
          ctx.moveTo(x, 134)
          ctx.bezierCurveTo(x + 42, 97, x - 38, 96, x, 56)
          ctx.stroke()
        }
      } else if (i === 17) {
        ctx.fillRect(81, 91, 222, 152)
        ctx.fillRect(186, 55, 12, 44)
        disc(192, 55, 16, ink)
        for (const x of [142, 242]) disc(x, 157, 24, night)
        ctx.fillStyle = night
        ctx.fillRect(147, 211, 90, 8)
      } else if (i === 18) {
        ctx.fillRect(150, 49, 84, 222)
        ctx.fillRect(81, 118, 222, 84)
      } else {
        disc(192, 162, 107, ink)
        disc(233, 123, 96, '#372052')
        disc(256, 132, 12, ink)
      }
    } else if (i === 8) {
      // Woven stepped medallions and a double diamond border.
      ctx.fillStyle = '#722f34'
      ctx.fillRect(0, 0, size, size)
      for (let k = 0; k < 5; k++) {
        ctx.strokeStyle = k % 2 ? '#c47647' : '#172c38'
        ctx.lineWidth = k === 2 ? 8 : 2
        const pad = 6 + k * 5
        ctx.strokeRect(pad, pad, size - pad * 2, size - pad * 2)
      }
      for (let x = 0; x < 9; x++)
        for (let y = 0; y < 9; y++) {
          ctx.save()
          ctx.translate(48 + x * 36, 48 + y * 36)
          ctx.rotate(Math.PI / 4)
          for (let j = 0; j < 3; j++) {
            ctx.fillStyle = ['#dd9953', '#192f38', '#a74137'][(x + y + j) % 3]
            let r = 12 - 4 * j
            ctx.fillRect(-r, -r, 2 * r, 2 * r)
          }
          ctx.restore()
        }
      for (let y = 0; y < size; y += 2) {
        ctx.fillStyle = '#11091044'
        ctx.fillRect(0, y, size, 1)
      }
    } else if (i === 9 || i === 11) {
      ctx.fillStyle = i === 9 ? '#132736' : '#214663'
      ctx.fillRect(0, 0, size, size)
      ctx.strokeStyle = '#aee9ef35'
      ctx.lineWidth = 1
      for (let j = 0; j < size; j += 16) {
        ctx.beginPath()
        ctx.moveTo(0, j)
        ctx.lineTo(size, j)
        ctx.moveTo(j, 0)
        ctx.lineTo(j, size)
        ctx.stroke()
      }
      ctx.fillStyle = '#e2ffff'
      ctx.font = 'bold 22px monospace'
      ctx.fillText(i === 9 ? 'NORTHLINE    /   04' : 'RIVER DISTRICT   1:250', 20, 36)
      ctx.lineWidth = 3
      if (i === 11) {
        ctx.strokeStyle = '#e7d9a4'
        ctx.lineWidth = 5
        ctx.strokeRect(45, 68, 286, 219)
        ctx.strokeRect(47, 70, 112, 85)
        ctx.strokeRect(218, 165, 110, 120)
        ctx.lineWidth = 2
        ctx.strokeStyle = '#9de6ed'
        for (let row = 0; row < 4; row++) {
          ctx.strokeRect(62 + row * 23, 185, 18, 72)
          ctx.strokeRect(235, 187 + row * 22, 68, 18)
        }
        for (let k = 0; k < 10; k++) ctx.strokeRect(202 + k * 11, 85, 11, 53)
        disc(99, 118, 23, sun)
      } else
        for (let k = 0; k < 12; k++) {
          const x = 30 + k * 24,
            y = 293 - k * 10
          ctx.strokeStyle = k % 4 ? '#b6ebfa' : '#fed280'
          ctx.strokeRect(x, y - 80, 53, 80)
          ctx.beginPath()
          ctx.moveTo(x, y - 80)
          ctx.lineTo(x + 25, y - 115)
          ctx.lineTo(x + 53, y - 80)
          ctx.stroke()
        }
      ctx.fillStyle = '#d5e6e8'
      for (let k = 0; k < 4; k++) ctx.fillRect(24, 317 + k * 12, 130 + (k % 3) * 44, 3)
    } else if (i === 10) {
      ctx.fillStyle = '#176445'
      ctx.fillRect(0, 0, size, size)
      ctx.fillStyle = 'white'
      ctx.font = 'bold 150px Arial'
      ctx.fillText('EXIT', 24, 245, 336)
    } else if (i >= 4 && i <= 7) {
      const title = ['ECHO', 'AMBER', 'ORBIT', 'VIOLET'][i - 4]
      ctx.fillStyle = medium
      ctx.fillRect(0, 0, size, size)
      if (i === 5) {
        for (let k = 0; k < 10; k++) {
          ctx.fillStyle = k % 2 ? sun : night
          ctx.fillRect(k * 40, 120 + 6 * k, 29, 215 - 8 * k)
        }
      } else if (i === 6) {
        for (let k = 0; k < 7; k++)
          disc(187 + 90 * Math.sin(k), 205 + 90 * Math.cos(k), 66, k % 2 ? night : paper)
      } else for (let k = 0; k < 25; k++) disc(202, 232, 145 - k * 5, k % 2 ? night : shade)
      disc(202, 232, 57, sun)
      disc(202, 232, 8, night)
      ctx.fillStyle = paper
      ctx.font = '900 86px Arial'
      ctx.fillText(title, 16, 80, 352)
      ctx.fillStyle = night
      ctx.fillRect(0, 333, 162, 51)
      ctx.fillStyle = paper
      ctx.font = 'bold 19px monospace'
      ctx.fillText('NW   /   0' + i, 14, 364)
    } else {
      const sky = ctx.createLinearGradient(0, 0, 0, 300)
      sky.addColorStop(0, night)
      sky.addColorStop(0.66, medium)
      sky.addColorStop(1, sun)
      ctx.fillStyle = sky
      ctx.fillRect(0, 0, size, size)
      for (let k = 0; k < 42; k++)
        disc(size * fraction(k, i), 160 * fraction(k, i + 24), 1.1, paper)
      disc(i % 2 ? 126 : 249, 145, 61, paper)
      for (let layer = 0; layer < 4; layer++) {
        ctx.fillStyle = [sun, medium, shade, night][layer]
        ctx.beginPath()
        ctx.moveTo(-10, 400)
        for (let x = -10; x <= 400; x += 4)
          ctx.lineTo(
            x,
            190 +
              layer * 35 +
              37 * Math.sin(x * 0.014 + layer * 2 + i) +
              17 * Math.cos(x * 0.041 + i + layer),
          )
        ctx.lineTo(400, 400)
        ctx.fill()
      }
      if (i === 2) {
        ctx.fillStyle = night
        for (let j = 0; j < 19; j++) {
          const x = j * 22
          const y = 120 + 124 * fraction(j, 983)
          ctx.beginPath()
          ctx.moveTo(x - 36, 363)
          ctx.lineTo(x, y)
          ctx.lineTo(x + 36, 363)
          ctx.fill()
        }
      }
      if (i >= 12) {
        for (let k = 0; k < 18; k++) {
          const height = 40 + 98 * fraction(k, i)
          ctx.fillStyle = night
          ctx.fillRect(k * 23, 350 - height, 21, height)
          for (let y = 358 - height; y < 335; y += 9)
            if (Math.sin(k + y) > 0.35) {
              ctx.fillStyle = sun
              ctx.fillRect(k * 23 + 3, y, 12, 3)
            }
        }
        ctx.fillStyle = paper
        ctx.font = 'bold 28px Georgia'
        ctx.fillText(['NIGHT LINE', 'THE QUAY', 'IRIS COURT', 'EAST END'][i - 12], 19, 362)
      }
    }
    ctx.restore()
  }
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  return map
}

export class InteriorArt extends Batch {
  private loc = new T.Vector3()
  private size = new T.Vector3()
  private rot = new T.Quaternion()
  private angles = new T.Euler()
  private code = new T.Color()
  constructor(scene: T.Scene) {
    super(
      scene,
      new T.PlaneGeometry(),
      1,
      128,
      new T.ShaderMaterial({
        uniforms: { atlas: { value: artwork() } },
        vertexShader: `varying vec2 st;varying float light;
    void main(){
     float i=instanceColor.x;
     st=(vec2(mod(i,4.),4.-floor(i/4.))+.012+uv*.976)/vec2(4.,5.);
     light=instanceColor.y;
     gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
    }`,
        fragmentShader: `uniform sampler2D atlas;varying vec2 st;varying float light;
    void main(){gl_FragColor=vec4(texture2D(atlas,st).rgb*light,1.);}`,
      }),
    )
    this.name = 'Interior prints'
  }
  print(
    id: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    yaw = Math.PI,
    pitch = 0,
    light = 0.68,
  ) {
    this.put(
      this.loc.set(x, y, z),
      this.size.set(w, h, 1),
      this.code.setRGB(id, light, 0),
      this.rot.setFromEuler(this.angles.set(pitch, yaw, 0, 'YXZ')),
    )
  }
}
