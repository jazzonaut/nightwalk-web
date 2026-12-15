import { Vector3 as V, Line3, Ray } from 'three'
import { beacons as cfg, tools } from './config.ts'
import type { Site, World } from './world.ts'
export type Prism = { p: V; dir: V }
export const crystal = (site: Site) => site.p.clone().add(new V(0, cfg.beacon.height, 0))
export const closest = (line: Line3, p: V) => line.closestPointToPoint(p, true, new V())

/** Shortest distance from a finite sight line to a cable or beam segment. */
export function sightDistance(ray: Ray, range: number, segment: Line3, point: V) {
  const onRay = new V()
  const d2 = ray.distanceSqToSegment(segment.start, segment.end, onRay, point)
  if (onRay.distanceToSquared(ray.origin) <= range * range) return Math.sqrt(d2)
  ray.at(range, onRay)
  segment.closestPointToPoint(onRay, true, point)
  return onRay.distanceTo(point)
}
export function prismPlacement(eye: V, dir: V, hit: V, normal: V, beam: V[]) {
  const c = cfg.prism
  const surface = normal.lengthSq() > 0
  const point = hit.clone()
  if (surface) {
    if (Math.abs(normal.y) < 0.5) point.addScaledVector(normal, c.wall_offset)
    else point.y += c.spawn_height
  }
  const direction = point.clone().sub(eye).setY(0)
  if (direction.lengthSq() < 0.01) direction.set(0, 0, -1)
  direction.normalize()
  const ray = new Ray(eye, dir),
    candidate = new V()
  let nearest = Infinity,
    snap: V | undefined
  for (let i = 1; i < beam.length; i++) {
    const segment = new Line3(beam[i - 1], beam[i])
    if (segment.distanceSq() < 1e-10) continue
    const distance = surface
      ? segment.closestPointToPoint(point, true, candidate).distanceTo(point)
      : sightDistance(ray, c.max_placement_distance, segment, candidate)
    if (distance <= c.placement_snap_threshold && distance < nearest) {
      nearest = distance
      snap = candidate.clone()
      segment.delta(direction).normalize()
    }
  }
  return { point: snap ?? point, direction, valid: surface || !!snap }
}

// Intersect the oriented, capped interaction cylinder (including its selection margin).
export function pickPrism(lenses: Prism[], eye: V, dir: V, range: number) {
  const half = cfg.prism.length / 2,
    radius = cfg.prism.radius + 0.3
  let selected: Prism | undefined
  for (const lens of lenses) {
    const delta = eye.clone().sub(lens.p),
      a = dir.dot(lens.dir),
      b = delta.dot(lens.dir)
    const radial = dir.clone().addScaledVector(lens.dir, -a)
    delta.addScaledVector(lens.dir, -b)
    const A = radial.lengthSq(),
      B = radial.dot(delta),
      C = delta.lengthSq() - radius * radius
    // As in Godot, a ray starting inside a collider cannot select it.
    if (C < 0 && Math.abs(b) < half) continue
    const discriminant = B * B - A * C
    if (discriminant < 0) continue
    let start = 0,
      end = range
    if (A > 1e-10) {
      const root = Math.sqrt(discriminant)
      start = Math.max(start, (-B - root) / A)
      end = Math.min(end, (-B + root) / A)
    } else if (C > 0) continue
    if (Math.abs(a) > 1e-10) {
      start = Math.max(start, -b / a - half / Math.abs(a))
      end = Math.min(end, -b / a + half / Math.abs(a))
    } else if (Math.abs(b) > half) continue
    if (start <= end) {
      selected = lens
      range = start
    }
  }
  return selected
}
export function route(world: World, source: Site, prisms: Prism[], synced?: ReadonlySet<string>) {
  const targets = world.sites.filter(
    (site) => site.id !== source.id && !synced?.has(site.id) && site.frequency === source.frequency,
  )
  const points = [crystal(source)],
    used = new Set<Prism>()
  let dir = new V(0, 1, 0)
  while (true) {
    const p = points.at(-1)!
    const end = world.hit(p, dir, cfg.beacon.signal_beam_max_length)
    let distance = p.distanceTo(end),
      next: Prism | undefined
    const scratch = new V()
    for (const lens of prisms) {
      if (used.has(lens)) continue
      const t = scratch.subVectors(lens.p, p).dot(dir)
      if (
        t <= 0.1 ||
        t > distance ||
        scratch.addScaledVector(dir, -t).length() > cfg.prism.beam_snap_threshold
      )
        continue
      next = lens
      distance = t
    }
    if (next) {
      used.add(next)
      points.push(next.p)
      dir = next.dir
      continue
    }
    const segment = new Line3(p, end)
    let target: Site | undefined
    for (const site of targets) {
      const tip = crystal(site)
      const t = scratch.subVectors(tip, p).dot(dir)
      if (
        t > 0 &&
        t <= distance &&
        closest(segment, tip).distanceTo(tip) < cfg.prism.beam_snap_threshold
      ) {
        target = site
        distance = t
      }
    }
    points.push(target ? crystal(target) : end)
    return { points, target, used }
  }
}
export function cable(a: V, b: V) {
  const line = new Line3(a, b)
  return Array.from({ length: 25 }, (_, i) => {
    const t = i / 24,
      p = line.at(t, new V())
    if (t === 0 || t === 1) return p
    const horizontal = Math.hypot(a.x - b.x, a.z - b.z)
    p.y = Math.max(
      0.1,
      p.y - 4 * t * (1 - t) * Math.min(tools.zipline.cable_sag, horizontal * 0.12, a.y, b.y),
    )
    return p
  })
}
export function blocked(world: World, path: V[], startNormal?: V, endNormal?: V) {
  for (let i = 1; i < path.length; i++) {
    let a = path[i - 1],
      b = path[i]
    if (i === 1 && startNormal) a = a.clone().addScaledVector(startNormal, 0.1)
    if (i === path.length - 1 && endNormal) b = b.clone().addScaledVector(endNormal, 0.1)
    if (world.hit(a, b.clone().sub(a).normalize(), a.distanceTo(b)).distanceTo(b) > 0.05)
      return true
  }
  return false
}
