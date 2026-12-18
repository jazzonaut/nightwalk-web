// Beam routing between beacons through player-placed prisms, prism placement and picking, and
// zipline cable shape and obstruction tests.

import { type Box3, Line3, Ray, Vector3 } from 'three'

import { beacons, tools } from './config.ts'
import type { Site, World } from './world.ts'

/** Extra radius in metres around a prism that still selects it. */
const PRISM_SELECTION_MARGIN_M = 0.3

/** A prism lens beyond this distance along the beam, in metres, can redirect it. */
const MIN_LENS_DISTANCE_M = 0.1

/** Number of points sampled along a zipline cable, including both anchors. */
const CABLE_POINTS = 25

/** Largest sag per metre of horizontal span, and the lowest a cable may hang, in metres. */
const CABLE_SAG_PER_METRE = 0.12
const CABLE_MIN_HEIGHT_M = 0.1

/** Offset in metres along each anchor normal so cable tests do not hit their own wall. */
const ANCHOR_CLEARANCE_M = 0.1

/** Tolerance in metres between a cable segment's end and the nearest hit. */
const CABLE_HIT_TOLERANCE_M = 0.05

/** A placed prism: position `p` and unit beam direction `dir`. */
export type Prism = { p: Vector3; dir: Vector3 }

/** The glowing crystal at the top of a beacon, where beams start and end. */
export const crystal = (site: Site) => site.p.clone().add(new Vector3(0, beacons.beacon.height, 0))

/** Closest point on the segment `line` to `p`, as a new vector. */
export const closest = (line: Line3, p: Vector3) => line.closestPointToPoint(p, true, new Vector3())

/**
 * Shortest distance from a finite sight line (ray clipped at `range` metres) to a cable or
 * beam segment. Writes the closest point on the segment to `point`.
 */
export function sightDistance(ray: Ray, range: number, segment: Line3, point: Vector3) {
  const onRay = new Vector3()
  const distanceSq = ray.distanceSqToSegment(segment.start, segment.end, onRay, point)
  if (onRay.distanceToSquared(ray.origin) <= range * range) return Math.sqrt(distanceSq)
  ray.at(range, onRay)
  segment.closestPointToPoint(onRay, true, point)
  return onRay.distanceTo(point)
}

/**
 * Where a new prism would go when aiming from `eye` along `dir` at `hit` with surface
 * `normal` (zero when nothing was hit). Placements near the active `beam` snap onto it and
 * align with it; otherwise the prism faces away from the eye. Valid on a surface or a snap.
 */
export function prismPlacement(
  eye: Vector3,
  dir: Vector3,
  hit: Vector3,
  normal: Vector3,
  beam: Vector3[],
) {
  const settings = beacons.prism
  const surface = normal.lengthSq() > 0
  const point = hit.clone()
  if (surface) {
    // Stand off walls; sit above floors and roofs.
    if (Math.abs(normal.y) < 0.5) point.addScaledVector(normal, settings.wall_offset)
    else point.y += settings.spawn_height
  }
  const direction = point.clone().sub(eye).setY(0)
  if (direction.lengthSq() < 0.01) direction.set(0, 0, -1)
  direction.normalize()

  const ray = new Ray(eye, dir),
    candidate = new Vector3()
  let nearest = Infinity,
    snap: Vector3 | undefined
  for (let i = 1; i < beam.length; i++) {
    const segment = new Line3(beam[i - 1], beam[i])
    if (segment.distanceSq() < 1e-10) continue
    const distance = surface
      ? segment.closestPointToPoint(point, true, candidate).distanceTo(point)
      : sightDistance(ray, settings.max_placement_distance, segment, candidate)
    if (distance <= settings.placement_snap_threshold && distance < nearest) {
      nearest = distance
      snap = candidate.clone()
      segment.delta(direction).normalize()
    }
  }
  return { point: snap ?? point, direction, valid: surface || !!snap }
}

/**
 * Nearest prism hit within `range` metres by a ray from `eye` along unit `dir`. Intersects the
 * oriented, capped interaction cylinder, including its selection margin.
 */
