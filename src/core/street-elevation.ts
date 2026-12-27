// Street grades in metres above the waterfront. World simulation positions use
// height above this datum so a floor, its occupants and its trim move together.
import { MathUtils } from 'three'
import { worldgen } from './config.ts'
import { chunkSize, roadsBetween } from './roads.ts'
import { hash, Rng } from './seed.ts'
import { bankSample, pairAt } from './waterways.ts'

const { relief, waterways, roads } = worldgen

/** Two street knots per smallest common road module, also a bank knot by default. */
export const gradeStep = waterways.sample_step

// Quarter the source interval so a vertical curve spans three road segments.
const subdivisions = 4
/** Spacing of the triangulated street surface in metres. */
export const streetStep = gradeStep / subdivisions
/** Length of a vertical curve in metres, centred on each grade break. */
export const curveLength = 3 * streetStep
const radius = curveLength / 2

// A tile contains 16 streamed cells on a side. The guard covers the furthest
// possible influence of a low valley, even across closely spaced junctions.
const tileSize = (16 * chunkSize) / gradeStep
const samples = tileSize * subdivisions
const guardFor = (c: typeof relief) => Math.ceil((3 * c.summit_m) / (gradeStep * c.max_grade)) + 4

/** Bound raster work and require a positive climb and flatter intersection aprons. */
export function validateRelief(c = relief) {
  if (
    !Object.values(c).every(Number.isFinite) ||
    c.summit_m < 0 ||
    c.max_grade <= 0 ||
    c.max_grade > 0.4 ||
    c.intersection_grade < 0 ||
    c.intersection_grade > c.max_grade ||
    c.wave_m < roads.major_spacing ||
    c.downtown_radius_m < 0 ||
    guardFor(c) > tileSize ||
    !Number.isInteger(tileSize) ||
    tileSize > 1024
  )
    throw RangeError('Invalid street relief or unbounded grade raster')
}
validateRelief()
const guard = guardFor(relief)
const side = tileSize + 2 * guard
const rng = new Rng(hash(worldgen.seed, 843))
const phaseA = rng.double() * Math.PI * 2,
  phaseB = rng.double() * Math.PI * 2
const frequency = (2 * Math.PI) / relief.wave_m

// Constrain the height difference across each edge. Flatten the approaches to
// intersections, including the full width of a minor carriageway.
function profile(start: number) {
  const positions = Float64Array.from({ length: side }, (_, i) => i * gradeStep)
  const limits = new Float32Array(side).fill(gradeStep * relief.max_grade)
  const apron = roads.major_width / 2 + gradeStep
  for (const road of roadsBetween(start - apron, start + side * gradeStep + apron)) {
    const center = Math.round((road.position - start) / gradeStep)
    const half = Math.ceil(road.half / gradeStep)
    // Move the break out just enough that the averaging window never
    // reaches uphill from a vertex inside the carriageway.
    const edge = Math.max(half * gradeStep, Math.ceil(road.half / streetStep) * streetStep + radius)
    if (center - half >= 0 && center - half < side)
      positions[center - half] = center * gradeStep - edge
    if (center + half >= 0 && center + half < side)
      positions[center + half] = center * gradeStep + edge
    for (let k = center - half + 1; k <= center + half; k++)
      if (k >= 0 && k < side) limits[k] = gradeStep * relief.intersection_grade
  }
  const source = limits.slice()
  for (let k = 1; k < side; k++) {
    // Shorter approaches have less room to gain altitude.
    limits[k] *= Math.min(1, (positions[k] - positions[k - 1]) / gradeStep)
  }
  return { limits, positions, source }
}

// The lower envelope of grade cones in the road grid metric. Two separable
// sweeps give exactly the same result regardless of tile traversal direction.
function constrain(data: Float32Array, cost: Float32Array, stride: number) {
  for (let i = 0; i < side; i++) {
    let index = stride === 1 ? i * side : i
    for (let k = 1; k < side; k++) {
      index += stride
      data[index] = Math.min(data[index], data[index - stride] + cost[k])
    }
    for (let k = side - 1; k > 0; k--) {
      index -= stride
      data[index] = Math.min(data[index], data[index + stride] + cost[k])
    }
  }
}

// A shoreline can turn across a cell. Include both cells of the interpolation
// and smoothing support on either side, also at merged canal mouths.
function extent(id: number, knot: number) {
  let low = Infinity,
    high = -Infinity
  for (let k = knot - 2; k <= knot + 2; k++) {
    const bank = bankSample(id, k)
    low = Math.min(low, bank.low)
    high = Math.max(high, bank.high)
  }
  return { low, high }
}

// Integrate each linear interval over a sliding box. The trapezoid rule
// is exact here because all the breaks fall on half-step boundaries.
// Averaging slopes keeps the maximum grade and never overshoots a crest.
function roundRows(input: Float32Array, positions: Float64Array, rows: number) {
  const output = new Float32Array(rows * samples)
  const line = new Float32Array(2 * samples + 6)
  for (let row = 0; row < rows; row++) {
    const start = row * side
    let k = guard - 2
    for (let i = 0; i < line.length; i++) {
      const x = guard * gradeStep + (i * streetStep) / 2 - radius
      while (positions[k + 1] <= x) k++
      const t = (x - positions[k]) / (positions[k + 1] - positions[k])
      line[i] = input[start + k] + t * (input[start + k + 1] - input[start + k])
    }
    // Transpose for the next pass.
    for (let i = 0; i < samples; i++) {
      const n = 2 * i
      output[i * rows + row] =
        (line[n] +
          2 * (line[n + 1] + line[n + 2] + line[n + 3] + line[n + 4] + line[n + 5]) +
          line[n + 6]) /
        12
    }
  }
  return output
}

