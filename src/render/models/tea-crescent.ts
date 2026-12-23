// West market arcade. Shell, fittings and wind-blown beds share the same bay centres.
import {
  BufferGeometry,
  CatmullRomCurve3,
  Float32BufferAttribute,
  LatheGeometry,
  InstancedMesh,
  Matrix4,
  type Material,
  TubeGeometry,
  Vector2,
  Vector3,
} from 'three'
import { courtKit, teaPotX, teaBays, type Court } from '../../core/sky-courts.ts'
import { arcadeArch, displayShelf, fanWalk, teaCounter, valance } from './tea-arcade.ts'
import { Rng, hash } from '../../core/seed.ts'
import { Metalwork, sides, tau, type Point } from '../metalwork.ts'
import {
  bronze,
  lacquer,
  timber,
  opal,
  oxblood,
  pendant,
  teaCup,
  canister,
  type PortShell,
} from './moonport-fixtures.ts'
import { PortGarden } from './port-garden.ts'

const { teaPost: x, teaBay: bay } = courtKit
/** Pivot x below this reserved value carries the floor elevation in the port shader. */
export const teaPivot = -1000
const jade = -49,
  directory = -48
const enamel = [0x287a72, oxblood, 0x243b63, 0x945028]

function bays(c: Court, draw: (z: number, index: number) => void) {
  const count = teaBays(c)
  for (let i = 0; i < count; i++) draw((i + 0.5 - count / 2) * bay, i)
}

// A quarter ellipse carries the column capital into a rectangular roof bay.
// Map each quadrant to four petals, with one rib on each corner.
const petals = 16,
  divisions = 6,
  rings = 12
function vaultPoint(t: number, u: number) {
  const a = tau * u,
    dx = Math.cos(a),
    dz = Math.sin(a)
  const edge = 1 / Math.max(Math.abs(dx), Math.abs(dz))
  const rise = (t * Math.PI) / 2,
    spread = 1 - Math.cos(rise)
  const scallop = 0.105 * Math.sin(Math.PI * petals * u) ** 2
  return new Vector3(
    dx * (0.28 + spread * (4.35 * edge - 0.28)),
    2.55 + (2.25 - scallop) * Math.sin(rise),
    dz * (0.28 + spread * (bay * 0.5 * edge - 0.28)),
  )
}
function fan() {
  const mesh = new BufferGeometry(),
    points: number[] = [],
    indices: number[] = []
  const around = petals * divisions
  for (let k = 0; k <= rings; k++)
    for (let j = 0; j < around; j++) {
      points.push(...vaultPoint(k / rings, j / around).toArray())
      if (k === rings) continue
      const a = k * around + j,
        b = k * around + ((j + 1) % around)
      indices.push(a, a + around, b, b, a + around, b + around)
    }
  mesh.setAttribute('position', new Float32BufferAttribute(points, 3))
  mesh.setIndex(indices)
  mesh.computeVertexNormals()
  return mesh
}
function bead(path: Vector3[], radius: number, closed = false) {
  return new TubeGeometry(new CatmullRomCurve3(path, closed), path.length, radius, 6, closed)
}
const glass = fan()
const veins = Array.from({ length: petals }, (_, j) =>
  bead(
    Array.from({ length: rings + 1 }, (_, k) => vaultPoint(k / rings, j / petals)),
    0.049,
  ),
)
const garland = bead(
  Array.from({ length: petals * divisions }, (_, j) => vaultPoint(0.74, j / (petals * divisions))),
  0.034,
  true,
)
function turned(points: number[][]) {
  return new LatheGeometry(
    points.map(([r, y]) => new Vector2(r, y)),
    32,
  )
}
const pillar = turned([
  [0.33, 0],
  [0.33, 0.16],
  [0.27, 0.21],
  [0.24, 0.35],
  [0.205, 0.43],
  [0.19, 2.2],
  [0.24, 2.29],
  [0.31, 2.39],
  [0.31, 2.52],
  [0.28, 2.56],
])
const bowl = turned([
  [0.21, 0],
  [0.21, 0.06],
  [0.24, 0.09],
  [0.32, 0.37],
  [0.34, 0.4],
  [0.34, 0.45],
  [0.29, 0.45],
  [0.28, 0.39],
  [0, 0.39],
])
const planterLip = turned([
  [0.352, -0.016],
  [0.366, -0.008],
  [0.364, 0.011],
  [0.314, 0.011],
  [0.307, -0.019],
])
const pot = turned([
  [0, 0],
  [0.14, 0],
  [0.18, 0.04],
  [0.216, 0.12],
  [0.2, 0.19],
  [0.14, 0.24],
  [0.14, 0.26],
  [0, 0.26],
])
const handle = bead(
  Array.from(
    { length: 21 },
    (_, j) =>
      new Vector3(
        0,
        0.15 + 0.32 * Math.sin((Math.PI * j) / 20),
        0.19 * Math.cos((Math.PI * j) / 20),
      ),
  ),
  0.018,
)
const unit: Point = [1, 1, 1]

