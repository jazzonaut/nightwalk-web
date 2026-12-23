// Fan Vault II. Sweep the Blender meridian into the outward S30 terminal elevations.
import {
  BufferGeometry,
  Float32BufferAttribute,
  Matrix4,
  Vector3,
  TubeGeometry,
  CatmullRomCurve3,
} from 'three'
import {
  fanLayout,
  fanBrace,
  fanKit,
  fanProfile,
  courtKit,
  vaultHeight,
  type Court,
} from '../../core/sky-courts.ts'
import { Metalwork, sides, type Point } from '../metalwork.ts'
import { bronze, lacquer, opal } from './moonport-fixtures.ts'

const stone = -35
const zero: Point = [0, 0, 0],
  unit: Point = [1, 1, 1]
type SurfacePoint = [number, number, number, number, number]

// Parameter coordinates travel with the casting, including across the return at each end.
function sheet(
  m: Metalwork,
  cols: number,
  rows: number,
  finish: number,
  point: (u: number, v: number) => SurfacePoint,
) {
  const pos = [],
    grid = [],
    index = []
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= cols; i++) {
      const [x, y, z, u, v] = point(i / cols, j / rows)
      pos.push(x, y, z)
      grid.push(u, v)
      if (j && i) {
        const d = j * (cols + 1) + i,
          a = d - cols - 2
        index.push(a, a + 1, d, a, d, d - 1)
      }
    }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(pos, 3))
  g.setAttribute('roomGrid', new Float32BufferAttribute(grid, 2))
  g.setIndex(index)
  g.computeVertexNormals()
  m.part(g, zero, unit, finish)
}

function trim(m: Metalwork, points: Point[], r: number, finish: number) {
  const path = new CatmullRomCurve3(points.map((p) => new Vector3(...p)))
  m.part(new TubeGeometry(path, points.length - 1, r, 4), zero, unit, finish)
}

