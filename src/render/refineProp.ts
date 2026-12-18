// One-off mesh refinement for imported street props: subdivide softly curved edges so
// low-poly models read as rounded before tangent generation.

import * as T from 'three'

/** Edges whose endpoint normals agree more than this (cosine) are already flat. */
const FLAT_COSINE = 0.985

/** Edges whose endpoint normals differ more than this (cosine) are deliberate hard creases. */
const CREASE_COSINE = 0.12

/** Normals at coincident vertices closer than this (cosine) are treated as one smooth vertex. */
const SEAM_COSINE = 0.99999

/** Minimum normal offset, as a fraction of edge length, for an edge to count as curved. */
const MIN_CURVATURE = 0.09

/**
 * Refine curved edges of an indexed geometry in place, once, before tangent generation.
 * Each qualifying edge gets a midpoint pushed out along the interpolated endpoint tangent
 * planes (clamped to the original bounds); triangles are re-split around the new points.
 * Hard edges and UV islands are preserved. Replaces position, normal and uv, rebuilds the
 * index and drops any tangent attribute.
 */
export function refineProp(geometry: T.BufferGeometry) {
  const { position, normal, uv } = geometry.attributes
  const index = geometry.getIndex()!
  geometry.computeBoundingBox()
  const bounds = geometry.boundingBox!

  const points: number[] = [],
    normals: number[] = [],
    uvs: number[] = [],
    faces: number[] = []
  const pointA = new T.Vector3(),
    pointB = pointA.clone(),
    normalA = pointA.clone(),
    normalB = pointA.clone(),
    delta = pointA.clone()

  // Copy the original vertices first so their indices stay valid.
  for (let i = 0; i < position.count; i++) {
    pointA.fromBufferAttribute(position, i).toArray(points, points.length)
    normalA.fromBufferAttribute(normal, i).toArray(normals, normals.length)
    uvs.push(uv.getX(i), uv.getY(i))
  }

  // An edge shared across a UV seam must be split at the same physical point.
  // Disallow smoothing when the two sides disagree about the endpoint normals.
  const positionKey = (i: number) => pointA.fromBufferAttribute(position, i).toArray().join(',')
  const seams = new Set<number>(),
    firstAtPosition = new Map<string, number>()
  for (let i = 0; i < position.count; i++) {
    const key = positionKey(i)
    const twin = firstAtPosition.get(key)
    if (twin === undefined) firstAtPosition.set(key, i)
    else if (
      normalA.fromBufferAttribute(normal, i).dot(normalB.fromBufferAttribute(normal, twin)) <
      SEAM_COSINE
    )
      seams.add(twin)
  }
  const hard = Array.from({ length: position.count }, (_, i) =>
    seams.has(firstAtPosition.get(positionKey(i))!),
  )

  const midpoints = new Map<number, number>()
  /** Midpoint vertex id for edge (i, j), or -1 when the edge should stay straight. */
  const split = (i: number, j: number) => {
    if (hard[i] || hard[j]) return -1
    const key = Math.min(i, j) * position.count + Math.max(i, j)
    const existing = midpoints.get(key)
    if (existing !== undefined) return existing

    normalA.fromBufferAttribute(normal, i)
    normalB.fromBufferAttribute(normal, j)
    const cosine = normalA.dot(normalB)
    if (cosine > FLAT_COSINE || cosine < CREASE_COSINE) return -1

    pointA.fromBufferAttribute(position, i)
    pointB.fromBufferAttribute(position, j)
    delta.subVectors(pointB, pointA)
    const heightA = delta.dot(normalA),
      heightB = delta.dot(normalB)
    // Avoid rounding a crease or a long flat diagonal between bevels.
    if (
      heightA * heightB >= 0 ||
      Math.min(Math.abs(heightA), Math.abs(heightB)) < MIN_CURVATURE * delta.length()
    )
      return -1

    // Bulge the midpoint along both normals, approximating a cubic Hermite midpoint.
    const id = points.length / 3
    pointA
      .lerp(pointB, 0.5)
      .addScaledVector(normalA, -heightA / 8)
      .addScaledVector(normalB, heightB / 8)
      .clamp(bounds.min, bounds.max)
      .toArray(points, points.length)
    normalA.add(normalB).normalize().toArray(normals, normals.length)
    uvs.push((uv.getX(i) + uv.getX(j)) * 0.5, (uv.getY(i) + uv.getY(j)) * 0.5)
    midpoints.set(key, id)
    return id
  }

  for (let i = 0; i < index.count; i += 3) {
    const corners = [index.getX(i), index.getX(i + 1), index.getX(i + 2)]
    // mids[k] lies on the edge from corners[k] to corners[k + 1].
    const mids = corners.map((j, k) => split(j, corners[(k + 1) % 3]))
    const count = mids.filter((j) => j >= 0).length
    if (!count) faces.push(...corners)
    else if (count === 3)
      faces.push(
        ...[corners[0], mids[0], mids[2]],
        ...[corners[1], mids[1], mids[0]],
        ...[corners[2], mids[2], mids[1]],
        ...mids,
      )
    else {
      // Rotate so edge `first` is split (one split) or is the first of two split edges.
      const first = count === 1 ? mids.findIndex((x) => x >= 0) : (mids.indexOf(-1) + 1) % 3
      const second = (first + 1) % 3,
        third = (first + 2) % 3
      faces.push(corners[first], mids[first], corners[third])
      if (count === 1) faces.push(mids[first], corners[second], corners[third])
      else
        faces.push(
          ...[mids[first], corners[second], mids[second]],
          ...[mids[first], mids[second], corners[third]],
        )
    }
  }

  geometry.setIndex(faces)
  geometry.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  geometry.setAttribute('normal', new T.Float32BufferAttribute(normals, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2))
  geometry.deleteAttribute('tangent')
  geometry.computeBoundingSphere()
}