// The walkable counter faces east. The other side is visible all the way
// from the boulevard, including the service floor behind the tea rooms.
function teaHouseRear(m: Metalwork, at: Point, size: Point) {
  const [x, y] = at,
    [w, h, d] = size
  const face = x - w / 2,
    bottom = y - h / 2,
    count = Math.round(d / bay)
  const saved = m.pivot
  m.pivot = [bottom, d / 2]
  m.box(at, size, -61)
  m.pivot = saved
  for (const [dy, height, reach, paint] of [
    [0.37, 0.74, 0.15, -35],
    [0.78, 0.106, 0.24, bronze],
    [3.82, 0.21, 0.23, lacquer],
    [4.38, 0.94, 0.13, -35],
    [4.92, 0.17, 0.28, bronze],
    [5.16, 0.33, 0.23, lacquer],
    [8.52, 0.23, 0.22, lacquer],
    [8.84, 0.32, 0.19, -35],
  ]) {
    m.box([face - reach / 2 + 0.009, bottom + dy, 0], [reach, height, d], paint)
  }
  for (let i = 0; i <= count; i++) {
    const z = i * bay - d / 2
    m.box([face - 0.108, y, z], [0.32, h, 0.38], -35)
    for (const s of sides) m.box([face - 0.279, y, z + s * 0.108], [0.029, h, 0.048], bronze)
    if (i === count) continue
    for (const dy of [2.28, 6.86]) {
      m.box([face - 0.077, bottom + dy, z + bay / 2], [0.19, 3.14, 0.16], lacquer)
      m.box([face - 0.182, bottom + dy, z + bay / 2], [0.032, 3.15, 0.048], bronze)
      m.box([face - 0.097, bottom + dy + 0.81, z + bay / 2], [0.21, 0.074, bay - 0.34], bronze)
      for (const side of sides)
        m.box(
          [face - 0.034, bottom + dy, z + bay * (0.5 + 0.25 * side)],
          [0.086, 3.1, 0.048],
          lacquer,
        )
    }
  }
}

/** Broad silhouettes in the same metre coordinates as the walkable extension. */
export function teaShell(m: Metalwork, c: Court) {
  const y = c.market
  const saved = m.pivot
  for (const {
    role,
    box: { min, max },
  } of c.contacts) {
    if (!role.startsWith('tea')) continue
    const at: Point = [(min.x + max.x) / 2 - c.x, (min.y + max.y) / 2, (min.z + max.z) / 2 - c.z]
    const size: Point = [max.x - min.x, max.y - min.y, max.z - min.z]
    m.pivot = role === 'teaPost' || role === 'teaBar' ? [teaPivot - y, at[2]] : saved
    if (role === 'teaPot') {
      m.part(bowl, [teaPotX, y, at[2]], [1.06, 1.14, 1.06], lacquer)
    } else if (role === 'teaPost') {
      const root: Point = [x, y, at[2]]
      m.part(pillar, root, unit, bronze)
      m.part(glass, root, unit, jade)
    } else if (role === 'teaBar') {
      teaCounter(m, y, at[2])
    } else if (role === 'teaHouse') {
      teaHouseRear(m, at, size)
    } else if (role === 'teaRoom') {
      m.box(at, size, -41)
      for (const h of [5.15, 8.65, 8.98])
        m.box([-12, y + h, 0], [2.16, 0.14, size[2] + 0.12], bronze)
    } else if (role === 'teaRoof') {
      m.box(at, size, lacquer)
      for (const s of sides) {
        m.box([x + s * 4.35, at[1], 0], [0.12, 0.14, size[2]], bronze)
        m.box([x + s * 4.35, at[1] - 0.1, 0], [0.075, 0.041, size[2]], opal)
      }
    }
  }
  m.pivot = saved
}

