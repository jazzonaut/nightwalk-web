// Shared snapshot of available actions for the pause panel and in-game wheel.
import { weatherModes } from '../core/weather-mode.ts'
import { toolIcon } from './tool-icons.ts'
import { type Tool } from '../core/tool-registry.ts'
import { interactions } from '../core/interactions.ts'
import { rifleBindings, type Action as Command } from '../core/actions.ts'
import type { Game } from '../core/game.ts'
import { controlSettings } from '../core/config.ts'
import { actions, hintKey, expandHint } from './controls.ts'

/** Build a snapshot while simulation is stopped. Each choice runs once on resume. */
export function sessionActions(game: Game, resume: () => void) {
  const panel = document.createElement('section')
  panel.className = 'session-actions'
  const heading = document.createElement('strong')
  const help = document.createElement('small')
  const { title, hint, items } = sessionChoices(game)
  heading.textContent = title
  help.textContent = document.body.classList.contains('touch-mode')
    ? 'Tap a choice to continue. Open Actions during play for shortcuts.'
    : hint
  panel.append(heading, help)
  for (const { shortcut, label, run, tool } of items) {
    const button = document.createElement('button')
    if (tool) button.innerHTML = toolIcon(tool)
    else if (shortcut) {
      const key = document.createElement('kbd')
      key.textContent = shortcut
      key.setAttribute('aria-hidden', 'true')
      button.append(key)
    }
    button.append(' ' + label)
    button.onclick = () => {
      run()
      resume()
    }
    panel.append(button)
  }
  const weather = document.createElement('label')
  weather.className = 'weather-choice'
  weather.textContent = hintKey('weather') + ' · Weather'
  const select = document.createElement('select')
  for (const mode of weatherModes) select.add(new Option(mode, mode))
  select.value = game.weatherMode
  select.onchange = () => game.setWeather(weatherModes[select.selectedIndex])
  weather.append(select)
  help.after(weather)
  return panel
}

/** Available one-shot commands in priority order, resolved against a frozen game. */
export function sessionChoices(game: Game, surface: 'pause' | 'wheel' = 'pause') {
  const quick = surface === 'wheel'
  let title = '',
    hint = ''
  const items: {
    command: Command | 'equip'
    tool?: Tool
    label: string
    shortcut: string
    run: () => void
  }[] = []
  function context(name: string, help: string) {
    title = quick ? name : name + ' · ' + game.difficulty.name
    hint = expandHint(help)
  }

  function add(command: Command, label: string) {
    items.push({
      command,
      label,
      shortcut: hintKey(command),
      run: () => game.key(actions[command]),
    })
  }

  function addEquipment() {
    for (const tool of game.availableTools) {
      if (!game.canEquip(tool)) continue
      items.push({
        command: 'equip',
        tool,
        label: tool ? 'Equip ' + tool : 'Stow tool',
        shortcut: '',
        run: () => {
          game.tool = tool
        },
      })
    }
  }

  function addInteractions() {
    for (const entry of interactions(game)) {
      if (entry.available && !entry.available(game)) continue
      add(entry.command, typeof entry.label === 'string' ? entry.label : entry.label(game))
    }
  }

  const { range, street } = game
  const { sky, seat, air } = street
  if (range?.health.dead) {
    context('On foot', 'Vehicle explosion')
    add(rifleBindings.restart, 'Respawn')
  } else if (street.aboard && !range?.health.dead) vehicleActions()
  else if (range?.tracking) {
    context('Thread', 'Guide the shot')
    add(rifleBindings.returnToRoof, 'Return')
    rifleShortcuts()
  } else cityActions()
  if (!range?.health.dead && !items.some((item) => item.command === 'overclock')) addOverclock()
  if (!range?.health.dead && !quick) {
    add('gravity_well', game.powers.active ? 'Collapse Gravity Well' : 'Gravity Well')
    add('spectral', game.powers.spectral ? 'End Spectral Vision' : 'Spectral Vision')
    add('fold', game.powers.folding ? 'Unfold City' : 'Fold City')
    add('wall_run', game.wallRun.enabled ? 'End Parkour' : 'Parkour')
  }
  return { title, hint, items }

  function addOverclock() {
    add('overclock', range?.overclock ? 'End Overclock' : 'Overclock')
  }

  function rifleShortcuts() {
    if (game.tool !== 'Rifle' || !range) return
    addOverclock()
    if (!game.boardingPriority)
      add(rifleBindings.thread, range.armed ? 'Disable Thread' : 'Enable Thread')
    if (!quick || !range.guidance)
      add(rifleBindings.steering, range.guidance ? 'Watch only' : 'Enable steering')
  }

  function vehicleActions() {
    if (sky) {
      context(
        'Skycraft',
        '{forward}/{back} Speed  ·  {left}/{right} Turn  ·  {jump} Climb  ·  {overhead} Descend  ·  {run} Boost',
      )
    } else if (air) {
      context('Air shuttle', 'Automatic exit at the next platform')
    } else if (seat) {
      const car = seat.car
      context(
        controlSettings.vehicles[car.kind],
        seat.drive
          ? car.free
            ? '{forward}/{back} Speed  ·  {left}/{right} Steer  ·  {run} Nitro  ·  {overhead} Handbrake  ·  {jump} Jump'
            : '{forward}/{back} Speed  ·  {left}/{right} Turn  ·  Hold {run} to change lanes'
          : 'Right click to exit onto the roof',
      )
    }
    addInteractions()
  }

  function cityActions() {
    if (game.vertical.riding) {
      context('In transit', 'Resume to continue')
    } else if (game.overheadView) {
      context('Overhead', 'Wheel to zoom')
      addInteractions()
    } else {
      context(
        game.flight ? 'Flight' : 'On foot',
        'Click an action to resume  ·  Middle click to reopen',
      )
      addInteractions()
      if (!game.resting) addEquipment()
      if (game.tool === 'Rifle' && !game.resting) rifleShortcuts()
      else addOverclock()
      if (game.canFly) add('flight', game.flight ? 'Stop flying' : 'Fly')
      if (game.tool === 'Rifle' && !game.resting && quick) return
      if (quick) {
        if (street.goal) add('race', 'Cancel run')
        add('transit', 'Transit guide')
        add('overhead', 'Overhead view')
        return
      }
      if (game.ground && !game.flight)
        add('grounded', game.walkingOnly ? 'Allow flight' : 'Walking only')
      if (game.tool !== 'Rifle') add('transit', 'Transit guide')
      add('overhead', 'Overhead view')
      add('immersive', game.immersive ? 'Show HUD' : 'Hide HUD')
      if (street.goal) add('race', 'Cancel run')
      else {
        add('race', 'Street race')
        add('courier', 'Courier run')
      }
    }
  }
}
