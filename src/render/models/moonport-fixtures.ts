// Turned bronze light fittings and glazed shades for the river districts.
import { LatheGeometry, Vector2, Matrix4, InstancedMesh, type Material } from 'three'
import { Metalwork, type Point } from '../metalwork.ts'

/** Surface selectors shared with the Moonport fragment shader. */
export const bronze = -13,
  opal = -14,
  lacquer = -15,
  timber = -16,
  paving = -17,
  paper = -18,
  oxblood = -19

function turn(profile: number[][], steps = 12) {
  return new LatheGeometry(
    profile.map(([r, y]) => new Vector2(r, y)),
    steps,
  )
}
const shaft = turn([
  [0.85, 0],
  [0.85, 0.055],
  [0.62, 0.08],
  [0.57, 0.14],
  [0.42, 0.18],
  [0.32, 0.82],
  [0.46, 0.86],
  [0.48, 0.9],
  [0.74, 0.94],
  [0.74, 1],
])
const collar = turn(
  [
    [0, -0.5],
    [1, -0.38],
    [1, 0.38],
    [0, 0.5],
  ],
  10,
)
const shade = turn(
  [
    [0.77, -0.5],
    [0.98, -0.4],
    [1, 0.28],
    [0.95, 0.41],
    [0.78, 0.5],
  ],
  12,
)
const cap = turn(
  [
    [0, 0],
    [1, 0],
    [1, 0.1],
    [0.85, 0.2],
    [0.59, 0.48],
    [0.34, 0.57],
    [0.28, 0.9],
    [0, 1],
  ],
  16,
)
const silk = turn(
  [
    [0.47, -0.5],
    [0.82, -0.41],
    [1, -0.18],
    [1, 0.18],
    [0.82, 0.41],
    [0.47, 0.5],
  ],
  16,
)

function lanternShape(m: Metalwork, x: number, y: number, z: number, r: number, h: number) {
  m.part(shade, [x, y, z], [r, h, r], opal)
  m.part(cap, [x, y + h * 0.47, z], [r * 1.29, r * 1.05, r * 1.29], lacquer)
  for (const s of [-1, 1]) {
    m.part(collar, [x, y + s * h * 0.46, z], [r * 1.11, h * 0.092, r * 1.11], bronze)
    m.part(collar, [x, y + s * h * 0.34, z], [r * 1.015, h * 0.031, r * 1.015], lacquer)
  }
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3
    m.box([x + r * Math.cos(a), y, z + r * Math.sin(a)], [r * 0.115, h * 0.9, r * 0.115], lacquer)
  }
}

function poleShape(m: Metalwork) {
  const x = 0,
    y = 0,
    z = 0,
    r = 0.16,
    pole = 1.6
  m.part(shaft, [x, y, z], [r, pole, r], lacquer)
  for (const t of [0.064, 0.182, 0.933])
    m.part(
      collar,
      [x, y + pole * t, z],
      [r * (t < 0.1 ? 0.82 : 0.55), r * 0.19, r * (t < 0.1 ? 0.82 : 0.55)],
      bronze,
    )
}

function paperShape(m: Metalwork, at: Point, r: number, h: number) {
  const [x, y, z] = at
  m.part(silk, at, [r, h, r], paper)
  for (const s of [-1, 1])
    m.part(collar, [x, y + s * h * 0.48, z], [r * 0.61, h * 0.094, r * 0.61], lacquer)
  m.rod([x, y - h * 0.51, z], [x, y - h * 0.79, z], r * 0.058, bronze)
  m.box([x, y - h * 0.76, z], [r * 0.16, h * 0.24, r * 0.16], oxblood)
}

// Templates survive cell eviction. Each streamed building owns only transforms.
function template(draw: (m: Metalwork) => void) {
  const m = new Metalwork()
  draw(m)
  return m.build()
}
const shapes = [
  template(poleShape),
  template((m) => lanternShape(m, 0, 0, 0, 0.2, 0.72)),
  template((m) => paperShape(m, [0, 0, 0], 0.28, 0.68)),
]