// Ribbed skylights set flush on the roof. Their radial pattern repeats in
// the floor marquetry so the tram, elevated road and market read as one place.
const dome = turned(
  Array.from({ length: 13 }, (_, k) => {
    const a = (k * tau) / 48
    return [1.72 * Math.cos(a), 0.56 * Math.sin(a)]
  }),
)
const domeRibs = Array.from({ length: 12 }, (_, i) => {
  const a = (tau * i) / 12
  return bead(
    Array.from({ length: 13 }, (_, k) => {
      const b = (k * tau) / 48
      return new Vector3(
        1.72 * Math.cos(a) * Math.cos(b),
        0.56 * Math.sin(b),
        1.72 * Math.sin(a) * Math.cos(b),
      )
    }),
    0.028,
  )
})
function skylight(m: Metalwork, y: number, z: number) {
  const centre: Point = [x + 0.56, y + 5.23, z]
  m.drum([centre[0], y + 5.15, z], 1.78, 0.16, bronze)
  m.part(dome, centre, unit, jade)
  for (const rib of domeRibs) m.part(rib, centre, unit, bronze)
  m.drum([centre[0], y + 5.8, z], 0.17, 0.09, opal)
  for (const s of sides) {
    m.box([x, y + 5.11, z + s * 2.85], [8.65, 0.093, 0.092], bronze)
    m.box([-4.65, y + 5.26, z + s * 1.48], [0.64, 0.42, 2.9], lacquer)
    m.box([-4.65, y + 5.43, z + s * 1.48], [0.69, 0.06, 2.93], bronze)
  }
}

function capital(m: Metalwork, y: number, z: number) {
  const root: Point = [x, y, z]
  for (const rib of veins) m.part(rib, root, unit, bronze)
  m.part(garland, root, unit, bronze)
  for (let i = 0; i < petals; i++) {
    const a = (tau * i) / petals
    const fluting = (r: number, h: number): Point => [
      x + r * Math.cos(a),
      y + h,
      z + r * Math.sin(a),
    ]
    m.rod(fluting(0.206, 0.4), fluting(0.19, 2.22), 0.023, lacquer)
  }
  for (const h of [0.22, 2.36, 2.48])
    m.drum([x, y + h, z], 0.314, 0.038, h === 2.36 ? opal : bronze)
  for (const s of sides) {
    const u = x + s * 2.39
    m.rod([u, y + 4.8, z], [u, y + 3.03, z], 0.026, bronze)
  }
}

function porcelain(m: PortShell, y: number, z: number) {
  const root: Point = [-11.42, y, z]
  m.part(pot, root, unit, jade)
  m.part(handle, root, unit, bronze)
  m.drum([-11.42, y + 0.265, z], 0.15, 0.027, bronze)
  m.orb([-11.42, y + 0.31, z], [0.049, 0.045, 0.049], lacquer)
  m.drum([-11.42, y + 0.176, z + 0.224], 0.07, 0.23, bronze, 0.032, 0.88)
  for (const s of sides) teaCup(m, -11.41, y, z + s * 0.57)
}

// Reuse a single four-tin display across every shelf. Turn the labels toward the aisle.
function display() {
  const m = new Metalwork()
  for (let i = 0; i < 4; i++)
    canister(m, (i - 1.5) * 0.436, 0, 0, [0.29, 0.34, 0.31, 0.265][i], enamel[i])
  return m.build().rotateY(Math.PI / 2)
}
const tins = display()

