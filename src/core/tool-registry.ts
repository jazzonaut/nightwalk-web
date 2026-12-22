// Canonical equipment IDs and controls. Each loadout specifies its wheel order.
import type { Game } from './game.ts'
import { beacons, tools } from './config.ts'

interface Definition {
  wheel: 'cycle' | 'optics'
  use: (game: Game, right: boolean) => void
  equip?: (game: Game) => void
  hint?: (game: Game) => string
  reach?: (game: Game) => number
}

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
  '': { wheel: 'cycle', use: () => {} },
  Rifle: {
    wheel: 'optics',
    equip: (game) => game.range?.equipOptics(false),
    use: optics((game) => game.range?.fire(game)),
    hint: () => 'Fire',
  },
  Binoculars: {
    wheel: 'optics',
    equip: (game) => game.range?.equipOptics(true),
    use: optics((game) => game.range?.watch?.record(game)),
    hint: () => 'Log sighting',
  },
  Spotlight: {
    wheel: 'cycle',
    use: () => {},
    hint: () => 'Light follows your aim',
  },
  Prism: {
    wheel: 'cycle',
    use: (game, right) => game.clickPrism(right),
    reach: () => beacons.prism.max_placement_distance,
    hint: () => 'Click Place prism on a surface or beam',
  },
  Zipline: {
    wheel: 'cycle',
    use: (game, right) => game.clickZipline(right),
    reach: (game) => tools.zipline.max_distance * game.difficulty.range,
    hint: ziplineHint,
  },
  Decoy: {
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

/** Digit 0 is empty hands. Slots 1 onward follow the session wheel order. */
export function toolSlots(options: readonly Tool[]): readonly Tool[] {
  return ['', ...options.filter((tool) => tool !== '')]
}

/** First item starts equipped. Reverse scroll reaches Zipline or Decoy from spawn. */
export const loadouts = {
  city: ['', 'Spotlight', 'Prism', 'Rifle', 'Zipline'],
  range: ['Rifle'],
  watch: ['Binoculars'],
  deployment: ['Rifle', 'Binoculars', 'Spotlight', 'Zipline', '', 'Decoy'],
} as const satisfies Record<string, readonly Tool[]>
