// Printed merchandise for the lower half of the laneway atlas, in 256-pixel squares.
const cream = '#f6e2ac',
  ink = '#131b2a',
  brass = '#e3b364',
  coral = '#e56546'
const colours = ['#195453', '#8d3c32', '#263c69', '#70502a']

/** Draw four editions per shop below the eight rows of signs. No runtime font downloads. */
export function drawStock(c: CanvasRenderingContext2D) {
  function rect(x: number, y: number, w: number, h: number, paint: string) {
    c.fillStyle = paint
    c.fillRect(x, y, w, h)
  }
  function circle(x: number, y: number, r: number, paint: string) {
    c.beginPath()
    c.arc(x, y, r, 0, 2 * Math.PI)
    c.fillStyle = paint
    c.fill()
  }
  function text(s: string, y: number, size: number, paint = cream, width = 222) {
    c.font = 'bold ' + size + 'px Georgia'
    c.textAlign = 'center'
    c.fillStyle = paint
    c.fillText(s, 128, y, width)
  }
  function border(pad: number, paint: string, line = 3) {
    c.lineWidth = line
    c.strokeStyle = paint
    c.strokeRect(pad, pad, 256 - 2 * pad, 256 - 2 * pad)
  }
  function parcel(i: number) {
    rect(0, 0, 256, 256, ['#aa784e', '#bb7f59', '#cba876', '#936447'][i])
    rect(103, 0, 42, 256, '#e5b87f')
    rect(0, 111, 256, 7, '#694331')
    rect(15, 23, 76, 62, cream)
    rect(19, 27, 68, 54, coral)
    for (const x of [36, 69]) {
      rect(x - 3, 39, 6, 31, cream)
      for (let j = 0; j < 10; j++) rect(x - j, 35 + j, 2 * j, 1, cream)
    }
    rect(135, 65, 104, 118, '#eee3c8')
    for (let j = 0; j < 12; j++) rect(144 + j * 7, 134, 2 + (j % 3), 36, ink)
    for (let j = 0; j < 6; j++) rect(144, 75 + j * 9, 82 - 7 * (j % 3), 4, ink)
    rect(0, 204, 256, 2, ink)
    text('NW  /  0' + (i + 1) + '   •   AIR MAIL', 235, 20, ink)
  }
  function label(i: number, tea: boolean) {
    const colour = colours[i]
    rect(0, 0, 256, 256, colour)
    border(10, brass, 5)
    border(19, cream, 2)
    circle(128, 78, 43, brass)
    circle(128, 78, 39, colour)
    c.save()
    c.translate(128, 78)
    for (let j = 0; j < (tea ? 7 : 12); j++) {
      c.rotate((Math.PI * 2) / (tea ? 7 : 12))
      c.beginPath()
      c.ellipse(0, 18, tea ? 6 : 2, 14, 0, 0, Math.PI * 2)
      c.fillStyle = cream
      c.fill()
    }
    c.restore()
    text(
      tea ? ['JASMINE', 'OOLONG', 'SENCHA', 'PEKOE'][i] : ['TIDAL', 'JETTY', 'REEF', 'PORT'][i],
      170,
      43,
      cream,
      195,
    )
    rect(63, 185, 130, 3, brass)
    text(tea ? 'L E A F   •   80 g' : 'S E R I E S   0' + (i + 1), 219, 19, brass)
  }
  function dial(i: number) {
    circle(128, 128, 124, brass)
    circle(128, 128, 116, ink)
    circle(128, 128, 111, '#eedbb4')
    for (let j = 0; j <= 40; j++) {
      const a = (j / 40 - 0.5) * 4.7
      c.save()
      c.translate(128, 128)
      c.rotate(a)
      const major = j % 5 === 0
      rect(major ? -2 : -1, -105, major ? 4 : 2, major ? 17 : 9, j > 32 ? coral : ink)
      c.restore()
      if (major) {
        c.fillStyle = ink
        c.font = 'bold 17px monospace'
        c.textAlign = 'center'
        c.fillText(String(j / 5), 128 + 74 * Math.sin(a), 134 - 74 * Math.cos(a))
      }
    }
    text('BAR', 177, 19, ink)
    text('CW • 0' + (i + 1), 202, 14, ink)
    c.save()
    c.translate(128, 128)
    c.rotate([-1.1, 0.78, -0.38, 1.45][i])
    rect(-3, -94, 6, 121, '#c8371c')
    c.restore()
    circle(128, 128, 13, ink)
    circle(128, 128, 6, brass)
  }
  function foliage(i: number) {
    // Curved paired blades with a lighter centre vein on transparent paper.
    for (let j = -3; j <= 3; j++) {
      c.save()
      c.translate(128, 252)
      c.rotate(j * (0.17 + i * 0.039))
      const h = 211 - 23 * Math.abs(j) + 20 * Math.sin(i + j * 7)
      rect(-2, -h, 4, h, '#93ad63')
      for (let k = 1; k <= 6; k++)
        for (const side of [-1, 1]) {
          const w = (7 - k) * 6 + 11
          c.save()
          c.translate(0, (-h * k) / 7)
          c.rotate(side * 0.93)
          c.fillStyle = ['#55986d', '#76ae61', '#2b7263', '#9ab667'][(k + j + i + 4) % 4]
          c.beginPath()
          c.moveTo(0, 0)
          c.quadraticCurveTo(23, -w * 0.6, 0, -w)
          c.quadraticCurveTo(-20, -w * 0.5, 0, 0)
          c.fill()
          rect(-1, -w * 0.9, 2, w * 0.9, '#d2cc7b')
          c.restore()
        }
      c.restore()
    }
  }
  function album(i: number) {
    circle(128, 128, 127, '#080d1a')
    for (let r = 44; r < 125; r += 3) {
      c.strokeStyle = r % 4 ? '#253144' : '#435169'
      c.lineWidth = 1
      c.beginPath()
      c.arc(128, 128, r, 0, Math.PI * 2)
      c.stroke()
    }
    circle(128, 128, 44, brass)
    circle(128, 128, 41, [coral, '#0f958f', '#aa4471', '#8664b8'][i])
    text('SIDE ' + (i % 2 ? 'B' : 'A'), 117, 15, cream, 61)
    text('33 RPM', 150, 11)
    circle(128, 128, 5, ink)
  }
  function locker(i: number) {
    rect(0, 0, 256, 256, ['#597980', '#9a5835', '#52688a', '#a38856'][i])
    border(7, ink)
    border(11, '#beaf90', 1)
    rect(73, 40, 110, 46, ink)
    // Three numbered plates fit in the recess. Select one when the door is instanced.
    for (let n = 0; n < 3; n++) {
      c.save()
      c.translate(128, 52 + n * 15)
      c.scale(1, 0.36)
      c.translate(-128, 0)
      text('L – ' + String(i + 1 + 4 * n).padStart(2, '0'), 0, 30, cream, 96)
      c.restore()
    }
    for (let j = 0; j < 4; j++) {
      rect(52, 168 + j * 14, 148, 7, ink)
      rect(52, 175 + j * 14, 148, 2, brass)
    }
    for (const x of [19, 232]) for (const y of [21, 235]) circle(x, y, 4, cream)
  }
  function book(i: number) {
    rect(0, 0, 256, 256, colours[i])
    border(10, brass)
    border(20, brass, 2)
    for (const y of [42, 205, 215]) rect(16, y, 224, 4, brass)
    c.save()
    c.translate(128, 122)
    c.rotate(-Math.PI / 2)
    c.scale(1, 2.9)
    c.translate(-128, 0)
    text(['THE ISLES', 'ATLAS', 'NOCTURNE', 'ORCHIDS'][i], 10, 30, cream, 136)
    c.restore()
    text('V O L    ' + (i + 1), 239, 18, cream, 152)
  }
  for (let i = 0; i < 4; i++)
    for (let ward = 0; ward < 8; ward++) {
      c.save()
      c.translate(ward * 256, 1024 + i * 256)
      c.beginPath()
      c.rect(0, 0, 256, 256)
      c.clip()
      switch (ward) {
        case 0:
          parcel(i)
          break
        case 1:
        case 7:
          label(i, ward === 1)
          break
        case 2:
          dial(i)
          break
        case 3:
          foliage(i)
          break
        case 4:
          album(i)
          break
        case 5:
          locker(i)
          break
        case 6:
          book(i)
          break
      }
      c.restore()
    }
}
