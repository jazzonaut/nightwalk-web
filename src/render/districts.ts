import * as T from 'three'
import { scenery } from '../core/config.ts'

import { boulevard, lineAt } from '../core/rail.ts'
export { boulevard, lineAt, linePhase } from '../core/rail.ts'
export function district(x: number, z: number) {
  if (Math.abs(x - lineAt(x)) < boulevard * 0.3) return 1
  return Math.abs(z - Math.round(z / boulevard) * boulevard) < boulevard * 0.28 ? 0 : 2
}
export function localTint(area: number) {
  return new T.Color(scenery.blocks.district_colors[area])
}

// A shared enamel sign system. Lettering is drawn once at load, so the
// neighbourhood names remain legible and consistent on both sides.
export function streetAtlas() {
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 2048
  const c = canvas.getContext('2d')!
  const names = ['EMBER MARKET', 'NORTHLINE', 'IRIS COURT', 'NIGHT NOODLES']
  for (const [i, name] of names.entries()) {
    c.save()
    c.translate(0, 256 * i)
    c.fillStyle = ['#34151e', '#082438', '#211936', '#9e271a'][i]
    c.fillRect(0, 0, 1024, 256)
    c.strokeStyle = c.fillStyle = ['#ffb26d', '#69f4ff', '#d2b3ff', '#ffe3a0'][i]
    c.lineWidth = 6
    c.strokeRect(20, 20, 984, 216)
    c.beginPath()
    c.arc(135, 128, 72, 0, Math.PI * 2)
    c.stroke()
    c.lineWidth = 10
    for (let j = -1; j <= 1; j++) {
      c.beginPath()
      if (i === 0 || i === 3) {
        c.moveTo(135 + j * 25, 133)
        c.bezierCurveTo(164 + j * 25, 105, 112 + j * 25, 108, 135 + j * 25, 76)
      } else if (i === 1) {
        c.moveTo(91, 104 + j * 27)
        c.lineTo(165, 104 + j * 27)
        c.lineTo(184, 85 + j * 27)
      } else c.ellipse(135, 130, 16, 48, (j * Math.PI) / 3, 0, Math.PI * 2)
      c.stroke()
    }
    if (i === 0 || i === 3) {
      c.beginPath()
      c.arc(135, 142, 43, 0, Math.PI)
      c.fill()
    }
    c.font = '900 90px Arial'
    c.fillText(name, 244, 143, 705)
    c.font = 'bold 33px monospace'
    c.fillText(
      [
        '01    /    FOOD   +   RECORDS',
        '02    /    NIGHT   EXPRESS',
        '03    /    RESIDENCES',
        'OPEN    /    18:00   –   04:00',
      ][i],
      250,
      200,
    )
    c.restore()
  }
  // Fabric panels with a bowl emblem hang from a common awning.
  c.translate(0, 1024)
  for (let i = 0; i < 6; i++) {
    c.fillStyle = i % 2 ? '#92232e' : '#ab3342'
    c.fillRect(i * 170 + 6, 0, 161, 230 - (i % 3) * 6)
    c.fillStyle = '#ffc880'
    c.fillRect(i * 170 + 6, 192, 161, 6)
    c.beginPath()
    c.arc(i * 170 + 86, 92, 45, 0, Math.PI)
    c.fill()
    for (let j = 0; j < 3; j++) c.fillRect(i * 170 + 67 + j * 17, 55, 6, 28)
  }
  // Laundry and foliage share the same cutout sheet as the awning.
  c.translate(0, 256)
  for (const [i, color] of ['#cbd3e8', '#794255', '#346784', '#c1b39c'].entries()) {
    c.save()
    c.translate(44 + i * 241, 6)
    c.fillStyle = color
    if (i === 1 || i === 3) c.fillRect(32, 0, 133, 200 - i * 17)
    else {
      c.beginPath()
      for (const [x, y] of [
        [4, 40],
        [58, 0],
        [84, 24],
        [111, 0],
        [164, 42],
        [140, 87],
        [118, 68],
        [124, 208],
        [40, 208],
        [47, 68],
        [23, 90],
      ])
        c.lineTo(x, y)
      c.fill()
    }
    c.fillStyle = '#0003'
    for (let k = 0; k < 4; k++) c.fillRect(50 + 21 * k, 16, 6, 124)
    c.restore()
  }
  c.translate(0, 256)
  for (let i = 0; i < 80; i++) {
    const base = 146 + Math.floor(i / 20) * 243
    const x = base + 106 * Math.cos(i * 1.7),
      y = 42 + 137 * (0.5 + 0.5 * Math.sin(i * 9.3))
    c.strokeStyle = '#557651'
    c.lineWidth = 5
    c.beginPath()
    c.moveTo(base, 254)
    c.lineTo(x, y)
    c.stroke()
    c.fillStyle = ['#377960', '#64965d', '#89ba74', '#286555'][i % 4]
    c.beginPath()
    c.ellipse(x, y, 17, 46, (x - base) * 0.019, 0, Math.PI * 2)
    c.fill()
  }
  c.translate(0, 256)
  for (let i = 0; i < 4; i++) {
    c.save()
    c.translate(128 + 256 * i, 128)
    c.fillStyle = '#361c1f'
    c.fillRect(-48, -128, 96, 252)
    const glow = c.createRadialGradient(0, 0, 1, 0, 0, 116)
    glow.addColorStop(0, '#ffdf90')
    glow.addColorStop(0.68, '#ff8738')
    glow.addColorStop(1, '#b62116')
    c.fillStyle = glow
    c.beginPath()
    c.ellipse(0, 0, 91, 111, 0, 0, Math.PI * 2)
    c.fill()
    c.clip()
    c.fillStyle = '#4c061853'
    for (let j = -6; j <= 6; j++) c.fillRect(-95, j * 16, 190, 4)
    c.restore()
  }
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  return map
}

