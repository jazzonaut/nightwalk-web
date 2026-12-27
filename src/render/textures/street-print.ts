// Shared print sheet for transit diagrams, vending fascias and street-service labels.
import { CanvasTexture, SRGBColorSpace } from 'three'

/** Pixel rectangles from the top left of the print sheet. */
export const labels = {
  network: [0, 0, 1024, 560],
  directory: [0, 570, 300, 450],
  drinks: [312, 570, 704, 104],
  terminal: [312, 684, 224, 92],
  payment: [312, 958, 224, 58],
  recycle: [548, 684, 468, 120],
  collect: [548, 814, 468, 60],
  equipment: [548, 884, 468, 132],
} as const
/** Square atlas side in pixels. */
export const printSize = 1024
const cream = '#ede4ce',
  gold = '#eab670',
  mint = '#8bd7c7',
  ink = '#101d22'
const lines = [
  ['N07', 'North / South', mint],
  ['M05', 'Market local', gold],
  ['X09', 'Express', '#ea8063'],
  ['C01', 'Local loop', '#cfb1d1'],
  ['A02', 'Air shuttle', '#9cbce2'],
  ['R03', 'Rail', '#c4d28b'],
]

let shared: CanvasTexture | undefined
/** Build a single mipmapped texture for all nearby street props. */
export function streetPrint() {
  if (shared) return shared
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = printSize
  const c = canvas.getContext('2d')!
  function fill(x: number, y: number, w: number, h: number, color: string) {
    c.fillStyle = color
    c.fillRect(x, y, w, h)
  }
  function text(s: string, x: number, y: number, size: number, color = cream, font = 'sans-serif') {
    c.font = 'bold ' + size + 'px ' + font
    c.fillStyle = color
    c.fillText(s, x, y)
  }
  function path(points: number[][], color: string, w: number) {
    c.beginPath()
    for (const [x, y] of points) c.lineTo(x, y)
    c.strokeStyle = color
    c.lineWidth = w
    c.lineJoin = 'round'
    c.lineCap = 'round'
    c.stroke()
  }
  function dot(x: number, y: number, r: number, color: string) {
    c.fillStyle = color
    c.beginPath()
    c.arc(x, y, r, 0, Math.PI * 2)
    c.fill()
  }
  fill(0, 0, 1024, 1024, ink)
  // A schematic night network, with a colour key matching the smaller directory.
  fill(0, 0, 1024, 74, '#183039')
  text('NORTHLINE', 31, 50, 37, mint)
  text('Night network', 280, 50, 35)
  text('TRANSIT   /   06', 808, 47, 19, gold, 'monospace')
  for (let x = 28; x < 733; x += 28) fill(x, 98, 1, 382, '#223437')
  for (let y = 107; y < 492; y += 28) fill(26, y, 692, 1, '#223437')
  path(
    [
      [22, 415],
      [119, 318],
      [238, 318],
      [311, 245],
      [409, 245],
      [515, 351],
      [713, 351],
    ],
    '#244451',
    28,
  )
  const paths = [
    [
      [417, 109],
      [417, 177],
      [364, 230],
      [364, 340],
      [408, 384],
      [408, 461],
    ],
    [
      [56, 284],
      [135, 284],
      [208, 211],
      [309, 211],
      [364, 266],
      [536, 266],
      [601, 201],
      [699, 201],
    ],
    [
      [44, 167],
      [228, 167],
      [331, 270],
      [331, 312],
      [393, 374],
      [546, 374],
      [624, 452],
    ],
    [
      [223, 249],
      [293, 179],
      [433, 179],
      [502, 248],
      [502, 343],
      [443, 402],
      [291, 402],
      [223, 334],
      [223, 249],
    ],
    [
      [88, 447],
      [182, 353],
      [251, 353],
      [338, 266],
      [426, 266],
      [575, 117],
      [674, 117],
    ],
    [
      [77, 395],
      [163, 395],
      [249, 309],
      [462, 309],
      [546, 225],
      [672, 225],
    ],
  ]
  for (const [i, nodes] of paths.entries()) {
    const [id, title, color] = lines[i]
    path(nodes, ink, 13)
    path(nodes, color, 7)
    nodes.forEach(([x, y], j) => {
      dot(x, y, j === 0 ? 8 : 6, color)
      dot(x, y, 3, ink)
    })
    fill(754, 124 + i * 57, 62, 34, color)
    text(id, 762, 149 + i * 57, 23, ink, 'monospace')
    text(title, 834, 148 + i * 57, 21)
  }
  for (const [x, y] of [
    [364, 266],
    [417, 179],
    [502, 266],
    [364, 309],
    [223, 309],
    [408, 402],
  ]) {
    dot(x, y, 10, ink)
    dot(x, y, 7, cream)
    dot(x, y, 4, ink)
  }
  fill(25, 494, 973, 2, '#507173')
  text('BOARD AT MARKED STOPS', 31, 535, 20, gold)
  text('SERVICE DIAGRAM     /     NOT TO SCALE', 557, 535, 18, cream, 'monospace')
  fill(0, 570, 300, 450, '#11242a')
  text('NORTHLINE', 20, 617, 31, mint)
  text('Night services', 20, 656, 25)
  for (const [i, [id, title, color]] of lines.entries()) {
    fill(18, 680 + i * 47, 56, 30, color)
    text(id, 26, 703 + i * 47, 21, ink, 'monospace')
    text(title, 86, 703 + i * 47, 21)
  }
  text('USE MARKED STOPS', 19, 997, 19, gold)
  fill(312, 570, 704, 104, '#263030')
  text('MORROW', 338, 645, 68, cream, 'Georgia')
  text('COLD   /   DRINKS', 752, 633, 26, gold, 'monospace')
  fill(312, 684, 224, 332, '#16242b')
  fill(324, 700, 200, 62, '#274f50')
  text('SELECT', 346, 745, 40, mint, 'monospace')
  text('TAP  /  PAY', 339, 997, 25, gold, 'monospace')
  fill(548, 684, 468, 120, '#193d40')
  text('RECYCLING', 579, 751, 52, cream)
  text('GLASS     /     CANS     /     PET', 580, 787, 19, mint, 'monospace')
  fill(548, 814, 468, 60, '#1c272c')
  text('PICK UP     ▼', 661, 856, 33, cream, 'monospace')
  fill(548, 884, 468, 132, '#dbd3bc')
  text('CITY POWER', 569, 944, 48, ink)
  text('DISTRIBUTION   /   LV', 571, 987, 24, ink, 'monospace')
  for (let i = 0; i < 23; i++) fill(896 + i * 4, 905, 1 + (i % 3), 86, ink)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  shared = texture
  return texture
}
