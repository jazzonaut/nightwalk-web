// Silhouette animation below the portrait strip. Red is opacity, green catches
// lamplight, blue catches screen light. Reuse the wall's existing sampler.

/** Paint 16 looping poses per routine into eight rows of 192 px tiles. */
export function drawHomes(ctx: CanvasRenderingContext2D) {
  const portraits = document.createElement('canvas')
  portraits.width = 1024
  portraits.height = 256
  portraits.getContext('2d')!.drawImage(ctx.canvas, 0, 0)
  const dark = '#ff0207',
    edge = '#ff3411',
    gold = '#ffdc47',
    blue = '#ff25ec'
  function path(d: string, fill = dark) {
    ctx.fillStyle = fill
    ctx.fill(new Path2D(d))
  }
  function line(d: string, width: number, color = dark) {
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.lineCap = 'round'
    ctx.stroke(new Path2D(d))
  }
  function box(x: number, y: number, w: number, h: number, color = dark) {
    ctx.fillStyle = color
    ctx.fillRect(x, y, w, h)
  }
  function bust(x: number, y: number, id: number, mirror = false) {
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(mirror ? -1 : 1, 1)
    // The original portraits sit on black. Lighten preserves the arms behind them.
    ctx.globalCompositeOperation = 'lighten'
    ctx.drawImage(portraits, id * 256, 0, 256, 256, -42, -26, 84, 84)
    ctx.restore()
  }
  function piano(t: number) {
    const nod = 3 * Math.sin(t)
    box(34, 150, 57, 6)
    box(40, 154, 5, 38)
    box(82, 154, 5, 38)
    path('M54 109 Q43 129 47 146 L89 150 L106 192 H118 L107 134 Q100 128 76 126 L74 103Z')
    bust(63 + nod, 78 + nod, 1)
    box(137, 82, 55, 110)
    box(110, 119, 42, 8)
    box(111, 116, 26, 3, gold)
    box(132, 79, 60, 4)
    path('M125 95 L138 92 L134 111 L119 114Z', gold)
    for (let i = 0; i < 4; i++) line(`M125 ${98 + i * 4} l8 -2`, 1, edge)
    for (const side of [-1, 1]) {
      const hand = 114 + side * 5 + Math.sin(t * 2) * 4,
        h = 113 + side * 2 * Math.cos(t * 3)
      line(`M${65 + nod} 104 L${78 + side * 6} 121 L${hand} ${h}`, 9)
      line(`M${hand - 3} ${h - 4} l7 1 l4 4`, 2, edge)
    }
    box(158, 55, 2, 24)
    path('M149 44 H168 L174 61 H142Z', gold)
    line('M144 61 H173', 2, edge)
  }
  function dance(t: number) {
    const sway = 7 * Math.sin(t),
      rise = 3 * Math.cos(t * 2)
    ctx.translate(sway, rise)
    path('M46 96 L77 96 L85 138 L81 197 H68 L62 151 L49 197 H36Z')
    bust(62 + 3 * Math.sin(t), 53, 0)
    path(`M112 97 H139 Q139 123 ${162 - sway} 168 Q126 180 91 169 Q112 130 112 97Z`)
    line('M114 166 L109 198 M134 168 L142 198', 10)
    bust(123 - 3 * Math.sin(t), 62, 3, true)
    const hand = 89 + 5 * Math.cos(t),
      y = 68 + 5 * Math.sin(t)
    line(`M60 81 Q67 118 ${hand} ${y} M${hand} ${y} Q119 107 126 86`, 10)
    line(`M${hand - 4} ${y - 4} l6 -2 l3 5`, 3, edge)
    line('M57 89 Q78 115 131 107', 9)
    line('M76 104 Q102 111 126 107 M132 121 L144 163', 2, edge)
  }
  function supper(t: number) {
    const lift = Math.pow(0.5 + 0.5 * Math.cos(t), 3)
    const x = 117 - 25 * lift + 5 * Math.sin(t * 2),
      y = 93 - 22 * lift
    bust(59 + 5 * lift, 59 + 5 * lift, 2)
    path('M42 96 H75 L88 149 H34Z')
    path('M65 80 L78 99 L76 110 L90 143 H71 L68 106Z', edge)
    line(`M${x - 12} ${y - 10} L${x + 11 - 33 * lift} ${y + 31 - 31 * lift}`, 3, edge)
    line(`M57 90 Q63 139 ${x} ${y}`, 11)
    box(0, 138, 192, 54)
    line('M0 137 H192', 2, gold)
    path('M102 114 H154 L149 138 H108Z')
    line('M150 119 L169 114 M98 114 H156', 3)
    line('M107 117 L111 133', 2, edge)
    for (const h of [124, 119, 114]) path(`M8 ${h} h31 q-16 25 -31 0`)
    for (let i = 0; i < 3; i++) {
      const a = 118 + i * 9
      line(`M${a} 111 q${6 * Math.cos(t + i)} -8 0 -16 t0 -13`, 1.5, 'rgba(255,230,130,.4)')
    }
  }
  function television(t: number) {
    box(0, 140, 192, 52)
    box(111, 82, 75, 56)
    box(116, 87, 58, 43, blue)
    line('M145 83 L117 51 M145 83 L157 60', 2)
    box(178, 92, 4, 4, gold)
    // A viewer curled under a blanket, mug in hand.
    bust(53 + 2 * Math.sin(t), 96, 0)
    path('M0 117 Q25 104 52 132 Q84 111 107 145 V192 H0Z')
    line('M24 128 Q58 135 75 169 M59 137 Q93 123 99 147', 3, '#ff0c30')
    const sip = 12 * Math.pow(0.5 + 0.5 * Math.cos(t), 4)
    line(`M46 139 L${86 - sip} ${124 - sip}`, 10)
    box(81 - sip, 109 - sip, 14, 16, edge)
    line(`M${82 - sip} ${109 - sip} h13`, 2, gold)
  }
  for (const [row, draw] of [piano, dance, supper, television].entries()) {
    for (let frame = 0; frame < 16; frame++) {
      const tile = row * 16 + frame
      ctx.save()
      ctx.translate((tile % 8) * 192, 256 + Math.floor(tile / 8) * 192)
      ctx.beginPath()
      ctx.rect(0, 0, 192, 192)
      ctx.clip()
      draw((frame * Math.PI) / 8)
      ctx.restore()
    }
  }
}
