// District colours and the canvas atlases shared by street signs, awnings,
// laundry, foliage, lanterns and posted bills.

import * as T from 'three'

import { scenery } from '../core/config.ts'

export { boulevardSpacing as boulevard, district, lineAt, linePhase } from '../core/rail.ts'

/** Height in pixels of one row of the street atlas. */
const stripHeight = 256

/** Size in pixels of one posted bill in the notice atlas. */
const noticeWidth = 320
const noticeHeight = 480

/** Tint for district `area`, read from `scenery.blocks.district_colors`. */
export function localTint(area: number) {
  return new T.Color(scenery.blocks.district_colors[area])
}

/**
 * Four enamel neighbourhood signs, one per 256 px row. Lettering is drawn
 * once at load, so the names remain legible and consistent on both sides.
 */
function drawStreetSigns(context: CanvasRenderingContext2D) {
  const names = ['EMBER MARKET', 'NORTHLINE', 'IRIS COURT', 'NIGHT NOODLES']
  const backgrounds = ['#34151e', '#082438', '#211936', '#9e271a']
  const inks = ['#ffb26d', '#69f4ff', '#d2b3ff', '#ffe3a0']
  const captions = [
    '01    /    FOOD   +   RECORDS',
    '02    /    NIGHT   EXPRESS',
    '03    /    RESIDENCES',
    'OPEN    /    18:00   –   04:00',
  ]
  for (const [i, name] of names.entries()) {
    context.save()
    context.translate(0, stripHeight * i)
    context.fillStyle = backgrounds[i]
    context.fillRect(0, 0, 1024, stripHeight)
    context.strokeStyle = context.fillStyle = inks[i]
    context.lineWidth = 6
    context.strokeRect(20, 20, 984, 216)
    context.beginPath()
    context.arc(135, 128, 72, 0, Math.PI * 2)
    context.stroke()

    // Emblem: steam over a bowl (food), a speed mark (line) or a flower (court).
    const steaming = i === 0 || i === 3
    context.lineWidth = 10
    for (let j = -1; j <= 1; j++) {
      context.beginPath()
      if (steaming) {
        context.moveTo(135 + j * 25, 133)
        context.bezierCurveTo(164 + j * 25, 105, 112 + j * 25, 108, 135 + j * 25, 76)
      } else if (i === 1) {
        context.moveTo(91, 104 + j * 27)
        context.lineTo(165, 104 + j * 27)
        context.lineTo(184, 85 + j * 27)
      } else context.ellipse(135, 130, 16, 48, (j * Math.PI) / 3, 0, Math.PI * 2)
      context.stroke()
    }
    if (steaming) {
      context.beginPath()
      context.arc(135, 142, 43, 0, Math.PI)
      context.fill()
    }

    context.font = '900 90px Arial'
    context.fillText(name, 244, 143, 705)
    context.font = 'bold 33px monospace'
    context.fillText(captions[i], 250, 200)
    context.restore()
  }
}

/** Six fabric panels with a bowl emblem, hung from a common awning. */
function drawAwning(context: CanvasRenderingContext2D) {
  for (let i = 0; i < 6; i++) {
    context.fillStyle = i % 2 ? '#92232e' : '#ab3342'
    context.fillRect(i * 170 + 6, 0, 161, 230 - (i % 3) * 6)
    context.fillStyle = '#ffc880'
    context.fillRect(i * 170 + 6, 192, 161, 6)
    context.beginPath()
    context.arc(i * 170 + 86, 92, 45, 0, Math.PI)
    context.fill()
    for (let j = 0; j < 3; j++) context.fillRect(i * 170 + 67 + j * 17, 55, 6, 28)
  }
}

/** Shirt outline used by the even laundry items, in pixels. */
const shirt = [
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
]

/** Four laundry cutouts alternating shirts and towels, with shaded folds. */
function drawLaundry(context: CanvasRenderingContext2D) {
  for (const [i, color] of ['#cbd3e8', '#794255', '#346784', '#c1b39c'].entries()) {
    context.save()
    context.translate(44 + i * 241, 6)
    context.fillStyle = color
    if (i === 1 || i === 3) context.fillRect(32, 0, 133, 200 - i * 17)
    else {
      context.beginPath()
      for (const [x, y] of shirt) context.lineTo(x, y)
      context.fill()
    }
    context.fillStyle = '#0003'
    for (let fold = 0; fold < 4; fold++) context.fillRect(50 + 21 * fold, 16, 6, 124)
    context.restore()
  }
}

/** Four sprays of 20 leaves each, on stems rising from the bottom of the row. */
function drawFoliage(context: CanvasRenderingContext2D) {
  for (let i = 0; i < 80; i++) {
    const stemX = 146 + Math.floor(i / 20) * 243
    const x = stemX + 106 * Math.cos(i * 1.7),
      y = 42 + 137 * (0.5 + 0.5 * Math.sin(i * 9.3))
    context.strokeStyle = '#557651'
    context.lineWidth = 5
    context.beginPath()
    context.moveTo(stemX, 254)
    context.lineTo(x, y)
    context.stroke()
    context.fillStyle = ['#377960', '#64965d', '#89ba74', '#286555'][i % 4]
    context.beginPath()
    context.ellipse(x, y, 17, 46, (x - stemX) * 0.019, 0, Math.PI * 2)
    context.fill()
  }
}

