// Bronze and opal fittings for the Night Owl frontage. Local origin is the
// pavement beneath the centre of the existing café sign, positive Z out.
import * as T from 'three'
import { booth, BOOTH_SETBACK_M } from '../../core/refuges.ts'
import { canopyReach } from './indigo-tower.ts'
import { Model } from '../night-models.ts'

const brass = 0xf4ad59,
  bronze = 0x9b5934,
  onyx = 0x24232b,
  enamel = 0x195055
const opal = new T.Color(2.4, 1.02, 0.31)
const jade = new T.Color(0.14, 0.74, 0.57)
const half = booth.halfWidth
const front = booth.halfDepth

/** Fixed mounting points in booth-local metres, also used to shade the light pools. */
export const owlLamps = {
  postX: half - 0.26,
  postZ: front - 0.05,
  lip: 0.23,
  sconceY: 2.03,
  wingX: 8.23,
  step: 2.9,
  pendantY: 3.69,
  pendantZ: 0.11,
}

// Each panel is a separate convex leaf with a rolled metal rim.
function fan(m: Model, cx: number, y: number, z: number, r: number) {
  for (let i = -4; i <= 4; i++) {
    const a = (i * Math.PI) / 9
    const length = r * (1 - (0.28 * Math.abs(i)) / 4)
    const points: T.Vector3[] = []
    for (let j = 0; j <= 32; j++) {
      const t = (j * Math.PI) / 16
      const u = 0.18 * length * Math.sin(t),
        v = length * (1 - Math.cos(t)) * 0.5
      points.push(
        new T.Vector3(
          cx + u * Math.cos(a) + v * Math.sin(a),
          y + v * Math.cos(a) - u * Math.sin(a),
          z - 0.045 * Math.abs(i),
        ),
      )
    }
    m.joint = 6
    const glass = new T.SphereGeometry(1, 16, 12)
      .scale(length * 0.18, length * 0.5, 0.07)
      .rotateZ(-a)
    m.part(
      glass,
      jade.clone().multiplyScalar(1 - 0.12 * Math.abs(i)),
      cx + Math.sin(a) * length * 0.5,
      y + Math.cos(a) * length * 0.5,
      z - 0.045 * Math.abs(i),
    )
    m.joint = 5
    m.part(
      new T.TubeGeometry(new T.CatmullRomCurve3(points.slice(0, -1), true), 32, 0.037, 6, true),
      brass,
      0,
      0,
      0,
    )
  }
}

function pier(m: Model, x: number, z: number) {
  m.joint = 5
  m.drum(x, 1.62, z, 0.182, 3.24, onyx, 0.166, 24)
  for (let j = 0; j < 16; j++) {
    const a = (j * Math.PI) / 8
    m.drum(
      x + 0.173 * Math.sin(a),
      1.6,
      z + 0.173 * Math.cos(a),
      0.024,
      2.78,
      j % 2 ? bronze : brass,
    )
  }
  for (const y of [0.13, 0.34, 2.37, 2.99, 3.15]) {
    m.drum(x, y, z, 0.218, 0.14, bronze, 0.203, 24)
    m.drum(x, y + 0.06, z, 0.224, 0.029, brass, 0.224, 24)
  }
  // Fluted cylindrical glass sconce with a crown and foot.
  const lip = z + owlLamps.lip
  m.joint = 6
  m.drum(x, owlLamps.sconceY, lip, 0.116, 0.84, opal, 0.116, 20)
  m.joint = 5
  for (const y of [1.57, 2.49]) {
    m.drum(x, y, lip, 0.155, 0.1, brass, 0.155, 20)
    m.drum(x, y, lip, 0.16, 0.045, onyx, 0.16, 20)
  }
  for (let j = 0; j < 8; j++) {
    const a = (j * Math.PI) / 4
    m.drum(x + 0.117 * Math.cos(a), 2.03, lip + 0.117 * Math.sin(a), 0.011, 0.86, bronze)
  }
}

