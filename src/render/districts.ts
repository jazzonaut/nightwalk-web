import * as T from 'three'
import { scenery, worldgen } from '../core/config.ts'

export const boulevard = worldgen.roads.major_spacing
// Stagger trains on parallel lines by a fixed number of metres per world metre.
export const linePhase = 0.32
// Every second north-south boulevard carries the night line. The market
// follows the cross streets. The sheltered interior blocks are residential.
export const lineAt = (x: number) =>
  boulevard * (1 + 2 * Math.round((x - boulevard) / (2 * boulevard)))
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
