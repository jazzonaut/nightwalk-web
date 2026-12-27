// F2 scenery editor: a dialog that edits the live scenery config, previews
// landmark cameras, inspects nearby people and vehicles, and exports JSON.
// Loaded on first use so the main bundle does not carry it.

import type { Vector3 } from 'three'
import './scenery.css'
import { activity, pedestrianArea, dayPhase } from '../core/city-life.ts'
import {
  cityLife,
  scenery,
  sceneryEditor,
  neutralAtmosphere,
  presetAtmospheres,
} from '../core/config.ts'
import { Game } from '../core/game.ts'
import type { MotorTraffic } from '../core/motor.ts'
import { monuments, spaces, crowns, quarters, quarter } from '../core/places.ts'

/** A top-level group in data/scenery.json. */
type Group = keyof typeof scenery

/** Tab label for each scenery group, in tab order. */
const groups: Record<Group, string> = {
  visibility: 'Range',
  atmosphere: 'Atmosphere',
  after_dark: 'After dark',
  islands: 'Islands',
  facades: 'Facades',
  indigo_tower: 'Indigo Tower',
  fleet: 'Fleet',
  motorway: 'Motorway',
  blocks: 'City',
  interiors: 'Life',
  shops: 'Shops',
  street: 'Street',
  model_scale: 'Models',
  hologram: 'Globe',
}