function lantern(
  m: Metalwork,
  c: Court,
  z: number,
  { x, central, scale }: ReturnType<typeof fanLayout>[number],
) {
  const s = Math.sign(z)
  const { r: radius, eave, cap, floors, base } = fanProfile(c, central, 1)
  const r = radius * scale
  const angle = (u: number) => (u - 0.5) * Math.PI
  const arc = (u: number, radius: number, y: number): Point => [
    x + s * radius * Math.sin(angle(u)),
    y,
    z + s * radius * Math.cos(angle(u)),
  ]
  const section = (u: number, t: number, out = 0): Point => {
    const p = fanProfile(c, central, t)
    return arc(u, p.r * scale + out, p.y)
  }
  // Twenty raised petals with six horizontal courses, the lower five backlit at centre.
  const courses = [0, 0.126, 0.25, 0.382, 0.504, 0.632, 1]
  const course = (v: number) => {
    const j = Math.min(5, Math.floor(v * 6))
    return courses[j] + (v * 6 - j) * (courses[j + 1] - courses[j])
  }
  sheet(m, 60, 18, -52, (u, v) => {
    return [
      ...section(u, course(v), 0.026 * Math.abs(Math.sin(u * 20 * Math.PI))),
      20 * u - 10,
      v * 6,
    ]
  })
  // Bow the return towards the station. Its end points are shared with
  // the boulevard semicircle, including the flared throat and roof.
  const rear = (u: number, radius: number, y: number, relief = 0): Point => {
    const a = 1 - 2 * u
    return [x + s * a * radius, y, z - s * (radius * fanKit.returnRatio + relief) * (1 - a * a)]
  }
  const petal = (u: number, t: number, out = 0): Point => {
    const p = fanProfile(c, central, t)
    return rear(u, p.r * scale, p.y, out)
  }
  sheet(m, 36, 18, -52, (u, v) => [
    ...petal(u, course(v), 0.032 * Math.abs(Math.sin(u * 12 * Math.PI))),
    12 * u - 6,
    v * 6,
  ])
  for (let i = 1; i < 12; i++) {
    trim(
      m,
      Array.from({ length: 19 }, (_, j) => petal(i / 12, course(j / 18), 0.065)),
      i % 3 === 0 ? 0.054 : 0.031,
      bronze,
    )
  }
  for (const t of [0.126, 0.382, 0.632])
    trim(
      m,
      Array.from({ length: 25 }, (_, i) => petal(i / 24, t, 0.058)),
      0.032,
      bronze,
    )
  for (let i = 0; i <= 20; i += 2) {
    const pts = Array.from({ length: 13 }, (_, j) => section(i / 20, j / 12, 0.04))
    trim(m, pts, i % 10 === 0 ? 0.073 : 0.044, bronze)
  }
  for (const t of [0.126, 0.382, 0.632]) {
    trim(
      m,
      Array.from({ length: 31 }, (_, i) => section(i / 30, t, 0.035)),
      0.032,
      bronze,
    )
  }
  const rooms = Math.round((central ? 8 : 7) * scale)
  const band = (y: number, h: number, out: number, finish: number) => {
    // Adjacent drums have only 160 mm between them. Ease projecting
    // courses back into the jambs instead of crossing the next drum.
    const radius = r + out
    const edge = (u: number) =>
      radius - Math.max(0, out - 0.065) * Math.abs(Math.sin(angle(u))) ** 12
    sheet(m, 32, 1, finish, (u, v) => [...arc(u, edge(u), y + h * (v - 0.5)), 0, 0])
    for (const b of sides) {
      sheet(m, 32, 1, finish, (u, v) => [
        ...arc(u, edge(u) - (b > 0 ? v : 1 - v) * (y >= cap ? radius : 0.47), y + (b * h) / 2),
        0,
        0,
      ])
    }
    const lip = Math.max(0, out) * 0.7
    sheet(m, 16, 1, finish, (u, v) => [
      ...rear(u, Math.min(radius, r + 0.065), y + h * (v - 0.5), lip),
      0,
      0,
    ])
    for (const b of sides)
      sheet(m, 16, 1, finish, (u, v) => {
        const q = b > 0 ? 1 - v : v
        const p = rear(u, Math.min(radius, r + 0.065), y + (b * h) / 2, lip)
        return [p[0], p[1], z + (p[2] - z) * q, 0, 0]
      })
  }
  for (let floor = 0; floor < floors; floor++) {
    const y = eave + floor * fanKit.room
    const lo = y + 0.64,
      hi = y + fanKit.room - 0.18
    sheet(m, rooms * 6, 1, -53, (u, v) => [...arc(u, r, lo + v * (hi - lo)), rooms * u, v])
    band(y + 0.26, 0.74, 0.19, stone)
    band(y - 0.09, 0.074, 0.23, bronze)
    band(y + 0.62, 0.082, 0.22, bronze)
    band(hi + 0.045, 0.14, 0.12, lacquer)
    for (let i = 0; i <= rooms * 2; i++) {
      const u = i / (2 * rooms),
        main = i % 2 === 0
      // End jambs turn the corner. Keep the stone and its applied bead
      // inside this drum's half of the joint on both window courses.
      if (i === 0 || i === rooms * 2) {
        m.box(arc(u, r - 0.065, (lo + hi) / 2), [0.26, hi - lo + 0.05, 0.19], stone, 0, angle(u))
        m.box(arc(u, r + 0.046, (lo + hi) / 2), [0.052, hi - lo, 0.035], bronze, 0, angle(u))
        continue
      }
      m.box(
        arc(u, r + 0.046, (lo + hi) / 2),
        [main ? 0.26 : 0.058, hi - lo + 0.05, main ? 0.3 : 0.105],
        main ? stone : bronze,
        0,
        angle(u),
      )
      if (main)
        m.box(arc(u, r + 0.204, (lo + hi) / 2), [0.052, hi - lo, 0.035], bronze, 0, angle(u))
    }
    trim(
      m,
      Array.from({ length: rooms * 6 + 1 }, (_, i) => arc(i / (rooms * 6), r + 0.064, hi - 0.52)),
      0.041,
      bronze,
    )
    const bays = Math.round(rooms * 0.65)
    sheet(m, bays * 4, 1, -53, (u, v) => [...rear(u, r, lo + v * (hi - lo)), bays * u, v])
    for (let i = 1; i < 2 * bays; i++) {
      const u = i / (2 * bays)
      const [px, py, pz] = rear(u, r, (lo + hi) / 2)
      if (i % 2 === 0) m.box([px, py, pz - s * 0.052], [0.22, hi - lo + 0.05, 0.19], stone)
      m.box([px, py, pz - s * (i % 2 ? 0.046 : 0.157)], [0.05, hi - lo, 0.063], bronze)
    }
    trim(
      m,
      Array.from({ length: 25 }, (_, j) => rear(j / 24, r, hi - 0.52, 0.075)),
      0.038,
      bronze,
    )
  }
  band(cap - 0.12, 0.31, 0.21, stone)
  band(cap + 0.044, 0.055, 0.26, bronze)
  band(cap + 0.13, 0.116, -0.16, lacquer)
  // Copper roof seams follow the same angles as the reading-room piers.
  for (let i = 0; i <= rooms; i++) {
    const a = angle(i / rooms)
    m.box(arc(i / rooms, r * 0.47, cap + 0.197), [0.068, 0.057, r * 0.88], bronze, 0, a)
  }
  trim(
    m,
    Array.from({ length: 33 }, (_, i) => arc(i / 32, r * 0.72, cap + 0.208)),
    0.043,
    bronze,
  )
  m.box([x, cap + 0.24, z + s * 0.24], [r * 0.86, 0.166, 0.67], stone)
  for (const a of sides)
    m.box([x + a * r * 0.32, cap + 0.32, z + s * 0.24], [0.49, 0.051, 0.47], bronze)
  // Stepped fluted shoe bridges the enamel throat to the suspended lintel.
  for (const [h, rad, finish] of [
    [-0.19, 1.08, stone],
    [-0.04, 0.97, bronze],
    [0.044, 0.88, lacquer],
  ]) {
    sheet(m, 24, 1, finish, (t, v) => [
      ...arc(t, scale * (rad - 0.13 * v), base + h + 0.16 * v),
      0,
      0,
    ])
    sheet(m, 16, 1, finish, (u, v) => [
      ...rear(u, scale * (rad - 0.13 * v), base + h + 0.16 * v),
      0,
      0,
    ])
  }
}

