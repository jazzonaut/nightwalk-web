// Enamel wayfinding panels and a continuous ceramic skyline for the hill passages.
import { CanvasTexture, SRGBColorSpace } from 'three'

/** Eight equal horizontal atlas strips, with artwork in local panel coordinates. */
export function underpassAtlas() {
  const canvas = document.createElement('canvas')
  canvas.width = 2048
  canvas.height = 2048
  const c = canvas.getContext('2d')!
  function rect(x: number, y: number, w: number, h: number, color: string) {
    c.fillStyle = color
    c.fillRect(x, y, w, h)
  }
  function text(label: string, x: number, y: number, size: number, color: string) {
    c.font = 'bold ' + size + 'px Arial'
    c.fillStyle = color
    c.textAlign = 'center'
    c.fillText(label, x, y, 1120)
  }
  const cream = '#ffe5ad',
    mint = '#84f6ed',
    gold = '#e5a450',
    ink = '#0b1926'
  for (const [i, name] of [
    'NORTHLIGHT',
    'CINDER',
    'LANTERN',
    'NORTHLIGHT',
    'CINDER',
    'LANTERN',
  ].entries()) {
    const accent = [mint, '#ffc177', '#f8a8b8'][i % 3]
    c.save()
    c.translate(0, i * 256)
    rect(0, 0, 2048, 256, ink)
    for (const y of [15, 234]) rect(20, y, 2008, 7, gold)
    for (const x of [154, 1894]) {
      c.strokeStyle = accent
      c.lineWidth = 11
      for (const radius of [59, 82]) {
        c.beginPath()
        c.arc(x, 153, radius, Math.PI, 2 * Math.PI)
        c.stroke()
      }
      for (let k = 0; k < 3; k++) rect(x - 87 + k * 29, 170 + k * 15, 174 - k * 58, 7, accent)
    }
    text(name + (i < 3 ? '   TUNNEL' : '   ARCADE'), 1024, 176, 139, cream)
    for (const x of [352, 1696]) {
      if (i >= 3) {
        text('✦', x, 170, 114, accent)
        continue
      }
      rect(x - 72, 49, 144, 157, '#13463e')
      c.strokeStyle = mint
      c.lineWidth = 15
      c.beginPath()
      c.moveTo(x, 76)
      c.lineTo(x, 167)
      c.moveTo(x - 43, 129)
      c.lineTo(x, 169)
      c.lineTo(x + 43, 129)
      c.stroke()
    }
    c.restore()
  }
  // Tile frieze with a rising moon, three layers of hills, lit windows.
  c.translate(0, 1536)
  rect(0, 0, 2048, 256, '#326275')
  c.fillStyle = cream
  c.beginPath()
  c.arc(1440, 99, 68, 0, 2 * Math.PI)
  c.fill()
  for (let k = 0; k < 3; k++)
    for (let x = 0; x < 2048; x += 4) {
      const y = 94 + k * 36 + 30 * Math.cos(x * 0.008 + 2 * k) + 14 * Math.sin(x * 0.021 + k)
      rect(x, y, 4, 256 - y, ['#579596', '#306674', '#183953'][k])
    }
  for (let i = 0; i < 64; i++) {
    const x = i * 32,
      h = 22 + Math.floor((Math.sin(i * 37) + 1) * 33 + 50 * (1 + Math.cos(i * 0.41)))
    rect(x, 248 - h, 33, h, ink)
    if (i % 5 === 0) rect(x + 13, 221 - h, 5, 32, ink)
    for (let j = 0; j < h - 12; j += 12)
      for (let k = 0; k < 3; k++)
        if (Math.sin(i * 171 + j * 3 + k * 13) > 0.26)
          rect(x + 3 + k * 10, 255 - h + j, 6, 6, (i + j) % 3 ? gold : mint)
  }
  for (const y of [4, 244]) rect(0, y, 2048, 8, gold)
  // Alternate a high railway and the skyline across the two sides of the bore.
  c.translate(0, 256)
  rect(0, 0, 2048, 256, '#233c55')
  for (let i = 0; i < 100; i++) rect((i * 97) % 2048, 16 + ((i * 197) % 128), 3, 3, cream)
  for (let i = 0; i < 2048; i += 4) {
    const y = 114 + 42 * Math.sin(i * 0.012) + 20 * Math.sin(i * 0.031)
    rect(i, y, 4, 256 - y, '#44757c')
  }
  rect(0, 160, 2048, 96, ink)
  for (let x = 0; x < 2048; x += 256) {
    c.fillStyle = '#25475c'
    c.beginPath()
    c.arc(x + 128, 267, 95, Math.PI, 2 * Math.PI)
    c.fill()
  }
  for (let x = 270; x < 1800; x += 300) {
    rect(x, 103, 288, 54, '#bd6743')
    rect(x, 98, 288, 6, cream)
    rect(x, 143, 288, 6, gold)
    for (let i = 0; i < 11; i++) rect(x + 10 + 24 * i, 111, 18, 22, i % 3 ? cream : mint)
  }
  for (const y of [4, 244]) rect(0, y, 2048, 8, gold)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  return texture
}
