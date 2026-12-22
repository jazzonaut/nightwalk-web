// Seeded motorway network: each region holds an east-west and a north-south
// mainline with an interchange, surface access ramps and the chord index used
// for rendering, collision, suspension and clearance queries.

import { Vector3 as V, MathUtils } from 'three'

import { worldgen } from './config.ts'
import { Network, roadHeight, type Lane } from './lanes.ts'
import { chunkSize, nearestRoad } from './roads.ts'
import { hash, Rng } from './seed.ts'
import { outsideCenter } from './street-plan.ts'
import {
  pierOffset,
  pierBase,
  portalFits,
  expresswaySection,
  boxContact,
  type Contact,
} from './viaduct.ts'
import { touchesChannel } from './waterways.ts'

const { smoothstep, lerp } = MathUtils

const motorway = worldgen.motorway,
  layout = motorway.network

/** Region size in metres along x (width) and z (depth). */
const [regionWidth, regionDepth] = layout.region_m

/** Distance in metres from the interchange centre to where right-turn ramps leave and join. */
const approach = layout.approach_m

/** Half width in metres of a mainline deck. */
const deckHalf = motorway.width_m[1] / 2

/** Lateral offset in metres from the deck centre to the outside lane centre. */
const outside = outsideCenter

/** Distance in metres from the interchange centre to where a cloverleaf loop joins. */
const loopReach = layout.loop_radius_m + outside

/** Maximum axial chord length in metres. Surface ramps use half a chord and their flat turns a quarter. */
const step = 4

/**
 * Half length in metres of the founding expressway (see {@link expresswaySection})
 * that the origin region's east-west mainline blends into.
 */
export const foundingDeckEnd = regionWidth / 2 - 2 * layout.access_run_m

/** Throw if the region, interchange or access geometry is invalid. */
export function validateNetwork(settings = layout) {
  const [width, depth] = settings.region_m
  if (
    settings.region_m.length !== 2 ||
    ![
      ...settings.region_m,
      ...Object.values(settings).filter((value) => typeof value === 'number'),
    ].every(Number.isFinite) ||
    !Number.isFinite(width + depth) ||
    width % (2 * chunkSize) ||
    depth % (2 * chunkSize) ||
    width % worldgen.roads.major_spacing ||
    depth % worldgen.roads.major_spacing ||
    width < 2 * (2 * settings.access_run_m + chunkSize) ||
    width > 8192 ||
    depth > 8192 ||
    depth < 4 * settings.approach_m ||
    settings.access_run_m <= settings.approach_m + 80 ||
    settings.access_run_m % chunkSize ||
    settings.access_offset_m < worldgen.roads.major_spacing ||
    settings.access_offset_m % worldgen.roads.major_spacing ||
    width / 2 - settings.access_run_m - settings.access_offset_m < 500 ||
    settings.slip_width_m < 5 ||
    settings.slip_width_m > 7 ||
    settings.loop_radius_m < 28 ||
    settings.loop_radius_m * 7.5 > settings.approach_m ||
    settings.level_gap_m < 9 ||
    settings.level_gap_m > 16 ||
    settings.sweep_m < 0 ||
    settings.sweep_m > depth / 6 ||
    settings.clearance_m < 3 ||
    settings.clearance_m > 12 ||
    settings.access_bow_m < 22 ||
    settings.access_bow_m > 40 ||
    settings.surface_turn_m < 14 ||
    settings.surface_turn_m > settings.mouth_length_m * 0.4 ||
    settings.mouth_length_m < 42 ||
    settings.mouth_length_m > 56 ||
    settings.mouth_rise_m < 6 ||
    settings.mouth_rise_m > 9 ||
    settings.sign_lead_m < 40 ||
    settings.sign_lead_m > 100 ||
    settings.flyover_chance < 0 ||
    settings.flyover_chance >= 1 ||
    settings.loop_chance < 0 ||
    settings.loop_chance > 1
  )
    throw RangeError('Invalid motorway region, interchange or access geometry')
}