// Pair the soffit ribs into window bays. Fit complete rectangular panes
// below the lowest point of the curved vault over each bay.
const ribPitch = 0.722

function stationWindows(m: Metalwork, c: Court, back: number) {
  const s = Math.sign(back)
  const sill = c.market - 3.19
  const width = 2 * ribPitch
  const face = back - s * 0.075
  m.box([0, sill - 0.115, face], [18.38, 0.22, 0.21], lacquer)
  m.box([0, sill - 0.045, face - s * 0.119], [18.32, 0.055, 0.05], bronze)
  for (let i = -6; i < 6; i++) {
    const x = (i + 0.5) * width
    const head = vaultHeight(c, Math.abs(x) + width / 2) - 0.33
    const height = head - sill
    // At the springing the remaining wedge is solid masonry.
    if (height < 0.78) continue
    const mid = sill + height / 2
    sheet(m, 1, 1, -53, (u, v) => [
      x + s * (0.5 - u) * (width - 0.16),
      sill + height * v,
      face,
      i + 6 + u,
      v,
    ])
    m.box([x, head + 0.031, face], [width - 0.04, 0.11, 0.14], lacquer)
    m.box([x, head - 0.016, face - s * 0.082], [width - 0.06, 0.04, 0.036], bronze)
    for (const a of sides) {
      const jamb = x + a * (width / 2 - 0.048)
      m.box([jamb, mid, face], [0.094, height + 0.06, 0.15], lacquer)
      m.box([jamb, mid, face - s * 0.083], [0.028, height, 0.031], bronze)
    }
  }
}

