// Draws the puzzle objects: floating collectible gems, frequency beacons, placed prisms,
// signal beams, decoys and their plasma bursts. Every shape is one instanced batch that
// is refilled each frame, and every glowing object feeds the shared ObjectLights pool.

import * as T from 'three'

import { throwSegments } from '../core/distraction.ts'
import type { Game } from '../core/game.ts'
import type { Prism } from '../core/routing.ts'
import { gameplay, beacons, tools } from '../core/config.ts'
import { pickup, type Site } from '../core/world.ts'
import { Batch } from './batch.ts'
import {
  platonicSolids,
  strutFrame,
  haloMaterial,
  wireMaterial,
  pickupMaterial,
  glassMaterial,
} from './crystals.ts'
import type { ObjectLights } from './object-lights.ts'
import { drawPlasma } from './plasma.ts'
import { Ziplines } from './ziplines.ts'

const V = T.Vector3
const up = new V(0, 1, 0)
const unitScale = new V(1, 1, 1)

const { beacon: beaconConfig, prism: prismConfig, interaction: range } = beacons
const collectibles = gameplay.collectibles

/** Beacon colour per signal frequency index. */
const frequencyColors = beaconConfig.frequencies.map((hex) => new T.Color(hex))
const gemGlow = new T.Color(collectibles.glow_color)
const gemOutline = new T.Color(collectibles.edge_color)
const signal = new T.Color(tools.decoy.dot_color)
const white = new T.Color(1, 1, 1)

/** Returns a new colour scaled by `factor`; the source colour is left untouched. */
const gain = (color: T.Color, factor: number) => color.clone().multiplyScalar(factor)