validateNetwork()

/** Edge role: mainline, right-turn ramp, cloverleaf loop, or surface entry/exit slip. */
export type Kind = 'sky' | 'main' | 'right' | 'loop' | 'entry' | 'exit'

/** A cross-section along an edge. `s` is the arc length in metres from the edge start. */
export type Sample = { p: V; normal: V; half: number; s: number }

/**
 * A one-way carriageway. `from` and `to` are anchors built from absolute
 * coordinates and travel direction, so independently regenerated neighbours
 * connect after either region is evicted.
 */
export type Edge = {
  /** Elevated grid. Direction follows +X,+Z,-X,-Z. A signed turn changes the direction by one. */
  sky?: {
    turn: number
    direction: number
    crossing: boolean
    node?: { x: number; z: number; signal: true }
  }
  /** Length in metres of the flat surface turn at the street end of a slip. */
  flatLength: number
  /** Position in metres along `street` where a slip leaves or joins it. */
  streetS: number
  from: string
  to: string
  kind: Kind
  points: Sample[]
  length: number
  /** The surface lane an entry or exit slip connects to. */
  street?: Lane
  seed: number
}

/**
 * A deck segment between consecutive samples `k` and `k + 1`. `open` is a
 * bit mask of the barrier sides left open (1 on the side the normal points
 * to, 2 opposite), `pier` is the pier top height in metres, and `sign` marks
 * an advance gantry for the given branch.
 */
export type Chord = {
  a: Sample
  b: Sample
  edge: Edge
  k: number
  open: number
  pier?: number
  portal?: boolean
  sign?: Kind
  signSide?: number
}

/** A generated region: its edges and the chords indexed by chunk key. */
type Region = { cells: Map<string, Chord[]>; edges: Edge[] }

/** Where a ramp leaves or joins the mainline, and how far its shared shoulder reaches. */
type Join = { edge: Edge; split: boolean; q: Sample; reach: number; nose: number }

/** Per-region generation state shared by the builder helpers. */
type Builder = {
  i: number
  j: number
  /** Interchange centre in metres. */
  X: number
  Z: number
  edges: Edge[]
}

/** Most recently used regions, evicted oldest first beyond this count. */
const cacheSize = 16
const cache = new Map<string, Region>()

/** Join key for an edge endpoint: rounded position and travel direction (0 to 3). */
function anchor(p: V, direction: number) {
  return [Math.round(p.x), Math.round(p.z), direction].join('/')
}

/**
 * Sample `curve` (t from 0 to 1) at `count` + 1 points into a new edge and
 * append it. Directions index +x, +z, -x, -z. The seed depends on the edge
 * index, so edges must be added in a fixed order.
 */
function addPath(
  builder: Builder,
  kind: Kind,
  startDirection: number,
  endDirection: number,
  count: number,
  curve: (t: number) => V,
  width: (p: V) => number,
  street?: Lane,
) {
  const points: Sample[] = []
  let length = 0
  for (let k = 0; k <= count; k++) {
    const t = k / count,
      p = curve(t)
    if (k) length += p.distanceTo(points[k - 1].p)
    // Central difference for the tangent, rotated a quarter turn about +y for the normal.
    const tangent = curve(Math.min(1, t + 0.00001)).sub(curve(Math.max(0, t - 0.00001)))
    points.push({
      p,
      normal: new V(-tangent.z, 0, tangent.x).normalize(),
      half: width(p),
      s: length,
    })
  }
  const edge = {
    flatLength: 0,
    streetS: 0,
    kind,
    points,
    length,
    from: anchor(points[0].p, startDirection),
    to: anchor(points[count].p, endDirection),
    seed: hash(worldgen.seed, builder.i, builder.j, builder.edges.length),
    street,
  }
  builder.edges.push(edge)
  return edge
}

