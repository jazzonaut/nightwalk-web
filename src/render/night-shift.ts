// The night-shift refuse truck and street cleaner, merged into one
// jointed model. Joint 10 drives the truck's shutter slats, joints 11-12
// blend the cleaner's arms and joint 12 moves the broom.

import { BoxGeometry, Color, CylinderGeometry, Vector3 as V } from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

import { worldgen } from '../core/config.ts'
import { sidewalkTop } from '../core/crosswalks.ts'
import { workerX, workerZ } from '../core/obstacles.ts'
import { Model } from './night-models.ts'

const rubber = 0x171b26,
  steel = 0x63768a,
  enamel = 0x528087,
  iron = 0x303d52,
  glass = 0x162c40,
  brass = 0xba7640,
  ivory = 0xc5c8b7,
  orange = 0xdd6725

// Emissive lamp colours (values above 1 bloom).
const amber = new Color(1.65, 0.49, 0.07),
  stop = new Color(1.35, 0.042, 0.012),
  beam = new Color(1.45, 1.29, 0.92)

/** Model joint indices. 0 is static. */
const shutterJoint = 10,
  armJoint = 11,
  broomJoint = 12

/**
 * A rounded box `w` x `h` x `d` metres with corner radius `radius`. Given a
 * sequential index so it can merge with the indexed primitive parts.
 */
function shell(w: number, h: number, d: number, radius: number) {
  const geometry = new RoundedBoxGeometry(w, h, d, 1, radius)
  geometry.setIndex(Array.from({ length: geometry.attributes.position.count }, (_, i) => i))
  return geometry
}

/** Truck offset in metres from the collection stop: building centre (x) and front face (z). */
export const truckX = -1.9,
  truckZ = -worldgen.roads.sidewalk_width - 1.61

/** Height in metres above the road of the roof cassette lip. Lifted shutter slats clip above it. */
export const shutterLip = 2.76

