/**
 * The streamed city: instanced tower walls, ground, water and sky, plus the
 * scenery batches that share the city's uniform table. Rebuilds the walls
 * when the loaded cells change and feeds shop and counter light pools.
 */

import * as T from 'three'

import { core, gameplay, scenery, worldgen } from '../core/config.ts'
import { CityCastings } from './city-castings.ts'
import { IndigoTowers } from './indigo-towers.ts'
import { podiumHeight } from './models/indigo-tower.ts'
import type { Block } from '../core/buildings.ts'
import { frontage, frontagePaletteSize } from '../core/frontage.ts'
import type { Game } from '../core/game.ts'
import { gradeStep, streetStep, streetElevation } from '../core/street-elevation.ts'
import { chunkSize } from '../core/roads.ts'
import { hash } from '../core/seed.ts'
import { shopPower } from '../core/shop-hours.ts'
import type { World } from '../core/world.ts'

import { Architecture, rollerShiftEdges } from './architecture.ts'
import { uploadInstances } from './batch.ts'
import {
  atmosphereShader,
  groundFragmentShader,
  litSurface,
  propShaders,
  skyFragmentShader,
  skyVertexShader,
  trimShaders,
  wallDepthFragmentShader,
  wallDepthVertexShader,
  wallFragmentShader,
  wallVertexShader,
} from './city-shaders.ts'
import { applySceneryUniforms, createCityUniforms } from './city-uniforms.ts'
import { CityLife } from './city-life.ts'
import { NightLine } from './corridor.ts'
import { CraftLights } from './craft-lights.ts'
import { Furnishings } from './furnishings.ts'
import { Moonport } from './moonport.ts'
import { Landmarks, crownRange } from './landmarks.ts'
import { recordBranch, recordPalettes } from './lettering.ts'
import { Nightlife } from './nightlife.ts'
import { ObjectLights } from './object-lights.ts'
import { Pavement, pavementVertex } from './pavement.ts'
import { castCityShadow, CityShadows } from './shadows.ts'
import { Signage } from './signage.ts'
import { distantCity, SkyMap } from './sky.ts'
import { Street } from './street.ts'
import type { CameraVolumes } from './visibility.ts'
import { groundSpan, Waterways } from './waterways.ts'
import { WindDebris } from './wind-debris.ts'

export { litSurface }

/** Instance capacity of the wall batch and its per-instance attributes. */
const wallCapacity = 6000

/** Each wall instance can suppress windows behind up to this many sign panels. */
const signSlots = 3

/** Number of building material variants. The facade word packs flags above it. */
const variantCount = worldgen.materials.building_variants.length

/** Radius in metres of the sky sphere. It must stay inside the camera far plane. */
const skyRadius = 1390

// Scratch objects for the wall rebuild.
const wallMatrix = new T.Matrix4()
const wallCenter = new T.Vector3()
const wallSize = new T.Vector3()
const wallColor = new T.Color()
const panelTint = new T.Color()

type Cells = World['cells']
type SceneryKey = keyof typeof scenery

/** Settings whose change must restream every wall and landmark. */
function restreamsWalls(section?: SceneryKey, key?: string) {
  return (
    !section ||
    section === 'visibility' ||
    section === 'facades' ||
    key === 'quarter_colors' ||
    key === 'crown_height' ||
    key === 'crown_span_fraction' ||
    key === 'square_lighting' ||
    (section === 'blocks' && !key)
  )
}

/** Settings that change the generated ledges, signs, stalls and other wall props. */
function rebuildsArchitecture(section?: SceneryKey, key?: string) {
  return (
    !section ||
    section === 'facades' ||
    (section === 'street' && (!key || key === 'clutter_chance')) ||
    (section === 'blocks' &&
      (!key ||
        [
          'quarter_colors',
          'garden_chance',
          'district_colors',
          'district_strength',
          'balcony_chance',
          'stall_chance',
          'masonry_detail',
        ].includes(key))) ||
    (section === 'interiors' && (!key || key === 'sign_chance')) ||
    (section === 'shops' &&
      (!key || key === 'bay_width' || key === 'canopy_colors' || key === 'min_retail_width'))
  )
}

