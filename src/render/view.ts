/**
 * The top-level renderer. Places the camera for each mode, drives the city,
 * weather and traffic batches from the game state, renders the wet-road
 * mirror and runs the HDR composer (anti-aliasing, bloom, tone mapping, grade).
 */

import * as T from 'three'
import { courtCover } from '../core/sky-courts.ts'
import { courtResidents } from './court-residents.ts'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'

import {
  beacons,
  blacklist,
  blueHour,
  core,
  gameplay,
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
import { covered, nearestRefuge } from '../core/refuges.ts'
import { bankDistance } from '../core/waterways.ts'

import { HdrOutput } from './hdr-output.ts'
import { AntiAlias } from './antialias.ts'
import { City, litSurface } from './city.ts'
import { Effects } from './effects.ts'
import { InteriorView } from './interior.ts'
import { Mist } from './mist.ts'
import { platformRoof } from './motor-models.ts'
import { Motors } from './motors.ts'
import { Thread, followRound } from './models/thread.ts'
import { DuelView } from './models/counter-sniper.ts'
import type { Terrace } from './models/terrace.ts'
import { Pedestrians } from './pedestrians.ts'
import { gradingPass, setPreset } from './presets.ts'
import { SkywalkView } from './skywalks.ts'
import { Tour } from './tour.ts'
import { Viaduct } from './viaduct.ts'
import { CameraVolumes } from './visibility.ts'
import { weatherAt } from './weather.ts'
import { SceneBloom } from './scene-bloom.ts'
import bloomFragment from './shaders/bloom.glsl?raw'

const V = T.Vector3

/** Bloom tint spread for each blur level, from the sharp core outwards. */
const halationProfile = [0, 0.62, 1, 0.57, 0.14]

/** Half-depth in metres of the doorway cut, measured across the facade plane. */
const doorwayCutHalfDepth = 0.018

/** Camera height in metres above the flyby path. */
const flybyCameraLift = 2

/** Look-ahead along the flyby curve, as a fraction of its length. */
const flybyLookAhead = 0.04

/** Distance in metres to the prism camera's look target along the beam. */
const prismLookDistance = 50

// Scratch vectors for per-frame camera work.
const backward = new V()
const mirrorDirection = new V()
const mirrorTarget = new V()

type Screen = 'tour' | 'game'

/** Owns the renderer, scene, camera and every render subsystem. */
export class View {
  lightning = new Lightning()

  /** Preset fog multipliers, before weather and open-water scaling. */
  climate = { fog: 0, volume: 0 }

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
  grade = gradingPass()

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
  private readonly rivals: DuelView[] = []
  private terrace?: Terrace
  private preparingTerrace?: Promise<void>

  /** Defer the three skinned characters until the player opens the briefing. */
  prepareTerrace() {
    return (this.preparingTerrace ??= import('./models/terrace.ts')
      .then(async ({ Terrace }) => {
        this.terrace = await Terrace.load()
        this.terrace.visible = false
        this.scene.add(this.terrace)
      })
      .catch((error) => {
        this.preparingTerrace = undefined
        throw error
      }))
  }
  private thread?: Thread
  private following = false
  readonly courierReady: Promise<void>

  /** The flyby spline built from `flybyPath`. */
  flybyCurve?: T.CatmullRomCurve3

  flybyPath?: T.Vector3[]
  private playerView?: Game

  // Blend from the previous camera pose when the prism point of view changes.
  private prism?: Game['viewPrism']
  private blendStart = -Infinity
  private blendPosition = new V()
  private blendRotation = new T.Quaternion()

  /** True when the camera is under a roof, canopy or refuge this frame. */
  sheltered = false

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
      const spread = core.graphics.halation_strength * halationProfile[i]
      tint.set(1 + spread, 1 - 0.14 * spread, 1 - 0.29 * spread)
    })

    // All composer passes are fullscreen. Scene depth stays in the AA target.
    this.composer.renderTarget1.depthBuffer = this.composer.renderTarget2.depthBuffer = false
    this.composer.addPass(new HdrOutput(this.antiAlias, this.bloom, this.grade))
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
    const player = screen === 'game' && !game.flyby
    if (!player || this.playerView !== game) this.blendStart = -Infinity
    else if (this.prism !== game.viewPrism) {
      this.blendStart = game.time
      this.blendPosition.copy(camera.position)
      this.blendRotation.copy(camera.quaternion)
    }
    if (this.playerView !== (player ? game : undefined)) this.antiAlias.reset()
    this.playerView = player ? game : undefined
    this.prism = game.viewPrism
    camera.fov = physics.flight.base_fov
    const { showRain, reflect } = this.populate(game, dt, t, screen, wet)
    this.render(game, t, dt, player, showRain, reflect)
  }

  /** Update the camera, uniforms and every batch for this frame, in dependency order. */
  private populate(game: Game, dt: number, t: number, screen: Screen, wet: boolean) {
    const camera = this.camera
    const player = screen === 'game' && !game.flyby
    const tracking = !!(player && (game.range?.tracking || game.range?.replay))
    if (tracking !== this.following) {
      this.antiAlias.reset()
      this.following = tracking
      if (!tracking) game.world.update(game.position)
    }
    this.placeCamera(game, dt, screen)
    this.blendFromPreviousView(game)
    this.updateProjection()

    if (screen !== 'game' || game.flyby || tracking) game.world.update(camera.position)
    this.traffic = screen === 'tour' ? this.tourTraffic : game.street.traffic
    this.traffic.world = game.world
    if (screen === 'tour') this.traffic.tick(dt, camera.position)
    else if (!this.traffic.cars.length) this.traffic.stream(game.position)
    this.traffic.cityOffset = t - this.traffic.time
    this.city.configureSurfaces(wet)
    this.city.update(game, camera.position, t)
    this.updateStopRoof()
    this.viaduct.update(game.world)
    if (screen === 'game') game.railTime = t
    this.city.corridor.update(camera.position, t)
    this.city.furnishings.update(
      game.world,
      camera.position,
      game.range?.deployment?.reservedRoofs ?? (game.range?.surveillance ? watchRoofs : undefined),
    )
    this.mist.update(
      camera.position,
      t,
      game.world,
      this.city.vents,
      this.city.furnishings.coolingOutlets,
      this.city.stalls,
    )
    this.city.sky.position.copy(camera.position)
    this.city.ground.position.set(camera.position.x, worldgen.roads.road_height, camera.position.z)

    const room = this.updateShelter(game, player)
    this.updatePlayerUniforms(game, t, player)
    const { showRain, reflect } = this.updateWeather(
      t,
      wet,
      tracking ? blacklist.zoom_min : player ? game.range?.zoom : undefined,
    )
    this.updateTimeLens(game, player, showRain)
    this.updateMovingScenery(game, t, dt, screen, reflect, room)
    return { showRain, reflect }
  }

  /** Position and orient the camera for the tour, flyby, bird, prism or first-person view. */
  private placeCamera(game: Game, dt: number, screen: Screen) {
    const camera = this.camera
    if (screen === 'tour') {
      this.tour.move(camera, dt)
    } else if (game.flyby) {
      if (this.flybyPath !== game.flyby) {
        this.flybyPath = game.flyby
        this.flybyCurve = new T.CatmullRomCurve3(this.flybyPath)
      }
      const curve = this.flybyCurve!
      game.progress = Math.min(
        1,
        game.progress + (dt * gameplay.flyby_camera.base_speed) / curve.getLength(),
      )
      camera.position.copy(curve.getPointAt(game.progress))
      camera.position.y += flybyCameraLift
      camera.lookAt(curve.getPointAt(Math.min(1, game.progress + flybyLookAhead)))
      if (game.progress >= 1) game.flyby = undefined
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
    } else if (game.range?.replay) {
      followRound(camera, game.range.replay, game.interpolationLag)
    } else if (game.range?.tracking) {
      followRound(camera, game.range, game.interpolationLag)
    } else if (game.viewPrism) {
      this.placePrismCamera(game, game.viewPrism)
    } else {
      camera.position.copy(game.eye).addScaledVector(game.renderOffset, game.interpolationLag)
      if (!game.range?.aiming) camera.position.y += game.walkOffset
      camera.rotation.set(game.pitch + (game.range?.recoil ?? 0), game.yaw, 0, 'YXZ')
      camera.fov = game.camera.fov
      if (game.range)
        camera.fov = T.MathUtils.radToDeg(
          2 * Math.atan(Math.tan(T.MathUtils.degToRad(camera.fov) / 2) / game.range.zoom),
        )
      // A short lens pull settles the view after the cut back to the rooftop.
      if (game.range?.returnTime) {
        const recoil = game.range.returnTime / blacklist.thread_return_s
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
        const age = (traffic.time - event.time) / blacklist.impact_s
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
      this.camera.rotateX(blacklist.recoil_rad * 4 * Math.tanh(kick))
      this.camera.rotateZ(blacklist.recoil_rad * 2 * Math.tanh(roll))
    }
  }

  /** Update both physical rain and display-space refraction from the same active shot. */
  private updateTimeLens(game: Game, player: boolean, showRain: boolean) {
    const range = player ? game.range : undefined
    const ride = range?.tracking || !!range?.replay
    const shot = range?.replay ?? range
    const pulse =
      range && shot
        ? ride
          ? 1 - T.MathUtils.smoothstep(shot.rideTime, 0, blacklist.thread_entry_s)
          : range.returnTime / blacklist.thread_return_s
        : 0
    const grade = this.grade.uniforms
    const focus = range?.focus ?? 0
    const surge = range?.overclock && !ride ? focus * (1 - focus) * 2 : 0
    grade.nightVision.value = !!range?.aiming && game.tool === 'Binoculars'
    // The flash decays twice as fast as recoil on the real clock.
    grade.muzzleFlash.value = range && !ride ? (range.recoil / blacklist.recoil_rad) ** 2 : 0
    grade.dilation.value.set(
      focus,
      ride ? 1 : 0,
      Math.max(surge, pulse),
      ride && shot ? shot.rideTime : 0,
    )
    const displaced = range && core.graphics.bullet_rain_effects && showRain
    grade.optics.value.set(this.camera.aspect, displaced ? this.weather.rain : 0)
    const rain = this.effects.rain.material.uniforms
    rain.slow.value = ride ? 1 : (range?.focus ?? 0)
    if (shot && ride && displaced)
      rain.wake.value.set(
        shot.projectile.x,
        shot.projectile.y,
        shot.projectile.z,
        blacklist.thread_wake_m,
      )
    else rain.wake.value.w = 0
  }

  /** Look along the beam from behind a prism, stopping short of walls. */
  private placePrismCamera(game: Game, pov: NonNullable<Game['viewPrism']>) {
    const camera = this.camera
    if (game.range?.deployment) {
      camera.position.copy(pov.p)
      camera.lookAt(game.eye.add(pov.dir))
      camera.fov = game.prismFov
      return
    }
    const index = game.beam.indexOf(pov.p)
    const next = index >= 0 ? game.beam[index + 1] : undefined
    const direction =
      next && game.prisms.some((prism) => prism.p === next)
        ? next.clone().sub(pov.p).normalize()
        : game.dir
    const offset = direction.clone().multiplyScalar(-beacons.prism.pov_camera_offset)
    offset.y += beacons.prism.pov_camera_vertical_offset
    const origin = game.eye,
      back = game.world.hit(origin, offset.clone().normalize(), offset.length())
    camera.position.lerpVectors(
      origin,
      back,
      back.distanceTo(origin) < offset.length() - 0.001 ? 0.96 : 1,
    )
    const target = origin.addScaledVector(direction, prismLookDistance)
    // Avoid a degenerate lookAt when the beam is nearly vertical.
    if (Math.abs(target.y - camera.position.y) > 0.99 * target.distanceTo(camera.position))
      camera.up.set(0, 0, -1)
    camera.lookAt(target)
    camera.up.set(0, 1, 0)
    camera.fov = game.prismFov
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
    camera.getWorldDirection(backward).negate()
    const desired = car.length + roadTraffic.driver_view_gap
    const hit = game.world.hit(camera.position, backward, desired)
    camera.position.addScaledVector(
      backward,
      Math.max(0, camera.position.distanceTo(hit) - physics.body.radius),
    )
  }

  /** Ease from the pose captured when the prism view changed. */
  private blendFromPreviousView(game: Game) {
    const elapsed = game.time - this.blendStart
    if (!(elapsed < beacons.prism.pov_transition_duration)) return
    const remaining = 1 - T.MathUtils.smoothstep(elapsed, 0, beacons.prism.pov_transition_duration)
    this.camera.position.lerp(this.blendPosition, remaining)
    this.camera.quaternion.slerp(this.blendRotation, remaining)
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

  /** Align the dry patch with the local -X offset of the closest platform canopy. */
  private updateStopRoof() {
    const eye = this.camera.position
    const roof = this.city.uniforms.stopRoof.value
    roof.set(0, 0, 0, 0)
    let nearest = Infinity
    for (const { kerb, lane } of this.traffic.transit.platforms) {
      const distance = kerb.distanceToSquared(eye)
      if (distance < nearest) {
        nearest = distance
        roof.set(
          kerb.x + platformRoof.x * lane.Z,
          kerb.z - platformRoof.x * lane.X,
          lane.Z,
          -lane.X,
        )
      }
    }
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
    this.interior.update(room)

    uniforms.glassFade.value = 0
    if (room) {
      uniforms.portal.value.set(
        room.door.x,
        room.door.z,
        room.inwardX ? doorwayCutHalfDepth : jamb,
        room.inwardZ ? doorwayCutHalfDepth : jamb,
      )
      uniforms.portalY.value.set(sidewalkTop, sidewalkTop + lintel)
      if (room.glass) {
        const { left, right, sill, head } = room.glass
        const sign = room.inwardZ - room.inwardX
        uniforms.shopGlass.value.set(
          sign > 0 ? left : -right,
          sign > 0 ? right : -left,
          sidewalkTop + sill,
          sidewalkTop + head,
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

    this.sheltered = !!room?.inside || !!shelter || covered(site, camera.position)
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
  private updateWeather(t: number, wet: boolean, zoom = 1) {
    const camera = this.camera
    const uniforms = this.city.uniforms
    const weather = (this.weather = weatherAt(t, camera.position.x, camera.position.z))

    uniforms.flash.value = this.lightning.sample(t) * weather.lightning
    // Open water thins the street haze and fog.
    const water = core.graphics.waterways
    const open =
      1 -
      T.MathUtils.smoothstep(bankDistance(camera.position.x, camera.position.z), 0, water.bank_fade)
    const air =
      T.MathUtils.lerp(1, water.open_air_density, open) *
      T.MathUtils.lerp(1, blacklist.fog_scale, T.MathUtils.smoothstep(zoom, 1, blacklist.zoom_min))
    uniforms.streetHaze.value = core.graphics.street_haze_enabled
      ? scenery.street.street_haze * air
      : 0
    uniforms.interiorStrength.value = core.graphics.apartment_interiors
      ? scenery.interiors.interior_strength
      : 0
    uniforms.fogDensity.value = this.climate.fog * weather.fog * air
    uniforms.volumeDensity.value = this.climate.volume * weather.fog * air
    uniforms.mistDensity.value = core.graphics.ground_mist_enabled
      ? core.graphics.ground_mist_density * weather.fog * air
      : 0
    // Keep the built-in materials and air traffic in the same weather as the walls.
    this.sceneFog.color.copy(uniforms.fogTint.value)
    this.sceneFog.density = uniforms.fogDensity.value
    uniforms.baseWetness.value = this.city.wetness * weather.wet

    const rain = this.effects.rain
    const showRain =
      rain.visible &&
      core.weather.rain_enabled &&
      weather.rain > 0 &&
      rain.geometry.instanceCount > 0
    this.traffic.rain = showRain ? weather.rain : 0
    uniforms.rainFilm.value = this.traffic.rain
    uniforms.stratus.value.w = scenery.blocks.cloud_cover * weather.fog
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
      room ? undefined : game.world.near,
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
    this.viaduct.filter(volumes, eye)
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
    )
    this.city.nightlife.updateCrew(this.city.life.stops, eye, t, this.pedestrians)
    this.motors.update(this.traffic, eye, game, lag, this.streetVolumes, this.pedestrians)
    this.skywalks.update(game, eye, volumes, this.pedestrians)
    if (this.pedestrians) courtResidents(this.pedestrians, game.world.courts, eye, game.time)
    for (const view of this.rivals) view.visible = false
    const watch = game.range?.surveillance ?? game.range?.deployment?.watch
    if (this.terrace) this.terrace.visible = !!watch
    if (watch) this.terrace?.update(watch, game.range?.deployment, eye, lag)
    const range = game.range
    if (range) {
      const count = range.duel ? 1 : (range.deployment?.snipers.length ?? 0)
      for (let i = 0; i < count; i++) {
        const rival = range.duel ?? range.deployment!.snipers[i]
        if (!this.rivals[i]) {
          // Training uses two rails and can follow a single-rail deployment.
          this.rivals[i] = new DuelView(rival.cover.length * (range.deployment ? 2 : 1))
          this.scene.add(this.rivals[i])
        }
        this.rivals[i].visible = true
        this.rivals[i].update(range, rival, this.camera)
      }
      if (!range.roaming && !count && !watch && !range.hit) this.pedestrians?.rangeTarget(range)
    }
    this.pedestrians?.flush()
    this.city.craftLights.update(this.effects.flights, eye, this.traffic.cars)
  }

  /** Draw only the sampled part of the live reflection, after shared visibility and shadows. */
  private renderMirror() {
    const { ground, pavement, walls, uniforms, mirror: target } = this.city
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
    const order = walls.renderOrder
    const rainVisible = rain.visible
    const groundVisible = ground.visible
    const tilesVisible = pavement.tiles.visible
    const previous = this.renderer.getRenderTarget()
    try {
      ground.visible = pavement.tiles.visible = rain.visible = false
      // The cheap wall depth pass stays first. Shade the facades after
      // opaque props have covered them, before the distant skyline and sky.
      walls.renderOrder = 1
      this.renderer.setRenderTarget(target)
      this.renderer.render(this.scene, this.mirror)
      uniforms.mirrorVP.value.multiplyMatrices(
        this.mirror.projectionMatrix,
        this.mirror.matrixWorldInverse,
      )
      uniforms.wet.value = uniforms.baseWetness.value * uniforms.mirrorFade.value
    } finally {
      walls.renderOrder = order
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
    this.antiAlias.illuminate(
      this.renderer,
      this.scene,
      camera,
      this.city.shadows,
      this.traffic.rain,
      game.range?.deployment?.drone && !game.range.deployment.drone.down
        ? game.range.deployment
        : undefined,
    )
    this.antiAlias.render(this.renderer, this.scene, camera)
    rain.visible = rainVisible

    // Fullscreen passes overwrite every pixel.
    const autoClear = this.renderer.autoClear
    this.renderer.autoClear = false
    try {
      this.composer.render(dt)
      if (player && game.range && (game.range.tracking || game.range.replay)) {
        this.thread ??= new Thread()
        this.thread.draw(this.renderer, camera.aspect, game.range.replay ?? game.range)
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
    if (game.flyby) return gameplay.flyby_camera.base_speed / max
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
const watchRoofs = new Set([blueHour.roof_id])
