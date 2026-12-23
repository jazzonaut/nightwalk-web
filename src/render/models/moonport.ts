// Moonport kit: bake one static mesh per river address and one independently moving car.
import { cabin, expressLength } from '../../core/port-transit.ts'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { orchard, PortGarden } from './port-garden.ts'
import {
  PortShell,
  coachLamp,
  canister,
  teaCup,
  lampPost,
  lantern,
  pendant,
  bronze as brass,
  opal,
  paving,
  timber,
  lacquer,
  oxblood,
} from './moonport-fixtures.ts'
import { BoxGeometry } from 'three'
import { worldgen } from '../../core/config.ts'
import { arcBays, type Port, type PortModule } from '../../core/moonport.ts'
import { Rng, hash } from '../../core/seed.ts'
import {
  Metalwork,
  sides,
  slate,
  warm,
  red,
  steel,
  bulb,
  glass as glassPaint,
} from '../metalwork.ts'

const cfg = worldgen.moonport,
  half = cfg.depth_m / 2
const apartments = -10,
  limestone = -11,
  tunnel = -12,
  enamel = 0x243052
const liveries = [0x982e32, 0x29615f, 0x41417c, 0x8c4a24]

function arch(m: PortShell, p: Port, y: number) {
  const r = p.radius,
    h = p.stretch
  // Two semicircles joined by straight jambs for the lantern variant.
  for (const side of sides) {
    for (const depth of [-half, 0, half]) {
      const thickness = depth === 0 ? 0.37 : 1.55
      for (let i = 0; i < arcBays; i++) {
        const a = ((i + 0.5) * Math.PI) / arcBays,
          cos = Math.cos(a),
          sin = Math.sin(a) * side
        const x = cos * r,
          v = y + side * h + sin * r
        if (side < 0 && p.viaduct) continue
        if (side < 0 && y === p.centres[0] && Math.abs(x) < p.keyhole) continue
        if (depth === 0)
          m.box(
            [x, v, 0],
            [(r * Math.PI) / arcBays + 0.1, 0.44, 2 * half],
            tunnel,
            0,
            0,
            side * (a + Math.PI / 2),
          )
        m.box(
          [x, v, depth],
          [(r * Math.PI) / arcBays + 0.08, thickness, 1.12],
          depth === 0 ? slate : limestone,
          0,
          0,
          side * (a + Math.PI / 2),
        )
        if (depth !== 0 && i % 4 === 0)
          m.box([x, v, depth * 1.065], [0.21, 1.42, 0.25], brass, 0, 0, side * (a + Math.PI / 2))
        if (side < 0 && depth === half && i % 3 === 1 && i > 4 && i < 27) {
          lampPost(m, x, v + 0.21, depth + 0.72, 1.19, 0.175, 0.94)
          m.box([x, v + 0.37, depth + 0.72], [0.63, 0.43, 0.63], brass)
        }
      }
      if (p.keyhole && y === p.centres[0] && depth !== 0) {
        const rise = y - h - Math.sqrt(r * r - p.keyhole * p.keyhole) - cfg.channel_height_m
        m.box(
          [side * p.keyhole, cfg.channel_height_m + rise / 2, depth],
          [1.3, rise, 1.15],
          limestone,
        )
      }
      if (h)
        m.box(
          [side * r, p.viaduct ? (y + h) / 2 : y, depth],
          [thickness, p.viaduct ? y + h : h * 2, 1.12],
          limestone,
        )
    }
  }
}

// Match each end of the bay to the angular masonry joints. The tunnel liner hides the caps.
function wall(m: Metalwork, b: PortModule, slopes: [number, number]) {
  const shape = new BoxGeometry(b.w, b.h, b.d)
  const v = shape.attributes.position
  for (let i = 0; i < v.count; i++) {
    const h = v.getY(i)
    v.setY(i, h + (Math.sign(v.getX(i)) * slopes[h < 0 ? 0 : 1]) / 2)
  }
  m.part(shape, [b.x, b.y, b.z], [1, 1, 1], apartments)
}

/** Static local geometry in metres. Paint indices select Moonport finishes. */
export function portModel(p: Port, garden = new PortGarden(), m = new PortShell()) {
  const rng = new Rng(hash(p.seed, 873))
  // Reuse the two motion channels for local lighting coordinates on the static shell.
  m.pivot = [p.radius, p.top]
  structure(m, p, rng, garden)
  promenade(m, p)
  if (!p.gardens) for (const centre of p.centres) arch(m, p, centre)
  teaTerrace(m, p)
  terminals(m, p)
  if (p.halo) halo(m, p)
  roofGarden(m, p, rng, garden)
  return m.build()
}

