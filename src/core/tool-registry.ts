// City equipment and wheel order.
import type { Game } from './game.ts'
import { tools } from './config.ts'

interface Definition {
  wheel: 'cycle' | 'optics'
  use: (game: Game, right: boolean, modified: boolean) => void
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
  Kinesis: {
    wheel: 'cycle',
    use: (game, right, modified) => game.kinesis.use(game, right, modified),
    reach: () => tools.kinesis.reach_m,
    hint: ({ kinesis }) =>
      kinesis.rewinding
        ? 'Rewinding · ' + kinesis.seconds.toFixed(1) + ' s left · Release to stop'
        : kinesis.holding
          ? 'Click Throw · Right click Drop · Wheel Distance'
          : 'Click Grab · Right click Blink · Ctrl + click Ledge · Ctrl + right click Hold to rewind',
  },
  Zipline: {
    wheel: 'cycle',
    use: (game, right) => game.clickZipline(right),
    reach: (game) => tools.zipline.max_distance * game.difficulty.range,
    hint: ziplineHint,
  },
  Spotlight: {
    wheel: 'cycle',
    use: () => {},
    hint: () => 'Light follows your aim',
  },
  Rifle: {
    wheel: 'optics',
    use: optics((game) => game.range?.fire(game)),
    hint: () => 'Fire',
  },
} satisfies Record<string, Definition>

/** Stable selected tool ID shared by gameplay, menus and both HUDs. */
export type Tool = keyof typeof definitions

/** Empty hands use the empty ID. Other IDs double as the equipment label. */
export const toolRegistry: Readonly<Record<Tool, Definition>> = definitions

/** Digit zero starts empty-handed. Slots and wheel order are identical. */
export const cityTools: readonly Tool[] = Object.keys(definitions) as Tool[]
