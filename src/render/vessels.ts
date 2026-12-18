// Ferry piers: the graded walkway, mooring posts, rope rails, shelter and moored skiff that
// line each bank of a river crossing. Built once per route into the shared street kit.

import { Color } from 'three'

import { waterY } from '../core/waterways.ts'
import { pierLanding, pierOffset, pierHalfWidth, type Route } from './harbour.ts'
import { StreetKit, amber, teal, iron, concrete, wood, signPier, V } from './street-kit.ts'

const hazard = new Color('#ff9033'),
  rope = new Color('#c5ae80'),
  cap = new Color('#aac5d4')
const hull = new Color('#282f48'),
  paint = new Color('#798392'),
  warm = amber.clone().multiplyScalar(0.58)

/** Distances from the shore, in metres, of the three mooring posts on each pier. */
const postStations = [1, 5.9, 12.8]

/**
 * Adds both piers of a ferry route to `kit`. Local coordinates are `across` (metres from the
 * pier centreline, +X) and `along` (metres from the shore towards the water); the walking
 * surface follows `landing().top` so beams, boards and rails share the ramp grade.
 */
export function addFerryPiers(kit: StreetKit, route: Route) {
  const x = route.x + pierOffset

  for (const low of [false, true]) {
    const { shore, sign, gate, top, rampStart, rampEnd } = pierLanding(route, low)

    const box = (
      across: number,
      y: number,
      along: number,
      width: number,
      height: number,
      depth: number,
      color: Color,
      kind = 0,
      rise = 0,
    ) =>
      kit.box(x + across, y, shore + sign * along, width, height, depth, color, kind, rise * sign)

    const cylinder = (
      across: number,
      y: number,
      along: number,
      diameter: number,
      height: number,
      color: Color,
    ) => kit.cylinder(x + across, y, shore + sign * along, diameter, height, color)

    /** A sloped box from `start` to `end` along the pier that follows the walking grade. */
    function run(
      across: number,
      offset: number,
      start: number,
      end: number,
      width: number,
      height: number,
      color: Color,
    ) {
      const near = top(start),
        far = top(end)
      box(
        across,
        (near + far) / 2 + offset,
        (start + end) / 2,
        width,
        height,
        end - start,
        color,
        0,
        far - near,
      )
    }

    // Deck beams, edge strips and boards follow the same grade as feet.
    for (const [start, end] of [
      [-0.7, rampStart],
      [rampStart, rampEnd],
      [rampEnd, 13.5],
    ]) {
      run(0, -0.23, start, end, pierHalfWidth * 2, 0.32, iron)
      for (const side of [-1, 1]) {
        run(side * 1.85, -0.126, start, end, 0.22, 0.115, paint)
        run(side * 1.85, 0.004, Math.max(0, start), Math.min(end, 13.2), 0.095, 0.014, hazard)
      }
    }
    for (let i = 0; i < 52; i++) {
      const along = 0.17 + i * 0.255
      run(0, -0.04, along - 0.122, along + 0.122, 3.82, 0.08, wood)
      if (i % 2 === 0)
        for (const across of [-1.46, 1.46])
          box(across, top(along) + 0.006, along, 0.083, 0.013, 0.057, cap)
    }

    // Short nosing beside the boarding door stays clear of the passing hull.
    if (!route.cargo) box(-pierHalfWidth + 0.02, top(gate) - 0.03, gate, 0.12, 0.06, 1.06, paint)

    addRopeRails(kit, x, shore, sign, top)
    addMooringPosts(cylinder, top)
    addShelter(kit, box, cylinder, x, shore, sign, top)

    // Seat the skiff hull below the surface and tie its bow to the pier.
    if (!route.cargo && !low) addSkiff(kit, box, x, shore, sign, top)
  }
}

type PierBox = (
  across: number,
  y: number,
  along: number,
  width: number,
  height: number,
  depth: number,
  color: Color,
  kind?: number,
) => void

type PierCylinder = (
  across: number,
  y: number,
  along: number,
  diameter: number,
  height: number,
  color: Color,
) => void

/** Sagging rope between consecutive mooring posts, eight segments per span. */
function addRopeRails(
  kit: StreetKit,
  x: number,
  shore: number,
  sign: number,
  top: (along: number) => number,
) {
  const tie = (along: number) => top(along) + 0.91
  for (const [start, end] of [
    [postStations[0], postStations[1]],
    [postStations[1], postStations[2]],
  ]) {
    let previous = new V(x + 1.74, tie(start), shore + sign * start)
    for (let i = 1; i <= 8; i++) {
      const u = i / 8,
        along = start + (end - start) * u
      const next = new V(
        x + 1.74,
        tie(start) + (tie(end) - tie(start)) * u - 1.38 * u * (1 - u),
        shore + sign * along,
      )
      kit.bar(previous, next, 0.046, rope)
      previous = next
    }
  }
}

