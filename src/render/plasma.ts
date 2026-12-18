// Collectible pickup burst: a globe of crackling filaments drawn into a shared link batch.
// The filament set is seeded once at module load so every burst shares the same shape.

import { Color, Vector3 as V } from 'three'

import { gameplay } from '../core/config.ts'
import { Rng } from '../core/seed.ts'
import type { Batch } from './batch.ts'

const collectibles = gameplay.collectibles

/** Straight segments per filament; each segment becomes one batch instance. */
const SEGMENTS_PER_BOLT = 8

const rng = new Rng(0xc011ec7)

/** Fixed random parameters for each filament. Draw order matters: keep the field order. */
const bolts = Array.from({ length: collectibles.particle_count }, () => ({
  /** Initial azimuth, radians. */
  theta: rng.double() * Math.PI * 2,
  /** Initial polar angle, radians, uniform over the sphere. */
  phi: Math.acos(2 * rng.double() - 1),
  /** Full-grown length, metres. */
  length: collectibles.particle_speed * (0.7 + 0.3 * rng.double()),
  /** Azimuth drift rate, radians per second. */
  horizontal: 2 * rng.double() - 1,
  /** Amplitude of the polar wobble, radians. */
  vertical: 1.5 * (rng.double() - 0.5),
  phase: 6.28 * rng.double(),
  /** Rate at which the jitter pattern changes, per second. */
  speed: 3 + 2 * rng.double(),
  offset: rng.double() * 100,
}))

const color = new Color(collectibles.effect_color.slice(0, 7))
const up = new V(0, 1, 0)

// Per-call scratch objects; the batch copies values immediately, so reuse is safe.
const direction = new V()
const sideAxis = new V()
const normalAxis = new V()
const pointA = new V()
const pointB = new V()
const light = new Color()
const segmentLight = new Color()

/**
 * Draw the drifting plasma globe for a pickup `age` seconds old into `batch`.
 * Evaluated purely from age, so it is independent of frame rate. `seed` rotates the globe
 * so neighbouring bursts differ; `eye` widens distant filaments to avoid dotted lines.
 */
export function drawPlasma(batch: Batch, origin: V, age: number, seed: number, eye: V) {
  const progress = age / collectibles.particle_duration
  const growth = Math.min(1, age / collectibles.effect_grow_duration)
  if (!growth || progress >= 1) return

  // Hold full strength for the first half, then ease out quadratically.
  const fade = 1 - Math.max(0, 2 * progress - 1) ** 2
  light.copy(color).multiplyScalar(0.28 * fade * fade * collectibles.effect_alpha)

  for (const bolt of bolts) {
    const theta = bolt.theta + bolt.horizontal * age + seed
    const phi =
      bolt.phi + (bolt.vertical * (Math.cos(bolt.phase) - Math.cos(1.5 * age + bolt.phase))) / 1.5
    direction.set(Math.sin(phi) * Math.cos(theta), Math.sin(phi) * Math.sin(theta), Math.cos(phi))
    sideAxis.crossVectors(direction, up).normalize()
    normalAxis.crossVectors(direction, sideAxis)
    const length = bolt.length * growth,
      noise = bolt.speed * age + bolt.offset

    let previous = origin
    for (let i = 1; i <= SEGMENTS_PER_BOLT; i++) {
      const t = i / SEGMENTS_PER_BOLT,
        // Parabolic envelope: jitter is zero at both ends and peaks mid-filament.
        amount = length * 0.15 * 4 * t * (1 - t)
      const point = previous === pointA ? pointB : pointA
      point
        .copy(origin)
        .addScaledVector(direction, t * length)
        .addScaledVector(sideAxis, amount * Math.sin(noise + t * 5) * Math.cos(noise * 0.7 + t * 3))
        .addScaledVector(
          normalAxis,
          amount * Math.sin(noise * 1.3 + t * 4) * Math.cos(noise * 0.5 + t * 6),
        )

      // Give distant tapering filaments enough coverage to avoid dotted lines.
      const radius = collectibles.effect_thickness * (1 - t * 0.7)
      const width = Math.max(radius, 0.002 * eye.distanceTo(point))
      batch.link(previous, point, width, segmentLight.copy(light).multiplyScalar(radius / width))
      previous = point
    }
  }
}
