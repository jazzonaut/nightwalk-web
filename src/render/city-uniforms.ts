/**
 * The city's shared uniform table. Walls, ground, props and most streamed
 * batches bind these same objects, so one update reaches every material.
 */

import * as T from 'three'

import { core, scenery, tools, worldgen } from '../core/config.ts'

import type { CraftLights } from './craft-lights.ts'
import { frameRange } from './facade-models.ts'
import { localTint, noticeAtlas, streetAtlas } from './districts.ts'
import { letteringAtlas } from './lettering.ts'
import { shopSigns } from './textures/shop-signs.ts'
import type { ObjectLights } from './object-lights.ts'
import type { CityShadows } from './shadows.ts'
import type { SkyMap } from './sky.ts'
import { profileAtlas } from './textures/profile-atlas.ts'
import { lanewaySigns } from './textures/laneway.ts'
import { wayfindingTexture } from './skywalks.ts'
import mineralUrl from './textures/mineral.webp'
import aggregateUrl from './textures/aggregate.webp'
import bladesUrl from './textures/blades.webp'
import broadsidesUrl from './textures/broadsides.webp'
import flyersUrl from './textures/flyers.webp'
import mistVolume from './textures/ground-mist.bin?url&inline'
import masonryUrl from './textures/masonry.webp'
import retailUrl from './textures/retail.webp'
import roadDecalsUrl from './textures/road-decals.webp'
import roomsUrl from './textures/rooms.webp'
import shopsUrl from './textures/shops.webp'
import probeUrl from './textures/street-probe.webp'
import workshopsUrl from './textures/workshops.webp'

const graphics = core.graphics
const haze = graphics.street_haze_layer
const storm = core.sky_effects
const wetSurface = worldgen.wet_surface
const windows = worldgen.windows.variation
const variants = worldgen.materials.building_variants

/** Distance in metres to the edge of the streamed city, where the horizon fade ends. */
const horizonDistance = worldgen.chunks.size * worldgen.chunks.load_radius

/** Cumulative chance that a window has fully or half closed blinds. */
const blindsChance = windows.blinds_closed_chance + windows.blinds_half_chance

/** Height in metres of the vending machines on shop walls. */
function vendingHeight() {
  // The cabinet in vending.glb spans 1.819 local units from its feet to its top.
  return 1.819 * scenery.model_scale.vending
}

/** R8 slices from the original RainSystem's NoiseTexture3D, in Z order. */
function groundMistTexture() {
  const raw = atob(mistVolume.slice(mistVolume.indexOf(',') + 1))
  const voxels = Uint8Array.from(raw, (char) => char.charCodeAt(0))
  const texture = new T.Data3DTexture(voxels, 64, 16, 64)
  texture.wrapS = texture.wrapR = T.MirroredRepeatWrapping
  texture.format = T.RedFormat
  texture.generateMipmaps = true
  texture.minFilter = T.LinearMipmapLinearFilter
  texture.magFilter = T.LinearFilter
  texture.needsUpdate = true
  return texture
}

/** Uniform values for the interiors shader, keyed by uniform name. */
function interiorUniforms() {
  const settings = scenery.interiors
  return {
    lamplight: settings.lamplight,
    residentCycleSeconds: settings.resident_cycle_seconds,
    cycleJitterSeconds: settings.cycle_jitter_seconds,
    reachRadiansPerSecond: settings.reach_radians_per_second,
    staffRadiansPerSecond: settings.staff_radians_per_second,
    staffTravelFraction: settings.staff_travel_fraction,
    staffHeight: settings.staff_height,
    residentHeightFraction: settings.resident_height_fraction,
    retreatStrength: settings.retreat_strength,
    pendantsPerBay: settings.pendants_per_bay,
    pendantHeightFraction: settings.pendant_height_fraction,
    shadeRadius: settings.shade_radius,

    roomDepth: settings.room_depth,
    shopkeeperChance: settings.shopkeeper_chance,
    residentChance: settings.resident_chance,
    activitySpeed: settings.activity_speed,
    shopDepth: settings.shop_depth,
    glassReflection: settings.glass_reflection,
    signBrightness: settings.sign_brightness,
    signSpeed: settings.sign_speed,
  }
}

/** An sRGB texture uniform loaded through the city's loading manager. */
function artwork(loader: T.TextureLoader, url: string) {
  return { value: Object.assign(loader.load(url), { colorSpace: T.SRGBColorSpace }) }
}

/** Objects owned by `City` whose uniforms or textures join the shared table. */
interface CityUniformSources {
  textures: T.TextureLoader
  mirror: T.WebGLRenderTarget
  skyMap: SkyMap
  shadows: CityShadows
  craftLights: CraftLights
  objectLights: ObjectLights
  displays: ObjectLights
  counters: ObjectLights
}