/** One shared geometry and a disposable transform batch per streamed market. */
export function teaDisplays(c: Court, material: Material) {
  const mesh = new InstancedMesh(tins, material, teaBays(c) * 9)
  const matrix = new Matrix4(),
    rng = new Rng(hash(c.seed, 339))
  let count = 0
  bays(c, (z, i) => {
    for (let row = 0; row < 3; row++) {
      if (i % 3 === 2 && row === 0) continue
      for (const group of [-1, 0, 1]) {
        matrix.makeScale(1, rng.range(0.84, 1.14), 1)
        matrix.setPosition(-12.11, c.market + 1.268 + row * 0.58, z + group * 1.744)
        mesh.setMatrixAt(count++, matrix)
      }
    }
  })
  mesh.count = count
  return mesh
}

function shop(m: PortShell, c: Court, z: number, i: number) {
  const y = c.market
  const tint = enamel[i % enamel.length]
  const saved = m.pivot
  m.pivot = [z, y + 3.59]
  m.box([-11.06, y + 3.59, z], [0.15, 0.68, 4.6], i % 3 === 0 ? directory : i % 3 === 1 ? -25 : -26)
  m.pivot = saved
  m.box([-11.18, y + 3.36, z], [0.27, 1.22, bay - 0.04], lacquer)
  for (const s of sides) {
    m.box([-12, y + 2.17, z + s * 2.91], [1.8, 2.21, 0.15], timber)
    m.box([-11.077, y + 2.17, z + s * 2.91], [0.07, 2.21, 0.069], bronze)
    m.box([-11.1, y + 7, z + s * 2.9], [0.16, 3.72, 0.24], lacquer)
    m.box([-11.01, y + 7, z + s * 2.9], [0.05, 3.7, 0.065], bronze)
  }
  valance(m, y, z, tint)
  for (let row = 0; row < 3; row++) {
    const h = y + 1.23 + row * 0.58
    m.box([-12.84, h + 0.28, z], [0.14, 0.54, 5.68], row === 2 ? opal : tint)
    displayShelf(m, h, z)
    if (i % 3 === 2 && row === 0)
      for (let j = -5; j <= 5; j++)
        m.drum([-12.11, h + 0.16, z + j * 0.42], 0.135, 0.24, tint, 0.17)
  }
  porcelain(m, y + 1.18, z)
  for (const s of sides) {
    const v = z + s * 1.79
    m.part(bowl, [-11.47, y + 1.18, v], unit, jade)
    m.drum([-11.47, y + 1.607, v], 0.344, 0.027, bronze)
    m.rod([-10.12, y + 4.8, v], [-10.12, y + 2.82, v], 0.019, bronze)
    pendant(m, [-10.12, y + 2.63, v], 0.18, 0.52)
  }
}

// The glass ribs, dome and paired planters share one mesh across every court.
// All instances are translated only. The shader receives template-local metres.
function fittings() {
  const m = new Metalwork()
  skylight(m, 0, 0)
  m.pivot = [teaPivot, 0]
  capital(m, 0, 0)
  for (const side of sides) {
    const v = side * courtKit.teaPotOffset
    m.drum([teaPotX, 0.07, v], 0.237, 0.025, bronze)
    for (const h of [0.44, 0.51]) m.part(planterLip, [teaPotX, h, v], unit, bronze)
    m.drum([teaPotX, 0.454, v], 0.306, 0.026, 0x21150e)
    for (let j = 0; j < 20; j++) {
      const a = (tau * j) / 20
      m.rod(
        [teaPotX + 0.248 * Math.cos(a), 0.078, v + 0.248 * Math.sin(a)],
        [teaPotX + 0.354 * Math.cos(a), 0.44, v + 0.354 * Math.sin(a)],
        0.011,
        bronze,
      )
    }
  }

  return m.build()
}
const fixtureGeometry = fittings()

/** Reuse the metalwork at every bay centre. Only the instance buffer belongs to a court. */
export function teaFixtures(c: Court, material: Material) {
  const mesh = new InstancedMesh(fixtureGeometry, material, teaBays(c))
  const transform = new Matrix4()
  bays(c, (z, i) => mesh.setMatrixAt(i, transform.makeTranslation(0, c.market, z)))
  return mesh
}