/** Smooth ramp from 0 that becomes linear (slope 1) after x = 1. */
const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? x - 0.5 : x * x * x * (1 - x / 2))

/**
 * Add the paired one-way surface ramps on both sides of the region. They
 * connect only to real, dry avenue links on the interchange row.
 */
function addAccessRamps(builder: Builder) {
  const { X, Z } = builder
  const network = new Network()
  const access: Edge[] = []
  const run = layout.access_run_m
  for (const side of [-1, 1])
    for (const dir of [-1, 1]) {
      const direction = dir > 0 ? 0 : 2,
        base = X + side * (regionWidth / 2 - layout.access_offset_m)
      const entry = side * dir < 0
      const inset = layout.slip_width_m

      // Walk inwards from the access offset to the first usable dry avenue link.
      let lane: Lane | undefined
      for (
        let mouth = base;
        Math.abs(mouth - X) > run + 2 * worldgen.roads.major_spacing;
        mouth -= side * worldgen.roads.major_spacing
      ) {
        const road = network.lane(network.node(mouth, Z), side < 0 ? 0 : 2)
        if (!road || road.length < layout.mouth_length_m - inset * 2) continue
        const low = Math.min(road.a.x, road.b.x),
          high = Math.max(road.a.x, road.b.x)
        if (touchesChannel(low, Z - layout.access_bow_m, high, Z + layout.access_bow_m)) continue
        lane = road.direction === direction ? road : network.lane(road.b, direction)
        if (lane) break
      }
      if (!lane) continue

      // Begin after a metre of straight travel. Leave half a slip
      // width before the stop line for a returning car.
      const streetS = entry ? 1 : lane.length - inset / 2
      const start = lane.point(streetS),
        finish = X + side * run
      const length = Math.abs(finish - start.x),
        ground = roadHeight(start)

      // Integrate the easing curve so both grades meet tangentially. A
      // short flush apron leads into a steady rise over the next crossing.
      const mouth = layout.mouth_length_m
      const turn = layout.surface_turn_m
      const kerb = lane.width + layout.slip_width_m / 2 + worldgen.roads.curb_width
      const turnSamples = Math.ceil(turn / (step / 4))
      const rampSamples = Math.ceil(((length - turn) / step) * 2)
      const edge = addPath(
        builder,
        entry ? 'entry' : 'exit',
        direction,
        direction,
        turnSamples + rampSamples,
        (u) => {
          // Only the flat turn crosses the kerbside strip. Both edges
          // of the rising deck start outside the original street.
          const k = (entry ? u : 1 - u) * (turnSamples + rampSamples)
          const s =
            k < turnSamples
              ? (turn * k) / turnSamples
              : turn + ((length - turn) * (k - turnSamples)) / rampSamples
          const t = s / length
          const bow =
            s < turn
              ? lerp(Math.abs(start.z - Z), kerb, smoothstep(s, 0, turn))
              : lerp(kerb, layout.access_bow_m, smoothstep(s, turn, mouth))
          // A short ramp to the mouth rise, then a long climb to deck height.
          const grade = (10 * (s - turn)) / (mouth - turn)
          const rise = (ease(grade) - ease(grade - 9)) / 9
          const ascent = (s - mouth) / (length * 0.85 - mouth)
          const climb = (ease(ascent * 4) - ease(ascent * 4 - 3)) / 3
          const y =
            ground +
            layout.mouth_rise_m * rise +
            (motorway.height_m - ground - layout.mouth_rise_m) * climb
          return new V(
            lerp(start.x, finish, t),
            y,
            Z + dir * lerp(bow, outside, smoothstep(t, 0.62, 1)),
          )
        },
        () => layout.slip_width_m / 2,
        lane,
      )
      edge.flatLength = entry
        ? edge.points[turnSamples].s
        : edge.length - edge.points[rampSamples].s
      edge.streetS = streetS
      if (entry) edge.to = anchor(new V(finish, 0, Z), direction)
      else edge.from = anchor(new V(finish, 0, Z), direction)
      access.push(edge)
    }
  return access
}

