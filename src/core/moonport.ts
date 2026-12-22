// River districts share one seeded plan between geometry, solid surfaces and public transport.
import { Vector3 } from 'three'
import { worldgen } from './config.ts'
import { ceiling, motorwayCell } from './motorways.ts'
import { chunkSize } from './roads.ts'
import { hash, Rng } from './seed.ts'
import { landform } from './terrain.ts'
import { boxContact, type Contact } from './viaduct.ts'
import { banksAt, crossingHalf, pairAt } from './waterways.ts'
import { bridgeHalf, expressLength, portLines, type PortLine } from './port-transit.ts'

const cfg = worldgen.moonport,
  span = worldgen.roads.major_spacing
const half = cfg.depth_m / 2,
  gallery = cfg.gallery_m
/** Metre dimensions and positive trip times must leave a navigable bay between bridges. */
export function validateMoonport(c = cfg) {
  const [lo, hi] = c.radius_m
  if (
    typeof c.enabled !== 'boolean' ||
    !Number.isInteger(worldgen.places.spans_per_region) ||
    worldgen.places.spans_per_region < 1 ||
    c.radius_m.length !== 2 ||
    ![
      lo,
      hi,
      c.tram_offset_m,
      c.channel_height_m,
      c.channel_half_width_m,
      c.pier_width_m,
      c.depth_m,
      c.gallery_m,
      c.car_width_m,
      c.car_length_m,
      c.ride_s,
      c.dwell_s,
    ].every(Number.isFinite) ||
    c.channel_height_m < 8 ||
    c.channel_height_m > 18 ||
    c.channel_half_width_m < 8 ||
    c.channel_half_width_m > lo - 3 ||
    Math.abs(c.tram_offset_m) < c.channel_half_width_m + c.car_width_m / 2 + 2 ||
    Math.abs(c.tram_offset_m) + c.car_width_m / 2 + 2 > lo + c.pier_width_m ||
    lo < 16 ||
    hi < lo ||
    hi > 40 ||
    c.pier_width_m < 12 ||
    hi + c.pier_width_m + 6 >= span / 2 - crossingHalf ||
    c.depth_m < 12 ||
    c.depth_m > 32 ||
    c.gallery_m < 4 ||
    c.gallery_m > 10 ||
    c.car_width_m < 3 ||
    c.car_width_m > 8 ||
    c.car_length_m < 4 ||
    c.car_length_m > 10 ||
    c.ride_s < 6 ||
    c.dwell_s < 2 ||
    c.dwell_s >= c.ride_s
  )
    throw RangeError('Invalid Moonport footprint or service interval')
}
validateMoonport()
/** Local construction solids, in metres relative to the river centre at street level. */
export type PortModule = {
  x: number
  y: number
  z: number
  w: number
  h: number
  d: number
  // Signed height differences across the bottom and top edges of one curved bay.
  slope?: [number, number]
  kind:
    'wall' | 'tower' | 'deck' | 'base' | 'rail' | 'column' | 'halo' | 'counter' | 'garden' | 'track'
}
/** The chosen architectural grammar, apertures and service endpoints in world metres. */
export type Port = {
  x: number
  z: number
  seed: number
  roof: number
  name: string
  radius: number
  keyhole: number
  gardens: boolean
  viaduct: boolean
  halo: number
  variant: number
  stretch: number
  centres: number[]
  top: number
  lines: PortLine[]
  bridge: number
  north?: number
  dock: number
  stop: number
  modules: PortModule[]
  contacts: Contact[]
}

/** Angular divisions per semicircle, shared by collision bays and arch ribs. */
export const arcBays = 32

// Keep indices stable when adding families or independent modifiers.
const prefixes = ['', '', 'Keyhole ', 'Halo ', 'Crown ', 'Spire ']
const families = ['Twin Moons', 'Lantern Court', 'Moon Gate']

