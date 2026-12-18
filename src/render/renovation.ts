// Scaffolding, safety netting and a tower crane wrapped around the front of a block under
// renovation. Geometry is appended to a shared StreetKit batch; nothing here is collidable.

import { Color } from 'three'

import type { Block } from '../core/buildings.ts'
import { StreetKit, V, amber, concrete, iron, net } from './street-kit.ts'

export { renovating } from '../core/obstacles.ts'

const oxide = new Color('#a35936')
const netting = new Color('#426777')

/** Height of one scaffold lift in metres. */
const LIFT_HEIGHT = 3

/** The first working deck starts this far above the street, in metres. */
const SCAFFOLD_BASE = 6

/**
 * Add the scaffold and crane for one renovating block to `kit`.
 * The scaffold stands 1.55 m in front of the block's min-z face and the crane mast rises
 * 1 m further out, 2 m in from the min-x end. All dimensions are in metres.
 */
export function addRenovation(kit: StreetKit, block: Block) {
  const { min, max } = block.box
  const centreX = (min.x + max.x) / 2,
    z = min.z - 1.55,
    width = max.x - min.x - 2
  const bays = Math.ceil(width / 3.4),
    rows = Math.min(9, Math.floor((max.y - SCAFFOLD_BASE) / LIFT_HEIGHT))
  const bayWidth = width / bays

  // Standards, diagonal braces and netting on every lift except each third one.
  for (let i = 0; i <= bays; i++) {
    const left = centreX + width * (i / bays - 0.5)
    kit.box(left, 3 + rows * 1.5, z, 0.094, 6 + rows * 3, 0.094, concrete)
    if (i === bays) continue
    for (let row = 0; row < rows; row++) {
      const y = SCAFFOLD_BASE + row * LIFT_HEIGHT
      kit.bar(new V(left, y, z), new V(left + bayWidth, y + 3, z), 0.055, iron)
      if (row % 3 !== 0)
        kit.box(left + bayWidth / 2, y + 1.5, z - 0.09, bayWidth - 0.06, 2.93, 0.03, netting, net)
    }
  }

  // Walkway decks, with a rust-coloured toe board on every third lift.
  for (let row = 0; row <= rows; row++) {
    kit.box(centreX, 6 + row * 3, z + 0.71, width, 0.16, 1.65, iron)
    if (row % 3 === 0) kit.box(centreX, 6.06 + row * 3, z - 0.14, width, 0.047, 0.05, oxide)
  }

  // Keep the hoist outside the glass and above pedestrian head height.
  const mast = min.x + 2,
    front = z - 1,
    craneTop = rows * 3 + 12
  for (const side of [-1, 1])
    kit.box(mast + side * 0.56, craneTop / 2, front, 0.16, craneTop, 0.22, oxide)
  for (let y = 0; y < craneTop; y += 2)
    kit.bar(new V(mast - 0.56, y, front), new V(mast + 0.56, y + 2, front), 0.095, oxide)

  // Lattice jib: two chords with twelve diagonal web members, then the pendant ties.
  for (let j = 0; j < 2; j++)
    kit.box(mast + width * 0.32, craneTop - 3 + j, front, width * 1.02, 0.19, 0.6, oxide)
  for (let j = 0; j < 12; j++) {
    const webX = mast + width * (-0.19 + j * 0.085)
    kit.bar(
      new V(webX, craneTop - 3, front),
      new V(webX + width * 0.085, craneTop - 2, front),
      0.1,
      oxide,
    )
  }
  for (const reach of [-0.17, 0.8])
    kit.bar(
      new V(mast, craneTop, front),
      new V(mast + width * reach, craneTop - 2, front),
      0.045,
      iron,
    )

  // Stacked counterweights, a caged cab and a two-line travelling hoist.
  const ballast = mast - width * 0.14
  for (let i = 0; i < 4; i++)
    kit.box(ballast, craneTop - 3.22 - i * 0.32, front, 1.8, 0.289, 1.1, concrete)
  for (const side of [-1, 1]) {
    kit.box(ballast + side * 0.62, craneTop - 3.7, front, 0.13, 1.33, 1.18, iron)
    kit.box(mast + 1.2 + side * 0.629, craneTop - 3.8, front, 0.094, 1.46, 1.415, oxide)
    kit.box(mast + 1.2, craneTop - 3.62, front + side * 0.679, 0.077, 0.71, 0.073, iron)
  }
  kit.box(mast + 1.2, craneTop - 3.135, front, 1.75, 0.14, 1.68, oxide)
  kit.box(mast + 1.2, craneTop - 4.48, front, 1.71, 0.189, 1.63, oxide)
  kit.cylinder(mast, craneTop + 0.11, front, 0.44, 0.28, iron)
  kit.cylinder(mast, craneTop + 0.34, front, 0.202, 0.25, amber)
  kit.box(mast + 1.2, craneTop - 3.8, front, 1.36, 1.4, 1.28, iron)
  kit.box(mast + 1.2, craneTop - 3.6, front, 1.39, 0.59, 1.31, amber)

  // Trolley with two sheaves, the hoist lines, hook block and hook.
  const trolley = mast + width * 0.68
  kit.box(trolley, craneTop - 3.18, front, 1.1, 0.31, 0.84, iron)
  for (const side of [-1, 1]) {
    kit.cylinder(trolley + side * 0.31, craneTop - 3.19, front, 0.47, 0.91, oxide, 'z')
    kit.bar(
      new V(trolley + side * 0.31, craneTop - 3.28, front),
      new V(trolley + side * 0.13, craneTop - 9, front),
      0.043,
      concrete,
    )
  }
  const hook = craneTop - 9
  kit.box(trolley, hook, front, 0.53, 0.694, 0.49, oxide)
  kit.cylinder(trolley, hook, front, 0.39, 0.55, iron, 'z')
  kit.cylinder(trolley, hook, front, 0.19, 0.6, concrete, 'z')
  kit.cylinder(trolley, craneTop - 9.48, front, 0.107, 0.354, iron)
  kit.bar(
    new V(trolley, craneTop - 9.632, front),
    new V(trolley + 0.22, craneTop - 9.766, front),
    0.097,
    iron,
  )
  kit.bar(
    new V(trolley + 0.22, craneTop - 9.766, front),
    new V(trolley + 0.39, craneTop - 9.51, front),
    0.085,
    iron,
  )
}
