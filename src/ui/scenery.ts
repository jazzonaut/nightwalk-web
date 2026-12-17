import './scenery.css'
import { monuments, spaces, crowns, quarters, quarter } from '../core/places.ts'
import { cityLife } from '../core/config.ts'
import { activity, pedestrianArea, night } from '../core/cityLife.ts'
import type { MotorTraffic } from '../core/motor.ts'
import type { Vector3 } from 'three'
import { scenery, sceneryEditor } from '../core/config.ts'
import { Game } from '../core/game.ts'

type Group = keyof typeof scenery
const groups: Record<Group, string> = {
  visibility: 'Range',
  after_dark: 'After dark',
  islands: 'Islands',
  facades: 'Facades',
  fleet: 'Fleet',
  motorway: 'Motorway',
  blocks: 'City',
  interiors: 'Life',
  shops: 'Shops',
  street: 'Street',
  model_scale: 'Models',
  hologram: 'Globe',
}
const labels: Record<string, string> = {
  grass_patches_per_m2: 'Grass patches per m²',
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
const defaults = structuredClone(scenery)
const { ranges } = sceneryEditor
const views = { ...sceneryEditor.views, ...sceneryEditor.landmarks }

// Keep paired limits ordered even while dragging a slider.
function limits(group: Group, key: string) {
  const { visibility: v, hologram: h, shops: s } = scenery
  const [lo, hi, step] = ranges[group === 'model_scale' ? group : (key as keyof typeof ranges)]
  const min: Record<string, number> = {
    facade_end: v.trim_end,
    model_end: h.fade_end,
    max_brightness: s.min_brightness,
    fade_end: h.fade_start + 1,
  }
  const max: Record<string, number> = {
    trim_end: v.facade_end,
    phone_fraction: Number((1 - scenery.street.umbrella_fraction).toFixed(2)),
    umbrella_fraction: Number((1 - scenery.street.phone_fraction).toFixed(2)),
    min_brightness: s.max_brightness,
    fade_start: h.fade_end - 1,
    fade_end: v.model_end,
  }
  return { min: Math.max(lo, min[key] ?? lo), max: Math.min(hi, max[key] ?? hi), step }
}

export function createSceneryPanel(
  changed: (group?: Group, key?: string) => void,
  close: () => void,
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
  const toggle = dialog.querySelector<HTMLButtonElement>('.sc-preview')!
  function fullView(active: boolean) {
    dialog.classList.toggle('full-view', active)
    toggle.textContent = active ? 'Show controls' : 'Full view'
  }
  toggle.onclick = () => fullView(!dialog.classList.contains('full-view'))
  const fields = dialog.querySelector<HTMLElement>('.sc-fields')!
  const view = dialog.querySelector('select')!
  for (const label of Object.keys(views)) view.add(new Option(label, label))
  const places = dialog.querySelector<HTMLElement>('.sc-places')!
  const location = places.querySelector('output')!
  const destinations = places.querySelector('div')!
  const buttons = new Map<string, HTMLButtonElement>()
  function showPlace(x: number, z: number) {
    location.textContent =
      quarters[quarter(x, z)] + ' · Camera at ' + Math.round(x) + ', ' + Math.round(z) + ' m'
    for (const [name, button] of buttons)
      button.setAttribute('aria-pressed', String(view.value === name))
  }
  function jump(name: string) {
    view.value = name
    view.dispatchEvent(new Event('change'))
  }
  for (const [label, names] of [
    ['River islands', monuments],
    ['Public spaces', spaces],
    ['Skyline', crowns],
  ] as const) {
    const h = document.createElement('h4')
    h.textContent = label
    destinations.append(h)
    for (const name of names) {
      const button = document.createElement('button')
      button.textContent = name
      button.onclick = () => jump(name)
      buttons.set(name, button)
      destinations.append(button)
    }
  }
  const home = document.createElement('button')
  home.textContent = 'Return to current camera'
  home.onclick = () => jump('')
  places.append(home)
  let origin = [0, 0]
  let group: Group = 'visibility'
  let preview: Game | undefined
  view.onchange = () => {
    if (!view.value) return showPlace(origin[0], origin[1])
    preview ??= new Game(0)
    const [x, y, z, yaw, pitch] = views[view.value as keyof typeof views]
    preview.p.set(x, y - preview.eyeHeight, z)
    preview.yaw = yaw
    preview.pitch = pitch
    preview.world.update(preview.p)
    showPlace(x, z)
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
  function render() {
    for (const button of nav.children)
      button.setAttribute('aria-pressed', String(button.textContent === groups[group]))
    const heading = document.createElement('h3')
    heading.id = 'sc-group'
    heading.textContent = groups[group]
    fields.replaceChildren(heading, places, fields.querySelector('.sc-life')!)
    fields.scrollTop = 0
    const values: Record<string, number | string | string[]> = scenery[group]
    const original: Record<string, number | string | string[]> = defaults[group]
    const sync: Array<() => void> = []
    for (const [key, value] of Object.entries(values)) {
      const name = labels[key] ?? key[0].toUpperCase() + key.slice(1).replaceAll('_', ' ')
      const row = document.createElement('div')
      const title = document.createElement('label')
      title.textContent = name
      title.htmlFor = 'sc-' + key
      row.title = group + '.' + key
      row.append(title)
      fields.append(row)
      function update() {
        row.classList.toggle(
          'modified',
          JSON.stringify(values[key]) !== JSON.stringify(original[key]),
        )
      }
      update()
      if (typeof value !== 'number') {
        row.className += ' sc-colors'
        const swatches = document.createElement('div')
        row.append(swatches)
        const colors = typeof value === 'string' ? [value] : value
        colors.forEach((color, i) => {
          const input = document.createElement('input')
          input.type = 'color'
          input.id = title.htmlFor + (i ? '-' + i : '')
          const caption =
            key === 'quarter_colors' ? quarters[i] : colors.length > 1 ? name + ' ' + (i + 1) : name
          input.setAttribute('aria-label', caption)
          input.title = caption
          input.value = color
          input.oninput = () => {
            if (Array.isArray(value)) value[i] = input.value
            else values[key] = input.value
            update()
            changed(group, key)
          }
          swatches.append(input)
        })
        continue
      }
      const slider = document.createElement('input'),
        number = document.createElement('input')
      slider.type = 'range'
      slider.setAttribute('aria-label', name + ' slider')
      number.type = 'number'
      number.id = title.htmlFor
      row.append(number, slider)
      sync.push(() => {
        const { min, max, step } = limits(group, key)
        for (const el of [number, slider]) {
          el.min = String(min)
          el.max = String(max)
          el.step = String(step)
          if (el !== number || document.activeElement !== number) el.value = String(values[key])
        }
        slider.style.setProperty(
          '--fill',
          (100 * (Number(values[key]) - min)) / (max - min || 1) + '%',
        )
      })
      for (const input of [number, slider])
        input.oninput = () => {
          if (!input.validity.valid || !Number.isFinite(input.valueAsNumber)) return
          values[key] = input.valueAsNumber
          update()
          for (const apply of sync) apply()
          changed(group, key)
        }
      number.onblur = () => {
        number.value = String(values[key])
      }
      number.onkeydown = (e) => {
        if (e.key === 'Enter') number.blur()
      }
    }
    for (const apply of sync) apply()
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
  dialog.querySelector<HTMLButtonElement>('.sc-reset')!.onclick = () => reset(false)
  dialog.querySelector<HTMLButtonElement>('.sc-all')!.onclick = () => reset(true)
  dialog.querySelector<HTMLButtonElement>('.sc-export')!.onclick = () => {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify(scenery, null, 2) + '\n'], { type: 'application/json' }),
    )
    link.download = 'scenery.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
  dialog.querySelector<HTMLButtonElement>('.sc-close')!.onclick = close
  dialog.oncancel = (e) => {
    e.preventDefault()
    close()
  }
  return {
    get open() {
      return dialog.open
    },
    get preview() {
      return view.value ? preview : undefined
    },
    show(traffic: MotorTraffic, eye: Vector3) {
      fullView(false)
      origin = [eye.x, eye.z]
      view.value = ''
      showPlace(eye.x, eye.z)
      const life = dialog.querySelector<HTMLElement>('.sc-life div')!
      const area = pedestrianArea(eye.x, eye.z)
      const minute =
        Math.floor((cityLife.start_hour + night(traffic.cityTime) * cityLife.night_hours) * 60) %
        1440
      const clock = [Math.floor(minute / 60), minute % 60]
        .map((n) => String(n).padStart(2, '0'))
        .join(':')
      const foot = traffic.foot
      const actors = [...foot.walkers, ...traffic.cars, ...traffic.parked].sort(
        (a, b) => eye.distanceToSquared(a.p) - eye.distanceToSquared(b.p),
      )
      let index = 0
      const label = document.createElement('output')
      const update = () => {
        const a = actors[index]
        if (!a) {
          label.textContent = 'No nearby people or vehicles'
          return
        }
        const route =
          'role' in a
            ? [a.from, ...a.path.slice().reverse()].map(
                (p) => Math.round(p.x) + ', ' + Math.round(p.z),
              )
            : [
                a.lane.key,
                ...(a.parked || a.free ? [] : [a.next.key, ...a.itinerary.slice().reverse()]),
              ].map((key) => {
                const [from, dir] = key.split('/')
                return from + ' ' + ['E', 'S', 'W', 'N'][Number(dir)]
              })
        const detail =
          'role' in a
            ? a.role + ' → ' + a.intention + (a.rest ? ' · ' + Math.ceil(a.rest) + ' s' : '')
            : a.kind +
              (foot.driverAway(a)
                ? ' · driver away'
                : ' · ' + (foot.loads.get(a)?.length ?? 0) + ' aboard')
        label.textContent = [
          clock + ' · ' + area + ' · demand ' + activity(area, traffic.cityTime).toFixed(2) + '×',
          foot.walkers.filter((w) => !w.indoors).length +
            ' outside · ' +
            foot.walkers.filter((w) => w.indoors).length +
            ' inside · ' +
            traffic.cars.length +
            ' vehicles',
          detail + ' · ' + eye.distanceTo(a.p).toFixed(1) + ' m',
          '#' + a.id + ' · ' + a.status,
          'Route (m)  ' + route.join(' → '),
        ].join('\n')
      }
      life.replaceChildren(label)
      for (const n of [-1, 1]) {
        const b = document.createElement('button')
        b.disabled = actors.length < 2
        b.textContent = n === 1 ? 'Next person or car' : 'Previous'
        b.onclick = () => {
          index = (index + n + actors.length) % actors.length
          update()
        }
        life.append(b)
      }
      update()
      render()
      dialog.showModal()
    },
    hide() {
      dialog.querySelector('.sc-life div')!.replaceChildren()
      dialog.close()
    },
  }
}
