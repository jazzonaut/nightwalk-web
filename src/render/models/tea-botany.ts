// Curled leaf blades and climbing stems for the foreground of the tea arcade.
import {
  BufferGeometry,
  Float32BufferAttribute,
  InstancedMesh,
  Matrix4,
  Quaternion,
  Vector3,
  type Material,
} from 'three'
import { courtKit, teaPotX, teaBays, type Court } from '../../core/sky-courts.ts'
import { Rng, hash } from '../../core/seed.ts'
import { Metalwork, type Point } from '../metalwork.ts'

// Fold the section along the midrib. Give the underside its own reversed normals.
function blade() {
  const vertices: number[] = [],
    triangles: number[] = []
  const rows = 7
  for (const sign of [1, -1]) {
    const start = vertices.length / 3
    for (let j = 0; j <= rows; j++) {
      const t = j / rows
      for (const u of [-1, 0, 1]) {
        const width = 0.009 + 0.115 * Math.sin(Math.PI * t) ** 0.77
        vertices.push(u * width, 1.36 * t - 1.11 * t * t + Math.abs(u) * width * 0.36, t)
      }
      if (j === rows) continue
      for (let k = 0; k < 2; k++) {
        const a = start + 3 * j + k
        if (sign === 1) triangles.push(a, a + 3, a + 1, a + 1, a + 3, a + 4)
        else triangles.push(a, a + 1, a + 3, a + 1, a + 4, a + 3)
      }
    }
  }
  const mesh = new BufferGeometry()
  mesh.setAttribute('position', new Float32BufferAttribute(vertices, 3))
  mesh.setIndex(triangles)
  mesh.computeVertexNormals()
  return mesh
}
const leaf = blade(),
  up = new Vector3(0, 1, 0)
const tones = [0x38804b, 0x679456, 0x649f81, 0xa0ae4f, 0x276453]

function foliage(trailing: boolean) {
  const m = new Metalwork(),
    rng = new Rng(trailing ? 253 : 512)
  const rotation = new Quaternion()
  let prev: Point = [0, 0, 0]
  for (let j = 0; j < 20; j++) {
    const t = j / 20
    const root: Point = trailing
      ? [0.077 * Math.sin(t * 7), -t, 0.045 * Math.sin(t * 11)]
      : [0, 0.13 * t, 0]
    if (trailing && j) m.rod(prev, root, 0.009, 0x736431)
    const size = trailing ? 0.31 - 0.17 * t : 0.43 - 0.16 * t
    rotation.setFromAxisAngle(up, j * 2.39996)
    m.part(
      leaf,
      root,
      [size * rng.range(0.86, 1.48), size * (trailing ? 0.64 : 1.55), size],
      tones[rng.int(tones.length)],
      rotation,
    )
    prev = root
  }
  return m.build()
}
const rosette = foliage(false),
  cascade = foliage(true)

/** Two shared meshes across all the bays. Scales stay axis aligned for the port shader. */
export function teaBotany(c: Court, material: Material) {
  const count = teaBays(c)
  const pots = new InstancedMesh(rosette, material, 2 * count)
  const vines = new InstancedMesh(cascade, material, 6 * count)
  const rng = new Rng(hash(c.seed, 8132)),
    matrix = new Matrix4()
  for (let i = 0; i < count; i++) {
    const z = (i + 0.5 - count / 2) * courtKit.teaBay
    for (let k = 0; k < 2; k++) {
      const side = k ? 1 : -1
      pots.setMatrixAt(
        2 * i + k,
        matrix.makeTranslation(teaPotX, c.market + 0.46, z + side * courtKit.teaPotOffset),
      )
      for (let j = 0; j < 3; j++) {
        const x = [courtKit.teaPost + side * 1.13, -4.92, -10.65][j]
        const height = [4.51, 4.83, 4.77][j]
        const length = rng.range(0.84, 1.55) + (j === 1 ? 0.73 : 0)
        const spread = rng.range(1.12, 1.71)
        matrix
          .makeScale(spread, length, spread)
          .setPosition(x, c.market + height, z + side * (j === 0 ? 1.18 : 1.63))
        vines.setMatrixAt(6 * i + 3 * k + j, matrix)
      }
    }
  }
  return [pots, vines]
}