// Recess the service arcade behind the contact plane of the shipping channel.
function quay(m: PortShell, b: PortModule, port: Port) {
  const { x, y, z, w, h, d } = b
  const top = y + h / 2,
    bottom = y - h / 2,
    side = Math.sign(x)
  const inner = x - (side * w) / 2,
    corner = 0.65
  const stone = -57,
    arcade = -58
  const saved = m.pivot
  const low = top - 5.3,
    high = top - 0.74,
    mid = (low + high) / 2

  // The north tower projects through the back of the plinth. Stop the
  // arcade at its inner jamb so it cannot crop the last fanlight.
  const wing = port.modules.find(
    (part) =>
      part.kind === 'tower' && Math.sign(part.x) === side && part.z - part.d / 2 < z - d / 2,
  )
  const rearWidth = wing ? Math.abs(wing.x - inner) - wing.w / 2 : w
  // Keep the outside face just inside the tower cladding.
  const centre = x - side * 0.025
  const width = w - 0.05

  // The water table and bronze reveal wrap continuously around both corners.
  m.box([centre, (bottom + low) / 2, z], [width, low - bottom, d], stone)
  m.box([centre, top - 0.24, z], [width, 0.48, d], limestone)
  m.box([x, top - 0.59, z], [w - 0.18, 0.22, d - 0.18], enamel)
  m.box([x, top - 0.71, z], [w - 0.12, 0.06, d - 0.12], brass)
  m.box([centre + side * 0.4, mid, z], [width - 0.8, high - low, d - 1.6], stone)

  function face(normalX: number, normalZ: number, length: number) {
    const channel = normalX !== 0
    const start = channel ? z - d / 2 + corner : inner + side * corner
    const span = length - 2 * corner
    const count = Math.max(1, Math.round(span / 6))
    const pitch = span / count
    function block(
      u: number,
      height: number,
      inset: number,
      width: number,
      rise: number,
      depth: number,
      paint: number,
    ) {
      const offset = inset + depth / 2
      m.box(
        channel
          ? [inner - normalX * offset, height, u]
          : [u, height, z + normalZ * (d / 2 - offset)],
        channel ? [depth, rise, width] : [width, rise, depth],
        paint,
      )
    }
    // Local distance from the first pier controls the arch and fanlight pattern.
    m.pivot = [channel ? start : Math.abs(start), pitch]
    block(channel ? z : inner + (side * length) / 2, mid, 0.52, span, high - low, 0.32, arcade)
    m.pivot = saved
    for (let i = 1; i < count; i++) {
      const u = start + (channel ? 1 : side) * i * pitch
      block(u, mid, 0.12, 0.94, high - low, 0.72, stone)
      block(u, high - 0.19, 0.06, 1.32, 0.38, 0.8, limestone)
      block(u, low + 0.46, 0.04, 1.21, 0.92, 0.82, stone)
      block(u, mid, 0.045, 0.23, high - low - 1.4, 0.09, brass)
    }
  }
  face(-side, 0, d)
  for (const sign of sides) {
    const length = sign < 0 ? rearWidth : w
    face(0, sign, length)
    for (const end of sides) {
      const u = inner + side * (end === side ? length - corner : corner),
        v = z + sign * (d / 2 - corner)
      m.box([u, mid, v], [2 * corner - 0.08, high - low, 2 * corner - 0.08], stone)
      if (end === side) continue
      // Paired recessed amber guides on both approaches to the ferry passage.
      m.box([u, high - 1.48, v + sign * 0.56], [0.64, 2.38, 0.12], enamel)
      for (const rib of sides)
        m.box([u + rib * 0.135, high - 1.48, v + sign * 0.63], [0.14, 2.06, 0.04], warm)
    }
  }
}

// Coffers sit inside the original one-metre deck. The walking surface,
// headroom and the full opening beneath the bridge remain unchanged.
function galleryDeck(m: PortShell, b: PortModule) {
  const { x, y, z, w, h, d } = b
  const bottom = y - h / 2
  m.box([x, y + 0.12, z], [w, h - 0.24, d], paving)
  for (const s of sides) {
    const edge = z + s * (d / 2 - 0.16)
    m.box([x, bottom + 0.12, edge], [w, 0.24, 0.32], lacquer)
    m.box([x, bottom + 0.03, edge], [w, 0.06, 0.12], brass)
  }
  const bays = Math.ceil(w / d),
    pitch = w / bays
  for (let j = 0; j <= bays; j++) {
    const u = x + (j - bays / 2) * pitch
    const end = j === 0 || j === bays
    const rib = end ? u - Math.sign(u - x) * 0.075 : u
    m.box([rib, bottom + 0.14, z], [end ? 0.15 : 0.3, 0.2, d - 0.64], lacquer)
    m.box([rib, bottom + 0.045, z], [0.09, 0.075, d - 0.64], brass)
    if (j === bays) continue
    const centre = u + pitch / 2
    m.box([centre, bottom + 0.21, z], [pitch * 0.79, 0.09, d * 0.7], enamel)
    m.box([centre, bottom + 0.14, z], [pitch * 0.62, 0.07, 0.45], brass)
    m.box([centre, bottom + 0.09, z], [pitch * 0.5, 0.05, 0.16], opal)
  }
}