/** The shell stores one instance list per type of light fitting, all in local metres. */
export class PortShell extends Metalwork {
  readonly fittings = shapes.map(() => [] as Matrix4[])

  /** Build one draw batch for each template used by this building. */
  lights(material: Material) {
    return this.fittings.map((transforms, i) => {
      const mesh = new InstancedMesh(shapes[i], material, transforms.length)
      for (let j = 0; j < transforms.length; j++) mesh.setMatrixAt(j, transforms[j])
      mesh.name = ['Bronze columns', 'Quay lanterns', 'Paper lanterns'][i]
      mesh.renderOrder = -1
      return mesh
    })
  }
}

/** Flared pedestal and caged shade. Height locates the light centre above the deck in metres. */
export function lampPost(
  m: PortShell,
  x: number,
  y: number,
  z: number,
  height: number,
  r: number,
  h: number,
) {
  m.fittings[0].push(
    new Matrix4().makeScale(r / 0.16, (height - h * 0.46) / 1.6, r / 0.16).setPosition(x, y, z),
  )
  lantern(m, x, y + height, z, r, h)
}

/** A frosted cylindrical light with a metal cage, centred in local metres. */
export function lantern(m: PortShell, x: number, y: number, z: number, r: number, h: number) {
  m.fittings[1].push(new Matrix4().makeScale(r / 0.2, h / 0.72, r / 0.2).setPosition(x, y, z))
}

/** A silk lantern with a capped neck and tassel, centred in local metres. */
export function pendant(m: PortShell, at: Point, r: number, h: number) {
  m.fittings[2].push(new Matrix4().makeScale(r / 0.28, h / 0.68, r / 0.28).setPosition(...at))
}

// Ceramic profiles are built once. Separate caps let brass catch the stall lights.
const jar = turn(
  [
    [0.84, 0],
    [1, 0.09],
    [1, 0.83],
    [0.74, 0.94],
    [0.68, 1],
    [0, 1],
  ],
  16,
)
const cup = turn(
  [
    [0.59, 0],
    [0.67, 0.18],
    [0.99, 0.86],
    [1, 1],
    [0.89, 1],
    [0.87, 0.8],
    [0, 0.8],
  ],
  18,
)

/** Glazed canisters with assorted labels and stepped brass lids, based at shelf height. */
export function canister(m: Metalwork, x: number, y: number, z: number, h: number, tint: number) {
  m.part(jar, [x, y, z], [0.136, h, 0.136], tint)
  m.part(collar, [x, y + h, z], [0.11, 0.037, 0.11], bronze)
  m.part(collar, [x, y + h + 0.036, z], [0.041, 0.039, 0.041], lacquer)
  m.box([x, y + h * 0.51, z + 0.132], [0.11, h * 0.46, 0.018], 0xe9c690)
  for (const s of [-1, 1])
    m.box([x, y + h * (0.51 + s * 0.11), z + 0.143], [0.077, 0.013, 0.008], oxblood)
}

/** Porcelain, tea and a lacquered saucer. Local coordinates in metres. */
export function teaCup(m: Metalwork, x: number, y: number, z: number) {
  m.part(collar, [x, y + 0.012, z], [0.174, 0.024, 0.174], lacquer)
  m.part(cup, [x, y + 0.025, z], [0.101, 0.15, 0.101], 0xffedcf)
  m.part(collar, [x, y + 0.15, z], [0.089, 0.007, 0.089], 0x592415)
  m.part(collar, [x, y + 0.124, z], [0.103, 0.012, 0.103], 0x236d77)
}

/** Compact hanging lamp for moving cabins, with a ceramic rim and a bronze ferrule. */
export function coachLamp(m: Metalwork, x: number, y: number, z: number) {
  m.part(shade, [x, y, z], [0.14, 0.28, 0.14], opal)
  for (const s of [-1, 1]) m.part(collar, [x, y + s * 0.13, z], [0.148, 0.034, 0.148], bronze)
  m.part(cap, [x, y + 0.14, z], [0.16, 0.11, 0.16], lacquer)
}
