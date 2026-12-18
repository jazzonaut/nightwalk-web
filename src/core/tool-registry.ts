// Canonical equipment IDs and controls. Registry order is the wheel order in each session.
import type { Game } from './game.ts'
import { beacons, tools } from './config.ts'

type Session = 'city' | 'range' | 'watch' | 'deployment'

interface Definition {
  sessions: readonly Session[]
  wheel: 'cycle' | 'optics'
  use: (game: Game, right: boolean) => void
  equip?: (game: Game) => void
  hint?: (game: Game) => string
  reach?: (game: Game) => number
}

const field = ['city', 'deployment'] as const
const city = ['city'] as const

function ziplineHint(game: Game): string {
  if (game.riddenCable) return '{forward}/{back} Ride  ·  {jump} Jump off'
  if (game.hoveredCable)
    return game.findCable(tools.zipline.transfer_distance, true, true)
      ? '{interact} Attach  ·  Right click Remove'
      : 'Right click Remove cable'
  if (!game.anchor) return 'Click Set first anchor'
  const { point, normal, range } = game.toolTarget()
  const length = normal.lengthSq()
    ? game.anchor.point.distanceTo(point).toFixed(1) + ' / ' + range + ' m'
    : 'Max ' + range + ' m'
  return 'Click Set second anchor • ' + length + ' • Right click Cancel'
}

function optics(primary: (game: Game) => void) {
  return (game: Game, right: boolean) => {
    const range = game.range
    if (!range) return
    if (right) range.scoped = !range.scoped
    else primary(game)
  }
}

const definitions = {
  '': { sessions: city, wheel: 'cycle', use: () => {} },
  Rifle: {
    sessions: ['range', 'deployment'],
    wheel: 'optics',
    equip: (game) => game.range?.equipOptics(false),
    use: optics((game) => game.range?.fire(game)),
    hint: () => 'Fire',
  },
  Binoculars: {
    sessions: ['watch', 'deployment'],
    wheel: 'optics',
    equip: (game) => game.range?.equipOptics(true),
    use: optics((game) => game.range?.watch?.record(game)),
    hint: () => 'Log sighting',
  },
  Spotlight: {
    sessions: field,
    wheel: 'cycle',
    use: () => {},
    hint: () => 'Light follows your aim',
  },
  Prism: {
    sessions: city,
    wheel: 'cycle',
    use: (game, right) => game.clickPrism(right),
    reach: () => beacons.prism.max_placement_distance,
    hint: () => 'Click Place prism on a surface or beam',
  },
  Zipline: {
    sessions: field,
    wheel: 'cycle',
    use: (game, right) => game.clickZipline(right),
    reach: (game) => tools.zipline.max_distance * game.difficulty.range,
    hint: ziplineHint,
  },
  Decoy: {
    sessions: ['deployment'],
    wheel: 'cycle',
    use: (game, right) => {
      if (!right) game.range?.deployment?.toss(game)
    },
    hint: () => 'Click Throw distraction',
  },
} satisfies Record<string, Definition>

/** Stable selected tool ID shared by gameplay, menus and both HUDs. */
export type Tool = keyof typeof definitions

/** Empty hands use the empty ID. Other IDs double as the equipment label. */
export const toolRegistry: Readonly<Record<Tool, Definition>> = definitions

function available(session: Session): readonly Tool[] {
  return (Object.keys(toolRegistry) as Tool[]).filter((id) =>
    toolRegistry[id].sessions.includes(session),
  )
}

/** Ordered equipment per session. The first item is equipped on entry. */
export const loadouts = {
  city: available('city'),
  range: available('range'),
  watch: available('watch'),
  deployment: available('deployment'),
}