function structure(m: PortShell, p: Port, rng: Rng, garden: PortGarden) {
  for (const b of p.modules) {
    const { x, y, z, w, h, d, kind } = b
    if (kind === 'halo') continue
    if (kind === 'base') {
      quay(m, b, p)
      continue
    }
    if (kind === 'track') {
      m.box([x, y, z], [w, h, d], enamel)
      for (const sign of sides) {
        m.box([sign * 0.66, y + 0.28, z], [0.12, 0.15, d], steel)
        m.box([sign * 0.66, y - 0.21, z], [0.09, 0.064, d], brass)
        for (let i = 0; i < d; i += 4)
          m.box([sign * 0.68, y, z - d / 2 + i], [0.12, 0.08, 0.56], bulb)
        const u = cfg.tram_offset_m + sign * (cfg.car_width_m / 2 + 0.63)
        for (const level of [0, p.bridge]) {
          m.box([u, level + 2, p.north! - p.z + cfg.car_length_m / 2], [0.29, 4, 0.28], steel)
          lantern(m, u, level + 3.46, p.north! - p.z + cfg.car_length_m / 2, 0.21, 0.76)
        }
      }
      continue
    }
    if (kind === 'garden') {
      m.box([x, y, z], [w, h, d], glassPaint)
      for (const side of sides) {
        m.box([x, y + side * (h / 2 - 0.18), z], [w + 0.45, 0.36, d + 0.6], enamel)
        m.box([x, y + side * (h / 2 - 0.39), z], [w, 0.075, d + 0.26], warm)
        for (let i = 0; i <= 8; i++)
          m.box([x + w * (i / 8 - 0.5), y, z + side * (d / 2 + 0.09)], [0.15, h, 0.27], brass)
      }
      const tip = x - Math.sign(x) * (w / 2 - 0.25)
      for (const s of sides) {
        const edge = z + s * (d / 2 - 0.14)
        m.rod([tip, y + h / 2, edge], [tip, p.top - 10, edge], 0.09, brass)
        m.rod([tip, y - h / 2, edge], [Math.sign(x) * p.radius, y - h / 2 - 3, edge], 0.18, steel)
        m.box([tip, y + 0.12, edge + s * 0.49], [0.12, h, 0.12], warm)
      }
      orchard(m, garden, x, y + h / 2, z, p.seed, rng)
      continue
    }
    if (kind === 'counter') {
      m.box([x, y, z], [w, h, d], h > 2 ? lacquer : timber)
      continue
    }
    if (kind === 'column') {
      m.box([x, y, z], [w, h, d], brass)
      continue
    }
    if (kind === 'rail') {
      const across = w > d
      m.box([x, y + h / 2 - 0.06, z], [w, 0.12, d], brass)
      m.box([x, y - 0.14, z], [w, 0.059, d], lacquer)
      m.box([x, y - 0.39, z], [w, 0.065, d], brass)
      const n = Math.ceil(Math.max(w, d) / 1.8)
      for (let i = 0; i <= n; i++) {
        const f = i / n - 0.5
        const u = x + (across ? w * f : 0),
          v = z + (across ? 0 : d * f)
        m.rod([u, y - h / 2, v], [u, y + h / 2, v], 0.055, lacquer)
        for (const level of [-0.42, 0.34]) m.box([u, y + level, v], [0.13, 0.098, 0.13], brass)
      }
      continue
    }
    if (b.slope) {
      wall(m, b, b.slope)
      continue
    }
    if (kind === 'deck' && z === half + cfg.gallery_m / 2 && d === cfg.gallery_m) {
      galleryDeck(m, b)
      continue
    }
    m.box([x, y, z], [w, h, d], kind === 'deck' ? paving : apartments)
    if (kind === 'tower') {
      const top = y + h / 2
      for (const s of sides) {
        m.box([x + s * (w / 2 - 0.44), y, z], [0.85, h, d + 0.88], enamel)
        m.box([x + s * (w / 2 - 0.44), y, z + d / 2 + 0.49], [0.14, h, 0.11], brass)
      }
      m.box([x, top - 0.58, z], [w + 1, 1.16, d + 1], steel)
      m.box([x, top - 0.94, z], [w + 1.12, 0.12, d + 1.12], warm)
      for (let level = top - 9; level > Math.max(10, y - h / 2); level -= rng.range(15, 28)) {
        if (Math.abs(level - p.bridge) > 6 && w <= cfg.pier_width_m)
          orchard(m, garden, x, level, half + 1.8, p.seed, rng)
      }
      for (const side of sides) {
        // Narrow recessed bays and long piers pick up the warm crown light.
        const u = x + side * w * 0.32
        m.box([u, y, z + d / 2 + 0.14], [0.46, h, 0.41], limestone)
        m.box([u, y, z + d / 2 + 0.38], [0.077, h, 0.11], brass)
      }
      m.box([x, top + 0.5, z], [0.3, 1, 0.3], red)
      if (p.variant === 4 || rng.double() < 0.35) {
        m.ring([x, top + 1, z], w * 0.45, 0.45, brass, true)
        m.ring([x, top + 1.28, z], w * 0.45, 0.125, warm, true)
      }
    }
  }
}