/** A single merged casting in metres. The existing screen posts carry the new cornice. */
export function nightOwlFront() {
  const m = new Model()
  const top = booth.height
  for (const side of [-1, 1]) {
    wing(m, side)
    const x = side * owlLamps.postX
    pier(m, x, owlLamps.postZ)
    // A ribbed arched return covers the blank timber end of the booth.
    for (const end of [-1, 1]) {
      const z = end * (front - 0.17)
      for (let i = 0; i < 3; i++) {
        const r = 0.44 + i * 0.14
        const path = new T.QuadraticBezierCurve3(
          new T.Vector3(x + side * 0.17, 3.08 - r, z),
          new T.Vector3(x + side * 0.17, 3.08, z),
          new T.Vector3(x + side * 0.17, 3.08, z - end * r),
        )
        m.part(new T.TubeGeometry(path, 15, 0.04, 8), brass, 0, 0, 0)
      }
    }
    for (const h of [0.19, 0.32, 1.02, 3.11, 3.29])
      m.box(side * 4.11, h, 0, 0.13, 0.057, 2.68, brass)
    // Quarter-sawn timber panels and a dark stone kick plate behind the fan.
    m.joint = 8
    for (let i = -4; i <= 4; i++)
      m.box(
        side * 4.052,
        1.67,
        0.253 * i,
        0.048,
        2.52,
        0.245,
        side > 0 && i === -2 ? 0x895b3e : 0x65402d,
      )
    m.joint = 7
    m.box(side * 4.085, 0.58, 0, 0.115, 0.48, 2.28, onyx)
    m.joint = 5
    // Splayed bronze sunburst over the solid panel, with a jade cabochon.
    for (const end of [-1, 1]) m.drum(side * 4.09, 1.63, end * 1.16, 0.061, 2.99, bronze)
    for (let j = -4; j <= 4; j++) {
      const a = (j * Math.PI) / 9
      const len = 1.09
      m.rod(
        new T.Vector3(side * 4.08, 1.06, 0),
        new T.Vector3(side * 4.08, 1.06 + 1.68 * Math.cos(a), len * Math.sin(a)),
        0.026,
        brass,
      )
    }
    for (const radius of [0.37, 0.65, 0.92]) {
      m.part(
        new T.TorusGeometry(radius, 0.023, 6, 32, Math.PI).scale(1, 1.53, 1).rotateY(Math.PI / 2),
        bronze,
        side * 4.09,
        1.06,
        0,
      )
    }
    m.joint = 3
    m.ball(side * 4.1, 1.14, 0, 0.06, 0.24, 0.24, jade)
    m.joint = 5
    m.part(
      new T.TorusGeometry(0.24, 0.041, 8, 24).rotateY(Math.PI / 2),
      brass,
      side * 4.13,
      1.14,
      0,
    )
    m.joint = 3
    m.box(side * 4.14, 2.96, 0, 0.075, 0.065, 2.54, opal)
    m.joint = 5
    // Layered curved spandrels above the opening.
    const dir = -side
    for (let j = 0; j < 3; j++) {
      const reach = 0.65 + j * 0.18
      const path = new T.QuadraticBezierCurve3(
        new T.Vector3(x, 3.1 - reach, front + 0.055),
        new T.Vector3(x, 3.1, front + 0.055),
        new T.Vector3(x + dir * reach, 3.1, front + 0.055),
      )
      m.part(new T.TubeGeometry(path, 16, 0.049, 8), brass, 0, 0, 0)
    }
    // Stepped cheeks either side of the enamel sign.
    for (let j = 0; j < 4; j++) {
      const w = 2.1 - 0.29 * j
      m.box(side * (2.1 + w / 2), top + 0.2 + j * 0.21, front - 0.25, w, 0.21, 0.53, enamel)
      m.box(side * (2.1 + w / 2), top + 0.28 + j * 0.21, front + 0.036, w, 0.044, 0.08, brass)
    }
    m.box(side * 2.15, top + 0.65, front + 0.04, 0.095, 1.27, 0.13, brass)
  }
  m.box(0, top - 0.12, front, 8.52, 0.27, 0.39, onyx)
  for (const y of [top - 0.26, top - 0.03, top + 0.078, top + 1.27]) {
    m.box(0, y, front + 0.19, y > top + 0.1 ? 4.47 : 8.6, 0.057, 0.086, brass)
  }
  m.joint = 3
  m.box(0, top - 0.17, front + 0.204, 8.47, 0.049, 0.043, opal)
  m.joint = 5
  m.box(0, top + 1.24, front - 0.16, 4.4, 0.15, 0.65, onyx)
  fan(m, 0, top + 1.3, front, 1.76)
  return m.build()
}
// Two barrel-roofed shop wings flanking the projecting booth.
function wing(m: Model, side: number) {
  const x = side * owlLamps.wingX
  // Match the projecting edge of the avenue canopy. A rolled lip protects
  // the green tile and a strip of brass picks out the underside.
  const fascia = canopyReach(true) - BOOTH_SETBACK_M
  m.joint = 7
  m.box(x, 4.92, fascia, 8.05, 0.51, 0.26, enamel)
  m.joint = 5
  for (const height of [4.67, 4.76, 5.15])
    m.box(x, height, fascia + 0.14, 8.08, 0.039, 0.069, brass)
  for (let i = -6; i <= 6; i++) m.box(x + i * 0.61, 4.95, fascia + 0.14, 0.033, 0.32, 0.052, bronze)
  m.joint = 8
  m.box(x, 4.668, 0.58, 8.04, 0.057, 0.96, 0x714326)
  if (side > 0) serviceReturn(m, x, fascia)
  // Rounded stone jambs return into the hood, clear of the workshop apertures.
  for (const sign of [-1, 1]) {
    const u = x + sign * 3.64
    m.joint = 7
    m.drum(u, 2.2, -1.34, 0.235, 4.4, enamel, 0.235, 20)
    m.joint = 5
    for (const y of [0.23, 0.37, 3.22, 4.22]) m.drum(u, y, -1.34, 0.264, 0.063, bronze, 0.264, 20)
    for (let i = -1; i <= 1; i++) {
      const left = u + 0.1 * i
      const depth = -1.108 - 0.026 * Math.abs(i)
      m.drum(left, 1.76, depth, 0.021, 3.12, bronze)
      const curve = new T.QuadraticBezierCurve3(
        new T.Vector3(left, 3.32, depth),
        new T.Vector3(left, 4.24, depth),
        new T.Vector3(left - sign * 0.88, 4.24, depth),
      )
      m.part(new T.TubeGeometry(curve, 12, 0.028, 6), bronze, 0, 0, 0)
    }
  }
  m.joint = 7
  m.box(x, 4.59, -0.57, 8.04, 0.38, 1.66, onyx)
  // Recessed metal coffers and lacquered plank soffits beneath the shop hoods.
  m.joint = 8
  for (let i = 0; i < 8; i++) m.box(x, 4.384, -1.27 + i * 0.19, 8.01, 0.036, 0.181, 0x824227)
  m.joint = 5
  for (let i = -4; i <= 4; i++) m.box(x + i * 0.98, 4.35, -0.54, 0.038, 0.058, 1.64, bronze)
  for (const z of [-1.25, -0.68, -0.08]) m.box(x, 4.35, z, 8.04, 0.042, 0.044, brass)
  m.joint = 7
  for (let j = 0; j < 10; j++) {
    const a = (j * Math.PI) / 20
    m.part(
      new T.BoxGeometry(8.04, 0.142, 0.137).rotateX(a),
      enamel,
      x,
      4.71 + 0.79 * Math.sin(a),
      -0.46 + 0.79 * Math.cos(a),
    )
  }
  m.joint = 5
  for (let i = 0; i <= 16; i++) {
    const path = new T.QuadraticBezierCurve3(
      new T.Vector3(x - 4 + i * 0.5, 4.67, 0.41),
      new T.Vector3(x - 4 + i * 0.5, 5.63, 0.37),
      new T.Vector3(x - 4 + i * 0.5, 5.63, -0.52),
    )
    m.part(new T.TubeGeometry(path, 12, 0.028, 6), brass, 0, 0, 0)
  }
  for (const h of [4.38, 4.54, 4.69]) m.box(x, h, 0.34, 8.04, 0.046, 0.16, brass)
  m.joint = 3
  m.box(x, 4.46, 0.32, 8.04, 0.062, 0.1, opal)
  for (let i = -1; i <= 1; i++) {
    const u = x + i * owlLamps.step
    m.joint = 5
    m.drum(u, 4.14, 0.11, 0.025, 0.52, bronze)
    m.joint = 6
    m.ball(u, owlLamps.pendantY, owlLamps.pendantZ, 0.215, 0.32, 0.215, opal)
    m.joint = 5
    for (const y of [3.38, 4]) m.drum(u, y, 0.11, 0.123, 0.078, brass)
    for (let j = 0; j < 8; j++) {
      const a = (j * Math.PI) / 4
      const path = new T.QuadraticBezierCurve3(
        new T.Vector3(u, 3.37, 0.11),
        new T.Vector3(u + 0.485 * Math.cos(a), 3.69, 0.11 + 0.485 * Math.sin(a)),
        new T.Vector3(u, 4.01, 0.11),
      )
      m.part(new T.TubeGeometry(path, 12, 0.022, 5), bronze, 0, 0, 0)
    }
  }
}

