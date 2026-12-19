// Screen-printed fleet panels and stop information occupy the top of the motor atlas.

/** Each decal is a 512 by 160 tile, indexed by its negative model joint. */
export const panels = [
  'dispatch',
  'cargo',
  'taxi',
  'city',
  'rescue',
  'bus',
  'farm',
  'racing',
  'inspection',
  'warning',
  'access',
  'ticket',
  'stop',
  'transfer',
  'service',
  'courier',
] as const

/** Joint range below the animated parts and existing lens finishes. */
export const firstPanel = -30

/** Pixel height reserved above the destination and timetable rows. */
export const panelHeight = 640

/** Render the liveries using the same canvas as the route plates. */
export function paintFleet(c: CanvasRenderingContext2D) {
  const navy = '#101e30',
    ivory = '#fff0ca',
    gold = '#ffb75b',
    mint = '#67f3da',
    orange = '#f66a33'
  const specs = [
    ['NIGHT POST', 'P A R C E L   S E R V I C E', navy, gold],
    ['TIDELINE', 'P O R T   L O G I S T I C S', '#153644', mint],
    ['NIGHT CAB', 'M E T E R E D    /    24 H', navy, gold],
    ['CITY WORKS', 'S T R E E T   C A R E', '#183545', gold],
    ['RESCUE', 'E M E R G E N C Y   U N I T', '#ae291e', ivory],
    ['NORTHLINE', 'N I G H T   T R A N S I T', '#092b38', mint],
    ['GREENWAY', 'F R E S H   M A R K E T', '#194536', '#f3d77c'],
    ['RALLY  08', 'M O T O R   C L U B', ivory, navy],
    ['NWCU  0618', '4 5 G 1   /   H C', navy, ivory],
    ['KEEP CLEAR', 'L O A D I N G', gold, navy],
    ['ENTRANCE', 'L O W   F L O O R', navy, mint],
    ['TAP HERE', 'T R A V E L   C A R D', navy, gold],
    ['NIGHT SERVICE', 'B O A R D   A T   F R O N T', navy, ivory],
    ['CONNECTIONS', 'R 0 3    •    F 0 1', navy, mint],
    ['SERVICE', 'D E P O T   0 7', navy, ivory],
    ['EXPRESS', 'D E L I V E R Y', orange, navy],
  ]
  for (const [i, [title, subtitle, paper, accent]] of specs.entries()) {
    c.save()
    c.translate((i % 4) * 512, Math.floor(i / 4) * 160)
    c.fillStyle = paper
    c.fillRect(0, 0, 512, 160)
    c.strokeStyle = accent
    c.lineWidth = 3
    c.strokeRect(8, 8, 496, 144)
    c.fillStyle = accent
    c.lineWidth = 7
    c.lineJoin = 'round'
    c.save()
    c.translate(81, 80)
    switch (panels[i]) {
      case 'dispatch':
      case 'courier':
        c.strokeRect(-45, -32, 90, 64)
        c.beginPath()
        c.moveTo(-43, -30)
        c.lineTo(0, 6)
        c.lineTo(43, -30)
        c.stroke()
        break
      case 'taxi':
      case 'racing':
        for (let y = -2; y < 2; y++)
          for (let x = -2; x < 2; x++) if ((x + y) % 2 === 0) c.fillRect(22 * x, 22 * y, 22, 22)
        break
      case 'rescue':
        for (let j = 0; j < 3; j++) {
          c.fillRect(-11, -49, 22, 98)
          c.rotate(Math.PI / 3)
        }
        break
      case 'bus':
      case 'transfer':
      case 'stop':
        c.beginPath()
        c.roundRect(-36, -45, 72, 80, 12)
        c.stroke()
        c.fillRect(-25, -29, 50, 30)
        for (const x of [-23, 13]) {
          c.fillRect(x, 11, 10, 10)
          c.fillRect(x, 35, 10, 11)
        }
        break
      case 'ticket':
        for (let j = 0; j < 4; j++) {
          c.beginPath()
          c.arc(-33, 0, 17 + j * 19, -0.7, 0.7)
          c.stroke()
        }
        break
      case 'warning':
      case 'access':
        for (let j = -1; j <= 1; j++) {
          c.beginPath()
          c.moveTo(j * 29 - 15, -35)
          c.lineTo(j * 29 + 5, 0)
          c.lineTo(j * 29 - 15, 35)
          c.stroke()
        }
        break
      case 'cargo':
        for (let j = -1; j <= 1; j++) {
          c.beginPath()
          c.moveTo(-48, j * 27)
          c.bezierCurveTo(-12, j * 27 - 32, 12, j * 27 + 32, 48, j * 27)
          c.stroke()
        }
        break
      case 'inspection':
        for (let j = 0; j < 16; j++) c.fillRect(-47 + j * 6, -36, 2 + (j % 3), 72)
        break
      default:
        for (let j = 0; j < 9; j++) {
          c.rotate((2 * Math.PI) / 9)
          c.fillRect(-6, 13, 12, 33)
        }
    }
    c.restore()
    c.textAlign = 'center'
    c.font = '900 59px Arial'
    c.fillText(title, 309, 86, 340)
    c.font = 'bold 21px monospace'
    c.fillText(subtitle, 309, 125, 333)
    c.restore()
  }
}