function design(x: number, z: number, seed: number, dock: number, north?: number): Port {
  const rng = new Rng(seed),
    r = Math.round(rng.range(cfg.radius_m[0], cfg.radius_m[1]))
  const style = rng.int(families.length),
    stretch = style === 1 ? Math.round(r * 0.55) : 0
  const variant = new Rng(hash(seed, 827)).int(prefixes.length)
  const gardens = variant === 0 && !stretch
  const viaduct = variant === 5 && style === 1
  const halo = variant === 3 ? r + cfg.pier_width_m * 0.46 : 0
  const keyhole = variant === 2 ? Math.round(0.38 * r) : 0
  const centres = [r + stretch + 24 + rng.int(12)]
  if (style === 0) centres.push(centres[0] + 2 * r + 10)
  const modules: PortModule[] = []
  function add(
    kind: PortModule['kind'],
    x: number,
    bottom: number,
    z: number,
    w: number,
    h: number,
    d: number,
  ) {
    modules.push({ kind, x, y: bottom + h / 2, z, w, h, d })
  }
  const top = centres.at(-1)! + stretch + r + 12
  const width = cfg.pier_width_m
  const bridge = centres[0] - stretch - Math.floor(0.38 * r)
  const stop = z + half + gallery + cfg.car_length_m / 2

  function aperture() {
    // Slice curved masonry into narrow load-bearing strips. The same edges bound flight and rays.
    for (let i = 0; i < arcBays; i++) {
      const a = (i * Math.PI) / arcBays,
        b = ((i + 1) * Math.PI) / arcBays
      const left = -r * Math.cos(a),
        right = -r * Math.cos(b)
      const w = right - left,
        u = (left + right) / 2
      const dy = stretch + (r * (Math.sin(a) + Math.sin(b))) / 2
      const taper = r * (Math.sin(b) - Math.sin(a))
      let y = Math.abs(u) - w / 2 < cfg.channel_half_width_m ? cfg.channel_height_m : -4
      let baseSlope = 0
      for (const centre of centres) {
        if (!(viaduct || (keyhole && Math.abs(u) < keyhole && centre === centres[0]))) {
          add('wall', u, y, 0, w, centre - dy - y, 2 * half)
          modules[modules.length - 1].slope = [baseSlope, -taper]
        }
        y = centre + dy
        baseSlope = taper
      }
      add('wall', u, y, 0, w, top - y, 2 * half)
      modules[modules.length - 1].slope = [baseSlope, 0]
    }
  }
  // Cantilevered greenhouse bays alternate sides, leaving an uninterrupted flight path.
  function hangingGardens() {
    add('tower', 0, top - 10, 0, 2 * r, 10, 2 * half)
    const floors = centres.length * 2 + 1
    for (let i = 0; i < floors; i++) {
      const sign = i % 2 ? -1 : 1
      const length = r * (i % 3 === 0 ? 0.8 : 0.51)
      const floor = bridge + 6 + (i * (top - bridge - 24)) / floors
      add('garden', sign * (r - length / 2), floor, 0, length, 5, half * 1.35)
    }
  }

  function wings() {
    for (const sign of [-1, 1]) {
      const height =
        top + 7 + rng.int(20) + (variant === 5 && sign === 1 ? Math.floor(r * 1.35) : 0)
      add('tower', sign * (r + width * 0.29), -4, 0, width * 0.58, height, 2 * half)
      if (variant === 4) {
        // A stepped upper pavilion and full-width elevated roof walk.
        add('tower', sign * (r + width * 0.29), height - 4, 0, width * 0.38, 12, half * 1.4)
      }
      add(
        'tower',
        sign * (r + width * 0.79),
        -4,
        -2,
        width * 0.42,
        top - 12 - rng.int(23),
        2 * half + 4,
      )
    }
  }
  function crown() {
    // Pair the high ring with any aperture. An annulus stays open above the roof.
    if (halo) {
      for (const s of [-1, 1])
        for (const t of [-1, 1])
          add('column', s * (r + width * 0.23), top, t * half * 0.63, 2.4, 26, 2.4)
      for (let i = 0; i < arcBays; i++) {
        const w = (2 * halo) / arcBays,
          u = -halo + (i + 0.5) * w
        const outer = Math.sqrt(halo * halo - u * u),
          inner = Math.sqrt(Math.max(0, (halo - 9) ** 2 - u * u))
        for (const s of [-1, 1])
          add('halo', u, top + 26, (s * (outer + inner)) / 2, w, 6, outer - inner)
      }
    }
    if (variant === 4) add('deck', 0, top + 8, 0, 2 * r, 1.3, 6)
  }
  function crossings() {
    add('deck', 0, bridge - 1, 0, 2 * r, 1, 2 * bridgeHalf)
    add('deck', 0, bridge - 1, half / 2 + 1, 5, 1, half - 2)
    add('deck', 0, bridge - 1, half + gallery / 2, 2 * (r + width), 1, gallery)
    for (const side of [-1, 1])
      add(
        'base',
        (side * (r + width + cfg.channel_half_width_m)) / 2,
        -4,
        0,
        r + width - cfg.channel_half_width_m,
        9,
        2 * half + 6,
      )
    add(
      'deck',
      cfg.tram_offset_m,
      -0.7,
      dock - z + cfg.car_length_m / 2 + 3,
      cfg.car_width_m + 3,
      0.7,
      6,
    )
    // A full-width roof landing connects the lift to the masonry roof.
    add(
      'deck',
      0,
      top - 1,
      half + gallery / 2,
      2 * Math.max(r, Math.abs(cfg.tram_offset_m) + cfg.car_width_m / 2 + 1),
      1,
      gallery,
    )
  }
  function promenade() {
    // Guard the edges while keeping a continuous 5 m walk from the gallery through the aperture.
    function rail(lo: number, hi: number, y: number, z: number) {
      if (hi > lo) add('rail', (hi + lo) / 2, y, z, hi - lo, 1.14, 0.12)
    }
    const gap = cfg.car_width_m / 2 + 0.24
    const offset = Math.abs(cfg.tram_offset_m)
    const roofEdge = Math.max(r, offset + cfg.car_width_m / 2 + 1)
    const apron = half + gallery - 0.1
    if (north === undefined) rail(-r, r, bridge, -bridgeHalf + 0.1)
    else {
      rail(-r, -gap, bridge, -bridgeHalf + 0.1)
      rail(gap, r, bridge, -bridgeHalf + 0.1)
      const station = north - z + cfg.car_length_m / 2
      const end = station + gallery
      const apronWidth = cfg.car_width_m + 3
      const left = Math.min(0, cfg.tram_offset_m) - apronWidth / 2
      const right = Math.max(0, cfg.tram_offset_m) + apronWidth / 2
      add(
        'deck',
        cfg.tram_offset_m / 2,
        bridge - 1,
        station + gallery / 2,
        right - left,
        1,
        gallery,
      )
      add('deck', cfg.tram_offset_m, -0.7, north - z - cfg.car_length_m / 2 - 3, apronWidth, 0.7, 6)
      rail(left, cfg.tram_offset_m - gap, bridge, station + 0.1)
      rail(cfg.tram_offset_m + gap, right, bridge, station + 0.1)
      rail(left, -gap, bridge, end - 0.1)
      rail(gap, right, bridge, end - 0.1)
      for (const edge of [left, right])
        add('rail', edge, bridge, station + gallery / 2, 0.12, 1.14, gallery)
      add('track', 0, bridge + 4.83, (end - bridgeHalf) / 2, 1.26, 0.83, -bridgeHalf - end)
      for (const sign of [-1, 1]) {
        const u = cfg.tram_offset_m + sign * (cfg.car_width_m / 2 + 0.63)
        add('column', u, -3, north - z, 0.48, bridge + 8.3, 0.58)
        for (const support of [end - 0.21, -bridgeHalf + 0.21])
          add('column', sign * (gap + 0.45), bridge, support, 0.36, 5.25, 0.42)
      }
      for (const support of [end - 0.21, -bridgeHalf + 0.21])
        add('deck', 0, bridge + 4.86, support, cfg.car_width_m + 2, 0.39, 0.62)
      add(
        'deck',
        cfg.tram_offset_m,
        bridge + 5.3,
        north - z,
        cfg.car_width_m + 2,
        0.48,
        cfg.car_length_m + 1,
      )
    }
    rail(-r, -2.5, bridge, 2.4)
    rail(2.5, r, bridge, 2.4)
    rail(-offset + gap, offset - gap, bridge, apron)
    for (const s of [-1, 1]) {
      rail(s < 0 ? -r - width : offset + gap, s < 0 ? -offset - gap : r + width, bridge, apron)
      add('rail', s * 2.42, bridge, (half + 2.5) / 2, 0.12, 1.14, half - 2.5)
      for (const t of [-1, 1]) add('column', s * r * 0.415, top, t * 3, 0.22, 4.64, 0.22)
    }
    rail(-roofEdge, -cfg.tram_offset_m - gap, top, apron)
    rail(-cfg.tram_offset_m + gap, roofEdge, top, apron)
    // A walk-up tea counter under the pergola. Keep its western aisle clear.
    add('counter', 0, top, -1, r * 0.61, 1.08, 1.18)
    add('counter', 0, top, -3.04, r * 0.69, 3.8, 0.56)
  }

  if (gardens) hangingGardens()
  else aperture()
  wings()
  crown()
  crossings()
  promenade()

  const contacts = modules.map((m) => boxContact(x + m.x, m.y, z + m.z, m.w, m.h, m.d))
  return {
    x,
    z,
    seed,
    variant,
    keyhole,
    gardens,
    viaduct,
    halo,
    roof: Math.max(...modules.map((m) => m.y + m.h / 2)),
    name: gardens
      ? centres.length === 1
        ? 'Hanging Gardens'
        : 'Grand Hanging Gardens'
      : viaduct
        ? 'High Viaduct'
        : prefixes[variant] + families[style],
    radius: r,
    stretch,
    centres,
    top,
    north,
    lines: portLines(x, dock, stop, bridge, top, z, north),
    bridge,
    dock,
    stop,
    modules,
    contacts,
  }
}