/**
 * Add both carriageways of the mainline along `axis` (0 = east-west,
 * 1 = north-south). The line is cut at the interchange ramps and access
 * runs, and sweeps sideways between them.
 */
function addMainline(builder: Builder, axis: number, access: Edge[]) {
  const { i, j, X, Z } = builder
  const run = layout.access_run_m
  const reach = (axis ? regionDepth : regionWidth) / 2
  const cuts = [-reach, -approach, -loopReach, loopReach, approach, reach]
  if (!axis) cuts.push(-run, run)
  cuts.sort((a, b) => a - b)

  // Seeded sideways sweep for each half of the line.
  const shift = (sign: number) =>
    new Rng(hash(worldgen.seed, i, j, axis, sign)).range(0.42, 1) *
    layout.sweep_m *
    (hash(i, j, axis, sign, worldgen.seed) & 2 ? 1 : -1)
  const bends = [shift(-1), shift(1)]

  /** Centreline point at signed distance `s` metres from the interchange. */
  function line(s: number) {
    const x = X + s
    // Blend into the founding expressway around the origin.
    if (!axis && !j && Math.abs(x) < foundingDeckEnd + chunkSize) {
      const blend = smoothstep(Math.abs(x), foundingDeckEnd, foundingDeckEnd + chunkSize),
        founding = expresswaySection(x)
      return new V(x, lerp(founding.y, motorway.height_m, blend), founding.z * (1 - blend))
    }
    const start = axis ? approach : run,
      t = Math.max(0, (Math.abs(s) - start) / (reach - start))
    const bend = bends[+(s > 0)] * Math.sin(Math.PI * t) ** 2
    // A surface slip requires a straight landing on either side.
    const offset = axis
      ? bend
      : !j && Math.abs(x) < regionWidth / 2
        ? 0
        : access.some((e) => (e.points[0].p.x - X) * s > 0)
          ? bends[+(s > 0)] *
            Math.sin(Math.PI * Math.max(0, 1 - (reach - Math.abs(s)) / layout.access_offset_m)) ** 2
          : bend
    return axis
      ? new V(X + offset, motorway.height_m + layout.level_gap_m, Z + s)
      : new V(x, motorway.height_m, Z + offset)
  }

  for (let k = 1; k < cuts.length; k++) {
    const a = cuts[k - 1],
      b = cuts[k]
    const edge = addPath(
      builder,
      'main',
      axis,
      axis,
      Math.ceil((b - a) / step),
      (t) => line(lerp(a, b, t)),
      (p) =>
        !axis && !j && Math.abs(p.x) < foundingDeckEnd + chunkSize
          ? lerp(
              expresswaySection(p.x).half,
              deckHalf,
              smoothstep(Math.abs(p.x), foundingDeckEnd, foundingDeckEnd + chunkSize),
            )
          : deckHalf,
    )
    // The opposite carriageway shares the samples in reverse.
    const reverse = edge.points
      .slice()
      .reverse()
      .map((q) => ({ ...q, normal: q.normal.clone().negate(), s: edge.length - q.s }))
    builder.edges.push({
      ...edge,
      points: reverse,
      from: anchor(reverse[0].p, axis + 2),
      to: anchor(reverse.at(-1)!.p, axis + 2),
      seed: hash(edge.seed, 2),
    })
  }
}

/**
 * Add the interchange ramp of `kind` that leaves the carriageway heading in
 * `direction`. A right turn leaves before the crossing and ends past it; a
 * cloverleaf loop leaves past the crossing and curves right through three
 * quarters of a turn to head left. Ramps climb or descend one level gap.
 */