function promenade(m: PortShell, p: Port) {
  // Highlight the walkable paths against the river at street and flight distances.
  for (const level of [p.bridge, p.top]) {
    const edge =
      level === p.bridge
        ? p.radius + cfg.pier_width_m
        : Math.max(p.radius, Math.abs(cfg.tram_offset_m) + cfg.car_width_m / 2 + 1)
    m.box([0, level - 0.64, half + cfg.gallery_m + 0.09], [edge * 2, 0.104, 0.18], warm)
    for (const side of sides) {
      for (let j = 1; j <= 4; j++) {
        const u = (side * edge * j) / 5
        if (Math.abs(Math.abs(u) - Math.abs(cfg.tram_offset_m)) < cfg.car_width_m / 2 + 0.6)
          continue
        const z = half + cfg.gallery_m - 0.25
        lampPost(m, u, level, z, 1.66, 0.145, 0.49)
      }
    }
  }
}

function teaTerrace(m: PortShell, p: Port) {
  // An inhabited, cantilevered tea room over the eastern end of the promenade.
  const cafeX = p.radius + cfg.pier_width_m * 0.47
  const terrace = p.bridge + 9
  m.box([cafeX, terrace, half + 2], [16, 0.73, 5.6], steel)
  m.box([cafeX, terrace + 2.25, half + 1], [14.4, 3.8, 2], glassPaint)
  m.box([cafeX, terrace + 4.46, half + 2], [16, 0.55, 5.8], enamel)
  for (let i = -3; i <= 3; i++) {
    const x = cafeX + i * 2.15
    m.box([x, terrace + 2.53, half + 2.11], [0.16, 4.2, 0.18], brass)
    pendant(m, [x, terrace + 3.26, half + 4.38], 0.29, 0.72)
    m.box([x, terrace + 0.96, half + 4.74], [0.085, 1.3, 0.085], brass)
  }
  m.box([cafeX, terrace + 1.57, half + 4.74], [15, 0.085, 0.085], brass)
  m.box(
    [0, p.bridge - 0.26, half + cfg.gallery_m + 0.03],
    [(p.radius + cfg.pier_width_m) * 2, 0.1, 0.09],
    brass,
  )
}

function terminals(m: PortShell, p: Port) {
  for (const s of sides) {
    if (!p.keyhole && !p.viaduct && !p.gardens)
      m.box(
        [0, cfg.channel_height_m - 0.23, s * (half + 0.18)],
        [cfg.channel_half_width_m * 2, 0.24, 0.31],
        warm,
      )
    for (const j of sides)
      m.box(
        [j * (cfg.channel_half_width_m + 0.76), 6.1, s * (half + 3.16)],
        [0.26, 2.2, 0.23],
        j === 1 ? red : bulb,
      )
    const z = s * 2.42
    m.box([0, p.bridge - 0.18, z], [p.radius * 2, 0.14, 0.18], warm)
    for (let i = -4; i <= 4; i++) {
      if (!i) continue
      const x = (i * p.radius) / 5
      lampPost(m, x, p.bridge, z, 1.86, 0.165, 0.66)
    }
    const u = cfg.tram_offset_m + s * (cfg.car_width_m / 2 + 0.65)
    // Suspension and paired arrival beacons mark the open ends of the car.
    m.rod([u, 4.7, p.dock - p.z], [u, p.bridge + 4.7, p.stop - p.z], 0.096, steel)
    for (const [height, depth] of [
      [0, p.dock - p.z],
      [p.bridge, p.stop - p.z],
    ]) {
      m.box([u, height + 2.35, depth], [0.31, 4.7, 0.31], brass)
      lantern(m, u, height + 4.75, depth, 0.235, 0.63)
    }
    lampPost(m, u, 0, p.dock - p.z + cfg.car_length_m / 2 + 2, 3.43, 0.28, 1.18)
  }
}

function halo(m: Metalwork, p: Port) {
  const R = p.halo - 4.5
  for (let i = 0; i < arcBays * 2; i++) {
    const a = (i * Math.PI) / arcBays,
      x = R * Math.sin(a),
      z = R * Math.cos(a)
    m.box([x, p.top + 29, z], [(p.halo * Math.PI) / arcBays + 0.06, 6, 9], apartments, 0, a)
    m.box([x, p.top + 25.95, z], [0.32, 0.22, 9.24], brass, 0, a)
    m.box([x, p.top + 25.77, z], [0.16, 0.11, 4.2], warm, 0, a)
  }
  for (const r of [p.halo, p.halo - 9]) {
    m.ring([0, p.top + 26, 0], r, 0.29, steel, true)
    m.ring([0, p.top + 31.75, 0], r, 0.18, warm, true)
  }
}

