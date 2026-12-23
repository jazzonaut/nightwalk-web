// Local elevated streets. A shared centreline drives paving, railings and the through lanes.
import { gradeLimit, overhead } from './skyway-grade.ts'
import { hash, fraction } from './seed.ts'

/** Fixed street section in metres. The car lanes flare into circular station halls. */
export const wayKit = {
  edge: 3.34,
  lane: 1.62,
  turn: 3.25,
  apron: 5.74,
  portalHalfWidth: 8.54,
  portalRise: 4.28,
  slab: 1.14,
  lip: 0.16,
  back: 13.88,
  linkX: 12.46,
  jambDepth: 0.82,
  jambInset: 0.16,
  linkCap: 0.277,
  linkWidth: 2.72,
  linkDepth: 0.88,
  linkHeight: 3.4,
  walk: 2.08,
}
const { edge, lane, turn, apron } = wayKit
/** Seeded vertical and lateral envelope of the east gallery and its road, in local metres. */
export type Skyway = {
  archScale: number
  floor: number
  gap: number
  hall: number
  constrained: boolean
  bend: number
  profile: number
  lobes: number
  low: number
  high: number
  extent: number
}
/** Compress the crown and plenum together near low motorway crossings. Keep a plenum below the next public deck. */
export function planWay(
  x: number,
  z: number,
  seed: number,
  market: number,
  next: number,
  reach: number,
  half: number,
  middle: boolean,
  crescent: boolean,
): Skyway {
  const gap = reach - half
  const r = reach + half
  const clearance = overhead(x, z - r, z + r)
  const floor = Math.min(
    market + 18.18 + (hash(seed, 137) % 3) * 1.1,
    gradeLimit(clearance, z - r),
    gradeLimit(clearance, z + r),
  )
  const archScale = Math.min(1, (floor - market - 1.6) / 16.58)
  const low = market + 6.6 + (hash(seed, 201) % 3) * 2.1
  const high = Math.min(next - 2.6, floor + 17.8 + (hash(seed, 82) % 5) * 5.35)
  return {
    archScale,
    floor,
    gap,
    hall: reach,
    constrained: middle,
    bend: middle ? 1.12 : 2.6 + fraction(seed, 443) * 0.84,
    profile: hash(seed, 2238) % 4,
    lobes: 1 + (hash(seed, 649) % 3),
    low,
    high,
    extent: gap - (crescent ? 16.8 : 1.1),
  }
}
/** Street offset from the boulevard axis. Tangent and offset vanish at both portals. */
export function axis(w: Skyway, z: number) {
  const u = Math.min(1, Math.abs(z) / w.gap)
  const envelope = Math.cos((u * Math.PI) / 2) ** 2
  const wave = w.profile < 2 ? Math.sin((z / w.gap) * Math.PI * 1.35) : Math.cos(u * Math.PI * 0.85)
  return envelope * ((w.profile % 2 === 0 ? 1 : -1) * wave * w.bend - (w.constrained ? 0.45 : 0))
}
/** East wall facing the rails. Deeper recesses between the projecting bays. */
export function frontage(w: Skyway, z: number) {
  const u = z / w.extent
  const phase = (u + 1) * Math.PI * w.lobes + (w.profile * Math.PI) / 2
  const bulge = 0.5 + 0.5 * Math.cos(phase)
  return w.constrained
    ? 10.74 + 1.93 * bulge
    : Math.max(axis(w, z) + verge(w, z) + 2.41, 6.65 + 5.32 * bulge)
}

/** Group three room windows in each bowed bay, with a solid pier at either end. */
export function galleryBays(w: Skyway) {
  return Math.max(2, Math.round((2 * w.extent) / (3 * 2.58)))
}

/** Street wall bow and outermost bronze course in metres. */
export const galleryProfile = {
  centre: wayKit.back - 0.06,
  bow: 0.245,
  courseDepth: 0.54,
  pierWidth: 0.78,
  capitalScale: 1.75,
  lip: 0.082,
}
/** Maximum eastward reach from the boulevard centre, including the projecting floor trim. */
export const galleryReach =
  galleryProfile.centre + galleryProfile.bow + galleryProfile.courseDepth / 2 + galleryProfile.lip

/** Street face in local metres. The piers occupy the recessed ends of each bow. */
export function galleryBack(w: Skyway, z: number) {
  const phase = (z / w.extent + 1) * Math.PI * galleryBays(w)
  return galleryProfile.centre - galleryProfile.bow * Math.cos(phase)
}

/** The station ties have a common bearing at each end. Only a full span can house a glazed link. */
export function gallerySpan(w: Skyway) {
  const run = w.gap - w.extent
  const base = w.low + 0.89,
    deck = w.floor - 0.54
  return { run, base, deck, centre: w.extent + run / 2, long: run > wayKit.linkWidth * 2 }
}

/** Bottom of the elliptical spandrel at normalized position -1..1 across the opening. */
export function archSpring(w: Skyway, u: number) {
  const { base, deck } = gallerySpan(w)
  const rise = deck - base - wayKit.linkDepth
  return base + wayKit.linkDepth / 2 + rise * (0.09 + 0.78 * Math.sqrt(Math.max(0, 1 - u * u)))
}

function flare(w: Skyway, z: number) {
  const a = Math.max(0, Math.min(1, (Math.abs(z) - w.hall + 14) / 14))
  return a * a * (3 - 2 * a)
}
/** Half-width in the approach. A wide bell mouth leads into each station hall. */
export function verge(w: Skyway, z: number) {
  const t = Math.max(0, Math.min(1, (Math.abs(z) - w.gap) / 3))
  return edge + (turn - lane) * flare(w, z) + (apron - edge - turn + lane) * t * t * (3 - 2 * t)
}