function addTurn(builder: Builder, direction: number, kind: 'right' | 'loop') {
  const { X, Z } = builder
  const dx = [1, 0, -1, 0][direction],
    dz = [0, 1, 0, -1][direction]
  const left = kind === 'loop',
    radius = left ? layout.loop_radius_m : approach - outside
  const start = left ? loopReach : -approach,
    end = left ? (direction + 3) % 4 : (direction + 1) % 4
  const angle = ((left ? 3 : 1) * Math.PI) / 2
  const edge = addPath(
    builder,
    kind,
    direction,
    end,
    Math.ceil((radius * angle) / step),
    (t) => {
      const u = start + radius * Math.sin(angle * t),
        v = outside + radius * (1 - Math.cos(angle * t))
      const level = smoothstep(t, 0.15, 0.85)
      return new V(
        X + u * dx - v * dz,
        motorway.height_m + layout.level_gap_m * (direction % 2 ? 1 - level : level),
        Z + u * dz + v * dx,
      )
    },
    () => layout.slip_width_m / 2,
  )
  edge.from = anchor(new V(X + start * dx, 0, Z + start * dz), direction)
  edge.to = anchor(new V(X - approach * dz, 0, Z + approach * dx), end)
  if (left) edge.to = anchor(new V(X - loopReach * dz, 0, Z + loopReach * dx), end)
}

/**
 * Where each ramp splits from or merges into the mainline. Both barriers end
 * at the same physical nose; the opening depends on curve radius, ramp width
 * and the length of the particular slip.
 */
function rampJoins(edges: Edge[]) {
  return edges
    .filter((e) => e.kind !== 'main')
    .flatMap((edge) => {
      const ends: Join[] = []
      for (const split of [true, false]) {
        if (edge.kind === (split ? 'entry' : 'exit')) continue
        const points = split ? edge.points : [...edge.points].reverse(),
          q = points[0]
        const tangent = new V(q.normal.z, 0, -q.normal.x)
        const nose = points.find(
          (p) =>
            p.p.clone().sub(q.p).addScaledVector(p.normal, -p.half).dot(q.normal) >=
            deckHalf - outside - 0.45,
        )!
        const reach = Math.abs(
          nose.p.clone().sub(q.p).addScaledVector(nose.normal, -nose.half).dot(tangent),
        )
        ends.push({ edge, split, q, reach, nose: nose.s })
      }
      return ends
    })
}

/** Open the shoulder where a ramp joins and place advance sign gantries on the mainline. */
function markMainlineJoins(chord: Chord, mid: V, joins: Join[]) {
  const { a, b } = chord
  for (const { edge: branch, split, q, reach } of joins) {
    const delta = q.p.clone().sub(mid)
    if (Math.abs(q.p.y - mid.y) > 1 || Math.abs(q.normal.dot(a.normal)) < 0.99) continue
    const lateral = delta.dot(a.normal)
    if (Math.abs(lateral) > deckHalf) continue
    const side = Math.sign(lateral)
    const along = (delta.x * a.normal.z - delta.z * a.normal.x) * side
    const distance = along * (split ? -1 : 1)
    if (distance >= 0 && distance < reach - step / 2) chord.open |= side > 0 ? 1 : 2
    if (split && along >= layout.sign_lead_m && along < layout.sign_lead_m + b.s - a.s) {
      chord.sign = branch.kind
      chord.signSide = side
    }
  }
}

/**
 * Split each deck edge into chords, decide barrier openings, signs, piers and
 * portal frames, and index the chords by every chunk they may touch.
 */