// Six locally printed bills. Keep a paper margin around each print for mip filtering.
export function noticeAtlas() {
  const canvas = document.createElement('canvas')
  canvas.width = 3 * 320
  canvas.height = 2 * 480
  const c = canvas.getContext('2d')!
  const prints = [
    ['SIDE B', 'VINYL SWAP', '23:00   /   STALL 08', '#bc402b'],
    ['LAST TRAIN', 'PLATFORM 04', '02:16   /   EAST LOOP', '#126280'],
    ['IRIS COURT', 'PLANT EXCHANGE', 'SUN   /   COURTYARD', '#684479'],
    ['NIGHT SET', 'ROOFTOP JAZZ', '00:30   /   DOOR 03', '#92304b'],
    ['TRACK 2', 'LINE REPAIRS', '01:10   /   BUS 06', '#b45326'],
    ['BLOOM', 'FLOWER MARKET', '05:00   /   GATE 02', '#28655a'],
  ]
  for (const [i, [title, event, when, ink]] of prints.entries()) {
    c.save()
    c.translate((i % 3) * 320, Math.floor(i / 3) * 480)
    c.fillStyle = '#e5d7b3'
    c.fillRect(0, 0, 320, 480)
    c.fillStyle = ink
    c.fillRect(12, 12, 296, 330)
    c.fillStyle = '#fff0c9'
    c.font = '900 49px Arial'
    c.fillText(title, 25, 78, 270)
    c.fillRect(25, 94, 270, 3)
    c.save()
    c.translate(160, 218)
    if (i % 3 === 0) {
      c.fillStyle = '#181530'
      c.beginPath()
      c.arc(0, 0, 104, 0, 2 * Math.PI)
      c.fill()
      c.strokeStyle = '#65506a'
      for (let r = 38; r < 103; r += 7) {
        c.beginPath()
        c.arc(0, 0, r, 0, 2 * Math.PI)
        c.stroke()
      }
      c.fillStyle = '#ffce70'
      c.beginPath()
      c.arc(0, 0, 33, 0, 2 * Math.PI)
      c.fill()
      c.fillStyle = ink
      c.fillRect(-5, -5, 10, 10)
    } else if (i % 3 === 1) {
      c.rotate(-0.42)
      for (let j = -1; j <= 1; j++) {
        c.fillRect(-92, j * 52 - 6, 184, 12)
        for (const x of [-75, 4, 75]) {
          c.beginPath()
          c.arc(x, j * 52, 14, 0, 2 * Math.PI)
          c.fill()
        }
      }
    } else {
      for (let j = 0; j < 8; j++) {
        c.rotate(Math.PI / 4)
        c.beginPath()
        c.ellipse(0, 65, 17, 41, 0, 0, Math.PI * 2)
        c.fill()
      }
    }
    c.restore()
    c.fillStyle = '#232037'
    c.font = 'bold 32px Arial'
    c.fillText(event, 19, 390, 280)
    c.font = 'bold 22px monospace'
    c.fillText(when, 20, 427, 280)
    for (let j = 0; j < 26; j++) c.fillRect(17 + 11 * j, 444, j % 3 ? 4 : 8, 21)
    // Tape catches the light over the rain-stained corners.
    c.fillStyle = '#e2d3a9ac'
    c.rotate(-0.09)
    c.fillRect(24, 9, 86, 24)
    c.fillRect(144, 464, 101, 24)
    c.restore()
  }
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  return map
}