/** Rotation that points an object's local -Z axis along `dir` (a unit vector). */
function aim(dir: T.Vector3) {
  return new T.Quaternion().setFromEuler(
    new T.Euler(Math.asin(dir.y), Math.atan2(-dir.x, -dir.z), 0, 'YXZ'),
  )
}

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
  private visible = new Set<string>()
  private ziplines: Ziplines
  private lights: ObjectLights
  private batches: Batch[] = []
  private shapes: { body: Batch; edges: Batch }[]
  private halo: Batch
  private pyramid: Batch
  private rim: Batch
  private lens: Batch
  private povLens: Batch
  private cage: Batch
  private dot: Batch
  private marker: Batch
  private trail: Batch
  private device: Batch
  private readonly scale = new V()
  private readonly tint = new T.Color()
  private readonly ripple = new V()
  private preview: Batch
  private beamSegments: Batch
  private joints: Batch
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

    // Beacons: an open-ended hexagonal cone. The surface below closes its base, where a
    // coplanar glass cap would fight it for depth.
    const pyramid = new T.ConeGeometry(
      beaconConfig.base_radius,
      beaconConfig.height,
      6,
      1,
      true,
      Math.PI / 2,
    )
    this.pyramid = batch(
      pyramid,
      512,
      glassMaterial(beaconConfig.tint_color, beaconConfig.transparency, true),
    )
    this.rim = batch(strutFrame(pyramid, beaconConfig.edge_thickness), 512)

    // Prisms: hexagonal glass lens along local Z, its edge cage, and the placement preview.
    const lens = new T.CylinderGeometry(
      prismConfig.radius,
      prismConfig.radius,
      prismConfig.length,
      6,
    ).rotateX(Math.PI / 2)
    const cage = strutFrame(lens, prismConfig.edge_thickness)
    this.lens = batch(
      lens,
      1024,
      glassMaterial(prismConfig.tint_color, prismConfig.transparency, false),
    )
    this.povLens = batch(
      lens,
      1,
      glassMaterial(prismConfig.tint_color, prismConfig.pov_prism_opacity, false),
    )
    this.cage = batch(cage, 1024)
    this.preview = batch(
      cage,
      1,
      new T.MeshBasicMaterial({ transparent: true, opacity: 0.7, depthWrite: false }),
    )

    // Additive glows: decoy markers, beams (rays and joints) and plasma bolts.
    const additive = new T.MeshBasicMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
    })
    const decoyCapacity = tools.decoy.max_active
    this.dot = batch(new T.SphereGeometry(tools.decoy.dot_radius, 12, 8), 1)
    this.marker = batch(
      new T.TorusGeometry(1, 0.014, 6, 48).rotateX(Math.PI / 2),
      decoyCapacity,
      additive,
    )
    this.trail = batch(new T.SphereGeometry(1, 6, 4), throwSegments, additive)
    this.device = batch(new T.IcosahedronGeometry(tools.decoy.dot_radius / 3), decoyCapacity + 1)
    this.beamSegments = batch(new T.CylinderGeometry(1, 1, 1, 12), 2048, additive)
    this.joints = batch(new T.SphereGeometry(1, 8, 6), 1024, additive)
    this.bolts = batch(new T.CylinderGeometry(1, 1, 1, 4, 1, true), 1024, additive)
    this.beamSegments.renderOrder = this.joints.renderOrder = this.bolts.renderOrder = 2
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

  /**
   * Draws a beacon when it is within spawn range and records it in `next`. Beacons on the
   * active frequency get a vertical marker beam; `markerOnly` draws just that beam.
   */
  private beacon(site: Site, game: Game, next: Set<string>, markerOnly = false) {
    const done = game.synced.has(site.id)
    const isSource = game.source?.id === site.id
    const active = !done && game.source?.frequency === site.frequency
    // Hysteresis: already visible beacons use the larger despawn distance.
    const known = this.visible.has(site.id)
    const maxDistance = active
      ? known
        ? range.active_frequency_despawn_distance
        : range.active_frequency_spawn_distance
      : known
        ? range.despawn_distance
        : range.spawn_distance
    if (site.p.distanceToSquared(game.position) > maxDistance * maxDistance) return
    next.add(site.id)

    const color = frequencyColors[site.frequency]
    if (active && !isSource) {
      const top = site.p.clone().addScaledVector(up, beaconConfig.height)
      this.beamSegments.link(
        top,
        top.clone().addScaledVector(up, beaconConfig.marker_beam_height),
        beaconConfig.marker_beam_width / 2,
        gain(color, beaconConfig.marker_beam_intensity),
      )
    }
    if (markerOnly) return

    const power = done
      ? 0.3
      : active
        ? ((isSource ? 1 : 0.8) * beaconConfig.active_glow_intensity) / beaconConfig.glow_intensity
        : 1
    const center = site.p.clone().addScaledVector(up, beaconConfig.height / 2)
    this.pyramid.put(center, unitScale, gain(color, 0.81 * power ** 0.62))
    const edge = new T.Color(beaconConfig.edge_color)
      .lerp(color, 0.78)
      .multiplyScalar(0.18 * beaconConfig.edge_glow_intensity * (done ? 0.15 : power ** 0.26))
    this.rim.put(center, unitScale, edge)
    this.lights.add(
      site.p.clone().addScaledVector(up, beaconConfig.height * 0.4),
      color,
      beaconConfig.glow_intensity * power,
      8,
    )
  }

  /** Draws one prism tinted by the beam passing through it; `selected` is the POV prism. */
  private prism(lens: Prism, color: T.Color, selected: boolean, hover: boolean) {
    const rotation = aim(lens.dir)
    const exit = lens.p.clone().addScaledVector(lens.dir, prismConfig.length / 2 + 0.2)
    const lit = gain(color, prismConfig.exit_light_energy * 0.21 + (hover ? 0.2 : 0))
    const body = selected ? this.povLens : this.lens
    body.put(lens.p, unitScale, lit, rotation)
    this.cage.put(
      lens.p,
      unitScale,
      new T.Color(prismConfig.edge_color)
        .lerp(color, 0.3)
        .multiplyScalar(0.21 * prismConfig.edge_glow_intensity),
      rotation,
    )
    this.lights.add(exit, color, prismConfig.exit_light_energy, prismConfig.exit_light_range)
  }

  /**
   * Draws a beam polyline with a joint at each interior corner. When `open`, a final
   * segment at the maximum beam length is drawn faded to show the beam ran out.
   */
  private path(points: T.Vector3[], color: T.Color, open: boolean) {
    const radius = beaconConfig.signal_beam_width * 0.5
    const light = gain(color, 0.74)
    for (let i = 1; i < points.length; i++) {
      const start = points[i - 1]
      const end = points[i]
      const broken =
        open &&
        i === points.length - 1 &&
        start.distanceTo(end) >= beaconConfig.signal_beam_max_length - 0.001
      this.beamSegments.link(
        start,
        end,
        radius,
        broken ? gain(light, beaconConfig.broken_beam_opacity) : light,
      )
      if (i < points.length - 1)
        this.joints.put(end, new V(radius, radius * 1.2, radius), gain(light, 0.42))
    }
  }

  /** Refills every batch and the object light pool for this frame. `time` is in seconds. */
  draw(game: Game, camera: T.Camera, time: number, playing: boolean) {
    for (const batch of this.batches) batch.count = 0
    this.lights.reset(camera.position)
    game.world.updateMarkers(game.source?.frequency ?? -1)

    // Beacons and collectibles.
    const next = new Set<string>()
    for (const site of game.world.markers) this.beacon(site, game, next, true)
    for (const site of game.world.sites) {
      if (!playing || game.session !== 'city') continue
      if (site.frequency >= 0) {
        this.beacon(site, game, next)
        continue
      }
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
    this.visible = next

    // Collection bursts: the gem shrinks away while plasma bolts crackle around it.
    for (const burst of game.bursts) {
      const age = game.time - burst.start
      const origin = floating(burst.site, time - age)
      const shrink = age / (0.8 * collectibles.particle_duration)
      if (shrink < 1) this.gem(burst.site, origin, time, 1, 1 - shrink * shrink)
      drawPlasma(this.bolts, origin, age, phase(burst.site), camera.position)
    }

    // Completed signal routes stay lit within 400 m.
    for (const sync of game.completed) {
      if (!sync.path.some((point) => point.distanceToSquared(camera.position) < 400 ** 2)) continue
      const color = frequencyColors[sync.frequency]
      this.path(sync.path, color, false)
      for (const lens of sync.lenses) this.prism(lens, color, false, false)
    }

    // The route being built, its prisms and the prism placement preview.
    if (game.source || game.prisms.length || game.tool === 'Prism') {
      const color = game.source ? frequencyColors[game.source.frequency] : white
      this.path(game.beam, color, true)
      const hover = game.viewPrism ? undefined : game.hovered
      for (const lens of game.prisms)
        this.prism(
          lens,
          game.beam.includes(lens.p) ? color : white,
          lens === game.viewPrism,
          lens === hover,
        )
      if (
        playing &&
        game.tool === 'Prism' &&
        !hover &&
        !game.rotating &&
        !game.overheadView &&
        !game.viewPrism &&
        !game.flyby
      ) {
        const { point, valid, direction } = game.preview()
        // Config colours may carry an alpha suffix; keep only #rrggbb.
        const tint = new T.Color(
          (valid ? prismConfig.preview_color : prismConfig.invalid_color).slice(0, 7),
        )
        this.preview.put(point, unitScale, gain(tint, 2), aim(direction))
      }
    }

    const run = game.range?.deployment
    if (run) {
      const cfg = tools.decoy
      const { arc, thrown } = run
      if (thrown) this.device.put(thrown.position, unitScale, signal)
      else if (
        playing &&
        run.phase === 'active' &&
        !game.viewPrism &&
        game.tool === 'Decoy' &&
        arc.trace(game).last
      ) {
        const color = run.audible ? signal : white
        const halfAngle = Math.atan(
          cfg.dot_max_screen_fraction * Math.tan(T.MathUtils.degToRad(game.camera.fov) / 2),
        )
        const cap = Math.sin(halfAngle)
        const distance = arc.landing.distanceTo(camera.position)
        const scale = Math.min(1, (distance * cap) / cfg.dot_radius)
        // Hide contacts still within the hand-to-eye offset, including a wall at arm's length.
        const clearance = Math.max(cfg.release_drop_m, cfg.dot_radius)
        const visibility = T.MathUtils.smoothstep(
          Math.min(distance, arc.landing.distanceTo(arc.points[0])),
          clearance,
          clearance + cfg.dot_radius,
        )
        if (visibility > 0)
          this.dot.put(
            arc.landing,
            this.scale.setScalar(scale),
            this.tint.copy(color).multiplyScalar(cfg.dot_emission * visibility * scale),
          )
        // A travelling highlight shows the direction of the throw.
        for (let i = 1; i < arc.last; i++) {
          const p = arc.points[i]
          const radius = Math.min(cfg.dot_radius, cap * p.distanceTo(camera.position)) / 4
          const phase = (game.time / cfg.pulse_s - i / arc.last) * Math.PI * 2
          this.trail.put(
            p,
            this.scale.setScalar(radius),
            this.tint.copy(color).multiplyScalar(1 + Math.cos(phase) * 0.65),
          )
        }
      }
      for (const decoy of run.decoys) {
        const age = cfg.duration_s - decoy.life
        const pulse = (age / cfg.pulse_s) % 1
        this.device.put(decoy.p, unitScale, signal)
        this.ripple.copy(decoy.p)
        this.ripple.y += cfg.dot_radius / 3
        this.marker.put(
          this.ripple,
          this.scale.setScalar(pulse * cfg.ripple_m),
          this.tint
            .copy(signal)
            .multiplyScalar((1 - pulse) * Math.min(1, decoy.life / cfg.pulse_s)),
        )
      }
    }
    this.ziplines.draw(game, camera, playing, this.lights)
    this.lights.finish()
    for (const batch of this.batches) batch.flush()
  }
}