// The east lift has two rails and a canopy. Keep both landing thresholds open.
function roofGarden(m: PortShell, p: Port, rng: Rng, garden: PortGarden) {
  const x = -cfg.tram_offset_m,
    z = p.stop - p.z
  const liftHeight = p.top - p.bridge + 5.4
  for (const sign of sides) {
    const u = x + sign * (cfg.car_width_m / 2 + 0.63)
    m.box([u, p.bridge + liftHeight / 2, z], [0.52, liftHeight, 0.62], enamel)
    m.box([u, p.bridge + liftHeight / 2, z + 0.32], [0.14, liftHeight, 0.1], brass)
    for (const h of [p.bridge, p.top]) {
      m.box([u, h + 1.9, z - 2.7], [0.32, 3.8, 0.34], steel)
      lantern(m, u, h + 3.44, z - 2.7, 0.24, 0.89)
      m.box([u, h + 3.98, z - 1.6], [0.26, 0.21, 3.7], brass)
    }
    for (let i = 0; i < 2; i++)
      orchard(
        m,
        garden,
        sign * (p.radius - 6),
        p.top + 0.12,
        (i ? 1 : -1) * half * 0.65,
        p.seed,
        rng,
      )
  }
  m.box([x, p.top + 5.5, z], [cfg.car_width_m + 2, 0.54, cfg.car_length_m + 1], steel)
  m.box([x, p.top + 5.82, z], [cfg.car_width_m + 1, 0.12, cfg.car_length_m], warm)
  teaBar(m, p, rng)
  teaService(m, p, garden)
  // Open pergola above the water, with a lantern spine.
  const width = p.radius * 0.83
  for (const s of sides)
    for (const t of sides) {
      const u = s * width * 0.5,
        v = t * 3
      for (const level of [0.14, 0.27, 3.98, 4.14])
        m.box([u, p.top + level, v], [0.394, 0.074, 0.394], lacquer)
      m.rod([u, p.top + 3.46, v], [u - s * 0.98, p.top + 4.57, v], 0.082, brass)
    }
  for (const s of sides) {
    m.box([0, p.top + 4.62, s * 3], [width + 2, 0.24, 0.31], enamel)
  }
  for (let i = -5; i <= 5; i++) {
    const u = (i * width) / 10
    m.box([u, p.top + 4.88, 0], [0.44, 0.25, 7.5], steel)
    if (i % 2 === 0) pendant(m, [u, p.top + 4.41, 0], 0.26, 0.62)
  }
}

// A late shift tea stall. The counter, back wall and pillars all come from the physics plan.
function teaBar(m: PortShell, p: Port, rng: Rng) {
  const halfWidth = p.radius * 0.305
  const y = p.top
  m.box([0, y + 1.09, -1], [halfWidth * 2 + 0.16, 0.085, 1.32], lacquer)
  for (const height of [0.09, 0.92, 1.058])
    m.box([0, y + height, -0.386], [halfWidth * 2, 0.036, 0.113], brass)
  for (let i = -38; i <= 38; i++)
    m.box([(halfWidth * i) / 38, y + 0.51, -0.399], [0.052, 0.77, 0.061], timber)
  for (let row = 0; row < 3; row++) {
    const h = y + 1.18 + row * 0.65
    m.box([0, h, -2.62], [halfWidth * 2, 0.09, 0.38], brass)
    for (let i = -6; i <= 6; i++) {
      const x = (i * halfWidth) / 7
      const size = rng.range(0.18, 0.47)
      canister(m, x, h + 0.048, -2.5, size, i % 3 === 0 ? 0xc47743 : 0x43838a)
      if ((i + row) % 3 === 0) canister(m, x + 0.32, h + 0.048, -2.5, 0.27, 0xc0ad81)
    }
  }
  for (let i = -4; i <= 4; i++) {
    const x = (i * halfWidth) / 4.4
    m.box([x, y + 3.64, -0.28], [0.053, 1.8, 0.05], brass)
    pendant(m, [x, y + 2.86, -0.28], i % 2 ? 0.28 : 0.34, 0.68)
    teaCup(m, x, y + 1.133, -0.76)
  }
  // Porcelain stacks and a pair of tall tea urns.
  for (const s of sides) {
    const x = s * (halfWidth - 0.59)
    m.drum([x, y + 1.48, -1.15], 0.29, 0.71, brass)
    m.drum([x, y + 1.86, -1.15], 0.33, 0.096, steel)
    m.drum([x, y + 1.97, -1.15], 0.074, 0.12, brass)
  }
  for (let i = 0; i < 7; i++) {
    const x = ((i - 3) * halfWidth) / 3.5
    m.box([x, y + 3.89, -0.75], [halfWidth / 3.58, 0.65, 0.085], i % 2 ? 0x962c27 : 0x293f56)
    m.drum([x, y + 3.91, -0.69], 0.153, 0.014, brass, 0.153, Math.PI / 2)
    m.drum(
      [x + 0.043, y + 3.928, -0.678],
      0.135,
      0.015,
      i % 2 ? 0x962c27 : 0x293f56,
      0.135,
      Math.PI / 2,
    )
    m.box([x, y + 3.66, -0.694], [halfWidth / 3.58, 0.045, 0.02], brass)
  }
}

