// Pair a dry eastbound slip with a returning westbound slip. The pavement,
// turn path, guard openings and wheel samples all use the same metre stations.
import { MathUtils, Vector3 as V } from 'three'
import { worldgen } from './config.ts'
import { Network, roadHeight, type Lane } from './lanes.ts'
import { touchesChannel } from './waterways.ts'
import { boxContact, type Contact } from './viaduct.ts'
import { wayKit } from './skyway.ts'

const { roads, motorway } = worldgen
const level = motorway.height_m,
  pitch = 2 * roads.major_spacing
const half = 1.68,
  side = roads.major_width / 2 - 1.25
// Both splice stations coincide with 2 m deck samples from the 7 m junction.
const fork = pitch - 35,
  join = fork - 40
/** A paired slip. Positive-side samples are reflected about Z for the exit. */
export type SkyAccess = { entry: Lane; exit: Lane; start: number; ground: number; rows: Row[] }
type Row = { x: number; y: number; inner: number; outer: number; lane: number }
/** The paved merge taper in local X metres. */
export const taper = { join, fork }

function section(start: number, ground: number, x: number): Row {
  const rise = x - start - 12
  const y = ground + (level - ground) * MathUtils.clamp(rise / (join - start - 26), 0, 1)
  const shift = MathUtils.smoothstep(x, join - 50, join)
  const inner = MathUtils.lerp(side - half, wayKit.edge, shift)
  const t = MathUtils.clamp((x - join) / (fork - join), 0, 1)
  const outer = inner + 2 * half * (1 - t)
  const lane = MathUtils.lerp(inner + half, wayKit.lane, MathUtils.smoothstep(t, 0, 0.91))
  return { x, y, inner, outer, lane }
}
/** Only the long dry arterial bay has enough distance to rise above the next cross street. */
export function accessAt(x: number, z: number) {
  if (touchesChannel(x, z - 13, x + pitch, z + 13)) return
  const network = new Network(),
    entry = network.lane(network.node(x, z), 0)
  if (!entry || entry.length < 36) return
  const exit = network.lane(entry.b, 2)
  if (!exit) return
  const start = entry.start + 2.5
  const ground = roadHeight(entry.point(2.5))
  const rows: Row[] = []
  for (let u = start + 12; u <= fork; u++) rows.push(section(start, ground, u))
  return { entry, exit, start, ground, rows }
}
/** World-space lane path from the surface to the elevated fork, reversed for exits. */
export function slipPath(a: SkyAccess, x: number, z: number, s: number) {
  const points: V[] = []
  const start = s > 0 ? a.entry.point(2.5) : a.exit.point(a.exit.length - 2.5)
  for (let k = 0; k < 12; k++)
    points.push(
      new V(
        start.x + k,
        a.ground,
        MathUtils.lerp(start.z, z + s * side, MathUtils.smoothstep(k, 0, 12)),
      ),
    )
  for (const r of a.rows) points.push(new V(x + r.x, r.y, z + s * r.lane))
  return s > 0 ? points : points.reverse()
}
/** Only the outside guard continues past the merge. Leave the street kerb open at the foot. */
export function accessContacts(a: SkyAccess, x: number, z: number, contacts: Contact[]) {
  for (let i = 1; i < a.rows.length; i++) {
    const r = a.rows[i],
      p = a.rows[i - 1]
    const y = (r.y + p.y) / 2,
      outer = (p.outer + r.outer) / 2,
      inner = (p.inner + r.inner) / 2
    for (const s of [-1, 1]) {
      const u = x + r.x - 0.5
      contacts.push(
        boxContact(
          u,
          y - 0.35,
          z + (s * (outer + inner)) / 2,
          1,
          0.7 + r.y - p.y,
          outer - inner,
          true,
        ),
      )
      if (i < 4) continue
      for (const rail of [outer, inner]) {
        if (rail === inner && r.x > join) continue
        contacts.push(boxContact(u, y + 0.39, z + s * rail, 1, 0.88, 0.13))
      }
    }
  }
}
/** Support across the two ruled slip surfaces. Both travel directions share the same height. */
export function slipHeight(a: SkyAccess, x: number, z: number) {
  const f = x - a.rows[0].x
  if (f < 0 || f >= a.rows.length - 1) return -Infinity
  const i = Math.floor(f),
    p = a.rows[i],
    q = a.rows[i + 1],
    t = f - i
  return z >= MathUtils.lerp(p.inner, q.inner, t) && z <= MathUtils.lerp(p.outer, q.outer, t)
    ? MathUtils.lerp(p.y, q.y, t)
    : -Infinity
}