function build(i: number, j: number) {
  const startX = (i * tileSize - guard) * gradeStep,
    startZ = (j * tileSize - guard) * gradeStep
  const field = new Float32Array(side * side)
  const margin = waterways.quay_width + 2 * gradeStep
  for (let u = 0; u < side; u++) {
    const x = startX + u * gradeStep
    const wave = x * frequency + phaseA
    const knot = Math.round(x / gradeStep)
    let last = NaN,
      main,
      canal
    for (let v = 0; v < side; v++) {
      const z = startZ + v * gradeStep
      const id = pairAt(z)
      if (id !== last || !main || !canal) {
        last = id
        main = extent(id, knot)
        canal = extent(id + 1, knot)
      }
      if (
        (z >= main.low - margin && z <= main.high + margin) ||
        (z >= canal.low - margin && z <= canal.high + margin)
      )
        continue
      const w = z * frequency + phaseB
      // Long diagonal folds with shorter spurs. The central waterfront is kept low.
      const ridge =
        0.59 +
        0.22 * Math.sin(wave * 0.63 + w * 0.46) +
        0.14 * Math.sin(w - 0.42 * wave) +
        0.05 * Math.cos(1.7 * wave + 1.1 * w)
      // The founding expressway follows a level cut with flat merge lanes.
      const radius = Math.hypot(x, z)
      const corridor = MathUtils.smoothstep(
        Math.abs(z),
        roads.major_width + gradeStep,
        roads.major_spacing,
      )
      field[v * side + u] =
        relief.summit_m *
        ridge *
        corridor *
        MathUtils.smoothstep(
          radius,
          relief.downtown_radius_m,
          relief.downtown_radius_m + roads.major_spacing,
        )
    }
  }
  const across = profile(startX),
    along = profile(startZ)
  constrain(field, across.source, 1)
  constrain(field, along.source, side)
  const smooth = field.slice()
  // Round crests with a separable binomial filter. The extra bank setback
  // keeps every shoreline vertex at zero after smoothing.
  for (let v = 1; v < side - 1; v++)
    for (let u = 1; u < side - 1; u++) {
      const k = v * side + u
      smooth[k] =
        (4 * field[k] +
          2 * (field[k - 1] + field[k + 1] + field[k - side] + field[k + side]) +
          field[k - side - 1] +
          field[k - side + 1] +
          field[k + side - 1] +
          field[k + side + 1]) /
        16
    }
  // Smoothing leaks the uphill grade back into the kerb lanes. Re-project
  // onto the width constraints on the guarded grid before taking the tile.
  // Keep the original site survey independent of the finished road curves.
  constrain(smooth, across.source, 1)
  constrain(smooth, along.source, side)
  const survey = new Float32Array(tileSize * tileSize)
  for (let row = 0; row < tileSize; row++) {
    const start = (row + guard) * side + guard
    survey.set(smooth.subarray(start, start + tileSize), row * tileSize)
  }
  constrain(smooth, across.limits, 1)
  constrain(smooth, along.limits, side)
  const rows = roundRows(smooth, across.positions, side)
  return { survey, surface: roundRows(rows, along.positions, samples) }
}

// Direct-mapped slots avoid allocating strings in the suspension and crowd loops.
const tiles: Array<{ i: number; j: number; data: ReturnType<typeof build> } | undefined> = []
function knot(x: number, z: number, size: number, survey: boolean) {
  const i = Math.floor(x / size),
    j = Math.floor(z / size)
  const slot = (i & 7) + 8 * (j & 7)
  let tile = tiles[slot]
  if (!tile || tile.i !== i || tile.j !== j) tiles[slot] = tile = { i, j, data: build(i, j) }
  return (survey ? tile.data.survey : tile.data.surface)[(z - j * size) * size + x - i * size]
}

/** Finished elevation at integer streetStep indices in metres. */
export function elevationKnot(x: number, z: number) {
  return knot(x, z, samples, false)
}

function surveyKnot(x: number, z: number) {
  return knot(x, z, tileSize, true)
}

/** Pre-construction terrain in metres for seeded lake eligibility only. */
export function surveyElevation(x: number, z: number) {
  return interpolate(x / gradeStep, z / gradeStep, surveyKnot)
}

/** Absolute street elevation in metres. The diagonal matches the XZ ground mesh. */
export function streetElevation(x: number, z: number) {
  return interpolate(x / streetStep, z / streetStep, elevationKnot)
}

function interpolate(u: number, v: number, at: typeof elevationKnot) {
  const i = Math.floor(u),
    j = Math.floor(v),
    a = u - i,
    b = v - j
  const left = at(i, j),
    right = at(i + 1, j + 1)
  const east = at(i + 1, j),
    south = at(i, j + 1)
  return a + b <= 1
    ? left * (1 - a - b) + east * a + south * b
    : right * (a + b - 1) + east * (1 - b) + south * (1 - a)
}

/** Signed rise per horizontal metre along a unit XZ direction, centred on the axle. */
export function gradeAlong(x: number, z: number, dx: number, dz: number, span = gradeStep) {
  const half = span / 2
  return (
    (streetElevation(x + half * dx, z + half * dz) -
      streetElevation(x - half * dx, z - half * dz)) /
    span
  )
}
