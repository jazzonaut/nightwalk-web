/**
 * The top-level renderer. Places the camera for each mode, drives the city,
 * weather and traffic batches from the game state, renders the wet-road
 * mirror and runs the HDR composer (anti-aliasing, bloom, tone mapping, grade).
 */

import { WeatherVolume } from './weather-volume.ts'
import * as T from 'three'
import { magnification } from '../core/ridge-lookout.ts'
import { gradeAlong, gradeStep, streetElevation } from '../core/street-elevation.ts'
import { CityFold } from './fold.ts'
import { courtCover } from '../core/sky-courts.ts'
import { courtResidents } from './court-residents.ts'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'

import {
  cityCombat,
  core,
  physics,
  presets,
  roadTraffic,
  scenery,
  tools,
  worldgen,
} from '../core/config.ts'
import { sidewalkTop } from '../core/crosswalks.ts'
import type { Game } from '../core/game.ts'
import { jamb, lintel, windowRoom, type Room } from '../core/interior.ts'
import { Lightning } from '../core/lightning.ts'
import { MotorTraffic } from '../core/motor.ts'
import { covered, nearestRefuge, booth, refuges, marketBooth } from '../core/refuges.ts'
import { bankDistance } from '../core/waterways.ts'

import { HdrOutput } from './hdr-output.ts'
import { AntiAlias } from './antialias.ts'
import { City, litSurface } from './city.ts'
import { Effects } from './effects.ts'
import { InteriorView } from './interior.ts'
import { Mist } from './mist.ts'
import { lakeRoof } from '../core/world.ts'
import { courtRoof } from '../core/sky-courts.ts'
import { RainCover, RoofSet } from './rain-cover.ts'
import type { Platform } from '../core/transit.ts'
import { platformHeight, platformRoof } from './motor-models.ts'
import { Motors } from './motors.ts'
import { Thread, followRound } from './models/thread.ts'
import { Pedestrians } from './pedestrians.ts'
import { gradingPass, setPreset } from './presets.ts'
import { SkywalkView } from './skywalks.ts'
import { Tour } from './tour.ts'
import { Viaduct } from './viaduct.ts'
import { CameraVolumes } from './visibility.ts'
import { weatherAt } from './weather.ts'
import { KineticLedges } from './kinetic-ledges.ts'
import { PowerEffects } from './power-effects.ts'
import { SceneBloom } from './scene-bloom.ts'
import bloomFragment from './shaders/bloom.glsl?raw'

const V = T.Vector3

/** Bloom tint spread for each blur level, from the sharp core outwards. */
const halationProfile = [0, 0.62, 1, 0.57, 0.14]

/** Half-depth in metres of the doorway cut, measured across the facade plane. */
const doorwayCutHalfDepth = 0.018

// Scratch vectors for per-frame camera work.
const backward = new V()
const mirrorDirection = new V()
const mirrorTarget = new V()

type Screen = 'tour' | 'game'

/** Owns the renderer, scene, camera and every render subsystem. */
export class View {
  lightning = new Lightning()

  /** Preset fog multipliers, before weather and open-water scaling. */
  climate = { fog: 0, volume: 0, mist: 1 }

  /** Weather factors at the camera for the current frame. */
  weather = weatherAt(0, 0, 0)

  tour = new Tour()
  private tourTraffic = new MotorTraffic()

  /** The road traffic drawn this frame, either the game's or the tour's. */
  traffic = new MotorTraffic()

  // Only the final fullscreen colour pass targets the canvas. The scene
  // and mirror have their own depth attachments.
  renderer = new T.WebGLRenderer({ powerPreference: 'high-performance', depth: false })

  scene = new T.Scene()
  readonly fold = new CityFold()
  private sceneFog = new T.FogExp2(core.graphics.fog_color, core.graphics.fog_density)
  city = new City(this.scene)
  private interior = new InteriorView(this.scene)

  // A shop window the player is looking into from the street.
  private previewRoom?: Room

  private shopSight = new V()
  mist = new Mist(this.scene, this.city.uniforms)
  skywalks = new SkywalkView(this.scene, litSurface, this.city.uniforms)
  viaduct = new Viaduct(this.scene, this.city.atmosphere)
  motors = new Motors(this.scene, this.city.atmosphere)
  effects = new Effects(this.scene, this.city)
  private streetVolumes = new CameraVolumes()
  camera = new T.PerspectiveCamera(75, 1, 0.07, 1400)