function suspendedRooms(m: Metalwork, c: Court, z: number) {
  const s = Math.sign(z),
    y = c.market
  const back = s * (c.reach + courtKit.half)
  m.box([0, y - 1.6, (z + back) / 2], [18.38, 3.8, Math.abs(z - back) + 0.03], stone)
  stationWindows(m, c, back)
  // Ribbed soffit under the inhabited bridge. The centre stays clear of the arch.
  for (let i = -12; i <= 12; i++) {
    const x = i * ribPitch,
      depth = Math.abs(z - back)
    m.box([x, y - 3.54, (z + back) / 2], [0.13, 0.14, depth], bronze)
    if (i % 3 === 0) m.box([x, y - 3.62, (z + back) / 2], [0.094, 0.035, depth * 0.72], opal)
  }
  for (const i of [-1, 0, 1]) {
    const x = i * 6.08
    // Convex bronze-framed mezzanine bays pick up the three-car silhouette.
    const front = (u: number, h: number, out = 0): Point => [
      x + s * (u - 0.5) * 6.02,
      h,
      z + s * (1.46 + 0.47 * Math.sin(u * Math.PI) + out),
    ]
    sheet(m, 24, 1, -54, (u, v) => [...front(u, y - 3.04 + v * 2.35), 5 * u, v])
    for (let j = 0; j <= 10; j++) {
      const u = j / 10
      m.box(front(u, y - 1.86, 0.047), [j % 2 ? 0.052 : 0.096, 2.46, 0.13], bronze)
    }
    for (const h of [-3.34, -3.07, -1.23, -0.64, -0.39]) {
      const heavy = h === -3.34 || h === -0.39
      trim(
        m,
        Array.from({ length: 25 }, (_, j) => front(j / 24, y + h, 0.081)),
        heavy ? 0.21 : 0.045,
        heavy ? lacquer : bronze,
      )
      if (heavy) {
        sheet(m, 24, 1, stone, (u, v) => {
          const p = front(u, y + h)
          return [p[0], p[1], z + (p[2] - z) * (h === -0.39 ? 1 - v : v), 0, 0]
        })
        trim(
          m,
          Array.from({ length: 25 }, (_, j) => front(j / 24, y + h, 0.29)),
          0.042,
          bronze,
        )
      }
    }
    for (let j = -5; j <= 5; j++) {
      m.box([x + j * 0.48, y - 3.41, z + s * 0.77], [0.063, 0.17, 1.39], bronze)
    }
    for (const a of sides) {
      m.box([x + 2.96 * a, y - 1.87, z + s * 0.71], [0.14, 3.04, 1.55], stone)
      m.box([x + 2.72 * a, y - 3.55, z + s * 1.41], [0.31, 0.087, 0.32], opal)
    }
  }
}

