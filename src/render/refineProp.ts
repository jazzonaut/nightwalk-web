import * as T from 'three'

// Refine curved edges in the imported street models once, before tangent generation.
// Interpolate the two endpoint tangent planes, preserving hard edges and UV islands.
export function refineProp(g: T.BufferGeometry) {
  const { position: p, normal: n, uv } = g.attributes
  const index = g.getIndex()!
  g.computeBoundingBox()
  const bounds = g.boundingBox!
  const points: number[] = [],
    normals: number[] = [],
    tex: number[] = [],
    faces: number[] = []
  const a = new T.Vector3(),
    b = a.clone(),
    na = a.clone(),
    nb = a.clone(),
    delta = a.clone()
  const vertex = (i: number) => {
    a.fromBufferAttribute(p, i).toArray(points, points.length)
    na.fromBufferAttribute(n, i).toArray(normals, normals.length)
    tex.push(uv.getX(i), uv.getY(i))
  }
  for (let i = 0; i < p.count; i++) vertex(i)
  // An edge shared across a UV seam must be split at the same physical point.
  // Disallow smoothing when the two sides disagree about the endpoint normals.
  const seams = new Set<number>(),
    unique = new Map<string, number>()
  for (let i = 0; i < p.count; i++) {
    const key = a.fromBufferAttribute(p, i).toArray().join(',')
    const twin = unique.get(key)
    if (twin === undefined) unique.set(key, i)
    else if (na.fromBufferAttribute(n, i).dot(nb.fromBufferAttribute(n, twin)) < 0.99999)
      seams.add(twin)
  }
  const hard = Array.from({ length: p.count }, (_, i) =>
    seams.has(unique.get(a.fromBufferAttribute(p, i).toArray().join(','))!),
  )
  const edges = new Map<number, number>()
  const split = (i: number, j: number) => {
    if (hard[i] || hard[j]) return -1
    const key = Math.min(i, j) * p.count + Math.max(i, j)
    const prev = edges.get(key)
    if (prev !== undefined) return prev
    na.fromBufferAttribute(n, i)
    nb.fromBufferAttribute(n, j)
    const cosine = na.dot(nb)
    if (cosine > 0.985 || cosine < 0.12) return -1
    a.fromBufferAttribute(p, i)
    b.fromBufferAttribute(p, j)
    delta.subVectors(b, a)
    const u = delta.dot(na),
      v = delta.dot(nb)
    // Avoid rounding a crease or a long flat diagonal between bevels.
    if (u * v >= 0 || Math.min(Math.abs(u), Math.abs(v)) < 0.09 * delta.length()) return -1
    const id = points.length / 3
    a.lerp(b, 0.5)
      .addScaledVector(na, -u / 8)
      .addScaledVector(nb, v / 8)
      .clamp(bounds.min, bounds.max)
      .toArray(points, points.length)
    na.add(nb).normalize().toArray(normals, normals.length)
    tex.push((uv.getX(i) + uv.getX(j)) * 0.5, (uv.getY(i) + uv.getY(j)) * 0.5)
    edges.set(key, id)
    return id
  }
  for (let i = 0; i < index.count; i += 3) {
    const v = [index.getX(i), index.getX(i + 1), index.getX(i + 2)]
    const m = v.map((j, k) => split(j, v[(k + 1) % 3]))
    const count = m.filter((j) => j >= 0).length
    if (!count) faces.push(...v)
    else if (count === 3) faces.push(v[0], m[0], m[2], v[1], m[1], m[0], v[2], m[2], m[1], ...m)
    else {
      const j = count === 1 ? m.findIndex((x) => x >= 0) : (m.indexOf(-1) + 1) % 3
      const k = (j + 1) % 3,
        l = (j + 2) % 3
      faces.push(v[j], m[j], v[l])
      if (count === 1) faces.push(m[j], v[k], v[l])
      else faces.push(m[j], v[k], m[k], m[j], m[k], v[l])
    }
  }
  g.setIndex(faces)
  g.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  g.setAttribute('normal', new T.Float32BufferAttribute(normals, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(tex, 2))
  g.deleteAttribute('tangent')
  g.computeBoundingSphere()
}