/** Field labels that differ from the capitalised key, with units. */
const labels: Record<string, string> = {
  medium: 'Medium',
  mix_strength: 'Style mix',
  stroke_size_px: 'Stroke size · px',
  tone_steps: 'Tonal steps',
  exposure_gain: 'Exposure',
  ambient_gain: 'Ambient light',
  window_gain: 'Window light',
  bloom_gain: 'Bloom',
  color_gain: 'Saturation',
  fog_gain: 'Distance fog',
  volume_gain: 'Volumetric fog',
  mist_gain: 'Ground mist',
  tint_mix: 'Fog tint mix',
  grass_patches_per_m2: 'Grass patches per m²',
  lake_groves: 'Lake groves',
  lake_plank_width_m: 'Lake bridge plank width · m',
  shore_rock_spacing_m: 'Shore rock spacing · m',
  trail_width_m: 'Trail width · m',
  night_cycle_seconds: 'Night cycle · s',
  ferry_seconds: 'Boat round trip · s',
  crown_height: 'Crown height · m',
  resident_cycle_seconds: 'Resident cycle · s',
  cycle_jitter_seconds: 'Cycle variation · s',
  reach_radians_per_second: 'Reach speed · rad/s',
  staff_radians_per_second: 'Staff pace · rad/s',
  staff_travel_fraction: 'Counter travel fraction',
  staff_height: 'Staff height · m',
  resident_height_fraction: 'Resident height fraction',
  retreat_strength: 'Retreat into room',
  pendants_per_bay: 'Pendants per bay',
  pendant_height_fraction: 'Pendant height fraction',
  shade_radius: 'Shade radius · m',
  delivery_seconds: 'Delivery cycle · s',
  activity_range: 'Street and roof activity · m',
  cyclist_density: 'Cyclist density',
  cycle_spacing_m: 'Cyclist spacing · m',
  pavement_spacing_m: 'Pedestrian spacing · m',
  walking_speed: 'Walking speed · m/s',
  curb_wait_seconds: 'Curb wait · s',
  district_colors: 'Market / Rail / Court',
  window_recess: 'Window recess · m',
  train_interval: 'Train interval · s',
  train_speed: 'Train speed · m/s',
  rail_height: 'Rail height · m',
  lamp_shafts: 'Lamp shafts',
  shop_spill: 'Shop light spill',
  tyre_spray: 'Tyre spray',
  vent_chance: 'Wall and rooftop vents',
  balcony_chance: 'Occupied balconies',
  room_depth: 'Room depth · m',
  interior_strength: 'Window interiors',
  resident_chance: 'Residents in lit rooms',
  activity_speed: 'Room activity speed',
  shop_depth: 'Shop depth · m',
  sign_chance: 'Projecting sign chance',
  sign_speed: 'Shop sign speed',
  bin: 'Recycling bin',
  parcels: 'Parcel stack',
  sacks: 'Refuse sacks',
  texture_span: 'Texture span · m',
  bevel_radius_m: 'Edge radius · m',
  wind_debris_chance: 'Windblown leaves and paper',
  wind_debris_range_m: 'Debris visibility · m',
  wind_debris_travel_m: 'Gust travel · m',
  wind_debris_lift_m: 'Gust lift · m',
  litter_spacing: 'Litter spacing · m',
  drain_spacing: 'Drain spacing · m',
  fade_start_fraction: 'Fade start fraction',
  architecture_step: 'Facade refresh · m',
  model_step: 'Model refresh · m',
  trim_end: 'Fine trim · m',
  counter_light_range: 'Counter light · m',
  facade_end: 'Facades · m',
  aerial_end: 'Aerials · m',
  model_end: 'Models · m',
  min_width: 'Minimum width · m',
  shade_interval_floors: 'Shade spacing · floors',
  market_housing: 'Housing share · market',
  rail_housing: 'Housing share · rail',
  court_housing: 'Housing share · court',
  window_box_chance: 'Planted windows',
  frame_range_m: 'Window and fitting detail · m',
  vent_interval_floors: 'Vent spacing · floors',
  balcony_interval_floors: 'Balcony spacing · floors',
  balcony_max_width: 'Balcony width cap · m',
  balcony_width_fraction: 'Balcony width fraction',
  ac_chance_per_floor: 'AC chance per floor',
  bay_width: 'Shop bay width · m',
  min_retail_width: 'Minimum retail width · m',
  vending: 'Vending machine',
  cooling: 'Cooling unit',
  shelter: 'Transit shelter',
  kiosk: 'Holographic kiosk',
  branch_spacing_m: 'Branch spacing · m',
  wheel_period_s: 'Wheel revolution · s',
  cabinet: 'Electrical cabinet',
  dish: 'Satellite dish',
  duct: 'Ventilation duct',
  radius: 'Radius · m',
  height: 'Height · m',
  bob_amplitude: 'Bob amplitude · m',
  bob_radians_per_second: 'Bob speed · rad/s',
  grid_cells_per_second: 'Grid speed · cells/s',
  fade_start: 'Fade start · m',
  fade_end: 'Fade end · m',
}
/** Original scenery values, used for resets and to mark modified fields. */
const defaults = structuredClone(scenery)
const { ranges } = sceneryEditor

/** Preview cameras by name as [x, y, z, yaw, pitch], in metres and radians. */
const views = { ...sceneryEditor.views, ...sceneryEditor.landmarks }

/** Landmark buttons, grouped under headings. */
const destinationGroups = [
  ['River islands', monuments],
  ['Public spaces', spaces],
  ['Skyline', crowns],
] as const

/** Compass letters for lane direction indices. */
const laneDirections = ['E', 'S', 'W', 'N']

type Values = Record<string, number | string | string[]>

/** Slider bounds for a field. Paired limits stay ordered even while dragging a slider. */
function limits(group: Group, key: string) {
  const { visibility, hologram, shops } = scenery
  const [lo, hi, step] = ranges[group === 'model_scale' ? group : (key as keyof typeof ranges)]
  const min: Record<string, number> = {
    facade_end: visibility.trim_end,
    model_end: hologram.fade_end,
    max_brightness: shops.min_brightness,
    fade_end: hologram.fade_start + 1,
  }
  const max: Record<string, number> = {
    trim_end: visibility.facade_end,
    phone_fraction: Number((1 - scenery.street.umbrella_fraction).toFixed(2)),
    umbrella_fraction: Number((1 - scenery.street.phone_fraction).toFixed(2)),
    min_brightness: shops.max_brightness,
    fade_start: hologram.fade_end - 1,
    fade_end: visibility.model_end,
  }
  return { min: Math.max(lo, min[key] ?? lo), max: Math.min(hi, max[key] ?? hi), step }
}

