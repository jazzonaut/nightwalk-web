import { Ziplines } from './ziplines.ts'
import * as T from 'three'
import type { Game } from '../core/game.ts'
import type { Prism } from '../core/routing.ts'
import { pickup, type Site } from '../core/world.ts'
import { gameplay, beacons, resonance, tools } from '../core/config.ts'
import { Batch } from './batch.ts'
import type { ObjectLights } from './objectLights.ts'
import {
  solids,
  frame,
  haloMaterial,
  wireMaterial,
  pickupMaterial,
  glassMaterial,
} from './crystals.ts'
import { plasma } from './plasma.ts'

const V = T.Vector3,
  up = new V(0, 1, 0),
  unit = new V(1, 1, 1)
const { beacon: b, prism: p, interaction: range } = beacons,
  c = gameplay.collectibles
const colors = b.frequencies.map((s) => new T.Color(s))
const pink = new T.Color(c.glow_color),
  outline = new T.Color(c.edge_color)
const white = new T.Color(1, 1, 1)
const gain = (color: T.Color, n: number) => color.clone().multiplyScalar(n)
function aim(dir: T.Vector3) {
  return new T.Quaternion().setFromEuler(
    new T.Euler(Math.asin(dir.y), Math.atan2(-dir.x, -dir.z), 0, 'YXZ'),
  )
}
function phase(site: Site) {
  return (site.p.x * 3.19 + site.p.z * 5.37 + site.p.y * 0.77) % 100
}
function floating(site: Site, time: number) {
  const pos = pickup(site)
  pos.y += Math.sin((time + phase(site)) * c.bob_speed * Math.PI * 2) * c.bob_amplitude
  return pos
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
  private pov: Batch
  private cage: Batch
  private dot: Batch
  private marker: Batch
  private pillar: Batch
  private preview: Batch
  private rays: Batch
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
    const pickupShader = pickupMaterial(),
      wire = wireMaterial()
    this.shapes = solids().map((solid) => ({
      body: batch(solid, 256, pickupShader),
      edges: batch(frame(solid, c.edge_thickness), 256, wire),
    }))
    for (const shape of this.shapes) shape.edges.renderOrder = 1
    this.halo = batch(new T.PlaneGeometry(), 512, haloMaterial())
    this.halo.renderOrder = 2
    // The roof closes the beacon. A coplanar glass cap would fight it for depth.
    const pyramid = new T.ConeGeometry(b.base_radius, b.height, 6, 1, true, Math.PI / 2)
    this.pyramid = batch(pyramid, 512, glassMaterial(b.tint_color, b.transparency, true))
    this.rim = batch(frame(pyramid, b.edge_thickness), 512)
    const lens = new T.CylinderGeometry(p.radius, p.radius, p.length, 6).rotateX(Math.PI / 2)
    const cage = frame(lens, p.edge_thickness)
    this.lens = batch(lens, 1024, glassMaterial(p.tint_color, p.transparency, false))
    this.pov = batch(lens, 1, glassMaterial(p.tint_color, p.pov_prism_opacity, false))
    this.cage = batch(cage, 1024)
    this.preview = batch(
      cage,
      1,
      new T.MeshBasicMaterial({ transparent: true, opacity: 0.7, depthWrite: false }),
    )
    const additive = new T.MeshBasicMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
    })
    const capacity = resonance.counterplay.max_active_decoys
    this.dot = batch(new T.SphereGeometry(tools.decoy.dot_radius, 12, 8), 1)
    this.marker = batch(new T.TorusGeometry(0.9, 0.1, 8, 32), capacity, additive)
    this.pillar = batch(new T.CylinderGeometry(0.05, 0.1, 5, 8), capacity, additive)
    this.rays = batch(new T.CylinderGeometry(1, 1, 1, 12), 2048, additive)
    this.joints = batch(new T.SphereGeometry(1, 8, 6), 1024, additive)
    this.bolts = batch(new T.CylinderGeometry(1, 1, 1, 4, 1, true), 1024, additive)
    this.rays.renderOrder = this.joints.renderOrder = this.bolts.renderOrder = 2
  }
  private gem(site: Site, pos: T.Vector3, time: number, alpha: number, size = 1) {
    const { body, edges } = this.shapes[site.shape]
    const spin = new T.Quaternion().setFromAxisAngle(up, T.MathUtils.degToRad(c.spin_speed) * time)
    const scale = new V().setScalar(c.size * size)
    body.put(pos, scale, new T.Color(alpha, 1 + 0.15 * Math.sin(2 * time + phase(site)), 0), spin)
    if (alpha > 0.1) edges.put(pos, scale, outline, spin)
    this.halo.put(
      pos,
      new V().setScalar(c.size * size * 6),
      gain(pink, 0.013 * c.glow_intensity * alpha),
    )
    this.lights.add(pos, pink, c.light_energy * alpha * size, c.light_range)
  }
  private beacon(site: Site, game: Game, next: Set<string>, markerOnly = false) {
    const done = game.synced.has(site.id)
    const source = game.source?.id === site.id
    const active = !done && game.source?.frequency === site.frequency
    const known = this.visible.has(site.id)
    const max = active
      ? known
        ? range.active_frequency_despawn_distance
        : range.active_frequency_spawn_distance
      : known
        ? range.despawn_distance
        : range.spawn_distance
    if (site.p.distanceToSquared(game.p) > max * max) return
    next.add(site.id)
    const color = colors[site.frequency]
    if (active && !source) {
      const top = site.p.clone().addScaledVector(up, b.height)
      this.rays.link(
        top,
        top.clone().addScaledVector(up, b.marker_beam_height),
        b.marker_beam_width / 2,
        gain(color, b.marker_beam_intensity),
      )
    }
    if (markerOnly) return
    const power = done
      ? 0.3
      : active
        ? ((source ? 1 : 0.8) * b.active_glow_intensity) / b.glow_intensity
        : 1
    const center = site.p.clone().addScaledVector(up, b.height / 2)
    this.pyramid.put(center, unit, gain(color, 0.81 * power ** 0.62))
    const edge = new T.Color(b.edge_color)
      .lerp(color, 0.78)
      .multiplyScalar(0.18 * b.edge_glow_intensity * (done ? 0.15 : power ** 0.26))
    this.rim.put(center, unit, edge)
    this.lights.add(
      site.p.clone().addScaledVector(up, b.height * 0.4),
      color,
      b.glow_intensity * power,
      8,
    )
  }
  private prism(lens: Prism, color: T.Color, selected: boolean, hover: boolean) {
    const rotation = aim(lens.dir)
    const exit = lens.p.clone().addScaledVector(lens.dir, p.length / 2 + 0.2)
    const lit = gain(color, p.exit_light_energy * 0.21 + (hover ? 0.2 : 0))
    const body = selected ? this.pov : this.lens
    body.put(lens.p, unit, lit, rotation)
    this.cage.put(
      lens.p,
      unit,
      new T.Color(p.edge_color).lerp(color, 0.3).multiplyScalar(0.21 * p.edge_glow_intensity),
      rotation,
    )
    this.lights.add(exit, color, p.exit_light_energy, p.exit_light_range)
  }
  private path(points: T.Vector3[], color: T.Color, open: boolean) {
    const radius = b.signal_beam_width * 0.5
    const light = gain(color, 0.74)
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        end = points[i]
      const broken =
        open && i === points.length - 1 && a.distanceTo(end) >= b.signal_beam_max_length - 0.001
      this.rays.link(a, end, radius, broken ? gain(light, b.broken_beam_opacity) : light)
      if (i < points.length - 1)
        this.joints.put(end, new V(radius, radius * 1.2, radius), gain(light, 0.42))
    }
  }
  draw(g: Game, camera: T.Camera, t: number, playing: boolean) {
    for (const batch of this.batches) batch.count = 0
    this.lights.reset(camera.position)
    g.world.updateMarkers(g.source?.frequency ?? -1)
    const next = new Set<string>()
    for (const site of g.world.markers) this.beacon(site, g, next, true)
    for (const site of g.world.sites) {
      if (!playing) continue
      if (site.frequency >= 0) {
        this.beacon(site, g, next)
        continue
      }
      if (
        site.p.distanceToSquared(g.p) > (c.visibility_distance + 4) ** 2 ||
        g.collected.has(site.id)
      )
        continue
      const pos = floating(site, t)
      const alpha = Math.min(
        1,
        (c.visibility_distance - pos.distanceTo(g.p)) / c.visibility_fade_margin,
      )
      if (alpha > 0 && pos.distanceToSquared(camera.position) > 0.36) this.gem(site, pos, t, alpha)
    }
    this.visible = next
    for (const burst of g.bursts) {
      const age = g.time - burst.start,
        origin = floating(burst.site, t - age)
      const shrink = age / (0.8 * c.particle_duration)
      if (shrink < 1) this.gem(burst.site, origin, t, 1, 1 - shrink * shrink)
      plasma(this.bolts, origin, age, phase(burst.site), camera.position)
    }
    for (const sync of g.completed) {
      if (!sync.path.some((point) => point.distanceToSquared(camera.position) < 400 ** 2)) continue
      const color = colors[sync.frequency]
      this.path(sync.path, color, false)
      for (const lens of sync.lenses) this.prism(lens, color, false, false)
    }
    if (g.source || g.prisms.length || g.tool === 'Prism') {
      const color = g.source ? colors[g.source.frequency] : white
      this.path(g.beam, color, true)
      const hover = g.pov ? undefined : g.hovered
      for (const lens of g.prisms)
        this.prism(lens, g.beam.includes(lens.p) ? color : white, lens === g.pov, lens === hover)
      if (playing && g.tool === 'Prism' && !hover && !g.rotating && !g.bird && !g.pov && !g.flyby) {
        const { point, valid, direction } = g.preview()
        const tint = new T.Color((valid ? p.preview_color : p.invalid_color).slice(0, 7))
        this.preview.put(point, unit, gain(tint, 2), aim(direction))
      }
    }
    if (g.mode) {
      const hover = g.hoveredDecoy,
        orange = new T.Color(tools.decoy.dot_color)
      if (playing && !g.bird && !g.flyby && !g.pov && g.tool === 'Decoy' && !hover) {
        const { point, valid } = g.preview()
        if (valid) {
          // Use the visible FOV before overscan. The sphere's silhouette subtends
          // a half angle of asin(radius / distance).
          const { dot_radius: radius, dot_max_screen_fraction: fraction } = tools.decoy
          const distance = point.distanceTo(camera.position)
          const halfAngle = Math.atan(fraction * Math.tan(T.MathUtils.degToRad(g.camera.fov) / 2))
          const scale = Math.min(1, (distance * Math.sin(halfAngle)) / radius)
          const visibility = T.MathUtils.smoothstep(distance, radius, 2 * radius)
          if (visibility > 0) {
            this.dot.put(
              point,
              new V().setScalar(scale),
              gain(orange, tools.decoy.dot_emission * visibility * scale),
            )
            this.lights.add(point, orange, visibility * scale, 2)
          }
        }
      }
      for (const ping of g.mode.pings) {
        if (!ping.lure) continue
        const age = resonance.counterplay.decoy_duration - ping.life
        const energy =
          ((2 * ping.life) / resonance.counterplay.decoy_duration) *
          (0.7 + 0.3 * Math.sin(age * Math.PI * 8))
        const color = ping === hover ? new T.Color('#ffcc4d') : orange
        const tint = gain(color, energy)
        this.marker.put(ping.p, unit, tint)
        this.pillar.put(ping.p.clone().addScaledVector(up, 2.5), unit, tint)
        this.lights.add(ping.p.clone().add(up), color, energy, 5)
      }
    }
    this.ziplines.draw(g, camera, playing, this.lights)
    this.lights.finish()
    for (const batch of this.batches) batch.flush()
  }
}
