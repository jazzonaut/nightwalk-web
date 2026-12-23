// Assign an architectural family to a fitted regional parcel without advancing layout RNG.
import type { Block } from './building-plan.ts'
import { worldgen } from './config.ts'
import { frontage } from './frontage.ts'
import { fraction, hash } from './seed.ts'

/** One tower per parcel. Face indices follow frontage, heights are in metres. */
export type IndigoPlan = {
  seed: number
  publicMask: number
  boulevardMask: number
  salonFace: number
  top: number
  narrowest: number
}

/** Validate probability and minimum dimensions before sampling the planner. */
export function validateIndigo(rules = worldgen.indigo_tower) {
  const { minimum_height_m: h, minimum_span_m: w, minimum_tiers: n, chance } = rules
  if (
    ![h, w, n, chance].every(Number.isFinite) ||
    h <= 0 ||
    w < 7 ||
    !Number.isInteger(n) ||
    n < 2 ||
    chance < 0 ||
    chance > 1
  )
    throw RangeError('Invalid Indigo Tower parcel rules')
}
validateIndigo()

/** Evaluate the last parcel only, after fitting and before emitting removable advertising. */
export function assignIndigo(blocks: Block[], first: number) {
  const rules = worldgen.indigo_tower,
    base = blocks[first],
    top = blocks.at(-1)!.box.max.y
  if (
    blocks.length - first < rules.minimum_tiers ||
    top < rules.minimum_height_m ||
    (base.landUse?.use !== 'mixed' && base.landUse?.use !== 'housing') ||
    fraction(base.seed, 787) < 1 - rules.chance ||
    !rules.chance
  )
    return
  for (let i = first; i < blocks.length; i++) {
    const block = blocks[i],
      { min, max } = block.box
    if (
      block.roof ||
      block.stationFace ||
      block.gallery ||
      Math.min(max.x - min.x, max.z - min.z) < rules.minimum_span_m ||
      max.y - min.y < 4 * worldgen.facades.floor_height
    )
      return
    if (i > first) {
      const lower = blocks[i - 1].box
      if (
        !lower.containsPoint(min) ||
        max.x > lower.max.x ||
        max.z > lower.max.z ||
        min.y !== lower.max.y
      )
        return
    }
  }
  const plan = frontage(base)
  if (!plan.boulevardMask) return
  // Use the widest arterial frontage. Do not orient a salon into a rear lane.
  let salonFace = -1,
    span = 0
  const { min, max } = base.box
  for (let face = 0; face < 4; face++) {
    const width = face < 2 ? max.z - min.z : max.x - min.x
    if (plan.boulevardMask & (1 << face) && width > span) {
      salonFace = face
      span = width
    }
  }
  const roof = blocks.at(-1)!.box
  const narrowest = Math.min(roof.max.x - roof.min.x, roof.max.z - roof.min.z)
  const indigo = {
    seed: hash(base.seed, plan.streetBlock),
    publicMask: plan.streetMask,
    boulevardMask: plan.boulevardMask,
    salonFace,
    top,
    narrowest,
  }
  for (let i = first; i < blocks.length; i++) blocks[i].indigo = indigo
}