/** Display label for a field key. */
function fieldLabel(key: string) {
  return labels[key] ?? key[0].toUpperCase() + key.slice(1).replaceAll('_', ' ')
}

/** City clock as HH:MM for a traffic time in seconds. */
function cityClock(cityTime: number) {
  const minute =
    Math.floor((cityLife.start_hour + dayPhase(cityTime) * cityLife.night_hours) * 60) % 1440
  return [Math.floor(minute / 60), minute % 60].map((n) => String(n).padStart(2, '0')).join(':')
}

/**
 * Fill `container` with a readout of the people and vehicles nearest `eye`,
 * with buttons to step through them.
 */
function showCityLife(container: HTMLElement, traffic: MotorTraffic, eye: Vector3) {
  const area = pedestrianArea(eye.x, eye.z)
  const clock = cityClock(traffic.cityTime)
  const foot = traffic.foot
  const actors = [...foot.walkers, ...traffic.cars, ...traffic.parked].sort(
    (a, b) => eye.distanceToSquared(a.p) - eye.distanceToSquared(b.p),
  )
  let index = 0
  const label = document.createElement('output')

  const describe = () => {
    const actor = actors[index]
    if (!actor) {
      label.textContent = 'No nearby people or vehicles'
      return
    }
    // Pedestrians have a role; vehicles follow lane keys of the form 'from/direction'.
    const route =
      'role' in actor
        ? [actor.from, ...actor.path.slice().reverse()].map(
            (p) => Math.round(p.x) + ', ' + Math.round(p.z),
          )
        : [
            actor.lane.key,
            ...(actor.parked || actor.free
              ? []
              : [actor.next.key, ...actor.itinerary.slice().reverse()]),
          ].map((key) => {
            const [from, direction] = key.split('/')
            return from + ' ' + laneDirections[Number(direction)]
          })
    const detail =
      'role' in actor
        ? actor.role +
          ' → ' +
          actor.intention +
          (actor.rest ? ' · ' + Math.ceil(actor.rest) + ' s' : '')
        : actor.kind +
          (foot.driverAway(actor)
            ? ' · driver away'
            : ' · ' + (foot.loads.get(actor)?.length ?? 0) + ' aboard')
    label.textContent = [
      clock + ' · ' + area + ' · demand ' + activity(area, traffic.cityTime).toFixed(2) + '×',
      foot.walkers.filter((w) => !w.indoors).length +
        ' outside · ' +
        foot.walkers.filter((w) => w.indoors).length +
        ' inside · ' +
        traffic.cars.length +
        ' vehicles',
      detail + ' · ' + eye.distanceTo(actor.p).toFixed(1) + ' m',
      '#' + actor.id + ' · ' + actor.status,
      'Route (m)  ' + route.join(' → '),
    ].join('\n')
  }

  container.replaceChildren(label)
  for (const offset of [-1, 1]) {
    const step = document.createElement('button')
    step.disabled = actors.length < 2
    step.textContent = offset === 1 ? 'Next person or car' : 'Previous'
    step.onclick = () => {
      index = (index + offset + actors.length) % actors.length
      describe()
    }
    container.append(step)
  }
  describe()
}

/**
 * Create the scenery editor dialog. `changed` runs after each edit with the
 * group and key, or with no arguments after a reset. `close` runs when the
 * player leaves the editor.
 */