function arch(m: Metalwork, c: Court, z: number) {
  const s = Math.sign(z)
  const { pier, spring, wing } = fanKit
  const rise = c.market - 4.1 - spring
  const sweep = (t: number, u: number, v: number): Point => [
    (pier + u) * Math.cos(t * Math.PI),
    spring + (rise + u) * Math.sin(t * Math.PI),
    z + s * v,
  ]
  for (const [u, v, r, paint] of [
    [0, 0, 0.73, stone],
    [-0.65, 0.32, 0.115, bronze],
    [-0.73, 0.34, 0.048, opal],
    [0.49, 0.5, 0.13, lacquer],
    [0.52, 0.62, 0.047, bronze],
  ]) {
    trim(
      m,
      Array.from({ length: 49 }, (_, j) => sweep(j / 48, u, v)),
      r,
      paint,
    )
  }
  for (const a of sides) {
    const x = a * pier
    m.box([x, (spring + 5) / 2, z], [1.32, spring - 5, 1.41], stone)
    // Continue the fan bearing into the host wall behind the banded foot.
    m.box([x + a * 0.82, (spring + 5) / 2, z], [0.36, spring - 5, 1.18], lacquer)
    for (const dx of [-0.42, 0, 0.42])
      m.box([x + dx, (spring + 5) / 2, z + s * 0.72], [0.087, spring - 5, 0.081], bronze)
    m.box([x, 7.44, z + s * 0.76], [0.26, 3.81, 0.06], opal)
    for (const y of [5.24, 5.48, 9.48, spring - 0.21]) m.box([x, y, z], [1.54, 0.12, 1.62], bronze)
    m.box(
      [(a * (pier + wing)) / 2, c.market - 1.37, z + s * 0.31],
      [pier - wing + 1.11, 2.39, 1.47],
      stone,
    )
    for (const h of [-2.49, -0.29])
      m.box(
        [(a * (pier + wing)) / 2, c.market + h, z + s * 0.32],
        [pier - wing + 1.16, 0.11, 1.54],
        bronze,
      )
    // Continue the bronze courses around both lift-side bearings.
    for (let i = 0; i < 8; i++) {
      const u = a * (wing + 0.52 + i * 0.51)
      m.box([u, c.market - 1.37, z + s * 1.07], [0.082, 2.1, 0.088], bronze)
      if (i % 3 === 1) m.box([u, c.market - 1.37, z + s * 1.123], [0.046, 1.34, 0.024], opal)
    }
    for (const direction of sides) {
      const offset = direction * 0.49
      trim(
        m,
        Array.from({ length: 15 }, (_, j): Point => {
          const t = j / 14
          return [
            x + offset - a * (pier - wing + offset * a) * t ** 3,
            spring + (c.market - spring - 2.37) * t,
            z + s * 0.85,
          ]
        }),
        0.065,
        bronze,
      )
    }
    for (const direction of sides) {
      for (const [offset, r, paint] of [
        [0, 0.5, stone],
        [0.46, 0.068, bronze],
      ]) {
        trim(
          m,
          Array.from({ length: 25 }, (_, j): Point => {
            const p = fanBrace(c, direction, j / 24)
            return [a * p.x, p.y, z + s * (0.34 + offset)]
          }),
          r,
          paint,
        )
      }
    }
  }
}

// Both ends use the same base. Keep only the most recent profile, including
// the reach because the template is drawn in court coordinates.
let last:
  | {
      market: number
      reach: number
      cap: number
      base: Metalwork
      regular?: Metalwork
      offset?: Metalwork
    }
  | undefined

/** Outer station elevation in local metres. Keep the centre transparent below the high arch. */
export function fanElevation(m: Metalwork, c: Court, end: number) {
  const { market, reach } = c
  const { cap } = fanProfile(c, true, 1)
  if (!last || last.market !== market || last.reach !== reach || last.cap !== cap) {
    const casting = new Metalwork()
    const z = reach + fanKit.face
    arch(casting, c, z)
    suspendedRooms(casting, c, z)
    last = { market, reach, cap, base: casting }
  }
  const layout = fanLayout(c, end)
  const variant = layout.some((b) => b.scale !== 1) ? 'offset' : 'regular'
  if (!last[variant]) {
    const rooms = new Metalwork()
    for (const bay of layout) lantern(rooms, c, reach + fanKit.face, { ...bay, x: end * bay.x })
    last[variant] = rooms
  }
  const turn = new Matrix4().makeScale(end, 1, end)
  m.place(last.base, turn)
  m.place(last[variant], turn)
}
