import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { worldgen } from '../core/config.ts'
import { nearestRoad } from '../core/roads.ts'

const { light_height: h, arm_reach: reach, light_color } = worldgen.street_lights
if (!(reach > 0 && reach < worldgen.roads.minor_width / 2))
  throw RangeError('Invalid light arm length')

// Aim the cantilever over the wider street. The light grid uses the same transform.
export function lampHead(x: number, z: number) {
  const col = nearestRoad(x),
    row = nearestRoad(z)
  const angle =
    col.half >= row.half
      ? x > col.position
        ? Math.PI
        : 0
      : (Math.sign(z - row.position) * Math.PI) / 2
  return { angle, x: x + Math.cos(angle) * reach, z: z - Math.sin(angle) * reach }
}

// Cast pedestal, swept steel bracket and a hood with a recessed opal lens.
export function lampGeometry() {
  const parts: T.BufferGeometry[] = []
  const metal = new T.Color('#303343'),
    brass = new T.Color('#ad8053'),
    light = new T.Color(light_color)
  const piece = (g: T.BufferGeometry, tint = metal, power = 0.65) => {
    const colors = new T.BufferAttribute(new Float32Array(g.attributes.position.count * 3), 3)
    for (let i = 0; i < colors.count; i++) {
      const shade =
        power * (0.78 + 0.22 * g.attributes.normal.getY(i) + 0.16 * g.attributes.normal.getX(i))
      colors.setXYZ(i, tint.r * shade, tint.g * shade, tint.b * shade)
    }
    g.setAttribute('color', colors)
    parts.push(g)
  }
  const post = (r: number, R: number, y: number, Y: number, color = metal) =>
    piece(new T.CylinderGeometry(R, r, Y - y, 10).translate(0, (y + Y) / 2, 0), color)
  post(0.31, 0.235, 0, 1.42)
  post(0.25, 0.14, 1.42, 1.64, brass)
  post(0.135, 0.074, 1.64, h + 0.38)
  post(0.155, 0.155, h - 1.18, h - 1.08, brass)
  const arm = new T.QuadraticBezierCurve3(
    new T.Vector3(0, h - 1.1, 0),
    new T.Vector3(0.32, h + 0.5, 0),
    new T.Vector3(reach, h + 0.31, 0),
  )
  piece(new T.TubeGeometry(arm, 7, 0.083, 6))
  const hood = (w: number, d: number, y: number, height: number, color = metal, power = 0.65) =>
    piece(new T.BoxGeometry(w, height, d).translate(reach, h + y, 0), color, power)
  hood(1.46, 0.72, 0.22, 0.21)
  hood(1.54, 0.77, 0.12, 0.055, brass)
  hood(1.26, 0.53, 0.015, 0.16, light, 4)
  hood(0.115, 0.56, -0.01, 0.15)
  return mergeGeometries(parts)
}
