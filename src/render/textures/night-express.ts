// R03 enamel, glazing and interior elevations. Atlas coordinates match night-express.glsl.
import { CanvasTexture, SRGBColorSpace } from 'three'
import { fraction } from '../../core/seed.ts'

const navy = '#0b1726',
  mint = '#eac98c',
  gold = '#ffba60',
  steel = '#96b1c0'

/** Two 2048 × 384 saloons and a pair of 320 × 256 cabs, drawn once at startup. */
export function expressAtlas() {
  const canvas = document.createElement('canvas')
  canvas.width = 2048
  canvas.height = 1024
  const c = canvas.getContext('2d')!
  const panel = (
    x: number,
    y: number,
    w: number,
    h: number,
    color: string | CanvasGradient,
    r = 0,
  ) => {
    c.fillStyle = color
    if (!r) c.fillRect(x, y, w, h)
    else {
      c.beginPath()
      c.roundRect(x, y, w, h, r)
      c.fill()
    }
  }
  const label = (s: string, x: number, y: number, size: number, ink: string) => {
    c.fillStyle = ink
    c.font = 'bold ' + size + 'px monospace'
    c.textAlign = 'center'
    c.fillText(s, x, y)
  }
  const wash = (y: number, h: number, ...stops: string[]) => {
    const g = c.createLinearGradient(0, y, 0, y + h)
    stops.forEach((v, i) => g.addColorStop(i / (stops.length - 1), v))
    return g
  }
  function saloon(i: number, row: number) {
    const seed = i + row * 11
    const warm = fraction(seed, 31) > 0.24
    panel(-79, 88, 158, 161, steel, 21)
    panel(-77, 90, 154, 157, navy, 20)
    panel(
      -71,
      97,
      142,
      142,
      wash(
        97,
        142,
        ...(warm
          ? ['#cd8443', '#fff0c2', '#ba825e', '#344056']
          : ['#355176', '#bddae2', '#66959f', '#263454']),
      ),
      15,
    )
    panel(-63, 105, 126, 6, '#ffffe1', 3)
    panel(-56, 137, 112, 77, '#304765', 8)
    panel(-51, 141, 102, 67, warm ? '#b59886' : '#5e92ad', 6)
    panel(-2, 138, 4, 71, navy)
    for (const x of [-41, 22, 49]) {
      panel(x, 112, 2, 12, navy)
      c.strokeStyle = '#465662'
      c.lineWidth = 2
      c.beginPath()
      c.arc(x + 1, 128, 5, 0, Math.PI * 2)
      c.stroke()
    }
    panel(-65, 208, 130, 26, '#284056', 7)
    for (let j = 0; j < 2; j++) {
      if (fraction(seed, 64 + j) < 0.34) continue
      const x = j * 58 - 39 + fraction(seed, 112 + j) * 18,
        y = 173 + fraction(seed, 101 + j) * 20
      const coat = ['#242339', '#3c4854', '#102b46'][Math.floor(fraction(seed, 8 + j) * 3)]
      panel(x - 12, y - 17, 25, 33, '#192235', 12)
      panel(x - 16, y - 17, 29, 20, navy, 9)
      panel(x - 7, y + 8, 14, 16, navy)
      panel(x - 23, y + 16, 46, 221 - y, coat, 15)
    }
    panel(35, 115, 4, 121, '#dba858')
    panel(-66, 155, 132, 2, '#ffffff56')
  }
  function doors() {
    panel(-87, 69, 174, 303, navy, 10)
    for (const side of [-1, 1]) {
      c.save()
      c.scale(side, 1)
      panel(3, 74, 80, 290, wash(74, 290, steel, '#556775', '#91a7b4'), 6)
      panel(10, 98, 65, 147, navy, 12)
      panel(15, 103, 55, 135, wash(103, 135, '#f2efe1', '#7faab8', '#203047'), 9)
      panel(19, 118, 47, 6, '#fcfcdd')
      panel(15, 189, 55, 12, '#24516a')
      panel(3, 266, 80, 18, '#0b777e')
      panel(3, 286, 80, 4, mint)
      panel(13, 248, 19, 9, gold)
      panel(7, 303, 7, 43, navy)
      c.restore()
    }
    panel(-29, 65, 58, 5, gold)
  }
  function side(row: number) {
    panel(0, 0, 2048, 384, wash(0, 384, '#223854', '#568080', '#173e49', '#0a1526'))
    panel(0, 55, 2048, 211, navy)
    panel(0, 265, 2048, 18, '#16424d')
    panel(0, 286, 2048, 4, mint)
    panel(0, 296, 2048, 2, gold)
    for (let i = 0; i < 11; i++) {
      c.save()
      c.translate(104 + 184 * i, 0)
      if (i === 2 || i === 8) doors()
      else {
        saloon(i, row)
        panel(-92, 302, 2, 62, navy)
        for (let j = 0; j < 4; j++) panel(-66, 313 + 7 * j, 132, 3, navy)
        if (i === 5) {
          panel(-83, 308, 166, 40, navy)
          label('NORTHLINE', 0, 336, 24, mint)
        }
      }
      for (let j = 0; j < 12; j++) panel(-78 + j * 13, 31, 7, 17, navy, 2)
      if (i === 4 || i === 6) label(i === 4 ? 'R03   EXPRESS' : 'NIGHT SERVICE', 0, 80, 17, gold)
      c.restore()
    }
  }
  function cab(rear: boolean) {
    panel(0, 0, 320, 256, wash(0, 256, '#577488', navy, '#13767e', navy))
    panel(9, 12, 302, 170, '#b18558', 35)
    panel(12, 15, 296, 164, navy, 32)
    for (let i = 0; i < 5; i++) {
      panel(34 + i * 6, 28 + i * 3, 40 - i * 6, 1.5, gold)
      panel(246, 28 + i * 3, 40 - i * 6, 1.5, gold)
    }
    label('R03  EXPRESS', 160, 49, 26, gold)
    for (const hand of [-1, 1]) {
      c.save()
      c.translate(160, 0)
      c.scale(hand, 1)
      panel(3, 59, 130, 101, steel, 12)
      panel(5, 61, 126, 97, wash(61, 97, '#142336', '#5689a4', '#193653'), 10)
      panel(12, 126, 113, 29, navy, 6)
      panel(20, 120, 19, 4, mint)
      panel(42, 120, 8, 4, gold)
      panel(21, 177, 118, 4, mint)
      panel(66, 188, 70, 28, navy, 14)
      for (const x of [84, 116]) {
        panel(x - 13, 189, 26, 26, '#d7a260', 13)
        panel(x - 11, 191, 22, 22, navy, 11)
        panel(x - 9, 193, 18, 18, rear ? '#ff3125' : '#fff3c8', 9)
      }
      for (let j = 0; j < 4; j++) panel(29 + j * 5, 193 + j * 5, 34 - j * 5, 2, gold)
      c.translate(111, 157)
      c.rotate(0.8)
      panel(-2, -8, 4, 93, navy)
      panel(-24, 61, 55, 4, navy)
      c.restore()
    }
    panel(135, 180, 50, 45, '#bc8650', 22)
    panel(138, 183, 44, 39, navy, 19)
    label('NL', 160, 209, 20, gold)
    panel(30, 228, 260, 14, navy, 7)
  }
  for (let row = 0; row < 2; row++) {
    c.setTransform(1, 0, 0, 1, 0, 384 * row)
    side(row)
    c.setTransform(1, 0, 0, 1, 320 * row, 768)
    cab(row === 1)
  }
  const map = new CanvasTexture(canvas)
  map.colorSpace = SRGBColorSpace
  map.anisotropy = 4
  return map
}
