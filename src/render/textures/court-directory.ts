// Enamel wayfinding panels and shop fascias. One row per bilingual destination.
import { CanvasTexture, LinearFilter } from 'three'

const rows = [
  ['S30', 'BOULEVARD', '大通り', 'STREET LIFT'],
  ['↑↓', 'HIGH GARDENS', '空中庭園', 'SKY LIFT'],
  ['S30', 'NORTH ARCADE', '北口', 'SUSPENDED LINE'],
  ['S30', 'SOUTH ARCADE', '南口', 'SUSPENDED LINE'],
  ['茶', 'NIGHT TEA', '月夜茶房', 'OPEN  /  24 H'],
  ['花', 'BLOOM', '花屋', 'FLOWER MARKET'],
  ['麺', 'LATE NOODLES', '夜市', 'HOT  /  COLD'],
  ['本', 'INK & PAPER', '古本', 'BOOK EXCHANGE'],
  ['S30', 'LANTERN ROW', '灯籠通り', 'UPPER SHOPS'],
  ['S30', 'MARKET', '市場', 'ARCADE'],
  ['S30', 'INCLINE', '斜行線', 'NORTH ARCADE'],
  ['S30', 'SKY LINER', '空中航路', 'DISTRICT LINE'],
  ['↗', 'SKYWAY', '高架道路', 'S30  /  ENTRANCE'],
  ['↙', 'BOULEVARD', '一般道', 'STREET EXIT'],
  ['洗', 'NIGHT LAUNDRY', 'コインランドリー', 'WASH  /  FOLD'],
  ['茶', 'TEA CRESCENT', '三日月茶房', 'S30  /  WEST'],
]
/** Equal panels with an inset brass keyline to keep mip bleed off the lettering. */
export function courtDirectory() {
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 128 * rows.length
  const ctx = canvas.getContext('2d')!
  rows.forEach(([code, title, local, small], i) => {
    ctx.save()
    ctx.translate(0, i * 128)
    ctx.fillStyle = [
      '#113044',
      '#124540',
      '#142338',
      '#142338',
      '#6e2822',
      '#65403d',
      '#882717',
      '#17374b',
    ][i % 8]
    ctx.fillRect(0, 0, 1024, 128)
    ctx.strokeStyle = '#d59c62'
    ctx.lineWidth = 3
    ctx.strokeRect(8, 8, 1008, 112)
    ctx.fillStyle = i < 4 ? '#75f4ef' : '#ffc368'
    ctx.fillRect(24, 22, 141, 84)
    ctx.textAlign = 'center'
    ctx.fillStyle = '#132232'
    ctx.font = 'bold 59px sans-serif'
    ctx.fillText(code, 94, 86, 125)
    ctx.fillStyle = '#ffedbd'
    ctx.textAlign = 'left'
    ctx.font = 'bold 54px Segoe UI,sans-serif'
    ctx.fillText(title, 195, 81, 480)
    ctx.textAlign = 'right'
    ctx.font = 'bold 41px sans-serif'
    ctx.fillText(local, 985, 62, 256)
    ctx.font = 'bold 22px monospace'
    ctx.fillText(small, 984, 95)
    ctx.restore()
  })
  const map = new CanvasTexture(canvas)
  map.magFilter = LinearFilter
  return map
}
