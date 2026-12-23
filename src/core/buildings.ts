// Resolve the final city after Sky Court siting has sampled the original parcel envelopes.
import { worldgen } from './config.ts'
import { planBuildings, type Block } from './building-plan.ts'
import { Box3 } from 'three'
import { courtAt, fanExtent, type Court } from './sky-courts.ts'
import { galleryProfile, galleryReach } from './skyway.ts'
import { balconyReach } from './massing.ts'

export type { Block, Site } from './building-plan.ts'

// Each side has two terminal wings and, where present, a residential or
// market frontage between them. The low structural feet join the podium.
type Reserve = { near: number; far: number; reach: number; bottom: number }

const reservations = new WeakMap<Court, Reserve[][]>()

function courtFronts(c: Court) {
  const cached = reservations.get(c)
  if (cached) return cached
  const ends = [-1, 1].map((sign) => ({
    near: c.z + (sign < 0 ? -fanExtent(c) : c.way.gap),
    far: c.z + (sign < 0 ? -c.way.gap : fanExtent(c)),
    reach: worldgen.roads.major_width / 2 + worldgen.roads.sidewalk_width,
    bottom: c.market - worldgen.facades.floor_height - 1.02,
  }))
  // The connecting bridges also face the east parcels beyond the last bowed bay.
  const extent = Math.max(
    c.way.gap,
    c.way.extent + (galleryProfile.pierWidth * galleryProfile.capitalScale) / 2,
  )
  const east = [
    ...ends,
    { near: c.z - extent, far: c.z + extent, reach: galleryReach, bottom: c.way.low },
  ]
  const west = [...ends]
  const market = new Box3()
  const crescents = [new Box3(), new Box3()]
  for (const part of c.contacts) {
    if (part.role === 'crescent' && part.box.max.x < c.x)
      crescents[Number(part.box.min.z > c.z)].union(part.box)
    if (
      (part.role === 'deck' &&
        part.box.min.z < c.z &&
        part.box.max.z > c.z &&
        part.box.min.x < c.x &&
        part.box.max.x > c.x) ||
      part.role === 'arcade' ||
      part.role === 'terrace' ||
      part.role === 'teaHouse' ||
      part.role === 'block'
    )
      market.union(part.box)
  }
  for (const bounds of [market, ...crescents]) {
    if (!bounds.isEmpty())
      west.push({
        near: bounds.min.z,
        far: bounds.max.z,
        reach: c.x - bounds.min.x,
        bottom: bounds.min.y,
      })
  }
  const result = [west, east]
  reservations.set(c, result)
  return result
}

// Keep one vertical cut across all storeys. Near an end, compare the
// remaining floor areas after an end cut and a side cut. This avoids
// removing a whole tower for a corner of one of its upper floors.
function fitCourt(blocks: Block[], first: number) {
  const { min, max } = blocks[first].box
  const spacing = worldgen.roads.major_spacing
  const column = Math.round((min.x + max.x) / (4 * spacing))
  const centre = column * 2 * spacing
  const east = min.x > centre
  const distance = east ? min.x - centre : centre - max.x
  const gap = worldgen.planner.alley_m
  const margin = gap + balconyReach
  if (distance > worldgen.roads.major_width / 2 + worldgen.roads.sidewalk_width + margin)
    return Infinity
  const court = courtAt(column, Math.floor((min.z + max.z) / (2 * spacing)))
  if (!court) return Infinity
  // The station piers return to the host's lower wall. Leave this face
  // free of projecting signs and balconies around the lift attachments.
  if (court.anchors.includes(blocks[first].id)) blocks[first].stationFace = east ? -1 : 1
  let near = Infinity,
    far = -Infinity,
    reach = 0,
    ceiling = Infinity
  for (const face of courtFronts(court)[Number(east)]) {
    if (
      distance >= face.reach + margin ||
      max.z <= face.near - margin ||
      min.z >= face.far + margin
    )
      continue
    near = Math.min(near, face.near - margin)
    far = Math.max(far, face.far + margin)
    reach = Math.max(reach, face.reach + margin)
    ceiling = Math.min(ceiling, face.bottom - gap)
  }
  if (blocks.at(-1)!.box.max.y <= ceiling) return ceiling
  const setback = centre + (east ? reach : -reach)
  const width = east ? max.x - setback : setback - min.x
  const north = near - min.z >= max.z - far
  const depth = Math.max(near - min.z, max.z - far)
  const { ground_floor_height, floor_height } = worldgen.facades
  const { podium_floors, min_wing_span } = worldgen.buildings.massing
  const fromEnd =
    depth >= min_wing_span &&
    (width < min_wing_span || depth * (max.x - min.x) > width * (max.z - min.z))
  const axis = fromEnd ? 'z' : 'x'
  const trimMax = fromEnd ? north : !east
  const boundary = fromEnd ? (north ? near : far) : setback
  const floors = Math.floor((ceiling - ground_floor_height) / floor_height)
  const shoulder = ground_floor_height + floor_height * Math.max(0, Math.min(podium_floors, floors))
  for (let k = first; k < blocks.length; k++) {
    const block = blocks[k]
    const box = block.box
    if (box.max.y <= shoulder) continue
    if (trimMax ? box.max[axis] <= boundary : box.min[axis] >= boundary) continue
    if (box.min.y < shoulder) {
      const upper = box.clone()
      box.max.y = upper.min.y = shoulder
      k++
      blocks.splice(k, 0, { ...block, box: upper, stationFace: undefined })
    }
    const upper = blocks[k].box
    const remaining = trimMax ? boundary - upper.min[axis] : upper.max[axis] - boundary
    if (remaining < min_wing_span) {
      blocks.length = k
      return upper.min.y
    }
    upper[trimMax ? 'max' : 'min'][axis] = boundary
  }
  return Infinity
}

/** Generate the final signed chunk with matching geometry for decorated and bare queries. */
export function generate(
  i: number,
  j: number,
  decorate = false,
  massing = worldgen.buildings.massing.enabled,
) {
  return planBuildings(i, j, decorate, massing, worldgen.sky_courts.enabled ? fitCourt : undefined)
}