// Silhouettes are part of the static stall mesh. The aisle stays free for the player.
function teaService(m: Metalwork, p: Port, garden: PortGarden) {
  const y = p.top
  const apron = p.seed % 2 ? 0x508078 : 0xb94f35
  for (const x of [-2.32, 3.26]) {
    const z = -2
    m.part(tunic, [x, y + 1.24, z], [1, 1, 1], apron)
    m.box([x, y + 1.55, z], [0.19, 0.15, 0.18], 0xd18c66)
    m.box([x, y + 1.32, z + 0.14], [0.32, 0.48, 0.034], 0xdfc095)
    m.orb([x, y + 1.71, z], [0.14, 0.18, 0.148], 0xd18c66)
    m.orb([x, y + 1.8, z - 0.036], [0.153, 0.13, 0.16], slate)
    m.orb([x, y + 1.89, z - 0.14], [0.091, 0.084, 0.093], slate)
    for (const s of sides) {
      m.orb([x + s * 0.051, y + 1.718, z + 0.139], [0.014, 0.009, 0.009], lacquer)
      m.rod(
        [x + s * 0.135, y + 1.52, z + 0.154],
        [x + s * 0.14, y + 1.37, z + 0.18],
        0.019,
        0xf6e7d2,
      )
      const elbow = x + 0.32 * s
      m.rod([x + 0.21 * s, y + 1.49, z], [elbow, y + 1.23, z + 0.14], 0.09, apron)
      m.rod([elbow, y + 1.23, z + 0.14], [x + 0.16 * s, y + 1.28, z + 0.42], 0.055, 0xd18c66)
    }
    m.box([x, y + 1.17, -1.23], [1.04, 0.06, 0.52], enamel)
    m.orb([x, y + 1.334, -1.23], [0.17, 0.14, 0.17], 0x508078)
    m.rod([x, y + 1.34, -1.23], [x + 0.24, y + 1.45, -1.23], 0.042, brass)
  }
  // Lit paper panels behind the shelves. Vines hang clear of the bar openings.
  const width = p.radius * 0.61
  m.box([0, y + 1.94, -2.75], [width, 2.96, 0.08], glassPaint)
  for (let i = -7; i <= 7; i++)
    m.box([(width * i) / 14, y + 1.92, -2.69], [0.068, 3.02, 0.06], slate)
  const rng = new Rng(hash(p.seed, 524))
  for (const s of sides) garden.vines(s * (p.radius * 0.415 - 1.6), y + 4.78, 3.21, 3.48, 2.1, rng)
}

// Enamel route plate with inset illuminated strokes. Each face reads P04 from its platform.
function routePlate(m: Metalwork, side: number, depth: number, inland = false) {
  const z = side * (depth / 2 + 0.085)
  m.box([0, 3.43, z], [1.73, 0.64, 0.09], enamel)
  // Top, centre, bottom, then upper and lower verticals on either side.
  const strokes = [
    [0, 2],
    [0, 0],
    [0, -2],
    [-1.3, 1],
    [1.3, 1],
    [-1.3, -1],
    [1.3, -1],
  ]
  const glyphs = inland
    ? [
        [0, 1, 2, 3, 6],
        [0, 1, 2, 4, 6],
        [0, 2, 3, 4, 5, 6],
      ]
    : [
        [0, 1, 3, 4, 5],
        [0, 2, 3, 4, 5, 6],
        [1, 3, 4, 6],
      ]
  glyphs.forEach((segments, i) => {
    for (const index of segments) {
      const [x, y] = strokes[index]
      const horizontal = index < 3
      m.box(
        [side * ((i - 1) * 0.46 + x * 0.1), 3.43 + y * 0.1, z + side * 0.052],
        [horizontal ? 0.29 : 0.038, horizontal ? 0.038 : 0.213, 0.018],
        warm,
      )
    }
  })
  for (const s of sides) m.box([0, 3.43 + s * 0.3, z + side * 0.051], [1.74, 0.032, 0.018], brass)
}

function handrails(m: Metalwork, side: number, paint: number) {
  const x = side * (cfg.car_width_m / 2 - 0.89)
  const span = cfg.car_length_m - 0.84
  m.rod([x, 2.48, -span / 2], [x, 2.48, span / 2], 0.04, brass)
  for (const s of sides) m.rod([x, 2.48, (s * span) / 2], [x, 3.2, (s * span) / 2], 0.048, brass)
  for (let i = -2; i <= 2; i++) {
    const z = (i * span) / 5
    m.box([x, 2.34, z], [0.062, 0.32, 0.066], paint)
    for (const s of sides) m.rod([x, 2.19, z], [x + s * 0.12, 2.01, z], 0.019, brass)
    m.rod([x - 0.13, 2.01, z], [x + 0.13, 2.01, z], 0.03, 0xf1d3ac)
  }
}