/** Short-range metalwork, lamp instances and stocked display windows. */
export function teaDetail(m: PortShell, c: Court) {
  fanWalk(m, c)
  bays(c, (z, i) => {
    const saved = m.pivot
    m.pivot = [teaPivot - c.market, z]
    for (const side of sides) pendant(m, [x + side * 2.39, c.market + 2.99, z], 0.265, 0.72)
    if (i > 0) arcadeArch(m, c.market, z - bay / 2)
    shop(m, c, z, i)
    m.pivot = saved
    // Window boxes on the tram side and below the upper casements.
    for (const [u, h] of [
      [-4.34, 0.69],
      [-10.95, 5.39],
    ]) {
      m.box([u, c.market + h, z], [0.51, 0.39, 4.87], lacquer)
      for (const s of sides) m.box([u, c.market + h + s * 0.16, z], [0.54, 0.035, 4.9], bronze)
    }
  })
}

// Atlas order follows the two Blender contact sheet rows.
const wisteria = 0,
  fig = 1,
  fern = 2,
  hosta = 3,
  rose = 4,
  camellia = 5,
  azalea = 6,
  agave = 7

/** Overlapping silhouettes in metres. Only vertical growth bends with the garden wind. */
export function teaGarden(c: Court) {
  const g = new PortGarden(),
    rng = new Rng(hash(c.seed, 823)),
    y = c.market
  function plant(tile: number, u: number, h: number, v: number, size: number) {
    const angle = rng.range(0, Math.PI)
    for (let k = 0; k < 3; k++) {
      const a = angle + (k * Math.PI) / 3
      g.spray(
        tile,
        [u, h, v],
        [0.14 * Math.sin(a), size * rng.range(0.77, 1.1), -0.14 * Math.cos(a)],
        size * 1.13,
        a,
        rng.range(1.1, 1.84),
      )
    }
  }
  function trail(u: number, h: number, v: number, length: number) {
    for (const s of sides)
      g.spray(
        rng.int(3) ? wisteria : fig,
        [u, h, v],
        [s * 0.18, -length, 0.06],
        rng.range(0.57, 0.96),
        1.57 + s * 0.49,
        1.72,
      )
  }
  bays(c, (z, i) => {
    for (const s of sides) {
      plant(i % 2 ? camellia : rose, -11.47, y + 1.54, z + s * 1.79, 0.73)
      const v = z + s * courtKit.teaPotOffset
      plant([rose, camellia, azalea][(i + (s > 0 ? 1 : 0)) % 3], teaPotX, y + 0.49, v, 0.85)
      plant(fern, teaPotX - 0.075, y + 0.49, v + 0.1, 0.55)
      trail(-4.38, y + 0.86, v + s * 0.39, 0.69)
      trail(-4.71, y + 4.85, z + s * 1.31, rng.range(1.62, 2.38))
      trail(-4.76, y + 4.85, z + s * 1.67, rng.range(0.79, 1.63))
      trail(x + s * 1.07, y + 4.42, z + s * 1.28, rng.range(1.27, 1.94))
    }
    for (let j = -5; j <= 5; j++) {
      const v = z + j * 0.43
      plant(
        [rose, agave, hosta, camellia, azalea, fern][rng.int(6)],
        -4.34,
        y + 0.81,
        v,
        rng.range(0.34, 0.67),
      )
      plant(j % 2 ? fern : azalea, -10.95, y + 5.54, v, rng.range(0.67, 1.19))
      if (i % 3 === 2 && Math.abs(j) <= 5)
        plant(j % 2 ? camellia : hosta, -12.11, y + 1.48, z + j * 0.42, 0.36)
      plant(j % 2 ? hosta : camellia, -4.65, y + 5.4, v, rng.range(0.54, 0.91))
      if (j % 2 === 0) trail(-4.91, y + 4.86, v, rng.range(1.15, 2.25))
      if (j % 3 === 0) trail(-10.49, y + 4.78, v, rng.range(0.83, 1.56))
    }
    for (const s of sides) trail(x + s * 0.88, y + 4.61, z - s * 1.38, rng.range(0.87, 1.49))
  })
  return g.build()
}
