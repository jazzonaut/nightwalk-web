// Continuous glazed storeys wrapped around the narrow section of a cantilevered tower.
import * as T from 'three'
import { galleryFloors } from '../../core/massing.ts'
import { worldgen } from '../../core/config.ts'
import { StaticInstances } from '../visibility.ts'
import type { World } from '../../core/world.ts'
import { bronze, lacquer } from './moonport-fixtures.ts'

// Unit plan scaled to each host in X and Z. The arc is outside the solid's
// corners even at the smallest radius. Each strip owns its shading normals.
function galleryModel() {
  const position: number[] = [],
    normal: number[] = [],
    paint: number[] = [],
    pivot: number[] = [],
    index: number[] = []
  const height = worldgen.facades.floor_height
  const quarter = 10,
    straight = 0.417
  const ring = (r: number, h: number, finish: number, r2: number, h2: number) => {
    const start = position.length / 3
    const slope = Math.atan2(r2 - r, h2 - h)
    const arc = (0.13 * Math.PI) / 2,
      side = 2 * straight + arc
    for (let j = 0; j <= 4 * (quarter + 1); j++) {
      const corner = Math.floor(j / (quarter + 1)),
        step = j % (quarter + 1)
      const angle = ((corner + step / quarter) * Math.PI) / 2
      const x = Math.cos(angle),
        z = Math.sin(angle)
      const cx = Math.sign(Math.cos(((corner + 0.5) * Math.PI) / 2)) * straight
      const cz = Math.sign(Math.sin(((corner + 0.5) * Math.PI) / 2)) * straight
      for (const [radius, y] of [
        [r, h],
        [r2, h2],
      ]) {
        position.push(cx + radius * x, y, cz + radius * z)
        normal.push(x * Math.cos(slope), -Math.sin(slope), z * Math.cos(slope))
        paint.push(0, 0, 0, -finish)
        pivot.push((corner + ((step / quarter) * arc) / side) / 4, y / height)
      }
      const i = start + 2 * j
      if (j) index.push(i - 2, i - 1, i, i, i - 1, i + 1)
    }
  }
  for (let floor = 0; floor < galleryFloors; floor++) {
    const y = height * floor
    const lip = floor === 0 || floor === galleryFloors - 1 ? 0.184 : 0.156
    ring(0.08, y, -35, lip, y + 0.095)
    ring(lip, y + 0.095, lacquer, lip, y + 0.33)
    ring(lip, y + 0.33, bronze, lip, y + 0.4)
    ring(lip, y + 0.4, -35, 0.128, y + 0.43)
    ring(0.128, y + 0.43, -47, 0.128, y + height)
  }
  ring(0.128, height * galleryFloors, -35, 0.08, height * galleryFloors)
  const mesh = new T.BufferGeometry()
  for (const [name, values, size] of [
    ['position', position, 3],
    ['normal', normal, 3],
    ['paint', paint, 4],
    ['pivot', pivot, 2],
  ] as const)
    mesh.setAttribute(name, new T.Float32BufferAttribute(values, size))
  mesh.setIndex(index)
  return mesh
}

/** One shared casting per recessed tower, filtered for the physical eye and reflection. */
export class ResidentialGalleries {
  readonly visible: StaticInstances
  private mesh: T.InstancedMesh
  constructor(scene: T.Scene, material: T.ShaderMaterial, capacity: number) {
    this.mesh = new T.InstancedMesh(galleryModel(), material, capacity)
    this.mesh.name = 'Residential galleries'
    this.mesh.count = 0
    this.mesh.frustumCulled = false
    scene.add(this.mesh)
    this.visible = new StaticInstances(this.mesh)
  }

  /** Snapshot the same loaded sections as the city wall batch. */
  rebuild(world: World) {
    const matrix = new T.Matrix4()
    this.mesh.count = 0
    for (const cell of world.cells.values())
      for (const block of cell.blocks) {
        if (!block.gallery) continue
        const { min, max } = block.box
        matrix
          .makeScale(max.x - min.x, 1, max.z - min.z)
          .setPosition((max.x + min.x) / 2, min.y, (max.z + min.z) / 2)
        this.mesh.setMatrixAt(this.mesh.count++, matrix)
      }
    this.visible.capture()
  }
}