export function pickPrism(lenses: Prism[], eye: Vector3, dir: Vector3, range: number) {
  const halfLength = beacons.prism.length / 2,
    radius = beacons.prism.radius + PRISM_SELECTION_MARGIN_M
  let selected: Prism | undefined
  for (const lens of lenses) {
    // Split the ray into components along and across the lens axis.
    const delta = eye.clone().sub(lens.p),
      dirAlong = dir.dot(lens.dir),
      eyeAlong = delta.dot(lens.dir)
    const radial = dir.clone().addScaledVector(lens.dir, -dirAlong)
    delta.addScaledVector(lens.dir, -eyeAlong)

    // Quadratic A t² + 2 B t + C = 0 for the infinite cylinder.
    const A = radial.lengthSq(),
      B = radial.dot(delta),
      C = delta.lengthSq() - radius * radius
    // As in Godot, a ray starting inside a collider cannot select it.
    if (C < 0 && Math.abs(eyeAlong) < halfLength) continue
    const discriminant = B * B - A * C
    if (discriminant < 0) continue

    let start = 0,
      end = range
    if (A > 1e-10) {
      const root = Math.sqrt(discriminant)
      start = Math.max(start, (-B - root) / A)
      end = Math.min(end, (-B + root) / A)
    } else if (C > 0) continue

    // Clip to the end caps.
    if (Math.abs(dirAlong) > 1e-10) {
      start = Math.max(start, -eyeAlong / dirAlong - halfLength / Math.abs(dirAlong))
      end = Math.min(end, -eyeAlong / dirAlong + halfLength / Math.abs(dirAlong))
    } else if (Math.abs(eyeAlong) > halfLength) continue

    if (start <= end) {
      selected = lens
      range = start
    }
  }
  return selected
}

/**
 * Traces the beam from `source` straight up, bending through each prism it passes close to
 * (each used once), until it reaches a beacon of the same frequency or stops at a surface.
 * Beacons in `synced` are ignored. Returns the beam points, the reached `target` and the
 * prisms `used`.
 */
export function route(world: World, source: Site, prisms: Prism[], synced?: ReadonlySet<string>) {
  const targets = world.sites.filter(
    (site) => site.id !== source.id && !synced?.has(site.id) && site.frequency === source.frequency,
  )
  const points = [crystal(source)],
    used = new Set<Prism>()
  let dir = new Vector3(0, 1, 0)
  while (true) {
    const p = points.at(-1)!
    const end = world.hit(p, dir, beacons.beacon.signal_beam_max_length)
    let distance = p.distanceTo(end),
      next: Prism | undefined

    // The nearest unused prism close enough to the beam redirects it.
    const scratch = new Vector3()
    for (const lens of prisms) {
      if (used.has(lens)) continue
      const along = scratch.subVectors(lens.p, p).dot(dir)
      if (
        along <= MIN_LENS_DISTANCE_M ||
        along > distance ||
        scratch.addScaledVector(dir, -along).length() > beacons.prism.beam_snap_threshold
      )
        continue
      next = lens
      distance = along
    }
    if (next) {
      used.add(next)
      points.push(next.p)
      dir = next.dir
      continue
    }

    // Otherwise the beam ends at the nearest matching beacon it passes, or where it stopped.
    const segment = new Line3(p, end)
    let target: Site | undefined
    for (const site of targets) {
      const tip = crystal(site)
      const along = scratch.subVectors(tip, p).dot(dir)
      if (
        along > 0 &&
        along <= distance &&
        closest(segment, tip).distanceTo(tip) < beacons.prism.beam_snap_threshold
      ) {
        target = site
        distance = along
      }
    }
    points.push(target ? crystal(target) : end)
    return { points, target, used }
  }
}

/**
 * Samples a sagging zipline between anchors `a` and `b`. Sag is parabolic, limited by the
 * configured sag, the horizontal span and both anchor heights, and never dips below 0.1 m.
 */
export function cable(a: Vector3, b: Vector3) {
  const line = new Line3(a, b)
  const lastIndex = CABLE_POINTS - 1
  return Array.from({ length: CABLE_POINTS }, (_, i) => {
    const t = i / lastIndex,
      p = line.at(t, new Vector3())
    if (t === 0 || t === 1) return p
    const horizontal = Math.hypot(a.x - b.x, a.z - b.z)
    p.y = Math.max(
      CABLE_MIN_HEIGHT_M,
      p.y -
        4 *
          t *
          (1 - t) *
          Math.min(tools.zipline.cable_sag, horizontal * CABLE_SAG_PER_METRE, a.y, b.y),
    )
    return p
  })
}

/**
 * Whether anything blocks a cable `path`. The end segments start just off their anchor
 * surfaces along the given normals.
 */
export function blocked(
  world: World,
  path: Vector3[],
  startNormal?: Vector3,
  endNormal?: Vector3,
  cover?: readonly Box3[],
) {
  for (let i = 1; i < path.length; i++) {
    let a = path[i - 1],
      b = path[i]
    if (i === 1 && startNormal) a = a.clone().addScaledVector(startNormal, ANCHOR_CLEARANCE_M)
    if (i === path.length - 1 && endNormal)
      b = b.clone().addScaledVector(endNormal, ANCHOR_CLEARANCE_M)
    if (
      world.hit(a, b.clone().sub(a).normalize(), a.distanceTo(b), undefined, cover).distanceTo(b) >
      CABLE_HIT_TOLERANCE_M
    )
      return true
  }
  return false
}