function indexChords(cells: Map<string, Chord[]>, edges: Edge[], access: Edge[]) {
  const joins = rampJoins(edges)
  // Mainlines are rendered once per axis; their reversed twins share the deck.
  const roads = edges.filter(
    (e) => e.kind !== 'main' || e.from.endsWith('/0') || e.from.endsWith('/1'),
  )
  const pierSpacing = worldgen.roads.minor_spacing * 0.75
  for (const edge of roads) {
    const main = edge.kind === 'main'
    let since = 0
    for (let k = 0; k < edge.points.length - 1; k++) {
      const a = edge.points[k],
        b = edge.points[k + 1],
        mid = a.p.clone().lerp(b.p, 0.5)
      // The founding expressway has its own deck.
      if (
        main &&
        Math.abs(mid.x) < foundingDeckEnd &&
        Math.abs(mid.z) < motorway.bend_m + 1 &&
        mid.y < motorway.height_m + layout.level_gap_m
      )
        continue

      // Flat turning samples steer cars on the wet road plane. Only
      // the section beyond the kerb contributes deck geometry or contacts.
      if (streetDistance(edge, (a.s + b.s) / 2) < 0) continue

      const chord: Chord = { a, b, k, edge, open: 0 }
      if (main) {
        // Share the outside shoulder with the diverging or joining lane.
        markMainlineJoins(chord, mid, joins)
      } else {
        if (
          joins.some(
            (join) => join.edge === edge && (join.split ? a.s < join.nose : b.s > join.nose),
          )
        )
          chord.open = 2
        if (edge.street && streetDistance(edge, (a.s + b.s) / 2) < layout.mouth_length_m / 6)
          chord.open = 3
        if (edge.kind === 'entry' && a.s < layout.mouth_length_m && b.s >= layout.mouth_length_m)
          chord.sign = 'entry'
      }

      // Single piers stand clear of streets and canals.
      since += b.s - a.s
      if (since >= pierSpacing && mid.y > motorway.deck_m + 4 && !chord.open) {
        const roadX = nearestRoad(mid.x),
          roadZ = nearestRoad(mid.z)
        if (
          Math.abs(mid.x - roadX.position) >
            roadX.half + worldgen.roads.sidewalk_width + pierBase &&
          Math.abs(mid.z - roadZ.position) >
            roadZ.half + worldgen.roads.sidewalk_width + pierBase &&
          !touchesChannel(mid.x - 2, mid.z - 2, mid.x + 2, mid.z + 2)
        ) {
          chord.pier = mid.y - motorway.deck_m
          since = 0
        }
      }

      // Mainlines straddling an avenue stand on portal frames instead.
      if (
        main &&
        since >= pierSpacing &&
        !chord.open &&
        !access.some((e) => Math.abs(e.street!.point(e.streetS).x - mid.x) < 50)
      ) {
        const cross =
          Math.abs(a.normal.x) > 0.99 ? mid.x : Math.abs(a.normal.z) > 0.99 ? mid.z : NaN
        const along = cross === mid.x ? mid.z : mid.x
        if (
          cross % worldgen.roads.major_spacing === 0 &&
          portalFits(along) &&
          !touchesChannel(mid.x - 14, mid.z - 14, mid.x + 14, mid.z + 14)
        ) {
          chord.pier = mid.y - motorway.deck_m
          chord.portal = true
          since = 0
        }
      }

      const pad =
        Math.max(a.half, b.half, chord.portal ? pierOffset : 0) + layout.clearance_m + step
      for (
        let x = Math.floor((mid.x - pad) / chunkSize);
        x <= Math.floor((mid.x + pad) / chunkSize);
        x++
      )
        for (
          let z = Math.floor((mid.z - pad) / chunkSize);
          z <= Math.floor((mid.z + pad) / chunkSize);
          z++
        ) {
          const key = x + ',' + z
          if (!cells.has(key)) cells.set(key, [])
          cells.get(key)!.push(chord)
        }
    }
  }
}