/** Banded piles on both edges, driven from below the waterline to rail height. */
function addMooringPosts(cylinder: PierCylinder, top: (along: number) => number) {
  for (const along of postStations) {
    const deck = top(along)
    for (const across of [-1.74, 1.74]) {
      const base = waterY - 0.2,
        head = deck + 1.02
      cylinder(across, (base + head) / 2, along, 0.315, head - base, hull)
      cylinder(across, deck + 0.21, along, 0.43, 0.13, iron)
      cylinder(across, deck + 0.85, along, 0.35, 0.065, hazard)
      cylinder(across, deck + 1.05, along, 0.295, 0.14, warm)
      cylinder(across, deck + 1.15, along, 0.36, 0.07, paint)
    }
  }
}

/** Shelter canopy and sign, bench, ticket validator, edge chevrons and end bollards. */
function addShelter(
  kit: StreetKit,
  box: PierBox,
  cylinder: PierCylinder,
  x: number,
  shore: number,
  sign: number,
  top: (along: number) => number,
) {
  const floor = top(0)
  for (const across of [-1.58, 1.58]) box(across, floor + 1.6, 5, 0.14, 3.2, 0.14, concrete)
  box(0, floor + 2.92, 5, 3.4, 0.87, 0.16, teal, signPier)
  box(0, floor + 3.46, 5, 3.83, 0.17, 1.13, iron)
  box(0, floor + 3.35, 5, 3.51, 0.05, 1.04, warm)

  // Slatted waiting bench and ticket validator on the level section.
  for (const along of [2.34, 3.86]) {
    box(1.23, floor + 0.195, along, 0.52, 0.39, 0.078, iron)
    box(1.47, floor + 0.6, along, 0.069, 0.72, 0.08, paint)
  }
  for (let i = 0; i < 4; i++) {
    box(1.03 + i * 0.12, floor + 0.43, 3.1, 0.107, 0.07, 1.84, wood)
    box(1.41, floor + 0.56 + i * 0.114, 3.1, 0.058, 0.098, 1.84, wood)
  }
  cylinder(-1.29, floor + 0.53, 4.51, 0.123, 1.06, paint)
  box(-1.29, floor + 1.1, 4.51, 0.42, 0.51, 0.24, hull)
  box(-1.29, floor + 1.17, 4.38, 0.32, 0.19, 0.035, teal)
  box(-1.29, floor + 0.99, 4.38, 0.19, 0.035, 0.04, hazard)

  // Alternating hazard stripes across the pier end.
  for (let i = 0; i < 13; i++)
    box((i - 6) * 0.276, top(13.19) + 0.01, 13.19, 0.272, 0.02, 0.18, i % 2 ? iron : hazard)

  for (const across of [-1.56, 1.56]) {
    box(across, top(13.4) - 0.175, 13.4, 0.42, 0.35, 0.19, hull)
    box(across, floor + 0.97, 5, 0.24, 0.13, 0.24, hazard)
    kit.bar(
      new V(x + across, floor + 1.97, shore + sign * 5),
      new V(x + across * 0.53, floor + 2.56, shore + sign * 5),
      0.094,
      paint,
    )
  }
}

/** A small moored skiff with mast, wheelhouse and bow line, seated below the waterline. */
function addSkiff(
  kit: StreetKit,
  box: PierBox,
  x: number,
  shore: number,
  sign: number,
  top: (along: number) => number,
) {
  const keel = waterY - 0.12
  box(3, keel + 0.255, 9, 1.6, 0.51, 4.4, hull)
  for (const side of [-1, 1]) {
    box(3 + side * 0.76, keel + 0.61, 9, 0.12, 0.24, 4.5, wood)
    box(3, keel + 0.58, 9 + side * 1.1, 1.44, 0.12, 0.42, concrete)
  }
  box(3, keel + 0.78, 11, 0.59, 0.82, 0.4, iron)
  box(3, keel + 2, 8, 0.065, 3.1, 0.065, paint)
  kit.bar(
    new V(x + 3, keel + 3.4, shore + sign * 8),
    new V(x + 3, keel + 0.7, shore + sign * 11),
    0.028,
    concrete,
  )
  kit.bar(
    new V(x + 2.24, keel + 0.72, shore + sign * 7),
    new V(x + 1.74, top(postStations[1]) + 0.2, shore + sign * postStations[1]),
    0.035,
    rope,
  )
}
