// Compare independent transit structures with the parcel sections in the survey.
// Bin the actual boxes, not their chunk owners, so cross-seam checks are symmetric.
import { worldgen } from '../src/core/config.ts'
import { chunkSize } from '../src/core/roads.ts'
import { courtsNear } from '../src/core/sky-courts.ts'
import { portsNear } from '../src/core/moonport.ts'
import { waysNear } from '../src/core/skyway-network.ts'
import { motorwayCell, motorwayContacts, foundingDeckEnd } from '../src/core/motorways.ts'
import { railSolids, spans } from '../src/core/viaduct.ts'
import { balconyReach } from '../src/core/massing.ts'
import { galleryReach } from '../src/core/skyway.ts'

function bins(box, pad, visit) {
  for (
    let i = Math.floor((box.min.x - pad) / chunkSize);
    i <= Math.floor((box.max.x + pad) / chunkSize);
    i++
  )
    for (
      let j = Math.floor((box.min.z - pad) / chunkSize);
      j <= Math.floor((box.max.z + pad) / chunkSize);
      j++
    )
      visit(i + '/' + j)
}

/** Find the tightest approach per structure and parcel, in metres. */
export function structureAudit(blocks, bounds) {
  const grid = new Map()
  for (const block of blocks)
    bins(block.box, 0, (key) => {
      if (!grid.has(key)) grid.set(key, [])
      grid.get(key).push(block)
    })
  const gap = worldgen.planner.alley_m
  const hits = new Map()
  function check(name, role, { min, max }, required) {
    bins({ min, max }, required, (key) => {
      for (const { box, id } of grid.get(key) ?? []) {
        const lo = box.min,
          hi = box.max
        const dy = Math.min(max.y, hi.y) - Math.max(min.y, lo.y)
        if (dy <= 0.001) continue
        const dx = Math.min(max.x, hi.x) - Math.max(min.x, lo.x)
        const dz = Math.min(max.z, hi.z) - Math.max(min.z, lo.z)
        const clearance = -Math.min(dx, dz)
        const deficit = required - clearance
        if (deficit <= 0.001) continue
        const pair = id + ':' + name
        if ((hits.get(pair)?.deficit ?? 0) >= deficit) continue
        hits.set(pair, {
          rule: 'structure-clearance',
          ids: [id, name + ' ' + role],
          deficit,
          clearance,
          required,
          x: Math.max(min.x, lo.x) + dx / 2,
          y: Math.max(min.y, lo.y) + dy / 2,
          z: Math.max(min.z, lo.z) + dz / 2,
          extent: [dx, dy, dz],
        })
      }
    })
  }
  const { left, right, top, bottom } = bounds
  const x = (left + right) / 2,
    z = (top + bottom) / 2,
    r = (right - left) / 2 + chunkSize
  for (const c of courtsNear(x, z, r)) {
    const name = 'S30 ' + c.x + '/' + c.z
    for (const { box, role } of c.contacts) {
      // Low corbels, lift guides and spring piers deliberately meet the host
      // facade. Still reject a solid penetration at those connections.
      const joint =
        role === 'pier' || role === 'guide' || (role === 'fanVault' && box.min.y < c.market - 5.8)
      check(name, role, box, joint ? 0 : gap + balconyReach)
    }
    const w = c.way
    check(
      name,
      'gallery trim',
      {
        min: { x: c.x, y: w.low, z: c.z - w.extent },
        max: { x: c.x + galleryReach, y: w.high, z: c.z + w.extent },
      },
      gap + balconyReach,
    )
  }
  for (const p of portsNear(x, z, r))
    p.contacts.forEach(({ box }, i) => check('P04 ' + p.x + '/' + p.z, p.modules[i].kind, box, gap))
  for (const w of waysNear(x, z, r))
    for (const { box } of w.contacts) check('Skyway ' + w.x + '/' + w.z, 'road', box, gap)
  const checked = new Set()
  const tracks = []
  for (
    let i = Math.floor((left - chunkSize) / chunkSize);
    i <= Math.floor(right / chunkSize);
    i++
  ) {
    if (
      Math.abs((i + 0.5) * chunkSize) < foundingDeckEnd &&
      top <= chunkSize &&
      bottom >= -chunkSize
    ) {
      for (const { box } of spans(i)) check('M1 ' + i, 'viaduct', box, box.min.y === 0 ? 2 : 0)
    }
    for (
      let j = Math.floor((top - chunkSize) / chunkSize);
      j <= Math.floor(bottom / chunkSize);
      j++
    ) {
      tracks.length = 0
      railSolids(tracks, { i, j })
      for (const { box } of tracks) check('R03 ' + i + '/' + j, 'rail', box, gap)
      for (const chord of motorwayCell(i, j)) {
        if (checked.has(chord)) continue
        checked.add(chord)
        const mid = chord.a.p.clone().lerp(chord.b.p, 0.5)
        const name = 'M1 ' + mid.x + '/' + mid.z
        for (const { box } of motorwayContacts([chord])) {
          // Paired posts stand on the pavement, governed by the 2 m
          // pedestrian clearance in validateMotorway. Crossheads run overhead.
          if (chord.pier && Math.abs(box.min.y) < 0.001)
            check(name, 'pier', box, chord.portal ? 2 : gap + balconyReach)
          else check(name, 'deck', box, 0)
        }
      }
    }
  }
  return [...hits.values()]
}
