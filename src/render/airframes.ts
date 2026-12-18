// Procedural skycraft hulls: four passenger taxis and the Needle express.
// Each part is tagged with a surface ID that the fleet shader in skycraft.ts
// reads to choose paint, glass, lamps, signage or metal.

import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

import { scenery } from '../core/config.ts'
import type { Profile } from '../core/destinations.ts'

export { foldedDepth, landing } from '../core/flight-height.ts'

/** Airframe names in model-index order. `identity().model` indexes this list. */
export const airframeNames = ['Crown', 'Lantern', 'Comet', 'Northline', 'Needle'] as const

/** One of the five skycraft airframes. */
export type Model = (typeof airframeNames)[number]

/**
 * Nose and tail planes of each airframe in metres along local Z (forward is -Z).
 * The lamps, their glow sprites and the drive wakes use the same end planes as the meshes.
 */
export const airframeEnds: Record<Model, [number, number]> = {
  Crown: [-2.37, 2.34],
  Lantern: [-2.22, 2.22],
  Comet: [-2.57, 2.36],
  Northline: [-2.92, 2.78],
  Needle: [-4.45, 2.66],
}

/**
 * Stable livery for a fleet ID: the model index into `airframeNames`, the paint index into
 * `scenery.fleet.paint` and a three-digit fleet number (100-999) shown on the doors.
 * Express and commuter profiles always fly the Needle and Northline.
 */
export function fleetLivery(profile: Profile, id: number) {
  const model = profile === 'express' ? 4 : profile === 'commuter' ? 3 : id % 3
  const palette = scenery.fleet.paint
  const paint = (id + Math.floor(id / 3) * 2) % palette.length
  return { model, paint, number: 100 + ((id * 37 + 41) % 900) }
}

/**
 * A horizontal hull section: height, half-width, nose Z, tail Z and corner radius,
 * all in metres. Joining sections lets each windscreen have its own rake.
 */
type Section = [number, number, number, number, number]

// Surface IDs, matched by the `tag` comparisons in the skycraft fleet shader.
const hull = 0,
  carbon = 1,
  glass = 2,
  alloy = 3,
  trim = 4,
  head = 5,
  tail = 6,
  drive = 7,
  beacon = 8,
  taxi = 9,
  fare = 10,
  route = 11,
  leg = 12,
  shoe = 13,
  stripe = 14,
  plate = 15,
  copper = 16

/** Collects tagged parts of one airframe and merges them into a single geometry. */
class Shell {
  parts: T.BufferGeometry[] = []

  /** Tag every vertex of `geometry` with `surface`, give it UVs and translate it into place. */
  add(geometry: T.BufferGeometry, surface: number, x = 0, y = 0, z = 0) {
    const count = geometry.attributes.position.count
    geometry.setAttribute(
      'surface',
      new T.BufferAttribute(new Float32Array(count).fill(surface), 1),
    )
    if (!geometry.attributes.uv)
      geometry.setAttribute('uv', new T.BufferAttribute(new Float32Array(2 * count), 2))
    this.parts.push(geometry.translate(x, y, z))
  }

  /** An axis-aligned box centred on (x, y, z) with size width x height x depth. */
  box(
    x: number,
    y: number,
    z: number,
    width: number,
    height: number,
    depth: number,
    surface = carbon,
  ) {
    this.add(new T.BoxGeometry(width, height, depth), surface, x, y, z)
  }

  /** A lofted band through rounded-rectangle sections, capped at both ends. */
  band(surface: number, ...sections: Section[]) {
    // Quarter-circle corners with shared vertices give continuous highlights.
    // Duplicate only the end caps so glass never inherits the roof normal.
    const steps = 5,
      ringSize = 4 * (steps + 1)
    const points: number[] = [],
      indices: number[] = []
    for (const [y, halfWidth, front, back, radius] of sections) {
      for (let corner = 0; corner < 4; corner++) {
        const cornerX = (corner < 2 ? 1 : -1) * (halfWidth - radius)
        const cornerZ = corner === 0 || corner === 3 ? front + radius : back - radius
        for (let i = 0; i <= steps; i++) {
          const angle = ((corner - 1 + i / steps) * Math.PI) / 2
          points.push(cornerX + radius * Math.cos(angle), y, cornerZ + radius * Math.sin(angle))
        }
      }
    }

    // Quads between consecutive rings.
    for (let row = 1; row < sections.length; row++)
      for (let j = 0; j < ringSize; j++) {
        const vertex = (row - 1) * ringSize + j,
          next = (row - 1) * ringSize + ((j + 1) % ringSize)
        indices.push(vertex, vertex + ringSize, next + ringSize, vertex, next + ringSize, next)
      }

    // Fan caps on copies of the first and last rings, wound to face outward.
    for (const end of [0, sections.length - 1]) {
      const first = points.length / 3
      points.push(...points.slice(3 * ringSize * end, 3 * ringSize * (end + 1)))
      for (let i = 1; i < ringSize - 1; i++)
        indices.push(first, first + (end ? i + 1 : i), first + (end ? i : i + 1))
    }

    const geometry = new T.BufferGeometry()
    geometry.setAttribute('position', new T.Float32BufferAttribute(points, 3))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    this.add(geometry, surface)
  }

