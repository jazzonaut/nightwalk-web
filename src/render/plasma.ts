import { Color, Vector3 as V } from 'three'
import { gameplay } from '../core/config.ts'
import { Rng } from '../core/seed.ts'
import type { Batch } from './batch.ts'
const c = gameplay.collectibles
const rng = new Rng(0xc011ec7)
const bolts = Array.from({ length: c.particle_count }, () => ({
  theta: rng.double() * Math.PI * 2,
  phi: Math.acos(2 * rng.double() - 1),
  length: c.particle_speed * (0.7 + 0.3 * rng.double()),
  horizontal: 2 * rng.double() - 1,
  vertical: 1.5 * (rng.double() - 0.5),
  phase: 6.28 * rng.double(),
  speed: 3 + 2 * rng.double(),
  offset: rng.double() * 100,
}))
const color = new Color(c.effect_color.slice(0, 7))
const up = new V(0, 1, 0)
/** Evaluate the drifting globe by age, independent of frame rate. */
export function plasma(batch: Batch, origin: V, age: number, seed: number, eye: V) {
  const progress = age / c.particle_duration
  const growth = Math.min(1, age / c.effect_grow_duration)
  if (!growth || progress >= 1) return
  const fade = 1 - Math.max(0, 2 * progress - 1) ** 2
  const light = color.clone().multiplyScalar(0.28 * fade * fade * c.effect_alpha)
  for (const bolt of bolts) {
    const theta = bolt.theta + bolt.horizontal * age + seed
    const phi =
      bolt.phi + (bolt.vertical * (Math.cos(bolt.phase) - Math.cos(1.5 * age + bolt.phase))) / 1.5
    const dir = new V(
      Math.sin(phi) * Math.cos(theta),
      Math.sin(phi) * Math.sin(theta),
      Math.cos(phi),
    )
    const x = new V().crossVectors(dir, up).normalize(),
      y = new V().crossVectors(dir, x)
    const length = bolt.length * growth,
      noise = bolt.speed * age + bolt.offset
    let previous = origin
    for (let i = 1; i <= 8; i++) {
      const t = i / 8,
        amount = length * 0.15 * 4 * t * (1 - t)
      const p = origin
        .clone()
        .addScaledVector(dir, t * length)
        .addScaledVector(x, amount * Math.sin(noise + t * 5) * Math.cos(noise * 0.7 + t * 3))
        .addScaledVector(y, amount * Math.sin(noise * 1.3 + t * 4) * Math.cos(noise * 0.5 + t * 6))
      // Give distant tapering filaments enough coverage to avoid dotted lines.
      const radius = c.effect_thickness * (1 - t * 0.7)
      const width = Math.max(radius, 0.002 * eye.distanceTo(p))
      batch.link(previous, p, width, light.clone().multiplyScalar(radius / width))
      previous = p
    }
  }
}
