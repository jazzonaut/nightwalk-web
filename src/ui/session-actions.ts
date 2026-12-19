// Shared snapshot of available actions for the pause panel and in-game wheel.
import { toolIcon } from './tool-icons.ts'
import { toolRegistry, type Tool } from '../core/tool-registry.ts'
import { interactions } from '../core/interactions.ts'
import { missionBindings, type Action as Command } from '../core/actions.ts'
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
    title = game.session === 'deployment' ? name + ' · ' + game.contractLevel.name : name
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
  if (game.session === 'city' && range?.health.dead) {
    context('Silence', 'Vehicle explosion')
    add(missionBindings.restart, 'Respawn')
  } else if (street.aboard && !range?.resolved && !range?.health.dead) vehicleActions()
  else if (range && (game.session !== 'city' || range.tracking)) rifleActions(range)
  else cityActions()
  return { title, hint, items }

  function liftActions() {
    if (game.vertical.riding) return
    const here = game.vertical.nearby(game)
    if (here?.inside) add('floor', 'Choose floor')
    add('lift', here ? (here.inside ? 'Travel' : 'Call lift') : 'Find lift')
  }

  function rifleShortcuts() {
    if (game.tool !== 'Rifle' || !range) return
    add(missionBindings.overclock, range.overclock ? 'End Overclock' : 'Overclock')
    if (!game.boardingPriority)
      add(missionBindings.thread, range.armed ? 'Disable Thread' : 'Enable Thread')
    if (!quick || !range.guidance)
      add(missionBindings.steering, range.guidance ? 'Watch only' : 'Enable steering')
  }

  function rifleActions(range: NonNullable<Game['range']>) {
    if (range.surveillance) {
      context(
        'Blue Hour',
        'Click to log a sighting  ·  Wheel to zoom  ·  Right click for a wide view',
      )
      if (range.surveillance.focused) add(missionBindings.interact, 'Log sighting')
      add(missionBindings.restart, 'Restart watch')
      return
    }
    const deployment = range.deployment
    if (range.roaming && !range.tracking) {
      context(range.inbox[0].site.name, 'Run score · ' + game.score)
      if (range.health.dead) add(missionBindings.restart, 'New run')
      else {
        if (!game.hoveredCable) add(missionBindings.interact, 'Accept contract')
        addInteractions()
        addEquipment()
        rifleShortcuts()
        if (range.inbox.length > 1) add(missionBindings.restart, 'Other offer')
        liftActions()
      }
      return
    }
    if (deployment && range.resolved) {
      context(deployment.watch.contract.site.name, 'Run score · ' + game.score)
      if (!range.health.dead) add(missionBindings.interact, 'Accept contract')
      else add(missionBindings.restart, 'New run')
      return
    }
    if (deployment) {
      if (!range.tracking) {
        addInteractions()
        liftActions()
      }
      addEquipment()
      if (game.tool !== 'Rifle' && game.tool !== 'Binoculars') {
        context(deployment.watch.contract.site.name, toolRegistry[game.tool].hint?.(game) ?? '')
        if (!quick) add(missionBindings.restart, 'Restart deployment')
        return
      }
      if (game.tool === 'Binoculars') {
        context(
          deployment.watch.contract.site.name,
          range.scoped
            ? 'Click to log a sighting  ·  Wheel to zoom'
            : 'Right click to raise binoculars  ·  Wheel to switch tools',
        )
        if (deployment.watch.focused) add(missionBindings.interact, 'Log sighting')
        if (!quick) add(missionBindings.restart, 'Restart deployment')
        return
      }
    }
    const duel = range.duel
    if (range.tracking) {
      context('Bullet flight', 'Move the mouse to steer. Right click to return.')
      addInteractions()
      add(missionBindings.steering, range.guidance ? 'Watch only' : 'Enable steering')
      if (range.roaming) return
    } else {
      context(
        deployment
          ? deployment.watch.contract.site.name
          : duel
            ? 'Counter-sniper'
            : 'Practice range',
        deployment && !range.scoped
          ? 'Wheel to switch tools  ·  Right click to scope  ·  Click to fire'
          : duel
            ? '{left}/{right} Move  ·  Hold {back} for cover  ·  Wheel to zoom'
            : 'Right click to scope  ·  Wheel to zoom  ·  Click to fire',
      )
      if (deployment) rifleShortcuts()
      else if (!range.resolved) {
        add(
          missionBindings.thread,
          range.armed ? 'Disable bullet cam' : range.guidance ? 'Guide shots' : 'Watch shots',
        )
        if (!range.guidance) add(missionBindings.steering, 'Enable steering')
        if (!duel || duel.charge > 0)
          add(missionBindings.overclock, range.overclock ? 'End slow motion' : 'Slow time')
        if (!deployment) add(missionBindings.interact, 'Measure distance')
      }
      if (duel)
        add(missionBindings.inspectRival, duel.inspecting ? 'Hide rival notes' : 'Inspect rival')
    }
    if (quick && deployment) return
    add(
      missionBindings.restart,
      deployment ? 'Restart deployment' : duel ? 'Rematch' : 'Reset shot',
    )
    if (!deployment) add(missionBindings.nextRoof, 'Next roof')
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
    if (game.vertical.riding || game.flyby) {
      context('In transit', 'Resume to continue')
    } else if (game.viewPrism) {
      context('Prism', 'Wheel to zoom')
      addInteractions()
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
      if (game.tool !== 'Rifle') {
        add('transit', 'Transit guide')
        add('overhead', 'Overhead view')
      }
      add('immersive', game.immersive ? 'Show HUD' : 'Hide HUD')
      if (street.goal) add('race', 'Cancel run')
      else {
        add('race', 'Street race')
        add('courier', 'Courier run')
      }
    }
  }
}