/**
 * Build the shared uniform table. Texture loads start here, in a fixed
 * order, and report to the loading manager behind `textures`.
 */
export function createCityUniforms(sources: CityUniformSources) {
  const { textures, shadows, craftLights, objectLights, displays, counters } = sources
  const lettering = letteringAtlas()
  return {
    portal: { value: new T.Vector4() },
    portalY: { value: new T.Vector2() },
    shopGlass: { value: new T.Vector4() },
    glassFade: { value: 0 },
    lanesArtwork: { value: lanewaySigns() },
    wayfinding: { value: wayfindingTexture() },
    ...shadows.uniforms,
    ...Object.fromEntries(
      Object.entries(interiorUniforms()).map(([key, value]) => [key, { value }]),
    ),
    lampVariation: { value: scenery.after_dark.lamp_variation },
    patina: { value: scenery.after_dark.patina },
    eventCycle: { value: scenery.after_dark.event_cycle_seconds },
    outage: { value: scenery.after_dark.outage_seconds },
    interiorStrength: { value: scenery.interiors.interior_strength },
    mutedNeon: { value: 0 },
    inkWeight: { value: 0 },
    inkRooms: { value: new T.Vector4() },
    inkFacade: { value: new T.Vector4() },
    boatEnd: { value: graphics.waterways.detail_end },
    wakes: { value: Array.from({ length: 8 }, () => new T.Vector4()) },
    wakeCount: { value: 0 },
    stratus: {
      value: new T.Vector4(
        graphics.cloud_layer_m[0],
        graphics.cloud_layer_m[1],
        graphics.cloud_drift_mps,
        scenery.blocks.cloud_cover,
      ),
    },
    waterFlow: { value: 0 },
    masonryMap: {
      value: Object.assign(textures.load(masonryUrl), {
        wrapS: T.RepeatWrapping,
        wrapT: T.RepeatWrapping,
        anisotropy: 8,
      }),
    },
    lettering: { value: lettering },
    shopSigns: { value: shopSigns(lettering) },
    nightCycle: { value: scenery.blocks.night_cycle_seconds },
    masonryDetail: { value: scenery.blocks.masonry_detail },
    rooms: artwork(textures, roomsUrl),
    retail: artwork(textures, retailUrl),
    blades: artwork(textures, bladesUrl),
    streetProbe: {
      value: Object.assign(textures.load(probeUrl), { wrapS: T.RepeatWrapping }),
    },
    // Load the linear surface field through the same readiness barrier as the road and walls.
    mineral: {
      value: Object.assign(textures.load(mineralUrl), {
        wrapS: T.RepeatWrapping,
        wrapT: T.RepeatWrapping,
        anisotropy: 4,
      }),
    },
    aggregate: {
      value: Object.assign(textures.load(aggregateUrl), {
        wrapS: T.MirroredRepeatWrapping,
        wrapT: T.MirroredRepeatWrapping,
        anisotropy: 4,
      }),
    },
    workshops: {
      value: Object.assign(textures.load(workshopsUrl), { colorSpace: T.SRGBColorSpace }),
    },
    broadsides: {
      value: Object.assign(textures.load(broadsidesUrl), { colorSpace: T.SRGBColorSpace }),
    },
    footfall: { value: new T.Vector4() },
    cafeFront: { value: new T.Vector4() },
    refuge: { value: new T.Vector3(0, -1000, 0) },
    flyers: {
      value: Object.assign(textures.load(flyersUrl), { colorSpace: T.SRGBColorSpace }),
    },
    roadDecals: {
      value: Object.assign(textures.load(roadDecalsUrl), {
        colorSpace: T.SRGBColorSpace,
        anisotropy: 4,
      }),
    },
    frameEnd: { value: frameRange() },
    bevelRadius: { value: scenery.street.bevel_radius_m },
    surfaceWear: { value: scenery.street.surface_wear },
    pavementPattern: { value: scenery.street.pavement_pattern },
    roofMap: { value: null as T.DataTexture | null },
    roofGrid: { value: new T.Vector4() },
    rainFilm: { value: 0 },
    rainContact: { value: new T.Vector2() },
    boards: { value: streetAtlas() },
    notices: { value: noticeAtlas() },
    quarterTint: { value: scenery.blocks.quarter_colors.map((color) => new T.Color(color)) },
    areaTint: { value: [0, 1, 2].map(localTint) },
    residentialWarmth: { value: scenery.blocks.residential_warmth },
    squareLight: { value: scenery.blocks.square_lighting },
    wheelPeriod: { value: scenery.blocks.wheel_period_s },
    squareEnd: { value: scenery.visibility.facade_end },
    districtStrength: { value: scenery.blocks.district_strength },
    cladding: { value: scenery.blocks.cladding_strength },
    windowRecess: { value: scenery.blocks.window_recess },
    cornerTrim: { value: scenery.blocks.corner_trim },
    fanSpeed: { value: scenery.blocks.fan_speed },
    beamStrength: { value: scenery.blocks.beam_strength },
    curbGrime: { value: scenery.street.curb_grime },
    decalStrength: { value: scenery.street.decal_strength },
    streetSpacing: {
      value: new T.Vector2(scenery.street.litter_spacing, scenery.street.drain_spacing),
    },
    textureSpan: { value: scenery.street.texture_span },
    shopBayWidth: { value: scenery.shops.bay_width },
    vendingHeight: { value: vendingHeight() },
    retailWidth: { value: scenery.shops.min_retail_width },
    shopBrightness: {
      value: new T.Vector2(scenery.shops.min_brightness, scenery.shops.max_brightness),
    },
    detailFadeStart: { value: scenery.visibility.fade_start_fraction },
    detailEye: { value: new T.Vector3() },
    ...craftLights.uniforms,
    ...objectLights.uniforms,
    displayTop: displays.uniforms.objectTop,
    displayCount: displays.uniforms.objectCount,
    displayCenters: displays.uniforms.objectCenters,
    displayPower: displays.uniforms.objectPower,
    cityWind: { value: new T.Vector2(core.weather.wind_x, core.weather.wind_z) },
    lampShafts: { value: scenery.street.lamp_shafts },
    counterTop: counters.uniforms.objectTop,
    counterCount: counters.uniforms.objectCount,
    counterCenters: counters.uniforms.objectCenters,
    counterPower: counters.uniforms.objectPower,
    shops: {
      value: Object.assign(textures.load(shopsUrl), { colorSpace: T.SRGBColorSpace }),
    },
    wallMaterials: {
      value: variants.map(
        ({ color, roughness }) => new T.Vector4(...new T.Color(color).toArray(), roughness),
      ),
    },
    windowWarm: { value: new T.Color(windows.warm_color) },
    windowCool: { value: new T.Color(windows.cool_color) },
    accentPink: { value: new T.Color(windows.accent_magenta) },
    accentCyan: { value: new T.Color(windows.accent_cyan) },
    windowEmission: { value: worldgen.windows.emission_strength },
    windowChances: {
      value: new T.Vector4(
        windows.blinds_closed_chance,
        blindsChance,
        blindsChance + windows.curtain_chance,
        windows.accent_chance,
      ),
    },
    profiles: { value: profileAtlas() },
    windowMasks: { value: textures.load('window-masks.png') },
    skyMap: { value: sources.skyMap.target.texture },
    skyTop: { value: new T.Color(graphics.sky_top_color).multiplyScalar(graphics.sky_energy) },
    skyHorizon: {
      value: new T.Color(graphics.sky_horizon_color).multiplyScalar(graphics.sky_energy),
    },
    groundHorizon: {
      value: new T.Color(graphics.sky_ground_horizon_color.slice(0, 7)).multiplyScalar(
        graphics.sky_ground_energy,
      ),
    },
    groundBottom: {
      value: new T.Color(graphics.sky_ground_color).multiplyScalar(graphics.sky_ground_energy),
    },
    skyCurve: { value: graphics.sky_curve },
    stormDirection: { value: new T.Vector3() },
    mistRadius: { value: core.weather.ground_mist_coverage_radius },
    skylineSoftness: { value: scenery.atmosphere.skyline_softness },
    horizonRange: {
      value: new T.Vector2(horizonDistance * haze.horizon_fade_start_fraction, horizonDistance),
    },
    hazeRange: {
      value: new T.Vector4(
        haze.start_distance,
        haze.full_distance,
        haze.fade_altitude,
        haze.end_altitude,
      ),
    },
    hazeOptics: {
      value: new T.Vector4(
        haze.density_per_metre,
        haze.max_depth,
        haze.district_bounce_strength,
        haze.steep_ray_reduction,
      ),
    },
    hazeScatter: { value: new T.Vector3().fromArray(haze.scatter_linear_rgb) },
    streetHaze: { value: scenery.street.street_haze },
    fogDensity: { value: graphics.fog_density },
    aerial: { value: graphics.fog_aerial_perspective },
    ambientScale: { value: new T.Vector3(1, 1, 1) },
    fogTint: { value: new T.Color(graphics.fog_color) },
    volumeDensity: { value: graphics.volumetric_fog_density },
    volumeRange: { value: graphics.volumetric_fog_length },
    volumeLight: {
      value: new T.Color(graphics.volumetric_fog_emission).multiplyScalar(
        graphics.volumetric_fog_emission_energy,
      ),
    },
    mistVolume: { value: groundMistTexture() },
    mistDensity: { value: graphics.ground_mist_density },
    mistFalloff: { value: graphics.ground_mist_height_falloff },
    mistAmbient: { value: graphics.ground_mist_ambient },
    mistEmission: { value: graphics.ground_mist_emission },
    mistHeight: { value: graphics.ground_mist_height },
    mistLight: { value: new T.Color(graphics.ground_mist_color) },
    boltLight: {
      value: new T.Color(storm.lightning_color).multiplyScalar(
        storm.lightning_volumetric_fog_energy,
      ),
    },
    flashPower: { value: storm.lightning_world_illumination },
    puddleSettings: {
      value: new T.Vector3(
        wetSurface.puddles_enabled ? wetSurface.puddle_scale : 0,
        wetSurface.puddle_threshold,
        wetSurface.puddle_edge_softness,
      ),
    },
    asphalt: {
      value: new T.Vector4(
        wetSurface.texture_scale,
        wetSurface.texture_variation,
        wetSurface.wet_darkening,
        wetSurface.wet_roughness,
      ),
    },
    wetNoise: {
      value: new T.Vector2(wetSurface.wetness_noise_scale, wetSurface.wetness_noise_strength),
    },
    time: { value: 0 },
    flash: { value: 0 },
    lightOn: { value: 0 },
    torchOrigin: { value: new T.Vector3() },
    torchPower: {
      value: new T.Color(tools.spotlight.color).multiplyScalar(tools.spotlight.energy),
    },
    facing: { value: new T.Vector3() },
    resolution: { value: new T.Vector2() },
    mirrorVP: { value: new T.Matrix4() },
    reflection: { value: sources.mirror.texture },
    baseWetness: { value: wetSurface.wetness },
    wet: { value: wetSurface.wetness },
    mirrorFade: { value: 0 },
  }
}