/** Generate (or fetch from the cache) region (i, j). Regions are `regionWidth` by `regionDepth`. */
function region(i: number, j: number) {
  const id = i + ',' + j
  const known = cache.get(id)
  if (known) return known

  const builder: Builder = { i, j, X: (i + 0.5) * regionWidth, Z: j * regionDepth, edges: [] }
  // The origin interchange always has loops. A flyover has no turning ramps.
  const rng = new Rng(hash(worldgen.seed, i, j, 818)),
    loops = (!i && !j) || rng.double() < layout.loop_chance
  const flyover = !loops && rng.double() < layout.flyover_chance

  // Edge seeds depend on insertion order: access ramps, mainlines, then turns.
  const access = addAccessRamps(builder)
  for (const axis of [0, 1]) addMainline(builder, axis, access)
  if (!flyover)
    for (let direction = 0; direction < 4; direction++) {
      addTurn(builder, direction, 'right')
      if (loops) addTurn(builder, direction, 'loop')
    }

  const cells = new Map<string, Chord[]>()
  indexChords(cells, builder.edges, access)

  const result = { cells, edges: builder.edges }
  if (cache.size >= cacheSize) cache.delete(cache.keys().next().value!)
  cache.set(id, result)
  return result
}

/** All regions that may hold motorway within `r` metres of (x, z). */
export function networkNear(x: number, z: number, r: number) {
  const regions: Region[] = []
  for (let i = Math.floor((x - r) / regionWidth); i <= Math.floor((x + r) / regionWidth); i++)
    for (
      let j = Math.floor((z - r) / regionDepth + 0.5);
      j <= Math.floor((z + r) / regionDepth + 0.5);
      j++
    )
      regions.push(region(i, j))
  return regions
}

/** Chords that may touch chunk (i, j). */
export function motorwayCell(i: number, j: number) {
  const key = i + ',' + j
  return networkNear((i + 0.5) * chunkSize, (j + 0.5) * chunkSize, chunkSize).flatMap(
    (r) => r.cells.get(key) ?? [],
  )
}

/**
 * Height in metres of the highest deck surface at (x, z) that is not above
 * `below`, or -Infinity. Adjacent chords share their end cross-sections, so
 * tyres on the outside of a bend see no steps.
 */
export function motorwayHeight(chords: Chord[], x: number, z: number, below: number) {
  let height = -Infinity
  if (
    Math.abs(x) < foundingDeckEnd &&
    Math.abs(z) <= motorway.bend_m + deckHalf &&
    below >= motorway.height_m - motorway.rise_m
  ) {
    const deck = expresswaySection(x)
    if (deck.y <= below && Math.abs(z - deck.z) <= deck.half) height = deck.y
  }
  for (const { a, b } of chords) {
    if (Math.min(a.p.y, b.p.y) > below || Math.max(a.p.y, b.p.y) <= height) continue
    // Signed distances past each end cross-section give the interpolation weight.
    const dx = x - a.p.x,
      dz = z - a.p.z
    const start = dx * a.normal.z - dz * a.normal.x
    const end = (b.p.x - x) * b.normal.z - (b.p.z - z) * b.normal.x
    if (start < 0 || end < 0 || start + end === 0) continue
    const t = start / (start + end)
    const lateral =
      (dx * a.normal.x + dz * a.normal.z) * (1 - t) +
      ((x - b.p.x) * b.normal.x + (z - b.p.z) * b.normal.z) * t
    if (Math.abs(lateral) > lerp(a.half, b.half, t)) continue
    const y = lerp(a.p.y, b.p.y, t)
    if (y <= below) height = Math.max(height, y)
  }
  return height
}

/**
 * Highest height in metres a building may reach inside [x, X] by [z, Z]
 * without touching a deck's underside clearance. Zero where a pier stands.
 */
export function ceiling(chords: Chord[], x: number, z: number, X: number, Z: number) {
  let limit = Infinity
  for (const { a, b, pier } of chords) {
    const pad = Math.max(a.half, b.half) + layout.clearance_m
    if (
      Math.min(a.p.x, b.p.x) > X + pad ||
      Math.max(a.p.x, b.p.x) < x - pad ||
      Math.min(a.p.z, b.p.z) > Z + pad ||
      Math.max(a.p.z, b.p.z) < z - pad
    )
      continue
    const px = (a.p.x + b.p.x) / 2,
      pz = (a.p.z + b.p.z) / 2
    if (pier && px > x - 2 && px < X + 2 && pz > z - 2 && pz < Z + 2) return 0
    limit = Math.min(limit, Math.min(a.p.y, b.p.y) - motorway.deck_m - layout.clearance_m)
  }
  return limit
}