export function createSceneryPanel(
  changed: (group?: Group, key?: string) => void,
  close: () => void,
  compare: (bypass: boolean) => void,
) {
  const dialog = document.createElement('dialog')
  dialog.id = 'scenery'
  dialog.className = 'settings'
  dialog.setAttribute('aria-labelledby', 'sc-title')
  dialog.innerHTML = `
    <h2 id="sc-title">Scenery</h2>
    <select class="section-jump" aria-label="Preview camera"><option value="">Current camera</option></select>
    <button class="sc-preview">Full view</button>
    <nav aria-label="Scenery categories"></nav>
    <article class="sc-fields" aria-labelledby="sc-group"><details class="sc-places"><summary>City of Landmarks</summary><output></output><div></div></details><details class="sc-life"><summary>City life</summary><div></div></details></article>
    <div class="actions">
      <button class="sc-close" aria-label="Back from scenery">Back</button>
      <button class="sc-export">Export JSON</button>
      <button class="sc-reset">Reset group</button>
      <button class="sc-all">Reset all</button>
    </div>
    <small>Changes last until reload. Export to keep a copy.</small>`
  document.body.append(dialog)

  // Full view hides the controls so the scene can be inspected.
  const fullViewToggle = dialog.querySelector<HTMLButtonElement>('.sc-preview')!
  function fullView(active: boolean) {
    dialog.classList.toggle('full-view', active)
    fullViewToggle.textContent = active ? 'Show controls' : 'Full view'
  }
  fullViewToggle.onclick = () => fullView(!dialog.classList.contains('full-view'))

  const fields = dialog.querySelector<HTMLElement>('.sc-fields')!
  const camera = dialog.querySelector('select')!
  for (const label of Object.keys(views)) camera.add(new Option(label, label))

  // Landmark shortcuts and the current camera location.
  const places = dialog.querySelector<HTMLElement>('.sc-places')!
  const location = places.querySelector('output')!
  const destinations = places.querySelector('div')!
  const destinationButtons = new Map<string, HTMLButtonElement>()
  function showPlace(x: number, z: number) {
    location.textContent =
      quarters[quarter(x, z)] + ' · Camera at ' + Math.round(x) + ', ' + Math.round(z) + ' m'
    for (const [name, button] of destinationButtons)
      button.setAttribute('aria-pressed', String(camera.value === name))
  }
  function jump(name: string) {
    camera.value = name
    camera.dispatchEvent(new Event('change'))
  }
  for (const [label, names] of destinationGroups) {
    const heading = document.createElement('h4')
    heading.textContent = label
    destinations.append(heading)
    for (const name of names) {
      const button = document.createElement('button')
      button.textContent = name
      button.onclick = () => jump(name)
      destinationButtons.set(name, button)
      destinations.append(button)
    }
  }
  const home = document.createElement('button')
  home.textContent = 'Return to current camera'
  home.onclick = () => jump('')
  places.append(home)

  /** Ground position [x, z] of the player's camera when the editor opened. */
  let origin = [0, 0]
  let group: Group = 'visibility'
  /** A separate game positioned at the selected preview camera. */
  let preview: Game | undefined
  camera.onchange = () => {
    if (!camera.value) return showPlace(origin[0], origin[1])
    preview ??= new Game(0)
    const [x, y, z, yaw, pitch] = views[camera.value as keyof typeof views]
    preview.position.set(x, y - preview.eyeHeight, z)
    preview.yaw = yaw
    preview.pitch = pitch
    preview.world.update(preview.position)
    showPlace(x, z)
  }

  const compareButton = document.createElement('button')
  const freeze = document.createElement('button')
  let bypass = false
  function showOriginal(active: boolean) {
    if (bypass !== active) compare(active)
    bypass = active
    compareButton.textContent = active ? 'Show edits' : 'Show original'
    compareButton.setAttribute('aria-pressed', String(active))
  }
  showOriginal(false)
  compareButton.onclick = () => showOriginal(!bypass)
  freeze.textContent = 'Freeze time'
  freeze.onclick = () => {
    const active = freeze.getAttribute('aria-pressed') !== 'true'
    freeze.setAttribute('aria-pressed', String(active))
    freeze.textContent = active ? 'Run clock' : 'Freeze time'
  }
  function atmosphereControls() {
    const tools = document.createElement('section')
    tools.className = 'sc-compare'
    tools.append(compareButton, freeze)
    const looks = document.createElement('section')
    looks.className = 'sc-looks'
    for (const [name, look] of Object.entries(sceneryEditor.atmosphere_looks)) {
      const button = document.createElement('button')
      button.textContent = name
      button.onclick = () => {
        Object.assign(scenery.atmosphere, neutralAtmosphere, look)
        changed('atmosphere')
        render()
      }
      looks.append(button)
    }
    fields.append(tools, looks)
  }

  const nav = dialog.querySelector('nav')!
  for (const [key, label] of Object.entries(groups)) {
    const button = document.createElement('button')
    button.textContent = label
    button.onclick = () => {
      group = key as Group
      render()
    }
    nav.append(button)
  }

  /** Append swatches for a colour or colour list field. */
  function colorField(
    row: HTMLElement,
    key: string,
    name: string,
    values: Values,
    markModified: () => void,
  ) {
    const value = values[key] as string | string[]
    row.className += ' sc-colors'
    const swatches = document.createElement('div')
    row.append(swatches)
    const colors = typeof value === 'string' ? [value] : value
    colors.forEach((color, i) => {
      const input = document.createElement('input')
      input.type = 'color'
      input.id = 'sc-' + key + (i ? '-' + i : '')
      const caption =
        key === 'quarter_colors' ? quarters[i] : colors.length > 1 ? name + ' ' + (i + 1) : name
      input.setAttribute('aria-label', caption)
      input.title = caption
      input.value = color
      input.oninput = () => {
        if (Array.isArray(value)) value[i] = input.value
        else values[key] = input.value
        markModified()
        showOriginal(false)
        changed(group, key)
      }
      swatches.append(input)
    })
  }

  /**
   * Append a number box and slider for a numeric field. Returns a function
   * that refreshes both from the current value and limits; `syncAll`
   * refreshes every numeric field, since limits can depend on each other.
   */
  function numberField(
    row: HTMLElement,
    key: string,
    name: string,
    values: Values,
    markModified: () => void,
    syncAll: () => void,
  ) {
    const slider = document.createElement('input'),
      number = document.createElement('input')
    slider.type = 'range'
    slider.setAttribute('aria-label', name + ' slider')
    number.type = 'number'
    number.id = 'sc-' + key
    row.append(number, slider)

    for (const input of [number, slider])
      input.oninput = () => {
        if (!input.validity.valid || !Number.isFinite(input.valueAsNumber)) return
        values[key] = input.valueAsNumber
        markModified()
        syncAll()
        showOriginal(false)
        changed(group, key)
      }
    number.onblur = () => {
      number.value = String(values[key])
    }
    number.onkeydown = (event) => {
      if (event.key === 'Enter') number.blur()
    }

    return () => {
      const { min, max, step } = limits(group, key)
      for (const input of [number, slider]) {
        input.min = String(min)
        input.max = String(max)
        input.step = String(step)
        // Leave a number box alone while it is being typed in.
        if (input !== number || document.activeElement !== number) input.value = String(values[key])
      }
      slider.style.setProperty(
        '--fill',
        (100 * (Number(values[key]) - min)) / (max - min || 1) + '%',
      )
    }
  }

  /** Rebuild the fields for the selected group. */
  function render() {
    showOriginal(false)
    for (const button of nav.children)
      button.setAttribute('aria-pressed', String(button.textContent === groups[group]))
    const heading = document.createElement('h3')
    heading.id = 'sc-group'
    heading.textContent = groups[group]
    fields.replaceChildren(heading, places, fields.querySelector('.sc-life')!)
    fields.scrollTop = 0
    const atmosphere = group === 'atmosphere'
    places.hidden = atmosphere
    fields.querySelector<HTMLElement>('.sc-life')!.hidden = atmosphere
    if (atmosphere) atmosphereControls()

    const values: Values = scenery[group]
    const original: Values = defaults[group]
    const sync: Array<() => void> = []
    const syncAll = () => {
      for (const apply of sync) apply()
    }
    for (const [key, value] of Object.entries(values)) {
      if (atmosphere) {
        const section =
          key === 'medium'
            ? 'Surface'
            : key === 'exposure_gain'
              ? 'Lighting'
              : key === 'fog_gain'
                ? 'Air'
                : ''
        if (section) {
          const h = document.createElement('h4')
          h.textContent = section
          fields.append(h)
        }
      }
      const name = fieldLabel(key)
      const row = document.createElement('div')
      const title = document.createElement('label')
      title.textContent = name
      if (
        atmosphere &&
        ['mix_strength', 'stroke_size_px', 'line_weight', 'paper_grain', 'tone_steps'].includes(key)
      ) {
        sync.push(() => {
          row.style.display = values.medium === 0 ? 'none' : ''
        })
      }
      title.htmlFor = 'sc-' + key
      row.title = group + '.' + key
      row.append(title)
      fields.append(row)
      const markModified = () => {
        row.classList.toggle(
          'modified',
          JSON.stringify(values[key]) !== JSON.stringify(original[key]),
        )
      }
      markModified()
      if (key === 'medium') {
        const medium = document.createElement('select')
        medium.id = title.htmlFor
        for (const label of ['Natural', 'Rough paint', 'Stencil', 'Pencil'])
          medium.add(new Option(label))
        medium.selectedIndex = Number(value)
        medium.onchange = () => {
          showOriginal(false)
          values[key] = medium.selectedIndex
          syncAll()
          markModified()
          changed(group, key)
        }
        row.append(medium)
      } else if (typeof value !== 'number') colorField(row, key, name, values, markModified)
      else sync.push(numberField(row, key, name, values, markModified, syncAll))
    }
    syncAll()
  }

  function reset(all: boolean) {
    for (const key of Object.keys(groups) as Group[]) {
      if (all || group === key) Object.assign(scenery[key], structuredClone(defaults[key]))
    }
    // A single-group reset may change the other group's permitted range.
    const { visibility, hologram } = scenery
    if (hologram.fade_end > visibility.model_end) {
      hologram.fade_end = visibility.model_end
      hologram.fade_start = Math.min(hologram.fade_start, hologram.fade_end - 1)
    }
    changed()
    render()
  }

  function exportJson() {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify(scenery, null, 2) + '\n'], { type: 'application/json' }),
    )
    link.download = 'scenery.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }

  dialog.querySelector<HTMLButtonElement>('.sc-reset')!.onclick = () => reset(false)
  dialog.querySelector<HTMLButtonElement>('.sc-all')!.onclick = () => reset(true)
  dialog.querySelector<HTMLButtonElement>('.sc-export')!.onclick = exportJson
  dialog.querySelector<HTMLButtonElement>('.sc-close')!.onclick = close
  dialog.oncancel = (event) => {
    event.preventDefault()
    close()
  }

  return {
    /** Whether the editor dialog is showing. */
    get open() {
      return dialog.open
    },
    /** The game to draw instead of the session while a preview camera is selected. */
    get preview() {
      return camera.value ? preview : undefined
    },
    /** Hold the shader clock for repeatable comparisons. */
    get frozen() {
      return group === 'atmosphere' && freeze.getAttribute('aria-pressed') === 'true'
    },
    /** Open the editor at the player's camera `eye`, describing nearby `traffic`. */
    show(traffic: MotorTraffic, eye: Vector3, preset: number) {
      defaults.atmosphere = presetAtmospheres[preset]
      fullView(false)
      origin = [eye.x, eye.z]
      camera.value = ''
      showPlace(eye.x, eye.z)
      showCityLife(dialog.querySelector<HTMLElement>('.sc-life div')!, traffic, eye)
      render()
      dialog.showModal()
    },
    hide() {
      showOriginal(false)
      dialog.querySelector('.sc-life div')!.replaceChildren()
      dialog.close()
    },
  }
}