/** Open ends allow through boarding. The floor surface is local Y zero. */
export function portCar(p: Pick<Port, 'seed'>, lift = false, inland = false) {
  const m = new Metalwork(),
    w = cfg.car_width_m,
    d = cfg.car_length_m
  const vintage = p.seed % 3
  const paint = lift ? 0x287789 : liveries[hash(p.seed, 871) % liveries.length]
  cabinTrim(m, d)
  m.box([0, -cabin.floor / 2, 0], [w, cabin.floor, d], paint)
  m.box([0, 3.36, 0], [w, 0.32, d], paint)
  m.box([0, cabin.roof - 0.1, 0], [w - 0.45, 0.2, d - 0.54], slate)
  for (const s of sides) {
    routePlate(m, s, d, inland)
    if (!lift) handrails(m, s, paint)
    const x = s * (w / 2 - 0.13)
    m.box([x, 0.45, 0], [0.24, 0.9, d], paint)
    for (let i = 0; i < 3; i++) m.box([(s * w) / 2, 0.27 + 0.16 * i, 0], [0.09, 0.052, d], brass)
    m.box([x, 0.94, 0], [0.31, 0.1, d], brass)
    m.box([x, 2.95, 0], [0.25, 0.12, d], warm)
    m.box([s * (w / 2 - 0.56), 0.48, 0], [0.78, 0.44, d - 0.62], oxblood)
    for (let j = 0; j <= (lift ? 2 : 4); j++) {
      const station = (d - 0.18) * (j / (lift ? 2 : 4) - 0.5)
      m.rod([x, 0.88, station], [x, 3.2, station], 0.077, lacquer)
      for (const y of [1.01, 1.14, 2.77, 3.08]) m.box([x, y, station], [0.186, 0.062, 0.186], brass)
    }
    // Fluted cornice, leather bench cushions and paired end lamps.
    for (let i = 0; i < 5; i++) {
      const z = ((i - 2) * (d - 0.5)) / 5
      seat(m, s, z, (d - 0.8) / 5)
    }
    if (lift) {
      m.box([x, 1.66, 0], [0.13, 0.14, d], brass)
      m.box([s * (w / 2 + 0.02), 0.72, 0], [0.08, 0.14, d], warm)
    }
    m.box([x, 2.77, 0], [0.13, 0.07, d], brass)
    for (let j = 0; j < 3; j++)
      m.box([0, 3.28 + 0.115 * j, s * (d / 2 + 0.011)], [w - 0.41, 0.037, 0.061], brass)
    m.box([0, -0.06, (s * d) / 2], [w, 0.1, 0.09], warm)
    if (inland) {
      m.box([0, 4.36, s * d * 0.29], [1.68, 0.54, 0.73], slate)
      for (const a of sides)
        m.rod([a * w * 0.38, 3.54, s * d * 0.16], [a * 0.51, 4.44, s * d * 0.29], 0.128, brass)
      m.box([s * (w / 2 + 0.065), 0.5, 0], [0.055, 0.052, d - 0.16], bulb)
    } else {
      m.box([s * (w / 2 + 0.65), 4.67, 0], [0.56, 0.36, 0.63], steel)
      m.rod([x, 3.54, 0], [s * (w / 2 + 0.65), 4.68, 0], 0.13, brass)
    }
    for (const end of sides) m.box([x, 3.34, (end * d) / 2], [0.24, 0.16, 0.12], red)
  }
  if (lift || vintage === 0) {
    for (const z of [-1, 0, 1]) m.drum([0, 3.14, (z * d) / 3], 0.32, 0.11, warm)
  } else if (vintage === 1) {
    for (const s of sides) m.box([s * w * 0.2, 3.16, 0], [0.22, 0.12, d * 0.94], warm)
  } else {
    for (const s of sides)
      for (const z of [-1, 0, 1]) {
        m.box([s * w * 0.25, 3.02, (z * d) / 3], [0.06, 0.37, 0.06], brass)
        m.orb([s * w * 0.25, 2.8, (z * d) / 3], [0.19, 0.25, 0.19], warm)
      }
  }
  return m.build()
}

// Indexed rounded body panels share one primitive across all express carriages.
function panel(width: number, height: number, depth: number, radius: number) {
  const shape = new RoundedBoxGeometry(width, height, depth, 1, radius)
  if (!shape.index)
    shape.setIndex(Array.from({ length: shape.attributes.position.count }, (_, i) => i))
  return shape
}
const tunic = panel(0.48, 0.62, 0.31, 0.095)
const cushion = panel(0.76, 0.12, 1, 0.054),
  backrest = panel(0.15, 0.64, 1, 0.07)

function seat(m: Metalwork, side: number, z: number, length: number) {
  const x = cfg.car_width_m / 2
  m.part(cushion, [side * (x - 0.59), 0.731, z], [1, 1, length], oxblood)
  m.part(backrest, [side * (x - 0.37), 1.04, z], [1, 1, length], oxblood)
  for (const h of [0.73, 1.26])
    m.box([side * (x - (h > 0.8 ? 0.45 : 0.976)), h, z], [0.014, 0.016, length * 0.92], brass)
}