/** The refuse truck in model space, cab facing -X, wheels on y = 0. */
function truck(model: Model) {
  // Chassis and cab. The three axles and the cab steps share road level.
  model.box(0, 0.72, 0, 7.16, 0.55, 2.21, iron)
  model.part(shell(2.23, 2.06, 2.33, 0.18), enamel, -2.49, 1.67, 0)
  model.part(shell(2.29, 1.03, 2.36, 0.14), glass, -2.51, 2.09, 0)
  model.part(shell(2.36, 0.17, 2.45, 0.075), ivory, -2.5, 2.68, 0)
  model.box(-3.69, 0.67, 0, 0.18, 0.29, 2.44, steel)
  model.box(-3.629, 1.15, 0, 0.081, 0.68, 1.34, rubber)
  for (let i = 0; i < 6; i++) model.box(-3.68, 0.92 + 0.09 * i, 0, 0.04, 0.026, 1.27, steel)
  model.box(-3.666, 2.09, 0, 0.055, 0.99, 0.045, iron)
  model.box(-2.53, 2.82, 0, 0.38, 0.11, 1.32, iron)
  // Curved compactor, armoured rear hopper and inset loading hatch.
  model.part(shell(4.19, 2.34, 2.46, 0.28), enamel, 0.91, 2.04, 0)
  model.part(shell(0.91, 2.36, 2.38, 0.18), steel, 3.17, 2.02, 0)
  model.box(3.635, 1.72, 0, 0.072, 1.44, 1.94, rubber)
  model.box(3.72, 1.07, 0, 0.25, 0.22, 2.03, brass)
  model.box(3.65, 0.55, 0, 0.41, 0.13, 2.36, iron)
  for (let i = 0; i < 6; i++) model.box(3.685, 1.32 + i * 0.172, 0, 0.038, 0.08, 1.86, iron)

  // Mirrored details on both sides (s = -1 on the -Z side, +1 on the +Z side).
  for (const s of [-1, 1]) {
    model.drum(-2.53, 2.98, s * 0.49, 0.13, 0.23, amber, 0.102, 16)
    model.box(-3.64, 1.16, s * 0.91, 0.07, 0.33, 0.4, rubber)
    model.box(-3.69, 1.18, s * 0.91, 0.05, 0.14, 0.33, beam)
    model.box(-3.69, 1.04, s * 0.91, 0.048, 0.065, 0.33, amber)
    // Split windscreen with brass wiper pivots and a sun visor.
    model.rod(new V(-3.68, 1.62, s * 0.17), new V(-3.68, 1.89, s * 0.64), 0.017, brass)
    model.rod(new V(-3.69, 1.8, s * 0.32), new V(-3.69, 2.01, s * 0.94), 0.021, iron)
    model.box(-3.69, 2.595, s * 0.569, 0.22, 0.055, 1.12, steel)
    model.box(-3.38, 2.09, s * 1.186, 0.115, 1, 0.04, enamel)
    model.box(-1.92, 2.09, s * 1.19, 0.071, 1, 0.04, iron)
    model.box(-2.49, 1.46, s * 1.178, 2.06, 0.115, 0.03, orange)
    model.box(-1.78, 1.31, s * 1.18, 0.22, 0.054, 0.058, ivory)
    model.rod(new V(-3.35, 2.51, s * 1.11), new V(-3.32, 2.27, s * 1.38), 0.031, steel)
    model.part(shell(0.15, 0.47, 0.24, 0.065), iron, -3.32, 2.12, s * 1.38)
    model.box(-1.75, 0.43, s * 1.14, 0.56, 0.096, 0.29, steel)
    model.box(3.65, 2.68, s * 0.88, 0.09, 0.19, 0.38, stop)
    model.box(3.66, 1.64, s * 1.058, 0.094, 0.78, 0.088, orange)
    model.box(3.3, 2.05, s * 1.195, 0.19, 1.89, 0.082, brass)
    model.box(0.95, 1.34, s * 1.235, 3.91, 0.15, 0.03, orange)
    model.box(0.95, 2.875, s * 1.238, 3.88, 0.075, 0.03, ivory)
    // Maintenance vents, running boards and hydraulic return pipes.
    for (let j = 0; j < 6; j++)
      model.box(2.46, 1.81 + j * 0.12, s * 1.246, 0.31, 0.055, 0.045, iron)
    model.box(-0.35, 0.49, s * 1.114, 1.92, 0.103, 0.16, steel)
    for (const y of [0.66, 0.81])
      model.rod(new V(-1.21, y, s * 1.14), new V(0.51, y, s * 1.14), 0.038, brass)
    for (let j = 0; j < 5; j++)
      model.part(
        new BoxGeometry(0.105, 0.21, 0.026).rotateZ(-0.49),
        ivory,
        -0.04 + j * 0.288,
        1.34,
        s * 1.264,
      )
    model.part(
      new CylinderGeometry(0.202, 0.202, 0.039, 24).rotateX(Math.PI / 2),
      iron,
      -2.36,
      1.208,
      s * 1.178,
    )
    for (let j = 0; j < 3; j++) {
      const t = (j * Math.PI * 2) / 3
      model.part(
        new BoxGeometry(0.185, 0.047, 0.02).rotateZ(t),
        ivory,
        -2.36 - 0.078 * Math.sin(t),
        1.208 + 0.078 * Math.cos(t),
        s * 1.208,
      )
    }
    for (const a of [-0.91, -0.57, 1.77, 2.22, 2.7]) {
      model.box(a, 2.13, s * 1.25, 0.094, 1.79, 0.076, steel)
      model.box(a, 1.34, s * 1.3, 0.067, 0.081, 0.025, amber)
    }
    // Three axles: tyre, rim, hub, cap and eight wheel nuts.
    for (const axle of [-2.67, 1.23, 2.55]) {
      const wheel = (radius: number, width: number, z: number, color: number) =>
        model.part(
          new CylinderGeometry(radius, radius, width, 24).rotateX(Math.PI / 2),
          color,
          axle,
          0.51,
          z * s,
        )
      wheel(0.51, 0.37, 1.013, rubber)
      wheel(0.339, 0.064, 1.2, steel)
      wheel(0.28, 0.05, 1.23, iron)
      wheel(0.145, 0.102, 1.26, brass)
      for (let i = 0; i < 8; i++) {
        const t = (i * Math.PI) / 4
        model.box(
          axle + 0.21 * Math.cos(t),
          0.51 + 0.21 * Math.sin(t),
          s * 1.262,
          0.052,
          0.052,
          0.043,
          ivory,
        )
      }
    }
  }

  // Kerbside loading hatch with lockers.
  model.box(0.55, 2.11, -1.241, 1.94, 1.24, 0.044, rubber)
  for (const x of [-0.44, 1.54]) model.box(x, 2.11, -1.3, 0.078, 1.28, 0.093, steel)
  for (const x of [0.1, 1]) {
    model.box(x, 1.81, -1.276, 0.8, 0.54, 0.052, iron)
    model.box(x, 1.81, -1.31, 0.112, 0.515, 0.026, brass)
  }
  // The shutter slats lift into a roof cassette and are clipped above `shutterLip`.
  model.joint = shutterJoint
  for (let i = 0; i < 10; i++) model.box(0.55, 1.57 + 0.118 * i, -1.34, 1.87, 0.109, 0.035, steel)
  model.joint = 0
  model.part(shell(2.16, 0.29, 0.28, 0.07), iron, 0.55, 2.785, -1.33)
  model.box(0.55, 2.78, -1.48, 1.28, 0.042, 0.024, beam)
}