// A patched gutter, pipe straps and an old electrical box on the workshop return.
// Keep the pipe behind the face of the existing jamb, out of the walking lane.
function serviceReturn(m: Model, x: number, fascia: number) {
  const zinc = 0x5e6664,
    iron = 0x35383a
  const u = x - 3.24,
    z = -1.24
  m.joint = 7
  m.drum(u, 2.1, z, 0.083, 4.14, zinc, 0.083, 16)
  m.box(u + 0.26, 1.42, z - 0.025, 0.33, 0.51, 0.19, iron)
  m.box(u + 0.26, 1.42, z + 0.087, 0.305, 0.49, 0.038, zinc)
  for (let i = 0; i < 4; i++) m.box(u + 0.26, 1.51 + i * 0.033, z + 0.113, 0.23, 0.015, 0.025, iron)
  m.joint = 5
  for (const y of [0.29, 1.11, 2.8, 3.98]) {
    m.drum(u, y, z, 0.105, 0.068, iron, 0.105, 16)
    m.box(u, y, z - 0.084, 0.29, 0.05, 0.058, zinc)
  }
  m.drum(u + 0.23, 0.63, z, 0.019, 1.07, bronze)
  m.drum(u + 0.33, 2.87, z, 0.016, 2.42, iron)
  const bend = new T.CatmullRomCurve3([
    new T.Vector3(u, 4.16, z),
    new T.Vector3(u, 4.26, z + 0.16),
    new T.Vector3(u, 4.26, fascia - 0.36),
    new T.Vector3(u, 4.63, fascia - 0.18),
  ])
  m.part(new T.TubeGeometry(bend, 18, 0.083, 10), zinc, 0, 0, 0)
  m.joint = 7
  m.box(u, 4.94, fascia + 0.18, 1.14, 0.36, 0.056, 0x525857)
  m.joint = 5
  for (const dx of [-0.51, 0.51])
    for (const dy of [-0.12, 0.12])
      m.ball(u + dx, 4.94 + dy, fascia + 0.213, 0.024, 0.024, 0.018, iron)
}