  /** A six-sided rod of the given radius from (x0, y0, z0) to (x1, y1, z1). */
  rod(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    radius: number,
    surface: number,
  ) {
    const direction = new T.Vector3(x1 - x0, y1 - y0, z1 - z0)
    const geometry = new T.CylinderGeometry(radius, radius, direction.length(), 6)
    geometry.applyQuaternion(
      new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), direction.normalize()),
    )
    this.add(geometry, surface, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
  }

  /** A vertical 20-sided disc or frustum; `topRadius` defaults to `radius` (the bottom). */
  disk(
    x: number,
    y: number,
    z: number,
    radius: number,
    height: number,
    surface: number,
    topRadius = radius,
  ) {
    this.add(new T.CylinderGeometry(topRadius, radius, height, 20), surface, x, y, z)
  }

  /** One of the four shrouded lift units, with a stepped lip and recessed nozzle. */
  lift(x: number, z: number, radius: number) {
    this.disk(x, -0.35, z, radius * 0.76, 0.19, carbon, radius)
    this.disk(x, -0.238, z, radius, 0.037, trim)
    this.disk(x, -0.174, z, radius, 0.092, hull, radius * 1.01)
    this.disk(x, -0.104, z, radius * 1.01, 0.048, copper, radius * 0.92)
    this.disk(x, -0.065, z, radius * 0.84, 0.038, alloy)
    this.disk(x, -0.041, z, radius * 0.68, 0.018, carbon)
    // Nozzle rings, lit by the drive surface.
    this.disk(x, -0.455, z, radius * 0.71, 0.027, drive)
    this.disk(x, -0.477, z, radius * 0.52, 0.028, carbon)
    this.disk(x, -0.497, z, radius * 0.29, 0.023, drive)
    // Intake slats across the top of the shroud.
    for (let k = -2; k <= 2; k++)
      this.box(
        x + k * radius * 0.22,
        -0.028,
        z,
        0.028,
        0.012,
        radius * (1.03 - 0.055 * k * k),
        alloy,
      )
  }

  /** Landing gear under a lift unit. The shader lowers `leg` and `shoe` parts by the gear travel. */
  feet(x: number, z: number) {
    this.box(x, -0.53, z, 0.29, 0.135, 0.65, carbon)
    for (const direction of [-1, 1])
      this.box(x, -0.69, z + direction * 0.135, 0.132, 0.25, 0.095, leg)
    this.box(x, -0.63, z, 0.224, 0.176, 0.47, carbon)
    this.box(x, -0.84, z, 0.24, 0.114, 0.55, shoe)
  }

  /** A rear-facing exhaust of nested rings centred on (x, y, z) with outer radius scale `radius`. */
  exhaust(x: number, y: number, z: number, radius: number) {
    // [Z offset, radius scale, surface]; the first, deepest ring is the long housing.
    for (const [offset, size, surface] of [
      [-0.23, 1.17, carbon],
      [-0.105, 1.08, copper],
      [-0.04, 1, drive],
      [0, 0.73, carbon],
      [0.018, 0.47, drive],
    ]) {
      this.add(
        new T.CylinderGeometry(
          radius * size,
          radius * size,
          offset === -0.23 ? 0.32 : 0.05,
          14,
        ).rotateX(Math.PI / 2),
        surface,
        x,
        y,
        z + offset,
      )
    }
  }

  finish() {
    return mergeGeometries(this.parts)
  }
}