const cache = new Map<string, Port | null>()
function plan(id: number, n: number) {
  const x = (n + 0.5) * span
  if (!landform(id, n).hill.isEmpty()) return null
  const banks = banksAt(id, x),
    z = (banks.low + banks.high) / 2
  const { low, high } = banksAt(id, x + cfg.tram_offset_m)
  if (banksAt(id + 1, x + cfg.tram_offset_m).low - high < worldgen.waterways.quay_width * 2)
    return null
  const reach = cfg.radius_m[1] + cfg.pier_width_m + 4
  for (
    let u = x - reach;
    u <= x + reach + worldgen.waterways.sample_step;
    u += worldgen.waterways.sample_step
  ) {
    const bank = banksAt(id, u)
    if (bank.low > z - half - 6 || bank.high < z + half + gallery + cfg.car_length_m + 5)
      return null
  }
  for (let i = Math.floor((x - reach) / chunkSize); i <= Math.floor((x + reach) / chunkSize); i++)
    for (let j = Math.floor((z - half - 6) / chunkSize); j <= Math.floor(high / chunkSize); j++)
      if (Number.isFinite(ceiling(motorwayCell(i, j), x - reach, z - half - 6, x + reach, high)))
        return null
  // A short reach still gets the original two services. Reserve a full train length at both stations.
  const north = low + 4 + cfg.car_length_m / 2
  const clear =
    north + cfg.car_length_m / 2 + gallery + 2 * expressLength + bridgeHalf < z &&
    low - banksAt(id - 1, x + cfg.tram_offset_m).high >= worldgen.waterways.quay_width * 2
  let express = clear
  const width = Math.abs(cfg.tram_offset_m) + cfg.car_width_m / 2 + 2
  for (
    let i = Math.floor((x - width) / chunkSize);
    express && i <= Math.floor((x + width) / chunkSize);
    i++
  )
    for (let j = Math.floor(low / chunkSize); j <= Math.floor(z / chunkSize); j++)
      if (Number.isFinite(ceiling(motorwayCell(i, j), x - width, low, x + width, z)))
        express = false
  return design(
    x,
    z,
    hash(worldgen.seed, id, n, 921),
    high - 4 - cfg.car_length_m / 2,
    express ? north : undefined,
  )
}

