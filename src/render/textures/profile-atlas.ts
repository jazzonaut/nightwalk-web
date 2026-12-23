// Side profiles for backlit figures. Red stores coverage, green warm light
// on skin and hair, blue cooler light on outerwear. Black is clear glass.
import * as T from 'three'
import { drawHomes } from './window-life.ts'

/** Four 256 px portraits in one row. The ear is about 0.24 m below the top. */
export function profileAtlas() {
  const canvas = document.createElement('canvas')
  canvas.width = 1536
  canvas.height = 1792
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = 'black'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  const shape = (fill: string | CanvasGradient, outline: string) => {
    ctx.fillStyle = fill
    ctx.fill(new Path2D(outline))
  }
  const shade = (x: number, y: number, dx: number, dy: number, colors: string[]) => {
    const g = ctx.createLinearGradient(x, y, dx, dy)
    colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color))
    return g
  }
  for (let i = 0; i < 4; i++) {
    ctx.save()
    ctx.translate(i * 256, 0)
    // A sloping nape under the hair, with the jaw clear of the collar.
    shape('#ff1900', 'M111 72 L152 86 Q142 108 157 133 L95 132 Q118 109 111 72')
    ctx.save()
    ctx.translate(130, 82)
    ctx.rotate([0.09, 0.34, -0.08, 0.22][i])
    ctx.scale([1, 0.93, 1.04, 0.96][i], 1)
    ctx.translate(-130, -82)
    const face = shade(124, 89, 163, 59, ['#ff2000', '#ff5100', '#ff9600', '#ffed00'])
    shape(
      face,
      'M106 82 C84 47 115 21 142 32 Q163 37 163 60 L165 65 L163 70 L171 81 Q172 84 165 84 L166 88 L163 90 L165 92 L162 95 Q164 104 158 104 L146 102 Q123 97 106 82',
    )
    shape(
      '#ff4800',
      'M154 66 Q159 63 164 66 L162 71 L156 74 L161 69 Z M158 86 L165 88 L159 90 L151 90 Z',
    )
    shape('#ff3400', 'M122 73 Q135 97 159 101 Q142 104 130 96 L120 89Z')
    const hair = shade(129, 27, 113, 68, ['#ff720d', '#ff250b', '#ff0b06', '#ff0603'])
    const cuts = [
      'M99 85 L94 75 L94 60 L91 63 Q90 43 107 36 L100 35 L116 29 L113 26 L126 27 L130 23 L145 26 Q158 28 169 42 L163 39 Q167 45 164 51 L152 47 L151 56 L145 60 L144 74 L140 75 Q134 64 127 74 L124 86 L118 92 L116 98 L105 95Z',
      'M105 117 Q100 101 93 94 Q82 77 91 58 Q97 31 128 27 Q162 24 166 56 L161 50 L153 55 L146 54 Q142 66 128 73 Q117 85 121 114 L115 108 L116 123Z',
      'M102 91 Q92 87 94 76 Q87 72 91 62 Q85 54 94 48 Q90 39 102 37 Q100 28 113 30 Q117 20 127 26 Q136 19 142 25 Q152 20 156 29 Q171 27 168 39 Q176 43 165 51 L153 50 Q150 64 145 67 L145 78 L141 80 L132 75 L125 83 L119 97 L109 95Z',
      'M89 131 Q84 111 91 91 Q83 56 102 40 Q126 17 153 35 Q172 45 170 67 L163 58 L164 65 L158 63 L151 51 Q148 75 143 87 Q137 105 150 125 L142 120 L145 133 L128 122 L133 134 L107 128 L98 136 L100 121Z',
    ]
    shape(hair, cuts[i])
    if (i === 1) {
      shape('#ff1007', 'M98 59 Q77 43 72 67 Q65 92 96 83 L105 74 Z')
      shape('#ff0a08', 'M100 76 Q78 83 89 107 L86 100 Q81 114 91 134 Q76 120 77 94 Q77 79 95 68Z')
    }
    if (i === 2)
      shape(
        '#ff1a08',
        'M140 72 L146 81 L151 89 L163 87 L162 95 L165 104 L159 112 L145 109 Q132 102 129 87Z',
      )
    if (i !== 3)
      shape('#ff5009', 'M140 77 Q129 64 128 78 Q131 90 136 85 L137 80 L134 82 Q131 72 140 77')
    ctx.restore()

    // Jacket, turned collar and the near sleeve overlap the lower neck.
    const coat = shade(90, 121, 141, 233, ['#ff187c', '#ff0338', '#ff0016', '#ff000b'])
    shape(
      coat,
      'M63 256 L67 209 Q64 168 81 143 L103 126 L145 121 Q160 129 164 149 L178 183 L174 192 L183 256Z',
    )
    if (i === 1 || i === 3)
      shape(
        '#ff1043',
        'M81 150 L72 129 L84 109 Q112 116 145 109 L154 118 L150 129 L164 153 L144 144 L121 151Z',
      )
    else
      shape(
        '#ff173d',
        'M86 135 L99 104 Q112 109 135 113 L140 126 L148 115 L158 127 L161 143 L135 131Z',
      )
    shape('#ff0819', 'M87 143 Q107 126 132 130 L151 148 L134 142 L144 167 Q111 134 87 143')
    shape(
      shade(94, 147, 131, 200, ['#ff1167', '#ff0021', '#ff0008']),
      'M83 256 L78 181 Q74 144 102 141 Q126 136 137 170 L149 206 L143 211 L152 222 L196 238 L204 256Z',
    )
    shape('#ff0435', 'M110 205 L147 197 L130 205 L148 212 L118 207 L138 220Z')
    ctx.restore()
  }
  drawHomes(ctx)
  return new T.CanvasTexture(canvas)
}
