// Instanced laurel, flowering sprays, ferns and cascading vines. Roots are local to the shell.
import * as T from 'three'
import { Rng, hash } from '../../core/seed.ts'
import { sides, type Point } from '../metalwork.ts'
import { type PortShell, bronze, lacquer, lampPost, timber } from './moonport-fixtures.ts'

/** One indexed card shared by all leaf sprays on a building. The atlas supplies the leaf edges. */
export class PortGarden {
  private roots: number[] = []
  private spans: number[] = []
  private axes: number[] = []
  private bounds = new T.Box3()
  private point = new T.Vector3()

  /** Place a fan from root to tip. Width is in metres, azimuth in radians. */
  spray(tile: number, root: Point, axis: Point, width: number, azimuth: number, light: number) {
    const dx = Math.cos(azimuth) * width,
      dz = Math.sin(azimuth) * width
    this.roots.push(...root, tile)
    this.spans.push(dx, dz, light)
    this.axes.push(...axis)
    for (const t of [0, 1])
      for (const s of [-0.5, 0.5]) {
        this.bounds.expandByPoint(
          this.point.set(
            root[0] + t * axis[0] + s * dx,
            root[1] + t * axis[1],
            root[2] + t * axis[2] + s * dz,
          ),
        )
      }
  }

  /** Draping sprays grow from the outer edge down toward the water. */
  vines(x: number, y: number, z: number, width: number, drop: number, rng: Rng) {
    const count = Math.ceil(width / 0.65)
    for (let i = 0; i < count; i++) {
      const u = x + width * ((i + 0.5) / count - 0.5)
      const length = drop * rng.range(0.26, 1)
      this.spray(
        3,
        [u, y, z],
        [rng.range(-0.16, 0.16), -length, 0.09],
        rng.range(0.65, 1.08),
        rng.range(-0.44, 0.44),
        rng.range(0.62, 1.17),
      )
      this.spray(2, [u, y - 0.03, z - 0.13], [0.04, 0.36, 0.25], 0.89, rng.range(-0.51, 0.51), 0.83)
    }
  }

  /** Bake per-instance attributes and a local culling bound including wind displacement. */
  build() {
    const geo = new T.InstancedBufferGeometry()
    geo.setIndex([0, 1, 2, 2, 1, 3])
    geo.setAttribute(
      'position',
      new T.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, -0.5, 1, 0, 0.5, 1, 0], 3),
    )
    for (const [name, values, size] of [
      ['rootTile', this.roots, 4],
      ['spanLight', this.spans, 3],
      ['axis', this.axes, 3],
    ] as const)
      geo.setAttribute(name, new T.InstancedBufferAttribute(new Float32Array(values), size))
    geo.instanceCount = this.roots.length / 4
    geo.boundingBox = this.bounds.clone().expandByScalar(0.08)
    geo.boundingSphere = geo.boundingBox.getBoundingSphere(new T.Sphere())
    return geo
  }
}

/** A raised bed in local metres. Preserve the shell decoration stream across tree styles. */
export function orchard(
  m: PortShell,
  garden: PortGarden,
  x: number,
  y: number,
  z: number,
  seed: number,
  decoration: Rng,
) {
  const rng = new Rng(hash(seed, Math.round(x * 37), Math.round(y * 19), Math.round(z * 43)))
  m.box([x, y, z], [8.6, 0.64, 3.8], lacquer)
  for (const s of sides) {
    m.box([x, y + 0.22, z + s * 1.91], [8.6, 0.048, 0.075], bronze)
    m.box([x, y + 0.315, z + s * 1.89], [8.68, 0.095, 0.15], timber)
  }
  garden.vines(x, y + 0.35, z + 1.98, 8.48, 1.48, rng)
  for (const side of sides) {
    const u = x + side * 2.35
    m.box([u, y + 0.57, z], [2.98, 0.52, 1.98], timber)
    m.box([u, y + 0.84, z], [3.1, 0.12, 2.1], bronze)
    m.box([u, y + 0.91, z], [2.91, 0.068, 1.93], 0x271c1a)
    for (let i = -6; i <= 6; i++)
      m.box([u + i * 0.223, y + 0.57, z + 1], [0.032, 0.46, 0.04], bronze)
    lampPost(m, u - side * 1.27, y + 0.34, z + 1.29, 0.57, 0.115, 0.32)
    // One lean and two draws per branch retain the original 15 draws per tree.
    // Leaf placement uses its own stream so changing density cannot move later terraces.
    const lean = decoration.range(-0.33, 0.33)
    const foot: Point = [u, y + 0.89, z],
      fork: Point = [u + lean, y + 1.9, z + 0.072]
    // Roots splay into the planting bed below the bent trunk.
    const knee: Point = [u + lean * 0.24, y + 1.31, z - 0.066]
    m.rod(foot, knee, 0.153, timber)
    m.rod(knee, fork, 0.125, timber)
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + 0.44
      m.rod([u + 0.34 * Math.cos(a), y + 0.92, z + 0.34 * Math.sin(a)], knee, 0.071, timber)
    }
    for (let i = 0; i < 7; i++) {
      const angle = i * 2.4 + side + decoration.range(-0.22, 0.22),
        dx = Math.cos(angle),
        dz = Math.sin(angle)
      const reach = 0.96 - i * 0.095
      const elbow: Point = [
        fork[0] + dx * reach * 0.52,
        fork[1] + 0.26 + i * 0.109,
        z + dz * reach * 0.49,
      ]
      const tip: Point = [
        elbow[0] + dx * reach * 0.63,
        elbow[1] + decoration.range(0.29, 0.7),
        elbow[2] + dz * reach * 0.65,
      ]
      m.rod(fork, elbow, 0.067, timber)
      m.rod(elbow, tip, 0.037, timber)
      for (let j = 0; j < 3; j++) {
        const a = angle + j * 2.094 + rng.range(-0.27, 0.27)
        garden.spray(
          i % 4 === 0 ? 1 : 0,
          tip,
          [Math.cos(a) * 0.56, rng.range(0.52, 1.3), Math.sin(a) * 0.56],
          rng.range(1.49, 1.98),
          a + 1.57,
          rng.range(0.5, 1.1),
        )
      }
    }
    for (let i = 0; i < 10; i++) {
      const a = i * 2.4
      garden.spray(
        i % 5 ? 2 : 1,
        [u + 1.16 * Math.cos(a), y + 0.93, z + 0.71 * Math.sin(a)],
        [Math.cos(a) * 0.27, rng.range(0.46, 0.93), Math.sin(a) * 0.33],
        1.13,
        a + 1.57,
        rng.range(0.7, 1.2),
      )
    }
  }
}
