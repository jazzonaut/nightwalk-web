import { nearestRefuge, covered } from '../core/refuges.ts'
import { SkywalkView } from './skywalks.ts'
import { Viaduct } from './viaduct.ts'
import { InteriorView } from './interior.ts'
import { jamb, lintel, windowRoom, type Room } from '../core/interior.ts'
import { sidewalkTop } from '../core/crosswalks.ts'
import { Pedestrians } from './pedestrians.ts'
import { platformRoof } from './motorModels.ts'
import { Motors } from './motors.ts'
import { MotorTraffic } from '../core/motor.ts'
import { gradingPass, setPreset } from './presets.ts'
import bloomFragment from './shaders/bloom.glsl?raw'
import { Lightning } from '../core/lightning.ts'
import * as T from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { AntiAlias } from './antialias.ts'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { Mist } from './mist.ts'
import { weatherAt } from './weather.ts'
import { Tour } from './tour.ts'
import { City, litSurface } from './city.ts'
import { bankDistance } from '../core/waterways.ts'
import { Effects } from './effects.ts'
import {
  roadTraffic,
  worldgen,
  beacons,
  tools,
  core,
  physics,
  gameplay,
  scenery,
  presets,
} from '../core/config.ts'
import type { Game } from '../core/game.ts'
const V = T.Vector3
export class View {
  lightning = new Lightning()
  climate = { fog: 0, volume: 0 }
  weather = weatherAt(0, 0, 0)
  tour = new Tour()
  private tourTraffic = new MotorTraffic()
  traffic = new MotorTraffic()
  // Only the final fullscreen colour pass targets the canvas. The scene
  // and mirror have their own depth attachments.
  renderer = new T.WebGLRenderer({ powerPreference: 'high-performance', depth: false })
  scene = new T.Scene()
  private sceneFog = new T.FogExp2(core.graphics.fog_color, core.graphics.fog_density)
  city = new City(this.scene)
  private interior = new InteriorView(this.scene)
  private previewRoom?: Room
  private shopSight = new V()
  mist = new Mist(this.scene, this.city.uniforms)
  skywalks = new SkywalkView(this.scene, litSurface, this.city.uniforms)
  viaduct = new Viaduct(this.scene, this.city.atmosphere)
  motors = new Motors(this.scene, this.city.atmosphere)
  effects = new Effects(this.scene, this.city)
  camera = new T.PerspectiveCamera(75, 1, 0.07, 1400)
  mirror = this.camera.clone()
  aa = new AntiAlias(this.renderer)
  grade = gradingPass()
  private crop = new T.Vector2(1, 1)
  composer = new EffectComposer(this.renderer)
  bloom = new UnrealBloomPass(
    new T.Vector2(),
    core.graphics.bloom_strength,
    core.graphics.bloom_radius,
    presets[0].bloom_threshold,
  )
  readonly pedestriansReady: Promise<void>
  private pedestrians?: Pedestrians
  readonly courierReady: Promise<void>
  flight?: T.CatmullRomCurve3
  path?: T.Vector3[]
  private playerView?: Game
  private prism?: Game['pov']
  private blendStart = -Infinity
  private blendPosition = new V()
  private blendRotation = new T.Quaternion()
  constructor() {
    this.city.furnishings.prepare = (mesh) => this.compileCity(mesh)
    this.pedestriansReady = this.city.texturesReady
      .then(async () => {
        this.pedestrians = await Pedestrians.load(
          this.scene,
          litSurface,
          this.city.uniforms,
          (mesh) => this.compileCity(mesh),
        )
        this.city.nightlife.invalidate()
      })
      .catch((error) => console.warn('Using fallback pedestrians', error))
    this.courierReady = this.city.texturesReady
      .then(() => this.motors.loadCourier(litSurface, (mesh) => this.compileCity(mesh)))
      .catch((error) => console.warn('Using the fallback courier', error))
    document.body.prepend(this.renderer.domElement)
    this.renderer.toneMapping = T.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = core.graphics.tonemap_exposure
    this.scene.fog = this.sceneFog
    const filter = this.bloom.materialHighPassFilter
    filter.uniforms.crop = { value: this.crop }
    filter.uniforms.peakLimit = { value: core.graphics.bloom_peak_limit }
    filter.fragmentShader = bloomFragment
    // Red light scatters further into the emulsion. Keep the sharp neon core
    // neutral and tint the intermediate blur radii before tone mapping.
    this.bloom.bloomTintColors.forEach((tint, i) => {
      const spread = core.graphics.halation_strength * [0, 0.62, 1, 0.57, 0.14][i]
      tint.set(1 + spread, 1 - 0.14 * spread, 1 - 0.29 * spread)
    })
    // All composer passes are fullscreen. Scene depth stays in the AA target.
    this.composer.renderTarget1.depthBuffer = this.composer.renderTarget2.depthBuffer = false
    this.composer.addPass(this.aa.input)
    this.composer.addPass(this.bloom)
    this.composer.addPass(new OutputPass())
    this.composer.addPass(this.aa.fxaa)
    this.grade.material.depthTest = this.grade.material.depthWrite = false
    this.composer.addPass(this.grade)
    setPreset(this, 0)
  }
  // Three.js rebuilds GL resources, but our cached render targets have lost their contents.
  restoreGraphics(scale: number) {
    this.renderer.resetState()
    this.city.shadows.invalidate()
    this.city.furnishings.restoreGraphics()
    this.city.skyMap.invalidate()
    this.resize(scale) // Also discards temporal AA history.
  }
  resize(scale: number) {
    const w = Math.round(innerWidth * scale),
      h = Math.round(innerHeight * scale)
    this.renderer.setSize(w, h, false)
    // Bloom and rough reflections need scene samples just outside the display.
    // Add pixels on both sides so the visible image retains its original density.
    const pad = Math.round(Math.min(w, h) * core.graphics.overscan_fraction)
    const width = w + 2 * pad,
      height = h + 2 * pad
    this.crop.set(w / width, h / height)
    this.grade.uniforms.crop.value.copy(this.crop)
    this.composer.setSize(width, height)
    this.aa.resize(width, height)
    this.camera.aspect = w / h
    const reflection = core.graphics.reflection_scale
    // Keep the first four mip reductions exact 2:1 averages on both axes.
    const mirrorSize = (pixels: number) => Math.max(1, Math.round((pixels * reflection) / 16)) * 16
    this.city.mirror.setSize(mirrorSize(width), mirrorSize(height))
    this.city.uniforms.resolution.value.set(w, h)
  }
  // Compile for the linear HDR target used by both city passes.
  prepareCity(g: Game, wet: boolean) {
    // Build streamed batches first. Instance colors change the shader variant.
    this.populate(g, 0, 0, 'game', wet)
    this.camera.updateProjectionMatrix()
    return Promise.all([
      this.compileCity(this.scene),
      this.city.skyMap.prepare(this.renderer, this.scene),
    ])
  }
  private compileCity(object: T.Object3D) {
    if (this.renderer.getContext().isContextLost()) return Promise.resolve(object)
    const previous = this.renderer.getRenderTarget()
    try {
      this.renderer.setRenderTarget(this.city.mirror)
      return this.renderer.compileAsync(object, this.camera, this.scene)
    } finally {
      this.renderer.setRenderTarget(previous)
    }
  }
  sheltered = false
  draw(g: Game, dt: number, t: number, screen: 'tour' | 'game', wet: boolean) {
    const c = this.camera
    const player = screen === 'game' && !g.flyby
    if (!player || this.playerView !== g) this.blendStart = -Infinity
    else if (this.prism !== g.pov) {
      this.blendStart = g.time
      this.blendPosition.copy(c.position)
      this.blendRotation.copy(c.quaternion)
    }
    if (this.playerView !== (player ? g : undefined)) this.aa.reset()
    this.playerView = player ? g : undefined
    this.prism = g.pov
    c.fov = physics.flight.base_fov
    const { showRain, reflect } = this.populate(g, dt, t, screen, wet)
    this.render(g, t, dt, player, showRain, reflect)
  }
  private populate(g: Game, dt: number, t: number, screen: 'tour' | 'game', wet: boolean) {
    const c = this.camera,
      u = this.city.uniforms,
      player = screen === 'game' && !g.flyby
    if (screen === 'tour') {
      this.tour.move(c, dt)
    } else if (g.flyby) {
      if (this.path !== g.flyby) {
        this.path = g.flyby
        this.flight = new T.CatmullRomCurve3(this.path)
      }
      const curve = this.flight!
      g.progress = Math.min(
        1,
        g.progress + (dt * gameplay.flyby_camera.base_speed) / curve.getLength(),
      )
      c.position.copy(curve.getPointAt(g.progress))
      c.position.y += 2
      c.lookAt(curve.getPointAt(Math.min(1, g.progress + 0.04)))
      if (g.progress >= 1) g.flyby = undefined
    } else if (g.bird) {
      c.position.copy(g.p)
      c.position.y += T.MathUtils.lerp(g.camera.height, g.camera.previousHeight, g.interpolationLag)
      c.quaternion.slerpQuaternions(
        g.camera.orientation,
        g.camera.previousOrientation,
        g.interpolationLag,
      )
      c.fov = g.camera.fov
    } else if (g.pov) {
      const index = g.beam.indexOf(g.pov.p)
      const next = index >= 0 ? g.beam[index + 1] : undefined
      const direction =
        next && g.prisms.some((q) => q.p === next) ? next.clone().sub(g.pov.p).normalize() : g.dir
      const offset = direction.clone().multiplyScalar(-beacons.prism.pov_camera_offset)
      offset.y += beacons.prism.pov_camera_vertical_offset
      const origin = g.eye,
        back = g.world.hit(origin, offset.clone().normalize(), offset.length())
      c.position.lerpVectors(
        origin,
        back,
        back.distanceTo(origin) < offset.length() - 0.001 ? 0.96 : 1,
      )
      const target = origin.addScaledVector(direction, 50)
      if (Math.abs(target.y - c.position.y) > 0.99 * target.distanceTo(c.position))
        c.up.set(0, 0, -1)
      c.lookAt(target)
      c.up.set(0, 1, 0)
      c.fov = g.prismFov
    } else {
      c.position.copy(g.eye).addScaledVector(g.renderOffset, g.interpolationLag)
      c.position.y += g.walkOffset
      c.rotation.set(g.pitch, g.yaw, 0, 'YXZ')
      c.fov = g.camera.fov
      if (g.street.aboard) {
        const car = g.street.aboard
        c.position.y -= g.eyeHeight
        c.position.y += roadTraffic.driver_view_height
        const delta = Math.atan2(Math.sin(car.lastYaw - car.yaw), Math.cos(car.lastYaw - car.yaw))
        if (!g.street.air) c.rotation.y += delta * g.interpolationLag
        const backward = c.getWorldDirection(new V()).negate()
        const desired = car.length + roadTraffic.driver_view_gap
        const hit = g.world.hit(c.position, backward, desired)
        c.position.addScaledVector(
          backward,
          Math.max(0, c.position.distanceTo(hit) - physics.body.radius),
        )
      }
    }
    const elapsed = g.time - this.blendStart
    if (elapsed < beacons.prism.pov_transition_duration) {
      const remaining =
        1 - T.MathUtils.smoothstep(elapsed, 0, beacons.prism.pov_transition_duration)
      c.position.lerp(this.blendPosition, remaining)
      c.quaternion.slerp(this.blendRotation, remaining)
    }
    c.updateProjectionMatrix()
    c.projectionMatrix.elements[0] *= this.crop.x
    c.projectionMatrix.elements[5] *= this.crop.y
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert()
    this.aa.jitter(c)
    if (screen !== 'game' || g.flyby) g.world.update(c.position)
    this.traffic = screen === 'tour' ? this.tourTraffic : g.street.traffic
    this.traffic.world = g.world
    if (screen === 'tour') this.traffic.tick(dt, c.position)
    else if (!this.traffic.cars.length) this.traffic.stream(g.p)
    this.traffic.cityOffset = t - this.traffic.time
    this.city.update(g, c.position, t)
    // Align the dry patch with the local -X offset of the closest platform canopy.
    const roof = this.city.uniforms.stopRoof.value
    roof.set(0, 0, 0, 0)
    let nearest = Infinity
    for (const { kerb, lane } of this.traffic.transit.platforms) {
      const d = kerb.distanceToSquared(c.position)
      if (d < nearest) {
        nearest = d
        roof.set(
          kerb.x + platformRoof.x * lane.Z,
          kerb.z - platformRoof.x * lane.X,
          lane.Z,
          -lane.X,
        )
      }
    }
    this.viaduct.update(g.world)
    if (screen === 'game') g.railTime = t
    this.city.corridor.update(c.position, t)
    this.city.furnishings.update(g.world, c.position)
    this.mist.update(
      c.position,
      t,
      g.world,
      this.city.vents,
      this.city.furnishings.coolingOutlets,
      this.city.stalls,
    )
    this.city.sky.position.copy(c.position)
    this.city.ground.position.set(c.position.x, worldgen.roads.road_height, c.position.z)
    const site = nearestRefuge(g.world, c.position)
    const shelter = g.vertical.cover(c.position, g.world.skywalks)
    const active = player ? g.room : undefined
    // The scenery editor positions an unticked game at each preset.
    // Leave those display bays available for editing the facade shaders.
    if (player && g.time > 0 && !active && !g.street.aboard && !g.ride)
      this.previewRoom = windowRoom(
        g,
        c.position,
        c.getWorldDirection(this.shopSight),
        this.previewRoom,
      )
    else this.previewRoom = undefined
    const room = active ?? this.previewRoom
    this.interior.update(room)
    u.glassFade.value = 0
    if (room) {
      u.portal.value.set(room.door.x, room.door.z, room.X ? 0.018 : jamb, room.Z ? 0.018 : jamb)
      u.portalY.value.set(sidewalkTop, sidewalkTop + lintel)
      if (room.glass) {
        const { left, right, sill, head } = room.glass
        const sign = room.Z - room.X
        u.shopGlass.value.set(
          sign > 0 ? left : -right,
          sign > 0 ? right : -left,
          sidewalkTop + sill,
          sidewalkTop + head,
        )
        const cfg = worldgen.buildings.interior
        u.glassFade.value = active
          ? 1
          : 1 -
            T.MathUtils.smoothstep(
              Math.hypot(room.across(c.position), room.inward(c.position)),
              cfg.window_distance_m - cfg.open_distance_m,
              cfg.window_distance_m,
            )
      }
    } else u.portal.value.setScalar(0)
    this.sheltered = !!room?.inside || !!shelter || covered(site, c.position)
    const weatherUniforms = this.effects.rain.material.uniforms
    if (shelter) weatherUniforms.cover.value.fromArray(shelter)
    weatherUniforms.coverHeight.value = shelter?.[4] ?? -1000
    if (room) {
      const { min, max } = room.block.box
      weatherUniforms.cover.value.set(
        (min.x + max.x) / 2,
        (min.z + max.z) / 2,
        (max.x - min.x) / 2,
        (max.z - min.z) / 2,
      )
      weatherUniforms.coverHeight.value = room.height + sidewalkTop
    }
    if (site) u.refuge.value.copy(site.center)
    else u.refuge.value.set(0, -1000, 0)
    this.effects.rain.material.uniforms.refuge.value.copy(u.refuge.value)
    const stepAge = g.time - g.lastStep
    u.footfall.value.set(
      g.footprint.x,
      g.footprint.y,
      g.footprint.z,
      player && stepAge < 1 ? stepAge : -1,
    )
    u.time.value = t
    u.facing.value.copy(g.dir)
    u.lightOn.value = Number(g.light && player)
    if (g.light)
      u.torchOrigin.value
        .copy(c.position)
        .addScaledVector(u.facing.value, -tools.spotlight.offset_z)
    const weather = (this.weather = weatherAt(t, c.position.x, c.position.z))

    u.flash.value = this.lightning.sample(t) * weather.lightning
    const water = core.graphics.waterways
    const open =
      1 - T.MathUtils.smoothstep(bankDistance(c.position.x, c.position.z), 0, water.bank_fade)
    const air = T.MathUtils.lerp(1, water.open_air_density, open)
    u.streetHaze.value = core.graphics.street_haze_enabled ? scenery.street.street_haze * air : 0
    u.interiorStrength.value = core.graphics.apartment_interiors
      ? scenery.interiors.interior_strength
      : 0
    u.fogDensity.value = this.climate.fog * weather.fog * air
    u.volumeDensity.value = this.climate.volume * weather.fog * air
    u.mistDensity.value = core.graphics.ground_mist_enabled
      ? core.graphics.ground_mist_density * weather.fog * air
      : 0
    // Keep the built-in materials and air traffic in the same weather as the walls.
    this.sceneFog.color.copy(u.fogTint.value)
    this.sceneFog.density = u.fogDensity.value
    u.baseWetness.value = this.city.wetness * weather.wet
    const rain = this.effects.rain
    const showRain =
      rain.visible &&
      core.weather.rain_enabled &&
      weather.rain > 0 &&
      rain.geometry.instanceCount > 0
    this.traffic.rain = showRain ? weather.rain : 0
    u.rainFilm.value = this.traffic.rain
    u.stratus.value.w = scenery.blocks.cloud_cover * weather.fog
    u.waterFlow.value = showRain ? scenery.blocks.runoff_strength * weather.rain : 0
    rain.material.uniforms.opacity.value = core.weather.rain_alpha * weather.rain
    const azimuth = (this.lightning.x - 0.5) * Math.PI * 2,
      elevation = (this.lightning.y - 0.5) * Math.PI
    u.stormDirection.value.set(
      Math.sin(azimuth) * Math.cos(elevation),
      Math.sin(elevation),
      -Math.cos(azimuth) * Math.cos(elevation),
    )
    this.effects.rain.update(t, u.flash.value, u.resolution.value.y)
    const intensity = showRain
      ? rain.geometry.instanceCount /
        (Math.max(1, core.weather.rain_particle_count) * Math.max(1, core.weather.rain_intensity))
      : 0
    u.rainContact.value
      .set(scenery.street.ripple_strength, scenery.street.splash_strength)
      .multiplyScalar(intensity * weather.rain)
    const [begin, end] = core.graphics.reflection_fade_altitude
    const reflect = wet && c.position.y < end
    u.mirrorFade.value = reflect ? 1 - T.MathUtils.smoothstep(c.position.y, begin, end) : 0
    if (reflect) {
      // Project both pavement elevations through the reflected camera.
      this.mirror.copy(c)
      this.mirror.position.y = 2 * worldgen.roads.road_height - c.position.y
      const dir = c.getWorldDirection(new V())
      dir.y *= -1
      this.mirror.lookAt(this.mirror.position.clone().add(dir))
    }
    const lag = screen === 'tour' ? 0 : g.interpolationLag
    this.effects.draw(
      g,
      c,
      t,
      dt,
      true,
      reflect ? this.mirror : undefined,
      this.traffic.transit.shuttles,
      lag,
      screen === 'tour',
      this.traffic.foot,
    )
    const volumes = this.effects.fleet.visibility
    this.viaduct.filter(volumes, c.position)
    this.city.filterStreet(volumes, c.position)
    this.city.life.update(g.world, c.position, this.effects.traffic.pool, t, volumes)
    this.pedestrians?.begin(c.position, volumes, core.weather.rain_enabled ? weather.rain : 0)
    this.city.life.passengers(this.pedestrians, c.position, t)
    this.city.nightlife.update(
      g.world,
      c.position,
      t,
      this.traffic.time,
      this.pedestrians,
      this.traffic.foot,
      room,
    )
    this.city.nightlife.updateCrew(this.city.life.stops, c.position, t, this.pedestrians)
    this.motors.update(this.traffic, c.position, g, lag, volumes, this.pedestrians)
    this.skywalks.update(g, c.position, volumes, this.pedestrians)
    this.pedestrians?.flush()
    this.city.craftLights.update(this.effects.flights, c.position, this.traffic.cars)
    return { showRain, reflect }
  }
  private render(
    g: Game,
    t: number,
    dt: number,
    player: boolean,
    showRain: boolean,
    reflect: boolean,
  ) {
    const c = this.camera,
      u = this.city.uniforms,
      rain = this.effects.rain
    this.city.skyMap.update(this.renderer, t)
    this.city.shadows.update(
      this.renderer,
      this.scene,
      c.position,
      this.city.walls.instanceMatrix.version,
    )
    this.grade.uniforms.time.value = t
    const max = physics.flight.speed * physics.flight.sprint_multiplier
    this.grade.uniforms.speed.value = !core.graphics.speed_effects
      ? 0
      : g.flyby
        ? gameplay.flyby_camera.base_speed / max
        : player && g.flight
          ? Math.min(1, g.velocity.length() / max)
          : player && g.street.nitro
            ? g.street.nitro *
              Math.min(1, (g.street.seat?.car.speed ?? 0) / roadTraffic.driving.top_speed_mps)
            : 0
    const rainVisible = rain.visible
    u.wet.value = 0
    if (reflect) {
      this.city.pavement.plots.visible = this.city.ground.visible = false
      this.effects.rain.visible = false
      this.renderer.setRenderTarget(this.city.mirror)
      this.renderer.render(this.scene, this.mirror)
      u.mirrorVP.value.multiplyMatrices(
        this.mirror.projectionMatrix,
        this.mirror.matrixWorldInverse,
      )
      this.renderer.setRenderTarget(null)
      this.city.pavement.plots.visible = this.city.ground.visible = true
      u.wet.value = u.baseWetness.value * u.mirrorFade.value
    }
    rain.visible = showRain
    this.aa.render(this.renderer, this.scene, c)
    rain.visible = rainVisible
    // Fullscreen passes overwrite every pixel. Bloom handles its own
    // clears before the additive composite.
    const autoClear = this.renderer.autoClear
    this.renderer.autoClear = false
    try {
      this.composer.render(dt)
    } finally {
      this.renderer.autoClear = autoClear
    }
    // Keep world-to-screen queries in the displayed field of view.
    c.updateProjectionMatrix()
  }
}