/** Four glowing paper lanterns with ribs, each in a 256 px cell. */
function drawLanterns(context: CanvasRenderingContext2D) {
  for (let i = 0; i < 4; i++) {
    context.save()
    context.translate(128 + 256 * i, 128)
    context.fillStyle = '#361c1f'
    context.fillRect(-48, -128, 96, 252)
    const glow = context.createRadialGradient(0, 0, 1, 0, 0, 116)
    glow.addColorStop(0, '#ffdf90')
    glow.addColorStop(0.68, '#ff8738')
    glow.addColorStop(1, '#b62116')
    context.fillStyle = glow
    context.beginPath()
    context.ellipse(0, 0, 91, 111, 0, 0, Math.PI * 2)
    context.fill()
    context.clip()
    context.fillStyle = '#4c061853'
    for (let rib = -6; rib <= 6; rib++) context.fillRect(-95, rib * 16, 190, 4)
    context.restore()
  }
}

/**
 * Builds the 1024 x 2048 street atlas. Rows of 256 px from the top: four
 * neighbourhood signs, then the awning, laundry, foliage and lanterns.
 */
export function streetAtlas() {
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 2048
  const context = canvas.getContext('2d')!
  drawStreetSigns(context)
  const sections = [drawAwning, drawLaundry, drawFoliage, drawLanterns]
  for (const [row, draw] of sections.entries()) {
    context.save()
    context.translate(0, stripHeight * (4 + row))
    draw(context)
    context.restore()
  }
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  return map
}

/**
 * Draws the central motif of a bill: a record, a train line or a flower.
 * The line and flower inherit the cream title colour from the caller.
 */
function drawNoticeMotif(context: CanvasRenderingContext2D, index: number, ink: string) {
  context.save()
  context.translate(160, 218)
  if (index % 3 === 0) {
    context.fillStyle = '#181530'
    context.beginPath()
    context.arc(0, 0, 104, 0, 2 * Math.PI)
    context.fill()
    context.strokeStyle = '#65506a'
    for (let groove = 38; groove < 103; groove += 7) {
      context.beginPath()
      context.arc(0, 0, groove, 0, 2 * Math.PI)
      context.stroke()
    }
    context.fillStyle = '#ffce70'
    context.beginPath()
    context.arc(0, 0, 33, 0, 2 * Math.PI)
    context.fill()
    context.fillStyle = ink
    context.fillRect(-5, -5, 10, 10)
  } else if (index % 3 === 1) {
    context.rotate(-0.42)
    for (let j = -1; j <= 1; j++) {
      context.fillRect(-92, j * 52 - 6, 184, 12)
      for (const x of [-75, 4, 75]) {
        context.beginPath()
        context.arc(x, j * 52, 14, 0, 2 * Math.PI)
        context.fill()
      }
    }
  } else {
    for (let petal = 0; petal < 8; petal++) {
      context.rotate(Math.PI / 4)
      context.beginPath()
      context.ellipse(0, 65, 17, 41, 0, 0, Math.PI * 2)
      context.fill()
    }
  }
  context.restore()
}

/** Six locally printed bills in a 3 x 2 grid. Each print keeps a paper margin for mip filtering. */
export function noticeAtlas() {
  const canvas = document.createElement('canvas')
  canvas.width = 3 * noticeWidth
  canvas.height = 2 * noticeHeight
  const context = canvas.getContext('2d')!
  const prints = [
    ['SIDE B', 'VINYL SWAP', '23:00   /   STALL 08', '#bc402b'],
    ['LAST TRAIN', 'PLATFORM 04', '02:16   /   EAST LOOP', '#126280'],
    ['IRIS COURT', 'PLANT EXCHANGE', 'SUN   /   COURTYARD', '#684479'],
    ['NIGHT SET', 'ROOFTOP JAZZ', '00:30   /   DOOR 03', '#92304b'],
    ['TRACK 2', 'LINE REPAIRS', '01:10   /   BUS 06', '#b45326'],
    ['BLOOM', 'FLOWER MARKET', '05:00   /   GATE 02', '#28655a'],
  ]
  for (const [i, [title, event, when, ink]] of prints.entries()) {
    context.save()
    context.translate((i % 3) * noticeWidth, Math.floor(i / 3) * noticeHeight)
    context.fillStyle = '#e5d7b3'
    context.fillRect(0, 0, noticeWidth, noticeHeight)
    context.fillStyle = ink
    context.fillRect(12, 12, 296, 330)
    context.fillStyle = '#fff0c9'
    context.font = '900 49px Arial'
    context.fillText(title, 25, 78, 270)
    context.fillRect(25, 94, 270, 3)
    drawNoticeMotif(context, i, ink)

    // Event details and a barcode-like strip along the bottom margin.
    context.fillStyle = '#232037'
    context.font = 'bold 32px Arial'
    context.fillText(event, 19, 390, 280)
    context.font = 'bold 22px monospace'
    context.fillText(when, 20, 427, 280)
    for (let j = 0; j < 26; j++) context.fillRect(17 + 11 * j, 444, j % 3 ? 4 : 8, 21)

    // Tape catches the light over the rain-stained corners.
    context.fillStyle = '#e2d3a9ac'
    context.rotate(-0.09)
    context.fillRect(24, 9, 86, 24)
    context.fillRect(144, 464, 101, 24)
    context.restore()
  }
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  return map
}