/** All river sites whose footprint or tram route can touch a square of half-width range in metres. */
export function portsNear(x: number, z: number, range: number) {
  const out: Port[] = []
  if (!cfg.enabled) return out
  const step = worldgen.places.spans_per_region
  for (let id = pairAt(z - range); id <= pairAt(z + range); id += 2) {
    if (id % 4 !== 0) continue
    for (
      let n = Math.ceil(Math.floor((x - range) / span) / step) * step;
      n <= Math.floor((x + range) / span);
      n += step
    ) {
      const key = id + '/' + n
      if (!cache.has(key)) {
        if (cache.size >= 96) cache.delete(cache.keys().next().value!)
        cache.set(key, plan(id, n))
      }
      const p = cache.get(key)
      if (
        p &&
        z + range >=
          Math.min(
            p.z - Math.max(p.halo, half + 6),
            p.north === undefined ? Infinity : p.north - cfg.car_length_m / 2 - 6,
          ) &&
        z - range <= Math.max(p.z + p.halo, p.dock + cfg.car_length_m / 2 + 6)
      )
        out.push(p)
    }
  }
  return out
}

/** Nearest service entrance, using a bounded search independent of chunk residency. */
export function nearestPort(position: Vector3) {
  let best: { name: string; p: Vector3 } | undefined
  let distance = Infinity
  for (const port of portsNear(position.x, position.z, worldgen.waterways.spacing * 4)) {
    const north = port.north
    const bank =
      north !== undefined && position.z < (north + port.dock) / 2
        ? north - cfg.car_length_m / 2 - 4
        : port.dock + cfg.car_length_m / 2 + 4
    const landing = new Vector3(port.lines[0].x, 0, bank)
    const d = landing.distanceToSquared(position)
    if (d < distance) {
      best = { name: port.name, p: landing }
      distance = d
    }
  }
  return best
}
