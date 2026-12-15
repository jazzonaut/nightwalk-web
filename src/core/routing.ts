import { Vector3 as V, Line3 } from 'three'
import { beacons as cfg, tools } from './config.ts'
import type { Site, World } from './world.ts'
export type Prism = { p: V; dir: V }
export const crystal = (site: Site) => site.p.clone().add(new V(0, cfg.beacon.height, 0))
export const closest = (line: Line3, p: V) => line.closestPointToPoint(p, true, new V())
export function route(world: World, source: Site, prisms: Prism[], synced?: ReadonlySet<string>) {
  // Beacons are sparse. Filter once per solve, independent of chain length.
  const targets = world.sites.filter(
    (site) => site.id !== source.id && !synced?.has(site.id) && site.frequency === source.frequency,
  )
  const points = [crystal(source)],
    used = new Set<Prism>()
  let lens: Prism | undefined = prisms[0]
  let target: Site | undefined
  while (lens) {
    used.add(lens)
    const { p, dir } = lens
    points.push(p)
    const beam = new Line3(p, world.hit(p, dir, cfg.beacon.signal_beam_max_length))
    let end = beam.end
    lens = undefined
    function nearer(q: V) {
      return (
        q.distanceTo(p) > 0.1 &&
        q.distanceTo(p) < end.distanceTo(p) &&
        closest(beam, q).distanceTo(q) < cfg.prism.beam_snap_threshold
      )
    }
    for (const candidate of prisms)
      if (!used.has(candidate) && nearer(candidate.p)) {
        end = candidate.p
        lens = candidate
      }
    for (const site of targets)
      if (nearer(crystal(site))) {
        target = site
        end = crystal(site)
        lens = undefined
      }
    if (!lens) points.push(end)
  }
  return { points, target, used }
}
export function cable(a: V, b: V) {
  const line = new Line3(a, b)
  return Array.from({ length: 25 }, (_, i) => {
    const t = i / 24,
      p = line.at(t, new V())
    const horizontal = Math.hypot(a.x - b.x, a.z - b.z)
    p.y = Math.max(
      0.1,
      p.y - 4 * t * (1 - t) * Math.min(tools.zipline.cable_sag, horizontal * 0.12, a.y, b.y),
    )
    return p
  })
}
export function blocked(world: World, path: V[]) {
  return path.some(
    (p, i) =>
      i > 0 &&
      world
        .hit(
          path[i - 1],
          p
            .clone()
            .sub(path[i - 1])
            .normalize(),
          p.distanceTo(path[i - 1]),
        )
        .distanceTo(p) > 0.05,
  )
}
