// Playable modes, their launch options and the equipment available in each session.
import type { Game } from './game.ts'
import { Blacklist } from './blacklist.ts'
import { duel } from './config.ts'
import { loadouts, type Tool } from './tool-registry.ts'

/** A session starts on a fresh game. Only terrace sessions require the actor assets. */
interface Session {
  label: string
  tools: readonly Tool[]
  terrace: boolean
  start: (game: Game) => Blacklist | undefined
}

function mission(setup: (range: Blacklist, game: Game) => void) {
  return (game: Game) => {
    const range = new Blacklist()
    setup(range, game)
    return range
  }
}

/** Stable session IDs shared by game startup, retries and menu actions. */
export const sessions = {
  city: { label: 'Start game', tools: loadouts.city, terrace: false, start: () => undefined },
  deployment: {
    label: 'Deploy',
    tools: loadouts.deployment,
    terrace: true,
    start: mission((range, game) => range.deploy(game)),
  },
  practice: {
    label: 'Shooting range',
    tools: loadouts.range,
    terrace: false,
    start: mission((range, game) => range.reset(game)),
  },
  duel: {
    label: 'Counter-sniper',
    tools: loadouts.range,
    terrace: false,
    start: mission((range, game) => {
      range.reset(game, duel.start_station, true)
      range.scoped = true
      range.power = range.zoom = duel.initial_zoom
    }),
  },
  surveillance: {
    label: 'Begin watch',
    tools: loadouts.watch,
    terrace: true,
    start: mission((range, game) => range.observe(game)),
  },
} satisfies Record<string, Session>

/** Each launch ID selects one setup and loadout. */
export type SessionId = keyof typeof sessions

interface Mode {
  name: string
  description: string
  playerFlight: boolean
  primary: SessionId
  training: readonly SessionId[]
}

/** Menu order is independent of the mode IDs persisted in preferences. */
export const gameModes = {
  silence: {
    name: 'Silence',
    description: 'Explore the city, collect pickups and solve beam puzzles.',
    playerFlight: true,
    primary: 'city',
    training: [],
  },
  blacklist: {
    name: 'Blacklist',
    description: 'Scout the rooftops and plan a long-range shot.',
    playerFlight: false,
    primary: 'deployment',
    training: ['practice', 'duel', 'surveillance'],
  },
} as const satisfies Record<string, Mode>

/** Stable save key. Old numeric choices fall back to the default. */
export type ModeId = keyof typeof gameModes

/** Initial selection on first play and after resetting preferences. */
export const defaultMode: ModeId = 'silence'

/** Ordered list of mode keys for the new game selector. */
export const modeIds = Object.keys(gameModes) as ModeId[]

/** Resolve the parent mode for a primary or training session. */
export function modeForSession(session: SessionId) {
  for (const id of modeIds) {
    const mode: Mode = gameModes[id]
    if (mode.primary === session || mode.training.includes(session)) return id
  }
  throw RangeError('Unregistered game session ' + session)
}