/** Half-width of a passenger airframe's body in metres. */
export function passengerWidth(name: Model) {
  return name === 'Northline' ? 1.13 : name === 'Lantern' ? 1.02 : name === 'Comet' ? 1.01 : 0.97
}

/** Local Z (metres) of the front and rear lift-unit pairs. */
export function liftStations(name: Model) {
  const [front, back] = airframeEnds[name]
  return [front + 0.73, back - 0.72]
}

/** Build a passenger taxi: Crown saloon, Lantern van, Comet sport or Northline coach. */
function passenger(shell: Shell, name: Model) {
  const van = name === 'Lantern',
    coach = name === 'Northline',
    sport = name === 'Comet'
  const [front, back] = airframeEnds[name]
  const halfWidth = passengerWidth(name)

  // Cabin profile: roof height, beltline height, windscreen and rear-screen bases (Z),
  // their horizontal run to the roof, and the roof half-width.
  const roof = coach ? 1.13 : van ? 1.04 : sport ? 0.63 : 0.82
  const belt = sport ? 0.105 : 0.18
  const sill = van || coach ? front + 0.15 : sport ? -1.58 : -1.31
  const rearSill = coach || van ? back - 0.18 : sport ? 1.99 : 1.52
  const rake = van ? 0.48 : coach ? 0.59 : sport ? 1.06 : 0.66
  const rearSlope = van || coach ? 0.24 : sport ? 0.98 : 0.49
  const roofHalfWidth = halfWidth - (van || coach ? 0.15 : 0.235)

  // Undertray, painted body, glasshouse and roof cap.
  shell.band(
    carbon,
    [-0.54, halfWidth - 0.28, front + 0.36, back - 0.24, 0.31],
    [-0.32, halfWidth - 0.02, front + 0.04, back - 0.05, 0.23],
    [-0.19, halfWidth, front, back, 0.2],
  )
  shell.band(
    hull,
    [-0.25, halfWidth - 0.048, front + 0.035, back - 0.035, 0.32],
    [-0.16, halfWidth, front, back, 0.32],
    [belt - 0.095, halfWidth, front + 0.02, back - 0.03, 0.33],
    [belt - 0.035, halfWidth - 0.022, front + 0.064, back - 0.07, 0.35],
    [belt, halfWidth - 0.07, front + 0.14, back - 0.14, 0.36],
  )
  shell.band(
    glass,
    [belt - 0.015, halfWidth - 0.083, sill, rearSill, 0.175],
    [
      belt + (roof - belt) * 0.55,
      (halfWidth - 0.083 + roofHalfWidth) * 0.5 + 0.027,
      sill + rake * 0.47,
      rearSill - rearSlope * 0.47,
      0.237,
    ],
    [roof, roofHalfWidth, sill + rake, rearSill - rearSlope, 0.19],
  )
  shell.band(
    sport ? carbon : hull,
    [roof - 0.014, roofHalfWidth + 0.043, sill + rake - 0.053, rearSill - rearSlope + 0.05, 0.15],
    [roof + 0.036, roofHalfWidth + 0.01, sill + rake - 0.014, rearSill - rearSlope + 0.01, 0.21],
    [roof + 0.074, roofHalfWidth - 0.061, sill + rake + 0.048, rearSill - rearSlope - 0.05, 0.24],
    [roof + 0.102, roofHalfWidth - 0.25, sill + rake + 0.19, rearSill - rearSlope - 0.17, 0.22],
  )

  const liftRadius = coach ? 0.51 : van ? 0.435 : sport ? 0.4 : 0.43
  for (const side of [-1, 1]) {
    const x = side * halfWidth

    // Side pods, sill strakes, belt trim and the painted or chequered stripe.
    shell.box(x - side * 0.14, -0.421, 0, 0.24, 0.241, back - front - 1.38, hull)
    shell.box(x - side * 0.154, -0.56, 0, 0.265, 0.078, back - front - 1.49, carbon)
    for (const dz of [-0.72, 0.21, 0.97])
      shell.box(x - side * 0.013, -0.425, dz, 0.018, 0.198, 0.021, carbon)
    shell.box(x, -0.275, 0, 0.125, 0.12, back - front - 0.84, carbon)
    shell.box(x + side * 0.067, -0.276, 0, 0.019, 0.036, back - front - 1.01, trim)
    shell.box(x, -0.071, 0, 0.04, 0.123, back - front - 0.52, sport ? carbon : stripe)
    shell.box(x, 0.021, 0.05, 0.038, 0.024, back - front - 0.68, alloy)

    for (const z of liftStations(name)) {
      shell.lift(x + side * 0.056, z, liftRadius)
      shell.feet(side * halfWidth * 0.68, z)
    }

    // Windscreen seals and the central door posts follow the glass.
    for (const [z, roofZ] of [
      [sill + 0.174, sill + rake + 0.14],
      [rearSill - 0.174, rearSill - rearSlope - 0.14],
      [0.19, sport ? 0.45 : 0.19],
    ]) {
      shell.rod(x - side * 0.082, belt, z, side * roofHalfWidth, roof, roofZ, 0.046, carbon)
    }
    if (coach || van)
      for (const z of [-0.81, 1.16])
        shell.rod(x - side * 0.082, belt, z, side * roofHalfWidth, roof, z, 0.04, alloy)
    if (coach)
      for (const z of [-1.62, 1.88])
        shell.rod(x - side * 0.082, belt, z, side * roofHalfWidth, roof, z, 0.04, carbon)

    // Door handles, door seam and the fleet-number panel (route board on the coach).
    for (const z of sport ? [0.4] : [0.07, 1.02])
      shell.box(x + side * 0.029, belt - 0.115, z, 0.039, 0.047, 0.202, alloy)
    shell.box(x + side * 0.022, -0.056, 0.21, 0.023, 0.33, 0.018, carbon)
    shell.box(x + side * 0.033, -0.094, -0.46, 0.026, 0.253, 0.77, coach ? route : fare)

    // Mirror arm, mirror housing and its amber repeater.
    shell.rod(
      x - side * 0.13,
      belt + 0.07,
      sill + 0.37,
      x + side * 0.2,
      belt + 0.17,
      sill + 0.29,
      0.029,
      alloy,
    )
    shell.box(x + side * 0.21, belt + 0.18, sill + 0.29, 0.157, 0.115, 0.237, carbon)
    shell.box(x + side * 0.21, belt + 0.18, sill + 0.168, 0.126, 0.038, 0.018, beacon)

    // Headlamp housing: round twin lamps on the van, light bars elsewhere.
    shell.box(side * 0.56, -0.073, front - 0.008, 0.448, 0.178, 0.067, carbon)
    if (van) {
      for (const dx of [-0.094, 0.094])
        shell.add(
          new T.CylinderGeometry(0.078, 0.078, 0.066, 12).rotateX(Math.PI / 2),
          head,
          side * 0.56 + dx,
          -0.066,
          front - 0.046,
        )
    } else {
      for (const dy of sport ? [0] : [-0.041, 0.041])
        shell.box(side * 0.56, dy - 0.073, front - 0.052, 0.391, 0.038, 0.026, head)
    }

    // Tail-lamp housing with three lenses, exhaust and underbody rail.
    shell.box(side * 0.61, -0.087, back, 0.494, 0.16, 0.066, carbon)
    for (let j = 0; j < 3; j++)
      shell.box(side * (0.47 + j * 0.146), -0.078, back + 0.041, 0.113, 0.087, 0.019, tail)
    shell.exhaust(side * 0.55, -0.332, back + 0.035, sport ? 0.174 : 0.129)
    shell.box(side * 0.26, -0.543, 0, 0.082, 0.044, 2.71, trim)

    // Comet rear wing on twin uprights; roof rails on the van and coach.
    if (sport) {
      shell.box(side * 0.7, 0.262, 1.96, 0.074, 0.38, 0.14, alloy)
      shell.box(side * 0.82, 0.446, 2, 0.65, 0.07, 0.34, carbon)
    }
    if (van || coach)
      shell.box(side * (roofHalfWidth - 0.08), roof + 0.115, 0.19, 0.055, 0.085, 2.97, alloy)
  }

  // Front grille and bumper, and the rear number plate.
  shell.box(0, -0.079, front - 0.017, 0.623, 0.18, 0.051, carbon)
  for (const y of [-0.123, -0.076, -0.029])
    shell.box(0, y, front - 0.046, 0.588, 0.014, 0.012, alloy)
  shell.box(0, -0.305, front + 0.012, 1.54, 0.078, 0.162, carbon)
  shell.box(0, -0.287, front - 0.072, 1.35, 0.025, 0.011, trim)
  shell.box(0, -0.087, back + 0.026, 0.45, 0.143, 0.043, plate)

  if (coach) {
    // Roof pod with cooling fins and the illuminated destination board.
    shell.box(0, roof + 0.15, 0.34, 1.25, 0.166, 2.89, carbon)
    for (let j = 0; j < 7; j++)
      shell.box(0, roof + 0.245, j * 0.25 - 0.41, 1.09, 0.036, 0.11, alloy)
    shell.box(0, roof - 0.096, sill + rake - 0.092, 1.21, 0.185, 0.11, route)
  } else {
    // Roof taxi sign between two end plates.
    const y = roof + 0.14
    shell.box(0, y, 0, 0.89, 0.086, 0.329, carbon)
    shell.box(0, y + 0.126, 0, 0.79, 0.208, 0.223, taxi)
    for (const side of [-1, 1]) shell.box(side * 0.403, y + 0.13, 0, 0.042, 0.19, 0.22, carbon)
    // Bonnet vents ahead of the windscreen.
    if (!van)
      for (const side of [-1, 1])
        shell.box(
          side * 0.308,
          belt + 0.007,
          (front + sill + 0.14) / 2,
          0.08,
          0.022,
          sill - front - 0.22,
          carbon,
        )
  }
}

