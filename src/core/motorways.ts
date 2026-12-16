import { Vector3 as V, MathUtils } from 'three'
import { worldgen } from './config.ts'
import { hash, Rng } from './seed.ts'
import { pierOffset, pierBase, portalFits, section, solid, type Contact } from './viaduct.ts'
import { chunkSize, nearestRoad } from './roads.ts'
import { Network, roadHeight, type Lane } from './lanes.ts'
import { outsideCenter } from './streetPlan.ts'
import { touchesChannel } from './waterways.ts'

const m = worldgen.motorway,
  n = m.network,
  [W, H] = n.region_m,
  A = n.approach_m,
  half = m.width_m[1] / 2,
  outside = outsideCenter,
  loop = n.loop_radius_m + outside
const { smoothstep, lerp } = MathUtils
export const oldEnd = W / 2 - 2 * n.access_run_m
export function validateNetwork(c = n) {
  const [w, h] = c.region_m
  if (
    c.region_m.length !== 2 ||
    ![...c.region_m, ...Object.values(c).filter((v) => typeof v === 'number')].every(
      Number.isFinite,
    ) ||
    !Number.isFinite(w + h) ||
    w % (2 * chunkSize) ||
    h % (2 * chunkSize) ||
    w % worldgen.roads.major_spacing ||
    h % worldgen.roads.major_spacing ||
    w < 2 * (2 * c.access_run_m + chunkSize) ||
    w > 8192 ||
    h > 8192 ||
    h < 4 * c.approach_m ||
    c.access_run_m <= c.approach_m + 80 ||
    c.access_run_m % chunkSize ||
    c.access_offset_m < worldgen.roads.major_spacing ||
    c.access_offset_m % worldgen.roads.major_spacing ||
    w / 2 - c.access_run_m - c.access_offset_m < 500 ||
    c.slip_width_m < 5 ||
    c.slip_width_m > 7 ||
    c.loop_radius_m < 28 ||
    c.loop_radius_m * 7.5 > c.approach_m ||
    c.level_gap_m < 9 ||
    c.level_gap_m > 16 ||
    c.sweep_m < 0 ||
    c.sweep_m > h / 6 ||
    c.clearance_m < 3 ||
    c.clearance_m > 12 ||
    c.access_bow_m < 22 ||
    c.access_bow_m > 40 ||
    c.surface_turn_m < 14 ||
    c.surface_turn_m > c.mouth_length_m * 0.4 ||
    c.mouth_length_m < 42 ||
    c.mouth_length_m > 56 ||
    c.mouth_rise_m < 6 ||
    c.mouth_rise_m > 9 ||
    c.sign_lead_m < 40 ||
    c.sign_lead_m > 100 ||
    c.flyover_chance < 0 ||
    c.flyover_chance >= 1 ||
    c.loop_chance < 0 ||
    c.loop_chance > 1
  )
    throw RangeError('Invalid motorway region, interchange or access geometry')
}
validateNetwork()
// Edge endpoints use absolute coordinates and travel direction so that
// independently regenerated neighbours connect after either region is evicted.
export type Kind = 'main' | 'right' | 'loop' | 'entry' | 'exit'
export type Sample = { p: V; normal: V; half: number; s: number }
export type Edge = {
  flatLength: number
  streetS: number
  from: string
  to: string
  kind: Kind
  points: Sample[]
  length: number
  street?: Lane
  seed: number
}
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
type Region = { cells: Map<string, Chord[]>; edges: Edge[] }
const cache = new Map<string, Region>()
// Maximum axial chord length in metres. Tight surface bends use half a chord.
const step = 4
function anchor(p: V, d: number) {
  return [Math.round(p.x), Math.round(p.z), d].join('/')
}
function region(i: number, j: number) {
  const id = i + ',' + j
  const known = cache.get(id)
  if (known) return known
  const cells = new Map<string, Chord[]>(),
    edges: Edge[] = []
  const X = (i + 0.5) * W,
    Z = j * H
  const rng = new Rng(hash(worldgen.seed, i, j, 818)),
    loops = (!i && !j) || rng.double() < n.loop_chance
  const flyover = !loops && rng.double() < n.flyover_chance
  const net = new Network()
  function path(
    kind: Kind,
    d: number,
    end: number,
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
      const v = curve(Math.min(1, t + 0.00001)).sub(curve(Math.max(0, t - 0.00001)))
      points.push({ p, normal: new V(-v.z, 0, v.x).normalize(), half: width(p), s: length })
    }
    const edge = {
      flatLength: 0,
      streetS: 0,
      kind,
      points,
      length,
      from: anchor(points[0].p, d),
      to: anchor(points[count].p, end),
      seed: hash(worldgen.seed, i, j, edges.length),
      street,
    }
    edges.push(edge)
    return edge
  }
  const access: Edge[] = []
  const run = n.access_run_m
  // Paired one-way ramps connect only to real, dry avenue links.
  for (const side of [-1, 1])
    for (const dir of [-1, 1]) {
      const d = dir > 0 ? 0 : 2,
        base = X + side * (W / 2 - n.access_offset_m)
      const entry = side * dir < 0
      let lane: Lane | undefined
      const inset = n.slip_width_m
      for (
        let mouth = base;
        Math.abs(mouth - X) > run + 2 * worldgen.roads.major_spacing;
        mouth -= side * worldgen.roads.major_spacing
      ) {
        const road = net.lane(net.node(mouth, Z), side < 0 ? 0 : 2)
        if (!road || road.length < n.mouth_length_m - inset * 2) continue
        const low = Math.min(road.a.x, road.b.x),
          high = Math.max(road.a.x, road.b.x)
        if (touchesChannel(low, Z - n.access_bow_m, high, Z + n.access_bow_m)) continue
        lane = road.d === d ? road : net.lane(road.b, d)
        if (lane) break
      }
      if (!lane) continue
      // Begin after a metre of straight travel. Leave half a slip
      // width before the stop line for a returning car.
      const streetS = entry ? 1 : lane.length - inset / 2
      const start = lane.point(streetS),
        finish = X + side * run
      const len = Math.abs(finish - start.x),
        ground = roadHeight(start)
      // Integrate the easing curve so both grades meet tangentially. A
      // short flush apron leads into a steady rise over the next crossing.
      const mouth = n.mouth_length_m
      const turn = n.surface_turn_m
      const kerb = lane.width + n.slip_width_m / 2 + worldgen.roads.curb_width
      const first = Math.ceil(turn / (step / 4))
      const ramp = Math.ceil(((len - turn) / step) * 2)
      const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? x - 0.5 : x * x * x * (1 - x / 2))
      const edge = path(
        entry ? 'entry' : 'exit',
        d,
        d,
        first + ramp,
        (u) => {
          // Only the flat turn crosses the kerbside strip. Both edges
          // of the rising deck start outside the original street.
          const k = (entry ? u : 1 - u) * (first + ramp)
          const s = k < first ? (turn * k) / first : turn + ((len - turn) * (k - first)) / ramp
          const t = s / len
          const bow =
            s < turn
              ? lerp(Math.abs(start.z - Z), kerb, smoothstep(s, 0, turn))
              : lerp(kerb, n.access_bow_m, smoothstep(s, turn, mouth))
          const grade = (10 * (s - turn)) / (mouth - turn)
          const rise = (ease(grade) - ease(grade - 9)) / 9
          const ascent = (s - mouth) / (len * 0.85 - mouth)
          const climb = (ease(ascent * 4) - ease(ascent * 4 - 3)) / 3
          const y = ground + n.mouth_rise_m * rise + (m.height_m - ground - n.mouth_rise_m) * climb
          return new V(
            lerp(start.x, finish, t),
            y,
            Z + dir * lerp(bow, outside, smoothstep(t, 0.62, 1)),
          )
        },
        () => n.slip_width_m / 2,
        lane,
      )
      edge.flatLength = entry ? edge.points[first].s : edge.length - edge.points[ramp].s
      edge.streetS = streetS
      if (entry) edge.to = anchor(new V(finish, 0, Z), d)
      else edge.from = anchor(new V(finish, 0, Z), d)
      access.push(edge)
    }
  for (const axis of [0, 1]) {
    const reach = (axis ? H : W) / 2
    const cuts = [-reach, -A, -loop, loop, A, reach]
    if (!axis) cuts.push(-run, run)
    cuts.sort((a, b) => a - b)
    const shift = (sign: number) =>
      new Rng(hash(worldgen.seed, i, j, axis, sign)).range(0.42, 1) *
      n.sweep_m *
      (hash(i, j, axis, sign, worldgen.seed) & 2 ? 1 : -1)
    const bends = [shift(-1), shift(1)]
    function line(s: number) {
      const x = X + s
      if (!axis && !j && Math.abs(x) < oldEnd + chunkSize) {
        const f = smoothstep(Math.abs(x), oldEnd, oldEnd + chunkSize),
          a = section(x)
        return new V(x, lerp(a.y, m.height_m, f), a.z * (1 - f))
      }
      const start = axis ? A : run,
        t = Math.max(0, (Math.abs(s) - start) / (reach - start))
      const bend = bends[+(s > 0)] * Math.sin(Math.PI * t) ** 2
      // A surface slip requires a straight landing on either side.
      const offset = axis
        ? bend
        : !j && Math.abs(x) < W / 2
          ? 0
          : access.some((e) => (e.points[0].p.x - X) * s > 0)
            ? bends[+(s > 0)] *
              Math.sin(Math.PI * Math.max(0, 1 - (reach - Math.abs(s)) / n.access_offset_m)) ** 2
            : bend
      return axis
        ? new V(X + offset, m.height_m + n.level_gap_m, Z + s)
        : new V(x, m.height_m, Z + offset)
    }
    for (let k = 1; k < cuts.length; k++) {
      const a = cuts[k - 1],
        b = cuts[k]
      const edge = path(
        'main',
        axis,
        axis,
        Math.ceil((b - a) / step),
        (t) => line(lerp(a, b, t)),
        (p) =>
          !axis && !j && Math.abs(p.x) < oldEnd + chunkSize
            ? lerp(section(p.x).half, half, smoothstep(Math.abs(p.x), oldEnd, oldEnd + chunkSize))
            : half,
      )
      const reverse = edge.points
        .slice()
        .reverse()
        .map((q) => ({ ...q, normal: q.normal.clone().negate(), s: edge.length - q.s }))
      edges.push({
        ...edge,
        points: reverse,
        from: anchor(reverse[0].p, axis + 2),
        to: anchor(reverse.at(-1)!.p, axis + 2),
        seed: hash(edge.seed, 2),
      })
    }
  }
  if (!flyover)
    for (let d = 0; d < 4; d++) {
      const dx = [1, 0, -1, 0][d],
        dz = [0, 1, 0, -1][d]
      function turn(kind: 'right' | 'loop') {
        const left = kind === 'loop',
          r = left ? n.loop_radius_m : A - outside
        const start = left ? loop : -A,
          end = left ? (d + 3) % 4 : (d + 1) % 4
        const angle = ((left ? 3 : 1) * Math.PI) / 2
        const edge = path(
          kind,
          d,
          end,
          Math.ceil((r * angle) / step),
          (t) => {
            const u = start + r * Math.sin(angle * t),
              v = outside + r * (1 - Math.cos(angle * t))
            return new V(
              X + u * dx - v * dz,
              m.height_m +
                n.level_gap_m * (d % 2 ? 1 - smoothstep(t, 0.15, 0.85) : smoothstep(t, 0.15, 0.85)),
              Z + u * dz + v * dx,
            )
          },
          () => n.slip_width_m / 2,
        )
        edge.from = anchor(new V(X + start * dx, 0, Z + start * dz), d)

        // A right turn ends downstream. The loop returns upstream.
        edge.to = anchor(new V(X - A * dz, 0, Z + A * dx), end)
        if (left) edge.to = anchor(new V(X - loop * dz, 0, Z + loop * dx), end)
      }
      turn('right')
      if (loops) turn('loop')
    }
  // End both barriers at the same physical nose. The opening depends
  // on curve radius, ramp width and the length of the particular slip.
  const joins = edges
    .filter((e) => e.kind !== 'main')
    .flatMap((edge) => {
      const ends = []
      for (const split of [true, false]) {
        if (edge.kind === (split ? 'entry' : 'exit')) continue
        const points = split ? edge.points : [...edge.points].reverse(),
          q = points[0]
        const tangent = new V(q.normal.z, 0, -q.normal.x)
        const nose = points.find(
          (p) =>
            p.p.clone().sub(q.p).addScaledVector(p.normal, -p.half).dot(q.normal) >=
            half - outside - 0.45,
        )!
        const reach = Math.abs(
          nose.p.clone().sub(q.p).addScaledVector(nose.normal, -nose.half).dot(tangent),
        )
        ends.push({ edge, split, q, reach, nose: nose.s })
      }
      return ends
    })
  const roads = edges.filter(
    (e) => e.kind !== 'main' || e.from.endsWith('/0') || e.from.endsWith('/1'),
  )
  for (const edge of roads) {
    const main = edge.kind === 'main'
    let since = 0
    for (let k = 0; k < edge.points.length - 1; k++) {
      const a = edge.points[k],
        b = edge.points[k + 1],
        mid = a.p.clone().lerp(b.p, 0.5)
      if (
        main &&
        Math.abs(mid.x) < oldEnd &&
        Math.abs(mid.z) < m.bend_m + 1 &&
        mid.y < m.height_m + n.level_gap_m
      )
        continue

      // Flat turning samples steer cars on the wet road plane. Only
      // the section beyond the kerb contributes deck geometry or contacts.
      if (streetDistance(edge, (a.s + b.s) / 2) < 0) continue
      const chord: Chord = { a, b, k, edge, open: 0 }
      // Share the outside shoulder with the diverging or joining lane.
      if (main) {
        for (const { edge: branch, split, q, reach } of joins) {
          const delta = q.p.clone().sub(mid)
          if (Math.abs(q.p.y - mid.y) > 1 || Math.abs(q.normal.dot(a.normal)) < 0.99) continue
          const lateral = delta.dot(a.normal)
          if (Math.abs(lateral) > half) continue
          const side = Math.sign(lateral)
          const along = (delta.x * a.normal.z - delta.z * a.normal.x) * side
          const distance = along * (split ? -1 : 1)
          if (distance >= 0 && distance < reach - step / 2) chord.open |= side > 0 ? 1 : 2
          if (split && along >= n.sign_lead_m && along < n.sign_lead_m + b.s - a.s) {
            chord.sign = branch.kind
            chord.signSide = side
          }
        }
      } else {
        if (joins.some((j) => j.edge === edge && (j.split ? a.s < j.nose : b.s > j.nose)))
          chord.open = 2
        if (edge.street && streetDistance(edge, (a.s + b.s) / 2) < n.mouth_length_m / 6)
          chord.open = 3
        if (edge.kind === 'entry' && a.s < n.mouth_length_m && b.s >= n.mouth_length_m)
          chord.sign = 'entry'
      }
      since += b.s - a.s
      if (since >= worldgen.roads.minor_spacing * 0.75 && mid.y > m.deck_m + 4 && !chord.open) {
        const rx = nearestRoad(mid.x),
          rz = nearestRoad(mid.z)
        if (
          Math.abs(mid.x - rx.position) > rx.half + worldgen.roads.sidewalk_width + pierBase &&
          Math.abs(mid.z - rz.position) > rz.half + worldgen.roads.sidewalk_width + pierBase &&
          !touchesChannel(mid.x - 2, mid.z - 2, mid.x + 2, mid.z + 2)
        ) {
          chord.pier = mid.y - m.deck_m
          since = 0
        }
      }
      if (
        main &&
        since >= worldgen.roads.minor_spacing * 0.75 &&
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
          chord.pier = mid.y - m.deck_m
          chord.portal = true
          since = 0
        }
      }
      const pad = Math.max(a.half, b.half, chord.portal ? pierOffset : 0) + n.clearance_m + step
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
  const result = { cells, edges }
  if (cache.size >= 16) cache.delete(cache.keys().next().value!)
  cache.set(id, result)
  return result
}
export function networkNear(x: number, z: number, r: number) {
  const regions: Region[] = []
  for (let i = Math.floor((x - r) / W); i <= Math.floor((x + r) / W); i++)
    for (let j = Math.floor((z - r) / H + 0.5); j <= Math.floor((z + r) / H + 0.5); j++)
      regions.push(region(i, j))
  return regions
}
export function motorwayCell(i: number, j: number) {
  const key = i + ',' + j
  return networkNear((i + 0.5) * chunkSize, (j + 0.5) * chunkSize, chunkSize).flatMap(
    (r) => r.cells.get(key) ?? [],
  )
}
// Sample the highest road below the chassis centre. Adjacent chords share
// their end cross-sections, so tyres on the outside of a bend see no steps.
export function motorwayHeight(chords: Chord[], x: number, z: number, below: number) {
  let height = -Infinity
  if (Math.abs(x) < oldEnd && Math.abs(z) <= m.bend_m + half && below >= m.height_m - m.rise_m) {
    const deck = section(x)
    if (deck.y <= below && Math.abs(z - deck.z) <= deck.half) height = deck.y
  }
  for (const { a, b } of chords) {
    if (Math.min(a.p.y, b.p.y) > below || Math.max(a.p.y, b.p.y) <= height) continue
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
export function ceiling(chords: Chord[], x: number, z: number, X: number, Z: number) {
  let limit = Infinity
  for (const { a, b, pier } of chords) {
    const pad = Math.max(a.half, b.half) + n.clearance_m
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
    limit = Math.min(limit, Math.min(a.p.y, b.p.y) - m.deck_m - n.clearance_m)
  }
  return limit
}
export function streetDistance(edge: Edge, s: number) {
  return (
    (edge.kind === 'entry' ? s : edge.kind === 'exit' ? edge.length - s : Infinity) -
    edge.flatLength
  )
}
export function barrierHeight(edge: Edge, s: number) {
  const mouth = n.mouth_length_m
  return m.barrier_m * lerp(0.32, 1, smoothstep(streetDistance(edge, s), mouth / 6, mouth * 0.4))
}
export function deckThickness(edge: Edge, s: number) {
  return lerp(
    m.deck_m / 2,
    m.deck_m,
    smoothstep(streetDistance(edge, s), n.mouth_length_m * 0.9, n.mouth_length_m * 1.25),
  )
}
export function motorwayContacts(chords: Chord[]) {
  const result: Contact[] = []
  for (const { a, b, open, pier, portal, edge } of chords) {
    const height = barrierHeight(edge, (a.s + b.s) / 2),
      deck = deckThickness(edge, (a.s + b.s) / 2)
    const mid = a.p.clone().lerp(b.p, 0.5)
    if (pier)
      for (const foot of portal ? [-pierOffset, pierOffset] : [0]) {
        result.push(
          solid(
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
        solid(
          mid.x,
          pier - 1,
          mid.z,
          2 + 2 * pierOffset * Math.abs(a.normal.x),
          2,
          2 + 2 * pierOffset * Math.abs(a.normal.z),
        ),
      )
    const count = Math.ceil(b.s - a.s)
    for (let k = 0; k < count; k++) {
      const t = (k + 0.5) / count,
        p = a.p.clone().lerp(b.p, t),
        v = a.normal.clone().lerp(b.normal, t),
        w = lerp(a.half, b.half, t)
      // Subdivide the width too. This avoids a full-width box at
      // diagonal bends and keeps the walking step below the body radius.
      const span = (b.s - a.s) / count
      const div = Math.abs(v.x * v.z) < 0.03 ? 1 : Math.ceil(w * 2)
      for (let u = 0; u < div; u++) {
        const f = w * ((2 * u + 1) / div - 1)
        const width = (Math.abs(v.x) * w * 2) / div + Math.abs(v.z) * span,
          depth = (Math.abs(v.z) * w * 2) / div + Math.abs(v.x) * span
        result.push(solid(p.x + v.x * f, p.y - deck / 2, p.z + v.z * f, width, deck, depth, true))
      }
      for (const side of [-1, 1])
        if (!(open & (side > 0 ? 1 : 2))) {
          const off = (w - 0.22) * side
          result.push(
            solid(
              p.x + v.x * off,
              p.y + height / 2,
              p.z + v.z * off,
              Math.abs(v.x) * 0.44 + Math.abs(v.z) * span,
              height,
              Math.abs(v.z) * 0.44 + Math.abs(v.x) * span,
            ),
          )
        }
    }
  }
  return result
}
