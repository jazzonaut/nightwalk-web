// Fit the commuter's head to the free-arm walking rig, keeping both painted UV sets.
import * as T from 'three'

/** One indexed mesh in local metres. Joint -1 selects the passenger face atlas.
 * The two collar rings overlap inside the scarf. Inputs remain shared with the original batches. */
export function promenadeGeometry(stroller: T.BufferGeometry, passenger: T.BufferGeometry) {
  const positions: number[] = [],
    normals: number[] = [],
    uvs: number[] = [],
    joints: number[] = [],
    indices: number[] = []
  function append(source: T.BufferGeometry, head: boolean) {
    const { position, normal, uv, _rig } = source.attributes
    const index = source.index!
    const remap = new Int32Array(position.count).fill(-1)
    const n = new T.Vector3()
    for (let i = 0; i < index.count; i += 3) {
      const a = index.getX(i),
        b = index.getX(i + 1),
        c = index.getX(i + 2)
      // Keep the crossing triangles and tuck their cut ends under the collar.
      if (
        head
          ? Math.max(position.getY(a), position.getY(b), position.getY(c)) < 1.435
          : Math.min(position.getY(a), position.getY(b), position.getY(c)) > 1.53
      )
        continue
      for (let j = i; j < i + 3; j++) {
        const id = index.getX(j)
        if (remap[id] < 0) {
          remap[id] = joints.length
          const x = position.getX(id),
            y = position.getY(id),
            z = position.getZ(id)
          const joint = _rig.getX(id)
          if (head) {
            const neck = T.MathUtils.smoothstep(y, 1.406, 1.46)
            positions.push(x * neck, Math.max(1.405, y), z * neck)
          } else {
            // Preserve the ankle, knee and hip landmarks. Shorten the jacket
            // and sleeves independently so the hands still reach the hip.
            const sleeve = joint === 2
            const waist = 1 - T.MathUtils.smoothstep(Math.abs(y - 1.11), 0, 0.28)
            const width = sleeve ? 0.87 : 0.9 - 0.16 * waist
            const height = sleeve ? y * 0.91 + 0.018 : y - Math.max(0, y - 0.9) * 0.18
            positions.push(x * width, Math.min(height, 1.425), z * (0.9 - 0.09 * waist))
          }
          n.fromBufferAttribute(normal, id)
          normals.push(n.x, n.y, n.z)
          uvs.push(uv.getX(id), uv.getY(id))
          joints.push(head ? -1 : joint)
        }
        indices.push(remap[id])
      }
    }
  }
  append(stroller, false)
  append(passenger, true)
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new T.Float32BufferAttribute(normals, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2))
  geometry.setAttribute('_rig', new T.Float32BufferAttribute(joints, 1))
  geometry.setIndex(indices)
  return geometry
}
