// Cull contiguous runs of indexed architecture without reordering triangles or copying vertices.
import * as T from 'three'
import type { CameraVolumes } from './visibility.ts'

// Metalwork appends nearby fittings together. Amortize each bounds check over a page of triangles.
const pageIndices = 3 * 512

/** Translation-only indexed mesh. Supply the fixed world origin, including any parent translation. */
export class StaticSections extends T.Mesh<T.BufferGeometry, T.ShaderMaterial[]> {
  private pages: T.Box3[] = []
  private ranges: { start: number; count: number; materialIndex: number }[] = []

  constructor(geometry: T.BufferGeometry, material: T.ShaderMaterial, x: number, z: number) {
    // Three uses geometry groups only for an array of materials.
    super(geometry, [material])
    const index = geometry.index!
    const position = geometry.getAttribute('position')
    const point = new T.Vector3()
    for (let start = 0; start < index.count; start += pageIndices) {
      const bounds = new T.Box3()
      const end = Math.min(start + pageIndices, index.count)
      for (let i = start; i < end; i++) {
        point.fromBufferAttribute(position, index.getX(i))
        point.x += x
        point.z += z
        bounds.expandByPoint(point)
      }
      this.pages.push(bounds)
      this.ranges.push({ start, count: 0, materialIndex: 0 })
    }
    geometry.addGroup(0, index.count, 0)
  }

  /** Keep both camera volumes through the end of the shader fade, measured from the player in metres. */
  filter(view: CameraVolumes, eye: T.Vector3) {
    const geometry = this.geometry
    const end = this.material[0].uniforms.riverEnd.value
    geometry.groups.length = 0
    let last: (typeof this.ranges)[number] | undefined
    for (let i = 0; i < this.pages.length; i++) {
      const box = this.pages[i]
      if (!view.intersectsBox(box) || box.distanceToPoint(eye) > end) continue
      const range = this.ranges[i]
      const count = Math.min(pageIndices, geometry.index!.count - range.start)
      if (last && last.start + last.count === range.start) last.count += count
      else {
        range.count = count
        geometry.groups.push(range)
        last = range
      }
    }
  }
}
