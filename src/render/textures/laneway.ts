// Enamel light boxes for the small independent businesses off the avenues.
import { drawStock } from './stock.ts'
import { CanvasTexture, SRGBColorSpace } from 'three'

const shops = [
  ['ATLAS', 'NIGHT POST', 'LATE CHECK-IN', 'LUMEN'],
  ['BAO HOUSE', 'NIGHT TEA', 'HOT POT', 'RED BEAN'],
  ['TOOL ROOM', 'COIL WORKS', 'BOILER 6', 'MOTOR CLUB'],
  ['GLASSHOUSE', 'LAUNDRY', 'HERB SHOP', 'RAIN ROOM'],
  ['ORBIT 16', 'SIDE TWO', 'BLUE NOTE', 'LAST SHOW'],
  ['LINE 09', 'NORTH EXIT', 'LUGGAGE', 'SIGNAL BOX'],
  ['PRINT LAB', 'OLD BOOKS', 'DARKROOM', 'GALLERY 8'],
  ['TIDE TABLE', 'BLUE FIN', 'JETTY BAR', 'SALT HOUSE'],
]
const inks = [
  '#c3ecff',
  '#ff9955',
  '#fcb345',
  '#83ebba',
  '#ff75d5',
  '#58deff',
  '#f8dc9d',
  '#6ef6ed',
]

/** Four sign faces per quarter. The shader reads four columns by eight rows. */
export function lanewaySigns() {
  const canvas = document.createElement('canvas')
  canvas.width = 2048
  canvas.height = 2048
  const c = canvas.getContext('2d')!
  for (const [row, names] of shops.entries())
    for (const [col, name] of names.entries()) {
      c.save()
      c.translate(col * 512, row * 128)
      c.fillStyle = ['#0c1322', '#28101a', '#0d1b21', '#19132c'][col]
      c.fillRect(0, 0, 512, 128)
      c.strokeStyle = c.fillStyle = inks[row]
      c.lineWidth = 3
      c.strokeRect(8, 8, 496, 112)
      c.lineWidth = 6
      c.beginPath()
      c.arc(64, 64, 36, 0, Math.PI * 2)
      c.stroke()
      c.save()
      c.translate(64, 64)
      for (let j = 0; j < row + 3; j++) {
        c.rotate((Math.PI * 2) / (row + 3))
        c.fillRect(-3, 8, 6, 18)
      }
      c.restore()
      c.textAlign = 'center'
      c.font = col === 3 ? 'bold 55px Georgia' : '900 53px Arial'
      c.fillText(name, 302, 75, 366)
      c.font = 'bold 16px monospace'
      c.fillText(
        ['O P E N   2 4 H', 'L A T E   S E R V I C E', 'E S T .   1 9 8 6', 'U P S T A I R S'][col],
        302,
        103,
      )
      c.fillRect(126, 95, 47, 2)
      c.fillRect(430, 95, 47, 2)
      c.restore()
    }
  drawStock(c)
  const t = new CanvasTexture(canvas)
  t.colorSpace = SRGBColorSpace
  t.anisotropy = 4
  return t
}