/** Build the Needle express: a dart hull with swept wings and two engine nacelles. */
function express(shell: Shell) {
  shell.band(
    hull,
    [-0.365, 0.44, -3.14, 2.34, 0.19],
    [0, 0.819, -4.45, 2.5, 0.29],
    [0.24, 0.62, -2.33, 2.4, 0.19],
  )
  shell.band(glass, [0.217, 0.566, -2.37, 0.763, 0.145], [0.758, 0.37, -0.84, 0.32, 0.102])
  shell.band(carbon, [0.74, 0.392, -0.872, 0.383, 0.12], [0.81, 0.33, -0.76, 0.26, 0.12])

  for (const side of [-1, 1]) {
    // Canopy frame, flank trim and the swept headlamp strip.
    shell.rod(side * 0.42, 0.18, -2.52, side * 0.285, 0.8, -0.79, 0.035, alloy)
    shell.rod(side * 0.64, 0.13, -1.69, side * 0.64, 0.13, 2.18, 0.035, trim)
    shell.rod(side * 0.19, -0.052, -4.16, side * 0.516, -0.054, -2.69, 0.038, head)

    // Swept wing, extruded from its planform and mirrored for the left side.
    const wing = new T.ExtrudeGeometry(
      new T.Shape([
        new T.Vector2(0.47, -0.82),
        new T.Vector2(2.44, 1.63),
        new T.Vector2(2.29, 2.21),
        new T.Vector2(0.51, 1.75),
      ]),
      { depth: 0.105, bevelEnabled: false },
    )
    // Extrusions are unindexed, unlike the remaining components.
    wing.setIndex(Array.from({ length: wing.attributes.position.count }, (_, i) => i))
    wing.rotateX(Math.PI / 2)
    if (side < 0) wing.rotateZ(Math.PI)
    shell.add(wing, alloy, 0, side < 0 ? -0.135 : -0.03, 0)
    shell.rod(side * 0.55, -0.07, -0.75, side * 2.43, -0.07, 1.64, 0.043, trim)

    // Engine nacelle, exhaust, tail fin with its lamp, and the keel trim.
    shell.add(
      new T.CylinderGeometry(0.27, 0.39, 2.53, 12).rotateX(Math.PI / 2),
      carbon,
      side * 1.02,
      0.025,
      1.32,
    )
    shell.exhaust(side * 1.02, 0.025, 2.66, 0.31)
    shell.box(side * 1.03, 0.54, 1.94, 0.092, 0.93, 0.53, hull)
    shell.box(side * 1.03, 1.02, 1.94, 0.094, 0.035, 0.53, tail)
    shell.box(side * 0.332, -0.37, 0, 0.061, 0.027, 4.55, trim)
  }
}

/**
 * Merged geometry for one airframe in local metres, origin at the body centre,
 * forward along -Z. Carries `position`, `normal`, `uv` and a per-vertex `surface` ID.
 */
export function airframe(name: Model) {
  const shell = new Shell()
  if (name === 'Needle') express(shell)
  else passenger(shell, name)
  return shell.finish()
}
