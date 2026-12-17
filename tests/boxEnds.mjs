// Compare parallel end faces in the actual instance buffer. Interior boxes end
// along Z. Quay boxes end along X, with Z sheared by the slope of the bank.
export function checkBoxEnds(mesh, axis, min = -Infinity, max = Infinity) {
  const planes = new Map()
  const across = 2 - axis
  const epsilon = 0.0001 // Float32 rounding in world coordinates, in metres
  for (let i = 0; i < mesh.count; i++) {
    const m = mesh.instanceMatrix.array.subarray(16 * i, 16 * (i + 1))
    if (m[1] || m[4] || m[8]) continue // tilted props
    for (const sign of [-1, 1]) {
      const end = m[12 + axis] + (sign * m[5 * axis]) / 2
      if (end <= min + epsilon || end >= max - epsilon) continue
      const key = sign + '/' + Math.round(end / epsilon)
      const faces = planes.get(key) ?? []
      const x = m[12 + across] + (axis === 0 ? (sign * m[2]) / 2 : 0)
      const y = m[13],
        w = m[5 * across],
        h = m[5]
      for (const f of faces) {
        if (
          Math.abs(f.x - x) < (f.w + w) / 2 - epsilon &&
          Math.abs(f.y - y) < (f.h + h) / 2 - epsilon
        )
          throw Error(mesh.name + ' coplanar ends at ' + end + ' on instances ' + f.i + ' and ' + i)
      }
      faces.push({ x, y, w, h, i })
      planes.set(key, faces)
    }
  }
}