  /** The camera reflected below the road plane for the wet-street pass. */
  mirror = this.camera.clone()

  antiAlias = new AntiAlias(this.renderer)
  private cover = new RainCover()
  private stops = new RoofSet()
  private stopList?: Platform[]
  private stopCount = 0
  private boothRoofs = new RoofSet()
  private coverWorld?: Game['world']['cells']
  private roofSets = [
    this.stops,
    this.boothRoofs,
    this.city.roofs,
    this.city.furnishings.roofs,
    this.viaduct.roofs,
  ]
  private weatherVolume = new WeatherVolume(
    this.city.uniforms,
    this.antiAlias.input.material,
    this.effects.rain.material,
  )
  grade = gradingPass()
  private ledges = new KineticLedges(this.scene)
  private powerEffects = new PowerEffects(this.grade)

  // Fraction of the padded render target that the canvas displays, per axis.
  private crop = new T.Vector2(1, 1)

  composer = new EffectComposer(this.renderer)
  bloom = new SceneBloom(
    new T.Vector2(),
    core.graphics.bloom_strength,
    core.graphics.bloom_radius,
    presets[0].bloom_threshold,
  )

  readonly pedestriansReady: Promise<void>
  private pedestrians?: Pedestrians
  private thread?: Thread
  private following = false
  readonly courierReady: Promise<void>

  private playerView?: Game

  /** True when the camera is under a roof, canopy or refuge this frame. */
  sheltered = false