/** The shared uniform table, as built by `createCityUniforms`. */
type CityUniforms = ReturnType<typeof createCityUniforms>

/**
 * Copy the scenery-editor settings that have no other side effects into the
 * uniform table. `City.refreshScenery` handles the batches that must rebuild.
 */
export function applySceneryUniforms(uniforms: CityUniforms, interiors: boolean) {
  const { after_dark: afterDark, blocks, shops, street, visibility } = scenery
  if (interiors) {
    const table: Record<string, T.IUniform> = uniforms
    for (const [name, value] of Object.entries(interiorUniforms())) table[name].value = value
  }
  uniforms.streetHaze.value = street.street_haze
  uniforms.lampShafts.value = street.lamp_shafts
  uniforms.quarterTint.value = blocks.quarter_colors.map((color) => new T.Color(color))
  uniforms.areaTint.value = [0, 1, 2].map(localTint)
  uniforms.districtStrength.value = blocks.district_strength
  uniforms.residentialWarmth.value = blocks.residential_warmth
  uniforms.squareLight.value = blocks.square_lighting
  uniforms.wheelPeriod.value = blocks.wheel_period_s
  uniforms.squareEnd.value = visibility.facade_end
  uniforms.lampVariation.value = afterDark.lamp_variation
  uniforms.patina.value = afterDark.patina
  uniforms.eventCycle.value = afterDark.event_cycle_seconds
  uniforms.outage.value = afterDark.outage_seconds
  uniforms.nightCycle.value = blocks.night_cycle_seconds
  uniforms.masonryDetail.value = blocks.masonry_detail
  uniforms.cladding.value = blocks.cladding_strength
  uniforms.windowRecess.value = blocks.window_recess
  uniforms.cornerTrim.value = blocks.corner_trim
  uniforms.fanSpeed.value = blocks.fan_speed
  uniforms.beamStrength.value = blocks.beam_strength
  uniforms.surfaceWear.value = street.surface_wear
  uniforms.pavementPattern.value = street.pavement_pattern
  uniforms.curbGrime.value = street.curb_grime
  uniforms.decalStrength.value = street.decal_strength
  uniforms.streetSpacing.value.set(street.litter_spacing, street.drain_spacing)
  uniforms.frameEnd.value = frameRange()
  uniforms.bevelRadius.value = street.bevel_radius_m
  uniforms.textureSpan.value = street.texture_span
  uniforms.shopBayWidth.value = shops.bay_width
  uniforms.vendingHeight.value = vendingHeight()
  uniforms.retailWidth.value = shops.min_retail_width
  uniforms.shopBrightness.value.set(shops.min_brightness, shops.max_brightness)
  uniforms.detailFadeStart.value = visibility.fade_start_fraction
}