function cabinTrim(m: Metalwork, d: number) {
  const w = cfg.car_width_m
  m.box([0, 0.003, 0], [w - 1.6, 0.006, d - 0.12], timber)
  for (const side of sides) {
    for (const offset of [1.08, 1.15])
      m.box([side * (w / 2 - offset), 0.009, 0], [0.025, 0.006, d - 0.12], brass)
    for (let i = 0; i < 5; i++) {
      const u = (side * (i + 0.5) * (w - 2)) / 10
      m.box([u, 3.197, 0], [0.035, 0.04, d - 0.11], brass)
    }
    for (let i = 0; i < 4; i++)
      m.box([0, 0.011, side * (d / 2 - 0.16 - 0.06 * i)], [w - 2, 0.01, 0.024], brass)
  }
  for (let i = 0; i < d; i++) m.box([0, 3.14, i - d / 2 + 0.5], [w - 0.19, 0.063, 0.071], lacquer)
}
const saloonRoof = panel(cfg.car_width_m, 0.52, cfg.car_length_m - 0.2, 0.21)
const saloonSide = panel(0.59, 1.14, cfg.car_length_m - 0.2, 0.21)

/** P04 uses a common chassis. For S30 build one saloon at a time, floor at local Y zero. */
export function portExpress(p: Pick<Port, 'seed'>, saloon?: -1 | 0 | 1) {
  const inland = saloon !== undefined,
    length = inland ? cfg.car_length_m : expressLength
  const m = new Metalwork()
  const w = cfg.car_width_m,
    d = cfg.car_length_m
  const paint = [0x982719, 0x126269, 0x332455][hash(p.seed, 418) % 3]
  cabinTrim(m, length)
  m.box([0, -cabin.floor / 2, 0], [w - 0.12, cabin.floor, length], enamel)
  m.box([0, 3.32, 0], [w - 0.49, 0.24, length], slate)
  for (const s of sides) {
    if (inland && s !== saloon) {
      // A flexible floor plate bridges the wedge between turning car ends.
      if (s > 0) {
        m.box([0, 0.014, length / 2], [w - 0.22, 0.022, 0.38], lacquer)
        for (const side of sides)
          m.box([side * (w / 2 - 0.29), 1.57, length / 2], [0.33, 3.17, 0.35], slate)
      }
      continue
    }
    routePlate(m, s, length, inland)
    m.box([0, -0.045, (s * length) / 2], [w, 0.08, 0.06], warm)
    for (const t of sides)
      m.box(
        [t * (w / 2 - 0.29), 0.44, s * (length / 2 - 0.087)],
        [0.24, 0.15, 0.12],
        s > 0 ? red : bulb,
      )
  }
  for (const car of inland ? [0] : [-1, 0, 1]) {
    const z = car * d
    m.part(saloonRoof, [0, 3.46, z], [1, 1, 1], enamel)
    for (const side of sides) {
      const x = side * (w / 2 - 0.295)
      m.part(saloonSide, [x, 0.28, z], [1, 1, 1], paint)
      m.box([x, 0.88, z], [0.61, 0.12, d - 0.32], brass)
      m.box([side * (w / 2 - 0.68), 0.52, z], [0.53, 0.39, d - 0.49], oxblood)
      for (let j = 0; j < 4; j++) {
        const along = z + ((j - 1.5) * (d - 0.61)) / 4
        seat(m, side, along, (d - 0.8) / 4)
        m.box([side * (w / 2 - 0.61), 2.87, along], [0.06, 0.7, 0.07], brass)
        coachLamp(m, side * (w / 2 - 0.61), 2.57, along)
      }
      for (let j = 0; j <= 4; j++)
        m.box([side * (w / 2 - 0.15), 2, z + (j / 4 - 0.5) * (d - 0.36)], [0.14, 2.38, 0.11], brass)
      for (const level of [0.08, 0.22, 0.71, 2.98, 3.29])
        m.box(
          [side * (w / 2 - 0.008), level, z],
          [0.059, 0.064, d - 0.59],
          level === 2.98 ? warm : brass,
        )
      if (inland) {
        // A paired art-deco running light and an inset enamel skirt on the city line.
        for (const h of [0.33, 0.42])
          m.box([side * (w / 2 + 0.035), h, z], [0.056, 0.038, d - 0.52], h > 0.4 ? warm : brass)
        for (const end of sides)
          m.box([side * (w / 2 - 0.02), 1.81, z + end * (d / 2 - 0.17)], [0.17, 2.4, 0.17], paint)
      }
      const axle = z + side * d * 0.275
      m.box([0, 4.35, axle], [1.56, 0.54, 0.8], slate)
      for (const t of sides) {
        m.rod([t * w * 0.32, 3.61, z + side * 0.36], [t * 0.47, 4.26, axle], 0.11, brass)
        m.box([t * 0.77, 4.52, axle], [0.19, 0.47, 0.77], steel)
      }
    }
    m.box([0, 3.16, z], [0.48, 0.09, d - 0.78], warm)
    if (!inland && car < 1)
      for (const s of sides) m.box([s * (w / 2 - 0.29), 1.57, z + d / 2], [0.33, 3.17, 0.23], slate)
  }
  return m.build()
}
