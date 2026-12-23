// Floating collectibles, collection bursts and cables.
import * as T from 'three'

import type { Game } from '../core/game.ts'
import { gameplay } from '../core/config.ts'
import { pickup, type Site } from '../core/world.ts'
import { Batch } from './batch.ts'
import {
  platonicSolids,
  strutFrame,
  haloMaterial,
  wireMaterial,
  pickupMaterial,
} from './crystals.ts'
import type { ObjectLights } from './object-lights.ts'
import { drawPlasma } from './plasma.ts'
import { Ziplines } from './ziplines.ts'

const V = T.Vector3
const up = new V(0, 1, 0)

const collectibles = gameplay.collectibles

const gemGlow = new T.Color(collectibles.glow_color)
const gemOutline = new T.Color(collectibles.edge_color)

/** Returns a new colour scaled by `factor`; the source colour is left untouched. */
const gain = (color: T.Color, factor: number) => color.clone().multiplyScalar(factor)

/** Stable per-site time offset in seconds (-100..100) so neighbouring gems bob out of step. */
function phase(site: Site) {
  return (site.p.x * 3.19 + site.p.z * 5.37 + site.p.y * 0.77) % 100
}

/** Pickup position of a collectible at `time` seconds, including its vertical bob. */
function floating(site: Site, time: number) {
  const position = pickup(site)
  position.y +=
    Math.sin((time + phase(site)) * collectibles.bob_speed * Math.PI * 2) *
    collectibles.bob_amplitude
  return position
}

/** One batch per geometry and material, independent of the number of active sites. */
export class Objects {
  private ziplines: Ziplines
  private lights: ObjectLights
  private batches: Batch[] = []
  private shapes: { body: Batch; edges: Batch }[]
  private halo: Batch
  private bolts: Batch

  constructor(scene: T.Scene, lights: ObjectLights) {
    this.ziplines = new Ziplines(scene)
    this.lights = lights
    const batch = (geometry: T.BufferGeometry, capacity: number, material?: T.Material) => {
      const mesh = new Batch(scene, geometry, 1, capacity, material)
      this.batches.push(mesh)
      return mesh
    }

    // Collectible gems: a solid body, its wire frame and a camera-facing halo.
    const pickupShader = pickupMaterial()
    const wire = wireMaterial()
    this.shapes = platonicSolids().map((solid) => ({
      body: batch(solid, 256, pickupShader),
      edges: batch(strutFrame(solid, collectibles.edge_thickness), 256, wire),
    }))
    for (const shape of this.shapes) shape.edges.renderOrder = 1
    this.halo = batch(new T.PlaneGeometry(), 512, haloMaterial())
    this.halo.renderOrder = 2

    const additive = new T.MeshBasicMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
    })
    this.bolts = batch(new T.CylinderGeometry(1, 1, 1, 4, 1, true), 1024, additive)
    this.bolts.renderOrder = 2
  }

  /** Draws one spinning collectible gem at `position`; `alpha` fades it, `size` shrinks it. */
  private gem(site: Site, position: T.Vector3, time: number, alpha: number, size = 1) {
    const { body, edges } = this.shapes[site.shape]
    const spin = new T.Quaternion().setFromAxisAngle(
      up,
      T.MathUtils.degToRad(collectibles.spin_speed) * time,
    )
    const scale = new V().setScalar(collectibles.size * size)
    // The body shader reads the instance colour as (alpha, shimmer, unused).
    body.put(
      position,
      scale,
      new T.Color(alpha, 1 + 0.15 * Math.sin(2 * time + phase(site)), 0),
      spin,
    )
    if (alpha > 0.1) edges.put(position, scale, gemOutline, spin)
    this.halo.put(
      position,
      new V().setScalar(collectibles.size * size * 6),
      gain(gemGlow, 0.013 * collectibles.glow_intensity * alpha),
    )
    this.lights.add(
      position,
      gemGlow,
      collectibles.light_energy * alpha * size,
      collectibles.light_range,
    )
  }

  /** Refills every batch and the object light pool for this frame. `time` is in seconds. */
  draw(game: Game, camera: T.Camera, time: number, playing: boolean) {
    for (const batch of this.batches) batch.count = 0
    this.lights.reset(camera.position)
    for (const site of game.world.sites) {
      if (!playing) continue
      if (
        site.p.distanceToSquared(game.position) > (collectibles.visibility_distance + 4) ** 2 ||
        game.collected.has(site.id)
      )
        continue
      const position = floating(site, time)
      const alpha = Math.min(
        1,
        (collectibles.visibility_distance - position.distanceTo(game.position)) /
          collectibles.visibility_fade_margin,
      )
      // Skip gems within 0.6 m of the camera so they never fill the screen.
      if (alpha > 0 && position.distanceToSquared(camera.position) > 0.36)
        this.gem(site, position, time, alpha)
    }

    // Collection bursts: the gem shrinks away while plasma bolts crackle around it.
    for (const burst of game.bursts) {
      const age = game.time - burst.start
      const origin = floating(burst.site, time - age)
      const shrink = age / (0.8 * collectibles.particle_duration)
      if (shrink < 1) this.gem(burst.site, origin, time, 1, 1 - shrink * shrink)
      drawPlasma(this.bolts, origin, age, phase(burst.site), camera.position)
    }

    this.ziplines.draw(game, camera, playing, this.lights)
    this.lights.finish()
    for (const batch of this.batches) batch.flush()
  }
}