/**
 * The street cleaner in model space, standing at the origin facing -Z with
 * the broom held in front.
 */
function cleaner(model: Model) {
  const suit = 0x34495e,
    jacket = 0xd45c21,
    tape = 0xffcf76,
    leather = 0x52352d

  // Legs: boots, knee pads, reflective bands and thigh pockets.
  for (const s of [-1, 1]) {
    const boot = s * 0.19,
      step = s * 0.088
    model.part(shell(0.183, 0.12, 0.328, 0.056), rubber, boot, 0.067, step - 0.045)
    model.ball(boot, 0.144, step, 0.089, 0.131, 0.115, leather)
    const hip = new V(s * 0.106, 0.87, 0),
      knee = new V(s * 0.162, 0.489, step - 0.054)
    model.rod(hip, knee, 0.112, suit)
    model.rod(knee, new V(boot, 0.164, step), 0.092, suit)
    model.ball(knee.x, 0.48, knee.z, 0.105, 0.119, 0.113, iron)
    model.drum(s * 0.18, 0.293, step - 0.022, 0.101, 0.051, tape)
    model.drum(s * 0.178, 0.342, step - 0.031, 0.1, 0.024, orange)
    model.part(shell(0.108, 0.163, 0.15, 0.019), suit, s * 0.214, 0.693, step * 0.36)
  }

  // Torso, belt and holster.
  model.ball(0, 0.884, 0, 0.236, 0.154, 0.164, suit)
  model.ball(0, 1.195, -0.022, 0.263, 0.366, 0.196, jacket)
  model.part(shell(0.436, 0.435, 0.321, 0.082), jacket, 0, 1.156, -0.022)
  model.drum(0, 0.973, -0.022, 0.222, 0.094, rubber, 0.226, 20).scale(1, 1, 0.81)
  model.box(0, 0.97, -0.212, 0.088, 0.061, 0.023, brass)
  model.part(shell(0.112, 0.172, 0.117, 0.021), iron, 0.245, 0.959, 0.017)

  // Reflective harness, raised collar, zip and breast radio.
  model.part(shell(0.506, 0.06, 0.402, 0.029), tape, 0, 1.151, -0.022)
  for (const side of [-1, 1]) {
    model.part(shell(0.062, 0.284, 0.353, 0.026), tape, side * 0.131, 1.313, -0.026)
    model.box(side * 0.131, 1.314, -0.207, 0.021, 0.266, 0.012, ivory)
  }
  model.box(0, 1.233, -0.221, 0.023, 0.427, 0.017, iron)
  model.box(0.133, 1.292, -0.22, 0.089, 0.139, 0.058, rubber)
  model.drum(0.163, 1.386, -0.22, 0.008, 0.102, iron)
  model.box(0.126, 1.32, -0.254, 0.049, 0.017, 0.01, amber)
  model.drum(0, 1.466, -0.05, 0.161, 0.115, suit, 0.151, 18)

  // Ear defenders, hard hat, dark face shield and twin filter mask.
  model.ball(0, 1.616, -0.069, 0.145, 0.183, 0.148, 0xae7153)
  model.part(shell(0.271, 0.106, 0.131, 0.045), glass, 0, 1.646, -0.163)
  model.box(0, 1.677, -0.231, 0.195, 0.012, 0.009, 0x8bbaba)
  model.ball(0, 1.544, -0.196, 0.106, 0.087, 0.074, iron)
  for (const s of [-1, 1]) {
    model.ball(s * 0.145, 1.613, -0.048, 0.045, 0.085, 0.062, iron)
    model.ball(s * 0.17, 1.613, -0.05, 0.028, 0.063, 0.045, brass)
    model.part(
      new CylinderGeometry(0.042, 0.044, 0.052, 12).rotateX(Math.PI / 2),
      steel,
      0.077 * s,
      1.545,
      -0.243,
    )
    model.part(
      new CylinderGeometry(0.028, 0.028, 0.014, 12).rotateX(Math.PI / 2),
      rubber,
      0.077 * s,
      1.545,
      -0.272,
    )
  }
  model.ball(0, 1.744, -0.065, 0.166, 0.129, 0.175, orange)
  model.drum(0, 1.729, -0.093, 0.187, 0.029, brass, 0.184, 24)
  model.box(0, 1.825, -0.071, 0.055, 0.097, 0.217, orange)
  model.box(0, 1.78, -0.228, 0.092, 0.064, 0.046, rubber)
  model.box(0, 1.78, -0.255, 0.066, 0.035, 0.014, beam)

  // Blend the arm vertices from fixed shoulders to the moving grips.
  const firstArmPart = model.parts.length
  for (const s of [-1, 1]) {
    const shoulder = new V(0.215 * s, 1.38, -0.033),
      elbow = new V(0.302 * s, 1.132, -0.214)
    // Hands sit on the broom handle, which runs from (0, 1.52, -0.345) downward.
    const gripY = s > 0 ? 1.02 : 1.323
    const hand = new V(0.1 * (1.52 - gripY), gripY, -0.345 - 0.32 * (1.52 - gripY))
    model.ball(shoulder.x, shoulder.y, shoulder.z, 0.122, 0.125, 0.129, jacket)
    model.rod(shoulder, elbow, 0.094, jacket)
    model.rod(shoulder.clone().lerp(elbow, 0.52), shoulder.clone().lerp(elbow, 0.72), 0.099, tape)
    model.ball(elbow.x, elbow.y, elbow.z, 0.099, 0.1, 0.098, suit)
    model.rod(elbow, hand, 0.08, jacket)
    model.rod(elbow.clone().lerp(hand, 0.65), hand, 0.083, rubber)
    model.ball(hand.x, hand.y, hand.z, 0.079, 0.071, 0.078, leather)
    model.ball(hand.x + s * 0.054, hand.y + 0.036, hand.z - 0.034, 0.033, 0.038, 0.041, rubber)
  }
  for (const part of model.parts.slice(firstArmPart)) {
    const { joint, position } = part.attributes
    for (let i = 0; i < position.count; i++)
      joint.setX(i, armJoint + Math.min(1, Math.max(0, (-position.getZ(i) - 0.1) / 0.24)))
  }

  // Broom handle and head with alternating bristle tufts.
  model.joint = broomJoint
  model.rod(new V(0, 1.52, -0.345), new V(0.14, 0.12, -0.793), 0.021, brass)
  model.box(0.14, 0.127, -0.793, 0.521, 0.066, 0.113, suit)
  for (let i = -8; i <= 8; i++)
    model.box(0.14 + i * 0.03, 0.049, -0.793, 0.026, 0.094, 0.094, i % 3 ? leather : rubber)
}

/**
 * Builds the night-shift model: the truck on the road and, unless excluded,
 * the integrated cleaner on the pavement at the shared worker position.
 */
export function nightShiftModel(includeCleaner = true) {
  const model = new Model()
  truck(model)
  for (const part of model.parts) part.translate(truckX, worldgen.roads.road_height, truckZ)
  const firstCleanerPart = model.parts.length
  if (includeCleaner) cleaner(model)
  for (const part of model.parts.slice(firstCleanerPart))
    part.translate(workerX, sidewalkTop, workerZ)
  return model.build()
}