/** Settings that change the placement or appearance of street furnishings. */
function refreshesFurnishings(section?: SceneryKey, key?: string) {
  return (
    !section ||
    section === 'model_scale' ||
    (section === 'blocks' && (!key || key === 'terrace_chance')) ||
    (section === 'street' && (!key || key === 'clutter_chance')) ||
    section === 'hologram' ||
    (section === 'visibility' && (!key || key === 'model_end' || key === 'model_step'))
  )
}

/** Owns the city's shared uniforms and every streamed scenery batch. */
export class City {
  /** The fragment prelude and uniform table that other render modules build on. */
  get atmosphere() {
    return { shader: atmosphereShader, uniforms: this.uniforms }
  }

  /** Base road wetness from 0 to 1, before weather scaling. */
  wetness = worldgen.wet_surface.wetness

  /** Low-resolution HDR target for the reflected city on wet roads. Resized by the view. */
  mirror = new T.WebGLRenderTarget(512, 288, {
    type: T.HalfFloatType,
    generateMipmaps: true,
    minFilter: T.LinearMipmapLinearFilter,
  })

  skyMap = new SkyMap()
  craftLights = new CraftLights()
  objectLights = new ObjectLights()

  // Separate light pools for shop displays here and for
  // street counters and workshops in `counters`.
  private displays = new ObjectLights()

  // Spill colours by display tile. Tile 2 (records) uses the branch palette instead.
  private displayColors = [0xff8038, 0x50caff, 0xff3288, 0, 0x46ffd0].map((hex) => new T.Color(hex))

  private recordColors = recordPalettes.map((order) => {
    const base = this.displayColors[2]
    const [r, g, b] = Array.from(order, (channel) => base[channel as 'r' | 'g' | 'b'])
    return new T.Color(r, g, b)
  })

  private counters = new ObjectLights()
  private counterTint = new T.Color()
  private debris: WindDebris
  shadows = new CityShadows()

  readonly textureManager = new T.LoadingManager()

  /** Resolves once every texture requested through `textureManager` has loaded. */
  readonly texturesReady = new Promise<void>((resolve) => {
    this.textureManager.onLoad = () => resolve()
  })

  private textures = new T.TextureLoader(this.textureManager)

  /** The shared uniform table. Waterways add their own entries in the constructor. */
  uniforms = createCityUniforms({
    textures: this.textures,
    mirror: this.mirror,
    skyMap: this.skyMap,
    shadows: this.shadows,
    craftLights: this.craftLights,
    objectLights: this.objectLights,
    displays: this.displays,
    counters: this.counters,
  })

  private groundCorners = new T.InstancedBufferAttribute(new Float32Array(wallCapacity * 4), 4)
  /** Per-wall seed halves, lit fraction and packed material/flag word. */
  facade = new T.InstancedBufferAttribute(new Float32Array(wallCapacity * 4), 4)

  /** Light spill from each panel. The spare fourth channel of tint0 holds the terrace datum. */
  panelTints = Array.from({ length: signSlots }, (_, i) => {
    const size = i === 0 ? 4 : 3
    return new T.InstancedBufferAttribute(new Float32Array(wallCapacity * size), size)
  })

  /** Sign panel centre and signed half extents. The signs encode face normal and axis. */
  blockers = Array.from(
    { length: signSlots },
    () => new T.InstancedBufferAttribute(new Float32Array(wallCapacity * 4), 4),
  )

