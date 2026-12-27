// Street-level tunnel spans. Split at every junction and preserve the original pier footprints.
import { boxContact, type Contact } from './viaduct.ts'
import { worldgen } from './config.ts'
import { nearestRoad, nextRoad } from './roads.ts'
import { east, junction } from './street-plan.ts'
import { pierAxis, pierWidth, type Upland } from './uplands.ts'

/** Infill stays inside the pier line. The open arcade has a headroom of at least four metres. */
export const liningDepth = pierWidth * 0.36
/** Underside of the open arcade spandrels above street level in metres. */
export const arcadeHeight = worldgen.uplands.clearance_m * 0.44

const radius = pierAxis - liningDepth / 2
const spring = worldgen.uplands.clearance_m * 0.62

/** Metre dimensions shared by the arch liner, its flight clearances and the entrance sign. */
export const bore = {
  radius,
  spring,
  crown: worldgen.uplands.clearance_m - 0.18,
  signOffset: 0.4,
  signHeight: 1.28,
  signDepth: 0.32,
  signWidth: radius * 1.53 + 0.16,
  signY: spring + 0.5,
}

/** One uninterrupted bay in world metres. Through routes have a wall protecting each footway. */
export type TunnelBay = {
  left: number
  right: number
  road: boolean
  entry: boolean
  exit: boolean
}
const cache = new WeakMap<Upland, TunnelBay[]>()

/** Keep the full road and both crossing sidewalks open, even when a missing support spans a cut. */
export function tunnelBays(land: Upland) {
  const saved = cache.get(land)
  if (saved) return saved
  const bays: TunnelBay[] = []
  const row = nearestRoad(land.pathZ)
  for (let i = 1; i < land.portals.length; i++) {
    const left = land.portals[i - 1],
      right = land.portals[i]
    if (
      right - left <= pierWidth ||
      right - left > worldgen.uplands.clearance_m + 0.001 ||
      nextRoad(left, 1) <= right
    )
      continue
    const mid = (left + right) / 2
    const road = !!(junction(nearestRoad(nextRoad(mid, -1)), row) & east)
    const prev = bays.at(-1)
    const entry = prev?.right !== left
    if (prev && !entry) prev.exit = false
    bays.push({ left, right, road, entry, exit: true })
  }
  cache.set(land, bays)
  return bays
}

const contacts = new WeakMap<Upland, Contact[]>()

/** Solid infill, overhead signs and a five-strip approximation of the vault in street metres. */
export function tunnelContacts(land: Upland) {
  const saved = contacts.get(land)
  if (saved) return saved
  const found: Contact[] = []
  const ceiling = worldgen.uplands.clearance_m
  for (const { left, right, road, entry, exit } of tunnelBays(land)) {
    const floor = road ? 0 : arcadeHeight
    const axis = land.pathZ
    // Approximate the curved intrados with five strips above the traffic envelope.
    for (let k = -2; k <= 2; k++) {
      const t = (2 * k) / 5
      const h = bore.spring + (bore.crown - bore.spring) * Math.sqrt(1 - t * t)
      found.push(
        boxContact(
          (left + right) / 2,
          (ceiling + h) / 2,
          axis + t * bore.radius,
          right - left,
          ceiling - h,
          (2 * bore.radius) / 5,
        ),
      )
    }
    for (const side of [-1, 1]) {
      if (side < 0 ? !entry : !exit) continue
      const px = (side < 0 ? left : right) + side * bore.signOffset
      found.push(boxContact(px, bore.signY, axis, bore.signDepth, bore.signHeight, bore.signWidth))
    }
    for (const side of [-1, 1]) {
      const pz = land.pathZ + side * pierAxis
      found.push(
        boxContact(
          (left + right) / 2,
          (ceiling + floor) / 2,
          pz,
          right - left - pierWidth,
          ceiling - floor,
          liningDepth,
        ),
      )
    }
  }

  contacts.set(land, found)
  return found
}
