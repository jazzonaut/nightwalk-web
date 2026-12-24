// Shop fascia and projecting sign artwork. Each row follows the existing tenant atlas.
import { CanvasTexture, SRGBColorSpace } from 'three'

const names = [
  ['SORA RAMEN', 'Midnight Broth', 'KITA NOODLES', 'RED BOWL'],
  ['AXIS REPAIR', 'Servo Works', 'KOBE ROBOTICS', 'ARC SERVICE'],
  ['ECHO VINYL', 'Side B Records', 'MONO SOUND', 'DEEP CUTS'],
  ['SERVICE YARD', 'No Entry', 'GOODS IN', 'STAFF ONLY'],
  ['AOI PHARMACY', 'Willow Chemist', 'CENTRAL RX', 'GREEN CROSS'],
  ['COLD DRINKS', 'Soda Corner', 'TEA & TONIC', 'ICE BOX'],
  ['LUNA PODS', 'The Sleeper', 'CAPSULE INN', 'REST STOP'],
  ['CARGO LIFT', 'West Depot', 'DISPATCH', 'LOADING BAY'],
]
const captions = [
  'RAMEN',
  'ROBOT REPAIR',
  'RECORDS',
  'SERVICE',
  'PHARMACY',
  'DRINKS',
  'CAPSULE HOTEL',
  'FREIGHT',
]
const inks = [
  '#ff995d',
  '#83d5fc',
  '#ff87ba',
  '#ffe1a1',
  '#7bf4cc',
  '#ffc279',
  '#daa3ff',
  '#abc7da',
]
const blades = [0, 1, 2, 4]

function fascia(c: CanvasRenderingContext2D, tile: number, style: number) {
  const ink = inks[tile]
  const number = String(11 + tile * 3 + style * 7)
  const enamel = ['#172326', '#40221c', '#1d263b', '#102e2a'][style]
  c.fillStyle = enamel
  c.fillRect(0, 0, 1024, 112)
  c.strokeStyle = ink
  c.lineWidth = 3
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  if (style === 0) {
    c.strokeRect(19, 12, 986, 88)
    c.fillStyle = ink
    c.fillRect(26, 19, 122, 74)
    c.fillStyle = enamel
    c.font = '900 57px monospace'
    c.fillText(number, 87, 58)
  } else if (style === 1) {
    c.fillStyle = '#ffcb95'
    for (const x of [72, 952]) {
      c.beginPath()
      c.arc(x, 56, 23, 0, 2 * Math.PI)
      c.fill()
    }
    c.fillRect(157, 93, 710, 3)
  } else if (style === 2) {
    c.fillStyle = ink
    for (const x of [22, 825]) for (const y of [26, 39, 52, 65, 78]) c.fillRect(x, y, 177, 5)
  } else {
    c.fillStyle = ink
    c.fillRect(675, 12, 322, 88)
    c.fillStyle = enamel
    c.font = 'bold 39px monospace'
    c.fillText(captions[tile], 836, 58, 292)
  }
  c.fillStyle = style === 1 ? '#ffe9c3' : ink
  c.shadowColor = ink
  c.shadowBlur = style === 2 ? 14 : 6
  c.font = ['bold 72px Arial', 'italic bold 75px Georgia', 'bold 68px monospace', '900 74px Arial'][
    style
  ]
  c.fillText(names[tile][style], [570, 512, 512, 350][style], 59, [735, 755, 590, 570][style])
  c.shadowBlur = 0
  // Thin casing shadows and chipped paint along the lower edge.
  c.fillStyle = '#0a0c1299'
  for (let i = 0; i < 120; i++)
    c.fillRect((i * 229 + tile * 55) % 1024, 108 - ((i * i) % 15), 1 + (i % 9), 2 + (i % 4))
}

function hanging(c: CanvasRenderingContext2D, tile: number, style: number) {
  const ink = inks[tile]
  c.fillStyle = style === 3 ? ink : '#131621'
  c.fillRect(0, 0, 64, 256)
  c.strokeStyle = c.fillStyle = style === 3 ? '#131621' : ink
  c.lineWidth = 3
  if (style !== 2) c.strokeRect(6, 6, 52, 244)
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.translate(32, 128)
  const word = names[tile][style].split(' ')[0].toUpperCase()
  if (style % 2) {
    c.rotate(-Math.PI / 2)
    c.font = 'bold 37px Georgia'
    c.fillText(names[tile][style], 0, 1, 214)
  } else {
    c.font = 'bold 38px monospace'
    const pitch = Math.min(43, 211 / word.length)
    for (let i = 0; i < word.length; i++)
      c.fillText(word[i], 0, (i - (word.length - 1) / 2) * pitch)
  }
}

/** Reuse the wall lettering sampler for 32 fascias, 16 blades and the existing quay mural. */
export function shopSigns(lettering: CanvasTexture) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 2048
  const c = canvas.getContext('2d')!
  c.drawImage(lettering.image, 0, 0, 1024, 256, 0, 0, 1024, 256)
  for (const [tile, row] of names.entries())
    for (let style = 0; style < row.length; style++) {
      c.save()
      c.translate((style % 2) * 1024, 256 + (tile * 2 + (style >> 1)) * 112)
      fascia(c, tile, style)
      c.restore()
      const blade = blades.indexOf(tile)
      if (blade < 0) continue
      c.save()
      c.translate(1024 + (blade * 4 + style) * 64, 0)
      hanging(c, tile, style)
      c.restore()
    }
  const map = new CanvasTexture(canvas)
  map.colorSpace = SRGBColorSpace
  map.anisotropy = 4
  return map
}