  walls = new T.InstancedMesh(
    new T.BoxGeometry(),
    new T.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: wallVertexShader,
      fragmentShader: wallFragmentShader,
    }),
    wallCapacity,
  )

  // One cheap depth draw rejects hidden facades before window and shop
  // shading. Share the full instance stream, without a second shadow draw.
  private wallDepth = new T.InstancedMesh(
    this.walls.geometry,
    new T.ShaderMaterial({
      colorWrite: false,
      uniforms: {
        portal: this.uniforms.portal,
        portalY: this.uniforms.portalY,
        shopGlass: this.uniforms.shopGlass,
        glassFade: this.uniforms.glassFade,
      },
      vertexShader: wallDepthVertexShader,
      fragmentShader: wallDepthFragmentShader,
    }),
    0,
  )

  // Ledges and pipes share the facade's scattering, particularly during a flash.
  private architecture: Architecture

  /** Shop canopies and projecting balconies before camera culling. */
  get roofs() {
    return this.architecture.parts.roofs
  }
  corridor: NightLine
  nightlife: Nightlife

  get stalls() {
    return this.architecture.stalls
  }

  /** Nearby apartment windows for the spatial mix. */
  get homes() {
    return this.architecture.parts.homes
  }

  get records() {
    return this.architecture.records
  }

  get vents() {
    return this.architecture.vents
  }

  get props() {
    return this.architecture.mesh
  }

  private propMaterial = new T.ShaderMaterial({ uniforms: this.uniforms, ...propShaders() })
  furnishings: Furnishings
  street: Street
  signage: Signage
  pavement: Pavement
  life: CityLife
  private port: Moonport
  private landmarks: Landmarks
  private castings: CityCastings
  private indigo: IndigoTowers
  readonly waterways: Waterways
  ground: T.Mesh<T.PlaneGeometry, T.ShaderMaterial>
  private flatGround = roadPlane(gradeStep)
  private curvedGround?: T.PlaneGeometry
  private water: T.Mesh<T.PlaneGeometry, T.ShaderMaterial>

  /** Subdivide distant terrain during a Fold so road and water follow the same arc. */
  foldGround(active: boolean) {
    if (active && !this.curvedGround) {
      // At least 16 segments per radian through the bend.
      const segments = Math.min(512, Math.ceil((16 * groundSpan) / gameplay.powers.fold_radius_m))
      this.curvedGround = roadPlane(Math.min(gradeStep, groundSpan / segments))
    }
    this.ground.geometry = this.water.geometry = active ? this.curvedGround! : this.flatGround
  }
  sky: T.Mesh

  /** The cell map the walls were last built from. Clear it to force a rebuild. */
  builtCells?: Cells

  /** Number of climbed roofs when the window activation channel was last written. */
  climbedCount = -1

  // Block ID for each wall instance, used to light climbed towers.
  private wallIds: string[] = []
  private wallBounds = new T.Box3()

  constructor(scene: T.Scene) {
    this.walls.geometry.setAttribute('groundCorners', this.groundCorners)
    this.walls.geometry.setAttribute('facade', this.facade)
    this.panelTints.forEach((tints, i) => this.walls.geometry.setAttribute('tint' + i, tints))
    this.blockers.forEach((panels, i) => this.walls.geometry.setAttribute('panel' + i, panels))
    this.sky = new T.Mesh(
      new T.SphereGeometry(skyRadius, 32, 20),
      new T.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: skyVertexShader,
        fragmentShader: skyFragmentShader,
        side: T.BackSide,
      }),
    )

    // Ground, pavement and water share one shader, specialised by defines.
    const ground = {
      uniforms: this.uniforms,
      vertexShader: pavementVertex,
      fragmentShader: groundFragmentShader,
    }
    this.pavement = new Pavement(
      scene,
      new T.ShaderMaterial({ ...ground, defines: { SIDEWALK: 1 } }),
      this.textures,
    )
    this.waterways = new Waterways(
      scene,
      atmosphereShader,
      this.uniforms,
      this.pavement.tiles,
      groundFragmentShader,
    )
    Object.assign(this.uniforms, this.waterways.uniforms)

    // Shorter triangles keep interpolated pavement coordinates stable at grazing angles.
    this.ground = new T.Mesh(this.flatGround, new T.ShaderMaterial(ground))

    // The rotated ground's local Z is world height. Draw water last so
    // opaque streets mask it and both planes leave the mirror together.
    const water = (this.water = new T.Mesh(
      this.ground.geometry,
      new T.ShaderMaterial({ ...ground, defines: { WATER: 1 } }),
    ))
    water.name = 'Rivers and canals'
    water.position.z = -worldgen.waterways.water_drop_m
    water.renderOrder = 2
    this.ground.add(water)

    // Scene add order is draw order within a render order. Keep this sequence.
    this.life = new CityLife(scene, litSurface, this.uniforms, this.shadows)
    this.port = new Moonport(scene, atmosphereShader, this.uniforms, crownRange)
    this.landmarks = new Landmarks(scene, atmosphereShader, this.uniforms, this.shadows)
    this.castings = new CityCastings(scene, this.uniforms)
    this.indigo = new IndigoTowers(scene, this.uniforms)
    this.furnishings = new Furnishings(
      scene,
      this.uniforms,
      litSurface,
      this.texturesReady,
      this.shadows,
    )
    this.debris = new WindDebris(scene, this.uniforms, litSurface)
    this.street = new Street(scene, this.uniforms, atmosphereShader, this.shadows)
    this.signage = new Signage(scene, this.uniforms, atmosphereShader)
    scene.add(distantCity(atmosphereShader, this.uniforms))
    this.sky.renderOrder = 3
    this.ground.renderOrder = 1
    this.ground.rotation.x = -Math.PI / 2
    castCityShadow(this.walls)
    this.wallDepth.instanceMatrix = this.walls.instanceMatrix
    this.wallDepth.frustumCulled = false
    this.wallDepth.renderOrder = -2
    // Let opaque props cover the prepass before shading the remaining windows
    // and shops, in both the main view and the pavement reflection.
    this.walls.renderOrder = 1
    this.walls.add(this.wallDepth)
    this.furnishings.ready.then(
      () => this.shadows.invalidate(),
      () => this.shadows.invalidate(),
    )
    scene.add(this.walls, this.sky, this.ground)

    const trim = new T.ShaderMaterial({
      uniforms: this.uniforms,
      vertexColors: true,
      ...trimShaders(),
    })
    this.architecture = new Architecture(scene, this.propMaterial, trim)
    this.corridor = new NightLine(scene, this.uniforms, atmosphereShader)
    this.nightlife = new Nightlife(scene, this.uniforms, atmosphereShader, this.textures)
  }

  /**
   * Apply a scenery-editor change. `section` and `key` name the edited
   * setting; omit both to refresh everything.
   */
  refreshScenery(section?: SceneryKey, key?: string) {
    this.shadows.invalidate()
    if (!section || section === 'blocks' || section === 'street' || section === 'visibility')
      this.nightlife.invalidate()
    if (!section || section === 'blocks' || section === 'visibility') this.corridor.invalidate()
    this.life.invalidate()
    if (!section || section === 'islands' || section === 'visibility')
      this.waterways.refreshIslands()
    if (restreamsWalls(section, key)) this.builtCells = undefined
    if (!section || section === 'indigo_tower' || section === 'visibility') {
      this.indigo.finish()
      this.builtCells = undefined
    }
    applySceneryUniforms(this.uniforms, !section || section === 'interiors')
    if (rebuildsArchitecture(section, key)) this.architecture.invalidate(true)
    else if (section === 'visibility' && key !== 'fade_start_fraction')
      this.architecture.invalidate(false)
    if (refreshesFurnishings(section, key)) this.furnishings.refreshScenery()
  }

  /** Compile out disabled features on the two largest surfaces. Use the setting
   * for reflections so crossing the altitude cutoff never recompiles shaders. */
  configureSurfaces(reflections: boolean) {
    const simple =
      !reflections && !core.graphics.ground_mist_enabled && !core.graphics.city_shadows.enabled
    const walls = this.walls.material
    if (simple === !!walls.defines.NO_MIST_SHADOWS_OR_MIRROR) return
    const ground = this.ground.material
    if (simple) {
      walls.defines.NO_MIST_SHADOWS_OR_MIRROR = ground.defines.NO_MIST_SHADOWS_OR_MIRROR = 1
    } else {
      delete walls.defines.NO_MIST_SHADOWS_OR_MIRROR
      delete ground.defines.NO_MIST_SHADOWS_OR_MIRROR
    }
    walls.needsUpdate = ground.needsUpdate = true
  }

  /** Cull the static batches against the main and reflected view volumes. */
  filterStreet(view: CameraVolumes, eye: T.Vector3) {
    // Looking up in flight can put the whole skyline outside the view.
    // Leave the separate shadow layer active even then.
    this.wallDepth.visible = view.intersectsBox(this.wallBounds)
    if (this.wallDepth.visible) this.walls.layers.enable(0)
    else this.walls.layers.disable(0)
    this.landmarks.visible.filter(view, eye)
    this.landmarks.visiblePaving.filter(view, eye, scenery.visibility.facade_end)
    this.furnishings.filter(view, eye)
    this.architecture.parts.filter(view, eye)
    this.port.filter(view, eye)
    this.castings.filter(view)
    this.indigo.filter(view)
    this.waterways.filter(view, eye)
    this.street.visibleLamps.filter(view, eye)
    this.street.visibleCovers.filter(view, eye)
  }

  /**
   * Per-frame update from the physical eye. `time` in seconds drives the
   * shop and workshop light schedules. Walls rebuild only when the loaded
   * cells change.
   */
  update(
    game: Game,
    eye: T.Vector3,
    time = game.time,
    entrances = game.street.traffic.foot.entrances,
  ) {
    this.uniforms.detailEye.value.copy(eye)
    this.port.update(game.world.ports, game.time)
    this.port.courts.update(game.world.ways, game.world.courts, game.world.skyLinks, eye, game.time)
    this.debris.update(eye)
    this.architecture.update(game.world, eye, entrances)
    const cafe = this.architecture.parts.cafe
    const front = this.uniforms.cafeFront.value
    if (cafe) {
      const end = this.uniforms.frameEnd.value
      const fade =
        1 -
        T.MathUtils.smoothstep(
          cafe.distanceTo(eye),
          end * scenery.visibility.fade_start_fraction,
          end,
        )
      front.set(cafe.x, cafe.y, cafe.z, fade)
    } else front.w = 0
    this.nightlife.setCounters(this.stalls, eye)
    this.updateDisplayLights(eye, time, game.world)
    this.updateCounterLights(eye, time)
    const { world, climbed } = game
    this.waterways.update(eye, game.time, world.lakes)
    if (this.builtCells === world.cells) {
      this.indigo.update(eye, climbed)
      this.refreshClimbedWindows(climbed)
      return
    }
    const winners = this.landmarks.update(world)
    this.signage.update(world.cells.values())
    this.builtCells = world.cells
    this.climbedCount = climbed.size
    this.rebuildWalls(world, climbed, winners)
    this.indigo.update(eye, climbed)
  }

  /** Light spill from lit shop displays, faded out towards the facade range. */
  private updateDisplayLights(eye: T.Vector3, time: number, world: World) {
    const { shops, street, visibility, interiors } = scenery
    this.displays.reset(eye)
    const clock = (time / scenery.blocks.night_cycle_seconds) % 1
    const end = visibility.facade_end
    for (const { p, tile, branch, closure, power } of this.architecture.displays) {
      const distance = p.distanceTo(eye)
      if (distance >= end) continue
      const fade = 1 - T.MathUtils.smoothstep(distance, end * visibility.fade_start_fraction, end)
      const brightness = T.MathUtils.lerp(shops.min_brightness, shops.max_brightness, power)
      this.displays.add(
        p,
        tile === 2 ? this.recordColors[branch] : this.displayColors[tile],
        // 3.2 calibrates the spill against the shader's display light falloff.
        3.2 *
          street.shop_spill *
          brightness *
          shopPower(closure, clock) *
          fade *
          interiors.sign_brightness,
        shops.bay_width,
      )
    }
    this.castings.update(
      world.courts,
      this.architecture.parts,
      eye,
      this.displays,
      this.displayColors[0],
    )
    this.port.courts.marketLights(this.displays, this.displayColors[0])
    this.displays.finish()
  }

  /** Warm light from street counters and from workshops during their shifts. */
  private updateCounterLights(eye: T.Vector3, time: number) {
    const { counter_light, counter_light_range, district_colors } = scenery.blocks
    const end = scenery.visibility.facade_end
    const fadeStart = end * scenery.visibility.fade_start_fraction
    this.counters.reset(eye)
    this.counterTint.set(district_colors[0])
    for (const position of this.stalls) {
      const fade = 1 - T.MathUtils.smoothstep(eye.distanceTo(position), fadeStart, end)
      this.counters.add(position, this.counterTint, counter_light * fade, counter_light_range)
    }

    // Each workshop ramps up, works and winds down within its own event cycle.
    const [start, open, closing, shut] = rollerShiftEdges
    for (const { p, phase, kind } of this.architecture.workshops) {
      if (eye.distanceToSquared(p) > end ** 2) continue
      const local = (time / scenery.after_dark.event_cycle_seconds + phase) % 1
      if (local >= shut) continue
      const fraction =
        T.MathUtils.smoothstep(local, start, open) *
        (1 - T.MathUtils.smoothstep(local, closing, shut))
      this.counterTint.set(district_colors[kind === 1 ? 1 : 0])
      const fade = 1 - T.MathUtils.smoothstep(eye.distanceTo(p), fadeStart, end)
      this.counters.add(p, this.counterTint, counter_light * fraction * fade, counter_light_range)
    }
    this.counters.finish()
  }

  /** A newly reached roof changes only its window activation channel. */
  private refreshClimbedWindows(climbed: Set<string>) {
    if (this.climbedCount === climbed.size) return
    this.climbedCount = climbed.size
    const colors = this.walls.instanceColor!
    for (let i = 0; i < this.walls.count; i++) {
      const active = Number(climbed.has(this.wallIds[i]))
      if (colors.getY(i) === active) continue
      colors.setY(i, active)
      colors.addUpdateRange(i * 3 + 1, 1)
      colors.needsUpdate = true
    }
  }

  /** Refill the wall instances from the loaded cells, nearest cells first. */
  private rebuildWalls(
    world: World,
    climbed: Set<string>,
    winners: ReturnType<Landmarks['update']>,
  ) {
    const centerX = (world.center.x + 0.5) * chunkSize,
      centerZ = (world.center.z + 0.5) * chunkSize
    let count = 0

    // Submit nearby opaque walls first so depth testing rejects hidden facades.
    const cellDistance = ({ i, j }: { i: number; j: number }) =>
      (i - world.center.x) ** 2 + (j - world.center.z) ** 2
    const cells = Array.from(world.cells.values()).sort((a, b) => cellDistance(a) - cellDistance(b))
    this.wallBounds.makeEmpty()
    for (const cell of cells) {
      // Upper sections share the frontage plan of the street-level block below them.
      // One broad, tall section per cell gets a communal dining room.
      let dining
      let largest = 0
      for (const section of cell.blocks) {
        if (section.roof) continue
        const { min, max } = section.box
        const area = (max.y - min.y) * Math.min(max.x - min.x, max.z - min.z)
        if (area > largest) {
          dining = section
          largest = area
        }
      }
      let streetBlock = cell.blocks[0]
      for (const [index, block] of cell.blocks.entries()) {
        if (block.box.min.y === 0) streetBlock = block
        const plan = frontage(streetBlock)
        const { box: bounds, id, seed, roof, lit, panels } = block
        if (block.indigo) {
          this.indigo.retain(block, cell.blocks[index + 1])
          if (bounds.min.y > 0) continue
        }
        // Material is the remainder. Pack the crown, housing, service face
        // and shop palettes below the dining and loggia flags. The upper
        // six bits carry the block glaze and the public boulevard faces.
        let flags =
          (plan.boulevardMask << 17) |
          ((plan.streetBlock >>> 30) << 15) |
          (Number(!!block.gallery) << 14) |
          (Number(block === dining) << 13) |
          Number(winners.has(block)) |
          (Number(plan.apartments) << 1) |
          ((plan.service + 1) << 2)
        if (bounds.min.y === 0)
          for (let face = 0; face < 4; face++)
            flags |= recordBranch(face, seed, plan.streetMask) << (5 + 2 * face)
        this.wallBounds.union(bounds)
        const tint = (seed & 65535) / 65535
        this.facade.setXYZW(
          count,
          seed & 65535,
          seed >>> 16,
          roof ? -1 : lit,
          ((hash(plan.streetBlock, 0) >>> 8) % variantCount) + flags * variantCount,
        )
        this.writeSignPanels(count, panels)
        bounds.getSize(wallSize)
        bounds.getCenter(wallCenter)
        // Keep the original shop UVs, door cutout and shadow depth in the podium.
        if (block.indigo) {
          wallSize.y = podiumHeight
          wallCenter.y = podiumHeight * 0.5
        }
        // The depth and colour passes share the plinth corners and storey datum.
        const { min, max } = streetBlock.box
        this.groundCorners.setXYZW(
          count,
          streetElevation(min.x, min.z),
          streetElevation(max.x, min.z),
          streetElevation(min.x, max.z),
          streetElevation(max.x, max.z),
        )
        this.panelTints[0].setW(count, streetElevation((min.x + max.x) / 2, (min.z + max.z) / 2))
        this.wallIds[count] = id
        this.walls.setMatrixAt(
          count,
          wallMatrix.makeScale(wallSize.x, wallSize.y, wallSize.z).setPosition(wallCenter),
        )
        // Store the anchor face and atlas tile above the district palette. Zero keeps legacy bays.
        const anchor =
          bounds.min.y === 0 && plan.anchorTile >= 0 ? 1 + plan.front + 4 * plan.anchorTile : 0
        this.walls.setColorAt(
          count++,
          wallColor.setRGB(
            tint,
            climbed.has(id) ? 1 : 0,
            anchor * frontagePaletteSize +
              plan.quarter * 3 +
              plan.area +
              Math.min(0.999, (tint * 3.1) % 1),
          ),
        )
      }
    }
    this.indigo.finish()
    for (const attribute of [this.facade, this.groundCorners, ...this.panelTints, ...this.blockers])
      uploadInstances(attribute, count)
    this.pavement.update(world, centerX, centerZ)
    this.street.update(world.cells.values(), centerX, centerZ)
    this.wallDepth.count = this.walls.count = count
    uploadInstances(this.walls.instanceMatrix, count)
    uploadInstances(this.walls.instanceColor!, count)
    this.walls.frustumCulled = false
  }

  /**
   * Write up to three sign panels for wall instance `index`. The signs of the
   * two half extents encode the face normal and axis. Zero extents skip a slot
   * before its tint is read, so an unused tint can be left stale.
   */
  private writeSignPanels(index: number, panels: Block['panels']) {
    for (let i = 0; i < signSlots; i++) {
      const panel = panels?.[i]
      if (!panel) {
        this.blockers[i].setXYZW(index, 0, 0, 0, 0)
        continue
      }
      panelTint.set(panel.color).multiplyScalar(0.006 * panel.intensity)
      this.panelTints[i].setXYZ(index, panelTint.r, panelTint.g, panelTint.b)
      const side = Math.abs(panel.angle) === Math.PI / 2
      const positive = panel.angle === 0 || panel.angle === Math.PI / 2
      this.blockers[i].setXYZW(
        index,
        side ? panel.z : panel.x,
        panel.y,
        panel.w * (positive ? 0.5 : -0.5),
        panel.h * (side ? -0.5 : 0.5),
      )
    }
  }
}

// Resolve the full street profile in the surrounding chunks without drawing
// a million quads to the horizon. Both axes share boundary vertices.
function roadPlane(farStep: number) {
  const reach = 2 * chunkSize
  const near = reach / streetStep
  const far = Math.ceil((groundSpan / 2 - reach) / farStep)
  const half = near + far
  const plane = new T.PlaneGeometry(groundSpan, groundSpan, 2 * half, 2 * half)
  const position = plane.attributes.position
  function coordinate(i: number) {
    if (Math.abs(i) <= near) return i * streetStep
    return Math.sign(i) * (reach + ((Math.abs(i) - near) * (groundSpan / 2 - reach)) / far)
  }
  for (let i = 0; i < position.count; i++)
    position.setXY(
      i,
      coordinate((i % (2 * half + 1)) - half),
      coordinate(half - Math.floor(i / (2 * half + 1))),
    )
  return plane
}