/**
 * Distance in metres along a slip from the end of its flat street section;
 * negative on the street itself. Infinity on mainlines and interchange ramps.
 */
export function streetDistance(edge: Edge, s: number) {
  return (
    (edge.kind === 'entry' ? s : edge.kind === 'exit' ? edge.length - s : Infinity) -
    edge.flatLength
  )
}

/** Barrier height in metres at `s`, lowered near a slip mouth for visibility. */
export function barrierHeight(edge: Edge, s: number) {
  const mouth = layout.mouth_length_m
  return (
    motorway.barrier_m * lerp(0.32, 1, smoothstep(streetDistance(edge, s), mouth / 6, mouth * 0.4))
  )
}

/** Deck thickness in metres at `s`, thinner where a slip meets the street. */
export function deckThickness(edge: Edge, s: number) {
  return lerp(
    motorway.deck_m / 2,
    motorway.deck_m,
    smoothstep(streetDistance(edge, s), layout.mouth_length_m * 0.9, layout.mouth_length_m * 1.25),
  )
}

/** Collision boxes for the given chords: piers, portal beams, deck slices and barriers. */
export function motorwayContacts(chords: Chord[]) {
  const result: Contact[] = []
  for (const { a, b, open, pier, portal, edge } of chords) {
    const height = barrierHeight(edge, (a.s + b.s) / 2),
      deck = deckThickness(edge, (a.s + b.s) / 2)
    const mid = a.p.clone().lerp(b.p, 0.5)

    if (pier)
      for (const foot of portal ? [-pierOffset, pierOffset] : [0]) {
        result.push(
          boxContact(
            mid.x + a.normal.x * foot,
            pier / 2,
            mid.z + a.normal.z * foot,
            2 * pierBase,
            pier,
            2 * pierBase,
          ),
        )
      }
    if (portal && pier)
      result.push(
        boxContact(
          mid.x,
          pier - 1,
          mid.z,
          2 + 2 * pierOffset * Math.abs(a.normal.x),
          2,
          2 + 2 * pierOffset * Math.abs(a.normal.z),
        ),
      )

    // One-metre slices along the chord.
    const count = Math.ceil(b.s - a.s)
    for (let k = 0; k < count; k++) {
      const t = (k + 0.5) / count,
        p = a.p.clone().lerp(b.p, t),
        normal = a.normal.clone().lerp(b.normal, t),
        half = lerp(a.half, b.half, t)
      // Subdivide the width too. This avoids a full-width box at
      // diagonal bends and keeps the walking step below the body radius.
      const span = (b.s - a.s) / count
      const divisions = Math.abs(normal.x * normal.z) < 0.03 ? 1 : Math.ceil(half * 2)
      for (let u = 0; u < divisions; u++) {
        const offset = half * ((2 * u + 1) / divisions - 1)
        const width = (Math.abs(normal.x) * half * 2) / divisions + Math.abs(normal.z) * span,
          depth = (Math.abs(normal.z) * half * 2) / divisions + Math.abs(normal.x) * span
        result.push(
          boxContact(
            p.x + normal.x * offset,
            p.y - deck / 2,
            p.z + normal.z * offset,
            width,
            deck,
            depth,
            true,
          ),
        )
      }
      for (const side of [-1, 1])
        if (!(open & (side > 0 ? 1 : 2))) {
          const offset = (half - 0.22) * side
          result.push(
            boxContact(
              p.x + normal.x * offset,
              p.y + height / 2,
              p.z + normal.z * offset,
              Math.abs(normal.x) * 0.44 + Math.abs(normal.z) * span,
              height,
              Math.abs(normal.z) * 0.44 + Math.abs(normal.x) * span,
            ),
          )
        }
    }
  }
  return result
}