  constructor() {
    this.fold.attach(this.scene, this.city.sky)
    this.streetVolumes.fold = this.effects.fleet.visibility.fold = this.fold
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
      const spread = core.graphics.halation_strength * halationProfile[i]
      tint.set(1 + spread, 1 - 0.14 * spread, 1 - 0.29 * spread)
    })

    this.city.uniforms.roofGrid.value = this.cover.uniforms.roofGrid.value
    Object.assign(this.effects.rain.material.uniforms, this.cover.uniforms)
    // The light volumes sample resolved scene depth from the AA target.
    this.composer.renderTarget1.depthBuffer = this.composer.renderTarget2.depthBuffer = false
    this.composer.addPass(
      new HdrOutput(this.antiAlias, this.bloom, this.grade, this.city.life.shafts, this.camera),
    )
    this.composer.addPass(this.antiAlias.fxaa)
    this.grade.material.depthTest = this.grade.material.depthWrite = false
    this.composer.addPass(this.grade)
    setPreset(this, 0)
  }

  /** Three.js rebuilds GL resources, but our cached render targets have lost their contents. */
  restoreGraphics(scale: number) {
    this.renderer.resetState()
    this.city.shadows.invalidate()
    this.city.furnishings.restoreGraphics()
    this.pedestrians?.poses.invalidate()
    this.city.skyMap.invalidate()
    this.resize(scale) // Also discards temporal AA history.
  }

  /** Size the canvas at `scale` times the window, plus the overscan border. */
  resize(scale: number) {
    const canvasWidth = Math.round(innerWidth * scale),
      canvasHeight = Math.round(innerHeight * scale)
    this.renderer.setSize(canvasWidth, canvasHeight, false)

    // Bloom and rough reflections need scene samples just outside the display.
    // Add pixels on both sides so the visible image retains its original density.
    const pad = Math.round(Math.min(canvasWidth, canvasHeight) * core.graphics.overscan_fraction)
    const width = canvasWidth + 2 * pad,
      height = canvasHeight + 2 * pad
    this.crop.set(canvasWidth / width, canvasHeight / height)
    this.grade.uniforms.crop.value.copy(this.crop)
    this.composer.setSize(width, height)
    this.antiAlias.resize(width, height)
    this.camera.aspect = canvasWidth / canvasHeight

    // Keep the first four mip reductions exact 2:1 averages on both axes.
    const reflection = core.graphics.reflection_scale
    const mirrorSize = (pixels: number) => Math.max(1, Math.round((pixels * reflection) / 16)) * 16
    this.city.mirror.setSize(mirrorSize(width), mirrorSize(height))
    this.city.uniforms.resolution.value.set(canvasWidth, canvasHeight)
  }

  /** Compile for the linear HDR target used by both city passes. */
  prepareCity(game: Game, wet: boolean) {
    // Build streamed batches first. Instance colors change the shader variant.
    this.populate(game, 0, 0, 'game', wet)
    this.camera.updateProjectionMatrix()
    return Promise.all([
      this.compileCity(this.scene),
      this.city.skyMap.prepare(this.renderer, this.scene),
    ])
  }

  private compileCity(object: T.Object3D) {
    if (object !== this.scene) this.fold.attach(object)
    if (this.renderer.getContext().isContextLost()) return Promise.resolve(object)
    const previous = this.renderer.getRenderTarget()
    try {
      this.renderer.setRenderTarget(this.city.mirror)
      return this.renderer.compileAsync(object, this.camera, this.scene)
    } finally {
      this.renderer.setRenderTarget(previous)
    }
  }

  /**
   * Draw one frame. `dt` and `t` are in seconds; `t` is the render clock,
   * which the tour advances independently of the game. `wet` enables the
   * road reflection.
   */
  draw(game: Game, dt: number, t: number, screen: Screen, wet: boolean) {
    const camera = this.camera
    const player = screen === 'game'
    if (this.playerView !== (player ? game : undefined)) this.antiAlias.reset()
    this.playerView = player ? game : undefined
    camera.fov = physics.flight.base_fov
    const { showRain, reflect } = this.populate(game, dt, t, screen, wet)
    this.render(game, t, dt, player, showRain, reflect)
  }

  /** Update the camera, uniforms and every batch for this frame, in dependency order. */
  private populate(game: Game, dt: number, t: number, screen: Screen, wet: boolean) {
    const camera = this.camera
    const player = screen === 'game'
    const tracking = !!(player && game.range?.tracking)
    if (tracking !== this.following) {
      this.antiAlias.reset()
      this.following = tracking
      if (!tracking) game.world.update(game.position)
    }
    this.placeCamera(game, dt, screen)
    if (screen !== 'game' || tracking) game.world.update(camera.position)
    this.fold.update(
      camera,
      player ? game.powers.fold : 0,
      game.world,
      player && game.room?.inside ? game.room.door : undefined,
    )
    this.city.foldGround(this.fold.active)
    this.updateProjection()

    this.traffic = screen === 'tour' ? this.tourTraffic : game.street.traffic
    this.traffic.world = game.world
    if (screen === 'tour') this.traffic.tick(dt, camera.position)
    else if (!this.traffic.cars.length) this.traffic.stream(game.position)
    this.traffic.cityOffset = t - this.traffic.time
    this.city.configureSurfaces(wet)
    this.city.update(game, camera.position, t, this.traffic.foot.entrances)
    this.viaduct.update(game.world)
    if (screen === 'game') game.railTime = t
    this.city.corridor.update(camera.position, t)
    this.city.furnishings.update(game.world, camera.position)
    this.mist.update(
      camera.position,
      t,
      game.world,
      this.city.vents,
      this.city.furnishings.coolingOutlets,
      this.city.stalls,
    )
    this.city.sky.position.copy(camera.position)
    // Keep the triangle grid stationary under the moving eye.
    this.city.ground.position.set(
      Math.round(camera.position.x / gradeStep) * gradeStep,
      worldgen.roads.road_height,
      Math.round(camera.position.z / gradeStep) * gradeStep,
    )

    this.updateRoofs(game)
    const room = this.updateShelter(game, player)
    this.updatePlayerUniforms(game, t, player)
    const { showRain, reflect } = this.updateWeather(
      game.weatherMode,
      t,
      wet,
      tracking ? cityCombat.zoom_min : player ? game.range?.zoom : undefined,
    )
    // The reflected camera looks along the mirrored forward axis with opposite roll.
    if (reflect && player && (game.wallRun.roll || game.wallRun.previousRoll))
      this.mirror.rotateZ(-camera.rotation.z)
    this.updateTimeLens(game, player, showRain)
    this.ledges.update(game, player)
    this.updateMovingScenery(game, t, dt, screen, reflect, room)
    return { showRain, reflect }
  }

  /** Position and orient the camera for the tour, overhead or first-person view. */
  private placeCamera(game: Game, dt: number, screen: Screen) {
    const camera = this.camera
    if (screen === 'tour') {
      this.tour.move(camera, dt)
    } else if (game.overheadView) {
      camera.position.copy(game.position)
      camera.position.y += T.MathUtils.lerp(
        game.camera.height,
        game.camera.previousHeight,
        game.interpolationLag,
      )
      camera.quaternion.slerpQuaternions(
        game.camera.orientation,
        game.camera.previousOrientation,
        game.interpolationLag,
      )
      camera.fov = game.camera.fov
    } else if (game.range?.tracking) {
      followRound(camera, game.range, game.interpolationLag)
    } else {
      camera.position.copy(game.eye).addScaledVector(game.renderOffset, game.interpolationLag)
      if (!game.range?.aiming) camera.position.y += game.walkOffset
      const run = game.wallRun
      const bank = T.MathUtils.lerp(run.roll, run.previousRoll, game.interpolationLag)
      camera.rotation.set(game.pitch + (game.range?.recoil ?? 0), game.yaw, bank, 'YXZ')
      camera.fov = game.camera.fov
      if (core.graphics.speed_effects && physics.flight.dynamic_fov && !game.range?.aiming) {
        camera.fov +=
          physics.flight.max_fov_increase * Math.max(run.strength, run.kick ? run.pulse : 0)
      }
      const zoom = game.lookout ? magnification : game.range?.zoom
      if (zoom)
        camera.fov = T.MathUtils.radToDeg(
          2 * Math.atan(Math.tan(T.MathUtils.degToRad(camera.fov) / 2) / zoom),
        )
      // A short lens pull settles the view after the cut back to the rooftop.
      if (game.range?.returnTime) {
        const recoil = game.range.returnTime / cityCombat.thread_return_s
        camera.fov *= 1 - 0.32 * recoil * recoil
      }
      if (game.street.aboard) this.placeDriverCamera(game, game.street.aboard)
      if (!game.range?.aiming) this.impactKick(game)
    }
  }

  // A short damped pitch and roll. Keep the physical eye and scoped aim unchanged.
  private impactKick(game: Game) {
    const traffic = game.street.traffic
    let kick = 0,
      roll = 0
    for (const events of [traffic.crashes, traffic.explosions]) {
      for (const event of events) {
        const age = (traffic.time - event.time) / cityCombat.impact_s
        if (age >= 1) continue
        const distance = event.p.distanceTo(game.position)
        const power = 'power' in event ? event.power : 1
        const weight =
          power *
          (1 - age) ** 2 *
          (1 - T.MathUtils.smoothstep(distance, 0, roadTraffic.driving.blast_radius_m * 2))
        kick += weight * Math.sin(age * Math.PI * 6)
        roll += weight * Math.sin(age * Math.PI * 4)
      }
    }
    if (kick || roll) {
      this.camera.rotateX(cityCombat.recoil_rad * 4 * Math.tanh(kick))
      this.camera.rotateZ(cityCombat.recoil_rad * 2 * Math.tanh(roll))
    }
  }

  /** Update both physical rain and display-space refraction from the same active shot. */
  private updateTimeLens(game: Game, player: boolean, showRain: boolean) {
    const range = player ? game.range : undefined
    const ride = range?.tracking
    const shot = range
    const pulse =
      range && shot
        ? ride
          ? 1 - T.MathUtils.smoothstep(shot.rideTime, 0, cityCombat.thread_entry_s)
          : range.returnTime / cityCombat.thread_return_s
        : 0
    const grade = this.grade.uniforms
    const focus = range?.focus ?? 0
    const surge = range?.overclock && !ride ? focus * (1 - focus) * 2 : 0
    grade.nightVision.value = false
    // The flash decays twice as fast as recoil on the real clock.
    grade.muzzleFlash.value = range && !ride ? (range.recoil / cityCombat.recoil_rad) ** 2 : 0
    grade.dilation.value.set(
      focus,
      ride ? 1 : 0,
      Math.max(surge, pulse),
      ride && shot ? shot.rideTime : 0,
    )
    const displaced = !this.sheltered && range && core.graphics.bullet_rain_effects && showRain
    grade.optics.value.set(this.camera.aspect, displaced ? this.weather.rain : 0)
    const rain = this.effects.rain.material.uniforms
    rain.slow.value = ride ? 1 : (range?.focus ?? 0)
    if (shot && ride && displaced)
      rain.wake.value.set(
        shot.projectile.x,
        shot.projectile.y,
        shot.projectile.z,
        cityCombat.thread_wake_m,
      )
    else rain.wake.value.w = 0
  }

  /** Raise the eye to the driver's view and pull back behind the car, short of walls. */
  private placeDriverCamera(game: Game, car: NonNullable<Game['street']['aboard']>) {
    if ('from' in car) return
    const camera = this.camera
    camera.position.y -= game.eyeHeight
    camera.position.y += roadTraffic.driver_view_height
    if (game.street.seat) {
      const chase = game.street.driverCamera
      camera.rotation.y -= chase.yawStep * game.interpolationLag
      camera.rotation.x -= chase.pitchStep * game.interpolationLag
    } else if (!game.street.air) {
      const delta = Math.atan2(Math.sin(car.lastYaw - car.yaw), Math.cos(car.lastYaw - car.yaw))
      camera.rotation.y += delta * game.interpolationLag
    }
    if (!game.street.air) {
      const slope = gradeAlong(
        camera.position.x,
        camera.position.z,
        -Math.sin(camera.rotation.y),
        -Math.cos(camera.rotation.y),
        car.length,
      )
      camera.rotation.x += Math.atan(slope)
    }
    camera.getWorldDirection(backward).negate()
    const desired = car.length + roadTraffic.driver_view_gap
    const hit = game.world.hit(camera.position, backward, desired)
    camera.position.addScaledVector(
      backward,
      Math.max(0, camera.position.distanceTo(hit) - physics.body.radius),
    )
  }

  /** Widen the projection over the overscan border and apply the TAA jitter. */
  private updateProjection() {
    const camera = this.camera
    camera.updateProjectionMatrix()
    camera.projectionMatrix.elements[0] *= this.crop.x
    camera.projectionMatrix.elements[5] *= this.crop.y
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
    this.antiAlias.jitter(camera)
  }

  /** Keep cover from every nearby placement, even when its model is off screen. */
  private updateRoofs(game: Game) {
    const platforms = this.traffic.transit.platforms
    if (this.stopList !== platforms || this.stopCount !== platforms.length) {
      this.stopCount = platforms.length
      this.stopList = platforms
      this.stops.reset()
      for (const stop of platforms) {
        const { kerb, lane } = stop
        const { width, length, x, crown } = platformRoof
        this.stops.add(
          kerb.x + x * lane.Z,
          kerb.z - x * lane.X,
          lane.Z ? width : length,
          lane.Z ? length : width,
          streetElevation(kerb.x, kerb.z) + platformHeight(stop) + crown,
        )
      }
    }
    const world = game.world
    if (this.coverWorld !== world.cells) {
      this.coverWorld = world.cells
      this.boothRoofs.reset()
      const add = ({ x, y, z }: T.Vector3) =>
        this.boothRoofs.add(
          x,
          z,
          2 * booth.halfWidth,
          2 * booth.halfDepth,
          streetElevation(x, z) + y + booth.height,
        )
      for (const cell of world.cells.values()) {
        if (Math.abs(cell.i - world.center.x) > 2 || Math.abs(cell.j - world.center.z) > 2) continue
        for (const site of refuges(cell)) add(site.center)
      }
      for (const station of world.skywalks) {
        add(marketBooth(station).center)
        for (const part of station.parts)
          if (part.role === 'deck' || part.role === 'canopy') this.boothRoofs.deck(part.box)
      }
      for (const court of world.courts)
        for (const part of court.contacts) if (courtRoof(part)) this.boothRoofs.deck(part.box)
      for (const lake of world.lakes)
        for (const seat of lake.seats)
          this.boothRoofs.add(
            seat.x,
            seat.z,
            2 * lakeRoof.halfWidth,
            2 * lakeRoof.halfDepth,
            seat.y + lakeRoof.height + streetElevation(seat.x, seat.z),
          )
    }
    this.cover.update(this.camera.position, this.roofSets)
    this.city.uniforms.roofMap.value = this.cover.uniforms.roofMap.value
  }

  /**
   * Open the doorway and glass of the room the player is in or looking into,
   * and keep rain out of rooms, skywalks and refuges. Returns that room.
   */
  private updateShelter(game: Game, player: boolean) {
    const camera = this.camera
    const uniforms = this.city.uniforms
    const site = nearestRefuge(game.world, camera.position)
    const shelter =
      courtCover(game.world.courts, camera.position, game.time, game.world.skyLinks) ??
      game.vertical.cover(camera.position, game.world.skywalks) ??
      game.world.passageCover(camera.position)
    const active = player ? game.room : undefined
    // The scenery editor positions an unticked game at each preset.
    // Leave those display bays available for editing the facade shaders.
    if (player && game.time > 0 && !active && !game.street.aboard && !game.riddenCable)
      this.previewRoom = windowRoom(
        game,
        camera.position,
        camera.getWorldDirection(this.shopSight),
        this.previewRoom,
      )
    else this.previewRoom = undefined
    const room = active ?? this.previewRoom
    this.fold.setRoom(room)
    this.interior.update(room)

    uniforms.glassFade.value = 0
    if (room) {
      uniforms.portal.value.set(
        room.door.x,
        room.door.z,
        room.inwardX ? doorwayCutHalfDepth : jamb,
        room.inwardZ ? doorwayCutHalfDepth : jamb,
      )
      const bounds = room.block.box
      const threshold =
        sidewalkTop +
        streetElevation(room.door.x, room.door.z) -
        streetElevation((bounds.min.x + bounds.max.x) / 2, (bounds.min.z + bounds.max.z) / 2)
      uniforms.portalY.value.set(threshold, threshold + lintel)
      if (room.glass) {
        const { left, right, sill, head } = room.glass
        const sign = room.inwardZ - room.inwardX
        uniforms.shopGlass.value.set(
          sign > 0 ? left : -right,
          sign > 0 ? right : -left,
          threshold + sill,
          threshold + head,
        )
        const interior = worldgen.buildings.interior
        uniforms.glassFade.value = active
          ? 1
          : 1 -
            T.MathUtils.smoothstep(
              Math.hypot(room.across(camera.position), room.inward(camera.position)),
              interior.window_distance_m - interior.open_distance_m,
              interior.window_distance_m,
            )
      }
    } else uniforms.portal.value.setScalar(0)

    this.sheltered =
      !!room?.inside ||
      !!shelter ||
      covered(site, camera.position) ||
      this.cover.covered(camera.position, this.fold.eyeDatum)
    const rainUniforms = this.effects.rain.material.uniforms
    if (shelter) rainUniforms.cover.value.fromArray(shelter)
    rainUniforms.coverHeight.value = shelter?.[4] ?? -1000
    if (room) {
      const { min, max } = room.block.box
      rainUniforms.cover.value.set(
        (min.x + max.x) / 2,
        (min.z + max.z) / 2,
        (max.x - min.x) / 2,
        (max.z - min.z) / 2,
      )
      rainUniforms.coverHeight.value = room.height + sidewalkTop
    }
    if (site) uniforms.refuge.value.copy(site.center)
    else uniforms.refuge.value.set(0, -1000, 0)
    rainUniforms.refuge.value.copy(uniforms.refuge.value)
    return room
  }

  /** Footstep splash, clock, facing and the player's torch. */
  private updatePlayerUniforms(game: Game, t: number, player: boolean) {
    const uniforms = this.city.uniforms
    const stepAge = game.time - game.lastStep
    uniforms.footfall.value.set(
      game.footprint.x,
      game.footprint.y,
      game.footprint.z,
      player && stepAge < 1 ? stepAge : -1,
    )
    uniforms.time.value = t
    uniforms.facing.value.copy(game.dir)
    uniforms.lightOn.value = Number(game.light && player)
    if (game.light)
      uniforms.torchOrigin.value
        .copy(this.camera.position)
        .addScaledVector(uniforms.facing.value, -tools.spotlight.offset_z)
  }

  /**
   * Sample the weather at the camera and apply it to fog, mist, rain and
   * wetness. Positions the mirror camera when the road reflection is needed.
   */
  private updateWeather(mode: Game['weatherMode'], t: number, wet: boolean, zoom = 1) {
    const camera = this.camera
    const uniforms = this.city.uniforms
    const weather = (this.weather = weatherAt(t, camera.position.x, camera.position.z, mode))

    uniforms.flash.value = this.lightning.sample(t) * weather.lightning
    // Open water thins the street haze and fog.
    const water = core.graphics.waterways
    const open =
      1 -
      T.MathUtils.smoothstep(bankDistance(camera.position.x, camera.position.z), 0, water.bank_fade)
    const air =
      this.fold.fogScale *
      T.MathUtils.lerp(1, water.open_air_density, open) *
      T.MathUtils.lerp(
        1,
        cityCombat.fog_scale,
        T.MathUtils.smoothstep(zoom, 1, cityCombat.zoom_min),
      )
    uniforms.streetHaze.value = core.graphics.street_haze_enabled
      ? scenery.street.street_haze * air
      : 0
    uniforms.interiorStrength.value = core.graphics.apartment_interiors
      ? scenery.interiors.interior_strength
      : 0
    uniforms.fogDensity.value = this.climate.fog * weather.fog * air
    uniforms.volumeDensity.value = this.climate.volume * weather.fog * air
    uniforms.mistDensity.value = core.graphics.ground_mist_enabled
      ? core.graphics.ground_mist_density * this.climate.mist * weather.fog * air
      : 0
    // Keep the built-in materials and air traffic in the same weather as the walls.
    this.sceneFog.color.copy(uniforms.fogTint.value)
    this.sceneFog.density = uniforms.fogDensity.value
    uniforms.baseWetness.value = this.city.wetness * weather.wet

    const rain = this.effects.rain
    rain.selectWeather(mode === 'Rain' || mode === 'Storm')
    const showRain =
      rain.visible &&
      core.weather.rain_enabled &&
      weather.rain > 0 &&
      rain.geometry.instanceCount > 0
    this.traffic.rain = showRain ? weather.rain : 0
    uniforms.rainFilm.value = this.traffic.rain
    uniforms.stratus.value.w =
      mode === 'Clear'
        ? 0
        : scenery.blocks.cloud_cover *
          (mode === 'Cloudy' || mode === 'Storm' ? core.weather.overcast_multiplier : weather.fog)
    uniforms.waterFlow.value = showRain ? scenery.blocks.runoff_strength * weather.rain : 0
    rain.material.uniforms.opacity.value = core.weather.rain_alpha * weather.rain

    // Map the strike's normalised sky position to a world direction.
    const azimuth = (this.lightning.x - 0.5) * Math.PI * 2,
      elevation = (this.lightning.y - 0.5) * Math.PI
    uniforms.stormDirection.value.set(
      Math.sin(azimuth) * Math.cos(elevation),
      Math.sin(elevation),
      -Math.cos(azimuth) * Math.cos(elevation),
    )
    rain.update(t, uniforms.flash.value, uniforms.resolution.value.y)
    const intensity = showRain
      ? rain.geometry.instanceCount /
        (Math.max(1, core.weather.rain_particle_count) * Math.max(1, core.weather.rain_intensity))
      : 0
    uniforms.rainContact.value
      .set(scenery.street.ripple_strength, scenery.street.splash_strength)
      .multiplyScalar(intensity * weather.rain)

    const [begin, end] = core.graphics.reflection_fade_altitude
    const reflect = wet && camera.position.y < end
    uniforms.mirrorFade.value = reflect
      ? 1 - T.MathUtils.smoothstep(camera.position.y, begin, end)
      : 0
    if (reflect) {
      // Reflect the camera about the road plane, keeping its view direction mirrored.
      this.mirror.copy(camera)
      this.mirror.position.y = 2 * worldgen.roads.road_height - camera.position.y
      camera.getWorldDirection(mirrorDirection)
      mirrorDirection.y *= -1
      this.mirror.lookAt(mirrorTarget.copy(this.mirror.position).add(mirrorDirection))
    }
    return { showRain, reflect }
  }

  /** Effects, traffic, crowds and lights that animate every frame, culled for both cameras. */
  private updateMovingScenery(
    game: Game,
    t: number,
    dt: number,
    screen: Screen,
    reflect: boolean,
    room: Room | undefined,
  ) {
    const eye = this.camera.position
    const lag = screen === 'tour' ? 0 : game.interpolationLag
    // Keep independent shadow casters on the original frustums. A shop
    // preview or open door cuts the wall depth pass, so omit blockers then.
    this.streetVolumes.update(
      this.camera,
      reflect ? this.mirror : undefined,
      room || this.fold.active ? undefined : game.world.near,
    )
    this.effects.draw(
      game,
      this.camera,
      t,
      dt,
      true,
      reflect ? this.mirror : undefined,
      this.traffic.transit.shuttles,
      lag,
      screen === 'tour',
      this.traffic.foot,
      this.streetVolumes,
    )
    const volumes = this.effects.fleet.visibility
    this.viaduct.filter(this.streetVolumes, eye)
    this.city.filterStreet(this.streetVolumes, eye)
    this.city.life.update(
      game.world,
      eye,
      this.effects.traffic.pool,
      t,
      volumes,
      this.streetVolumes,
    )
    this.pedestrians?.begin(
      eye,
      this.streetVolumes,
      core.weather.rain_enabled ? this.weather.rain : 0,
    )
    this.city.life.passengers(this.pedestrians, eye, t)
    this.city.nightlife.update(
      game.world,
      eye,
      t,
      this.traffic.time,
      this.pedestrians,
      this.traffic.foot,
      room,
      this.city.waterways.seats,
    )
    this.city.nightlife.updateCrew(this.city.life.stops, eye, t, this.pedestrians)
    this.motors.update(this.traffic, eye, game, lag, this.streetVolumes, this.pedestrians)
    this.skywalks.update(game, eye, volumes, this.pedestrians)
    if (this.pedestrians) courtResidents(this.pedestrians, game.world.courts, eye, game.time)
    this.pedestrians?.flush()
    this.city.craftLights.update(this.effects.flights, eye, this.traffic.cars)
  }

  /** Draw only the sampled part of the live reflection, after shared visibility and shadows. */
  private renderMirror() {
    const { ground, pavement, uniforms, mirror: target } = this.city
    const first = pavement.mirrorCoverage.firstRow(
      this.camera,
      target.height,
      uniforms.rainContact.value.x,
      core.graphics.waterways.wave_distortion,
    )
    if (first === target.height) return

    // Keep the viewport, texture coordinates and all mip sizes unchanged.
    target.scissorTest = first > 0
    target.scissor.set(0, first, target.width, target.height - first)
    const rain = this.effects.rain
    const rainVisible = rain.visible
    const groundVisible = ground.visible
    const tilesVisible = pavement.tiles.visible
    const previous = this.renderer.getRenderTarget()
    try {
      ground.visible = pavement.tiles.visible = rain.visible = false
      this.renderer.setRenderTarget(target)
      this.renderer.render(this.scene, this.mirror)
      uniforms.mirrorVP.value.multiplyMatrices(
        this.mirror.projectionMatrix,
        this.mirror.matrixWorldInverse,
      )
      uniforms.wet.value = uniforms.baseWetness.value * uniforms.mirrorFade.value
    } finally {
      ground.visible = groundVisible
      pavement.tiles.visible = tilesVisible
      rain.visible = rainVisible
      this.renderer.setRenderTarget(previous)
    }
  }

  /** Render the mirror and main passes, then the composer chain to the canvas. */
  private render(
    game: Game,
    t: number,
    dt: number,
    player: boolean,
    showRain: boolean,
    reflect: boolean,
  ) {
    const camera = this.camera
    const uniforms = this.city.uniforms
    const rain = this.effects.rain
    this.weatherVolume.update(game.world, this.fold.eyeDatum)
    this.city.skyMap.update(this.renderer, t)
    this.city.shadows.update(
      this.renderer,
      this.scene,
      camera.position,
      this.city.walls.instanceMatrix.version,
    )
    this.grade.uniforms.time.value = t
    this.grade.uniforms.speed.value = this.speedEffect(game, player)

    const rainVisible = rain.visible
    uniforms.wet.value = 0
    if (reflect && uniforms.baseWetness.value > 0) this.renderMirror()
    rain.visible = showRain
    // The main light volumes read the scene depth after MSAA resolve.
    const shafts = this.city.life.shafts
    const visible = shafts.visible
    shafts.visible = false
    // Only the mirror needs the single-sample cloud approximation.
    const cover = uniforms.stratus.value.w
    uniforms.stratus.value.w = 0
    try {
      this.antiAlias.render(this.renderer, this.scene, camera)
    } finally {
      uniforms.stratus.value.w = cover
      shafts.visible = visible
    }
    rain.visible = rainVisible
    this.powerEffects.update(this, game, player, this.pedestrians?.batches)

    this.weatherVolume.render(this.renderer, camera, this.antiAlias)

    // Fullscreen passes overwrite every pixel.
    const autoClear = this.renderer.autoClear
    this.renderer.autoClear = false
    try {
      this.composer.render(dt)
      if (player && game.range && game.range.tracking) {
        this.thread ??= new Thread()
        this.thread.draw(this.renderer, camera.aspect, game.range)
      }
    } finally {
      this.renderer.autoClear = autoClear
    }
    // Keep world-to-screen queries in the displayed field of view.
    camera.updateProjectionMatrix()
  }

  /** Speed-line strength from 0 to 1 for the grading pass. */
  private speedEffect(game: Game, player: boolean) {
    if (!core.graphics.speed_effects) return 0
    const max = physics.flight.speed * physics.flight.sprint_multiplier
    if (player && game.flight) return Math.min(1, game.velocity.length() / max)
    if (player && game.street.nitro)
      return (
        game.street.nitro *
        Math.min(1, (game.street.seat?.car.speed ?? 0) / roadTraffic.driving.top_speed_mps)
      )
    return 0
  }
}

// Share the same cached prop placements across frames of each session.
