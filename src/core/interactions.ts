// Ordered world interactions shared by mouse clicks, contextual menus and prompts.
import { missionBindings, type Action } from './actions.ts'
import { tools } from './config.ts'
import type { Game } from './game.ts'

interface Interaction {
  command: Action
  mouse?: 'left' | 'right'
  label: string | ((game: Game) => string)
  available?: (game: Game) => boolean
}

function canAttach(game: Game) {
  return (
    game.tool === 'Zipline' &&
    !game.hovered &&
    !!game.findCable(tools.zipline.transfer_distance, true, true)
  )
}

const cable: Interaction[] = [
  { command: 'interact', label: 'Attach to cable', available: canAttach },
]

const board: Interaction = {
  command: 'board',
  mouse: 'left',
  label: (g) => (g.street.waiting ? 'Leave queue' : 'Board'),
  available: (g) => g.boardingPriority,
}
const field: Interaction[] = [...cable, board]
const onFoot: Interaction[] = [
  ...cable,
  { command: 'floor', label: 'Choose floor', available: (g) => !!g.vertical.nearby(g)?.inside },
  {
    command: 'lift',
    mouse: 'left',
    label: (g) => (g.vertical.nearby(g)?.inside ? 'Travel' : 'Call lift'),
    available: (g) => !!g.vertical.nearby(g),
  },
  { command: 'rest', mouse: 'left', label: 'Sit', available: (g) => !!g.seat },
  {
    command: 'interact',
    mouse: 'left',
    label: (g) =>
      g.hovered ? 'View prism' : g.source?.id === g.nearby?.id ? 'Cancel sync' : 'Activate beacon',
    available: (g) => !!(g.hovered || g.nearby) && !canAttach(g),
  },
  board,
  { command: 'lift', label: 'Find lift', available: (g) => !g.vertical.nearby(g) },
]
const sitting: Interaction[] = [{ command: 'rest', mouse: 'left', label: 'Stand' }]
const prism: Interaction[] = [{ command: 'interact', mouse: 'right', label: 'Leave prism' }]
const overhead: Interaction[] = [{ command: 'overhead', label: 'Return to street' }]
const exit: Interaction = { command: 'board', mouse: 'right', label: 'Exit to roof' }
const sky: Interaction[] = [
  { command: 'drive', mouse: 'left', label: (g) => (g.street.sky?.piloting ? 'Hover' : 'Pilot') },
  exit,
]
const shuttle: Interaction[] = [
  {
    command: 'board',
    mouse: 'right',
    label: 'Leave shuttle',
    available: (g) => !!g.street.air?.at,
  },
]
const vehicle: Interaction[] = [
  {
    command: 'interact',
    mouse: 'left',
    label: (g) =>
      g.street.busAt(g.street.publicBus!)
        ? 'Get off'
        : g.street.stopRequested
          ? 'Cancel stop'
          : 'Request stop',
    available: (g) => !!g.street.publicBus,
  },
  {
    command: 'interact',
    label: 'Next vehicle',
    available: (g) => !g.street.publicBus && !g.street.seat?.drive,
  },
  {
    command: 'interact',
    label: 'Right vehicle',
    available: (g) =>
      !!(
        g.street.seat?.drive &&
        g.street.seat.car.free?.overturned &&
        g.street.seat.car.free.touching
      ),
  },
  { command: 'drive', mouse: 'left', label: (g) => (g.street.seat?.drive ? 'Ride' : 'Drive') },
  {
    command: 'motorway',
    label: (g) => (g.street.seat?.car.motorwayRequested ? 'Cancel ramp' : 'Take ramp'),
    available: (g) => !!g.street.seat?.drive && g.street.seat.car.kind !== 'bus',
  },
  exit,
]
const nextContract: Interaction[] = [{ command: 'interact', mouse: 'left', label: 'Next contract' }]
const flight: Interaction[] = [
  { command: missionBindings.returnToRoof, mouse: 'right', label: 'Return to roof' },
]
const none: Interaction[] = []

/** Context takes precedence over equipment. Within a context the first matching click wins. */
export function interactions(game: Game): readonly Interaction[] {
  if (game.range) {
    if (game.range.deployment?.next && !game.range.health.dead) return nextContract
    if (game.range.tracking) return flight
    if (!game.range.canUseTool) return none
    if (!game.fieldPlay) return none
  }
  if (game.vertical.riding || game.flyby) return none
  if (game.overheadView) return overhead
  if (game.street.sky) return sky
  if (game.street.air) return shuttle
  if (game.street.seat) return vehicle
  if (game.resting) return sitting
  if (game.viewPrism) return prism
  return game.session === 'deployment' ? field : onFoot
}

/** Return an action, 'tool' for the equipped handler, or undefined where input is blocked. */
export function clickAction(game: Game, right: boolean) {
  const list = interactions(game)
  if ((list === onFoot || list === field) && game.tool) return 'tool'
  const mouse = right ? 'right' : 'left'
  for (const entry of list) {
    if (entry.mouse === mouse && (!entry.available || entry.available(game))) return entry.command
  }
  if (!game.street.aboard && game.range?.canUseTool && !game.fieldPlay) return 'tool'
}
