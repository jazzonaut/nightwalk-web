/** The cast-iron streetlamp model, as one merged vertex-coloured geometry. */

import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'

import { worldgen } from '../core/config.ts'

export { lampHead } from '../core/street.ts'

// Lamp height and arm reach in metres. The arm must be shorter than half a minor street width.
const { light_height: lampHeight, arm_reach: reach, light_color } = worldgen.street_lights
if (!(reach > 0 && reach < worldgen.roads.minor_width / 2))
  throw RangeError('Invalid light arm length')

/**
 * Cast pedestal, swept steel bracket and a hood with a recessed opal lens.
 * The origin is the foot of the post; the arm reaches along +X. Vertex
 * colours bake a simple key light into each part.
 */
export function lampGeometry() {
  const parts: T.BufferGeometry[] = []
  const metal = new T.Color('#303343'),
    brass = new T.Color('#ad8053'),
    light = new T.Color(light_color)

  // Add a part with its tint shaded by the normal. `power` above 1 makes the lens glow.
  const piece = (geometry: T.BufferGeometry, tint = metal, power = 0.65) => {
    const colors = new T.BufferAttribute(
      new Float32Array(geometry.attributes.position.count * 3),
      3,
    )
    for (let i = 0; i < colors.count; i++) {
      const shade =
        power *
        (0.78 +
          0.22 * geometry.attributes.normal.getY(i) +
          0.16 * geometry.attributes.normal.getX(i))
      colors.setXYZ(i, tint.r * shade, tint.g * shade, tint.b * shade)
    }
    geometry.setAttribute('color', colors)
    parts.push(geometry)
  }

  // A tapered round section from `bottom` to `top` metres, with the given radii.
  const post = (
    bottomRadius: number,
    topRadius: number,
    bottom: number,
    top: number,
    color = metal,
  ) =>
    piece(
      new T.CylinderGeometry(topRadius, bottomRadius, top - bottom, 16).translate(
        0,
        (bottom + top) / 2,
        0,
      ),
      color,
    )

  // Pedestal, collar, brass bands and the four collar bolts.
  post(0.31, 0.235, 0, 1.42)
  post(0.385, 0.385, 0.44, 0.53)
  post(0.37, 0.311, 0.53, 0.65, brass)
  for (const y of [0.76, 1.21, 1.31]) post(0.29, 0.29, y, y + 0.046, brass)
  for (const dx of [-1, 1])
    for (const dz of [-1, 1])
      piece(
        new T.CylinderGeometry(0.033, 0.033, 0.068, 6).translate(0.235 * dx, 0.544, 0.235 * dz),
        brass,
      )
  // Brass-framed panel on the pedestal with two cross bars.
  piece(new T.BoxGeometry(0.228, 0.37, 0.055).translate(0, 0.977, 0.259), brass)
  piece(new T.BoxGeometry(0.19, 0.33, 0.026).translate(0, 0.977, 0.287), metal)
  for (const y of [0.86, 1.09])
    piece(new T.BoxGeometry(0.118, 0.022, 0.021).translate(0, y, 0.304), brass)

  // Shaft, arm and hood.
  post(0.25, 0.14, 1.42, 1.64, brass)
  post(0.135, 0.074, 1.64, lampHeight + 0.38)
  post(0.155, 0.155, lampHeight - 1.18, lampHeight - 1.08, brass)
  const arm = new T.QuadraticBezierCurve3(
    new T.Vector3(0, lampHeight - 1.1, 0),
    new T.Vector3(0.32, lampHeight + 0.5, 0),
    new T.Vector3(reach, lampHeight + 0.31, 0),
  )
  piece(new T.TubeGeometry(arm, 20, 0.083, 10))
  // A rounded slab at the arm's end, `y` metres above the lamp height.
  const hood = (
    width: number,
    depth: number,
    y: number,
    height: number,
    color = metal,
    power = 0.65,
  ) =>
    piece(
      mergeVertices(
        new RoundedBoxGeometry(width, height, depth, 1, Math.min(0.1, height * 0.48)),
      ).translate(reach, lampHeight + y, 0),
      color,
      power,
    )
  // Vented cover, support cable and cast finial.
  post(0.103, 0.065, lampHeight + 0.36, lampHeight + 0.53, brass)
  piece(new T.SphereGeometry(0.078, 12, 6).translate(0, lampHeight + 0.53, 0), brass)
  const stay = new T.QuadraticBezierCurve3(
    new T.Vector3(0, lampHeight - 0.73, 0),
    new T.Vector3(reach * 0.25, lampHeight + 0.16, 0),
    new T.Vector3(reach * 0.87, lampHeight + 0.19, 0),
  )
  piece(new T.TubeGeometry(stay, 10, 0.032, 6), brass)
  for (let i = -3; i <= 3; i++)
    piece(new T.BoxGeometry(0.045, 0.083, 0.54).translate(reach + i * 0.165, lampHeight + 0.342, 0))
  hood(1.46, 0.72, 0.22, 0.21)
  hood(1.54, 0.77, 0.12, 0.055, brass)
  hood(1.26, 0.53, 0.015, 0.16, light, 4)
  hood(0.115, 0.56, -0.01, 0.15)
  return mergeGeometries(parts)
}
