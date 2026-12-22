// Stable action IDs used by simulation, saved bindings, menus and keyboard input.
import type { controlSettings as settings } from './config.ts'

/** Name of an action in data/controls.json. */
export type Action = keyof typeof settings.bindings

/**
 * Stable action IDs per action. Game input and older saves use these IDs.
 * The physical keys are independent, including when two defaults exchange places.
 */
export const actions = {
  rest: 'KeyX',
  immersive: 'KeyH',
  forward: 'KeyW',
  back: 'KeyS',
  left: 'KeyA',
  right: 'KeyD',
  jump: 'Space',
  run: 'ShiftLeft',
  flight: 'Tab',
  overhead: 'KeyQ',
  city_tour: 'KeyN',
  interact: 'KeyE',
  transit: 'KeyT',
  board: 'KeyF',
  drive: 'KeyG',
  motorway: 'KeyM',
  courier: 'KeyC',
  lift: 'KeyL',
  floor: 'KeyK',
  grounded: 'KeyV',
  previous_preset: 'ArrowUp',
  next_preset: 'ArrowDown',
  race: 'KeyR',
} as const satisfies Record<Action, string>

/** Contextual names reuse existing binding slots so saved key swaps apply in every mode. */
export const missionBindings = {
  restart: 'race',
  nextRoof: 'grounded',
  inspectRival: 'immersive',
  overclock: 'overhead',
  thread: 'board',
  steering: 'transit',
  returnToRoof: 'jump',
  interact: 'interact',
} as const satisfies Record<string, Action>

type MissionAction = keyof typeof missionBindings
const missionInputs = new Map<string, MissionAction>(
  (Object.keys(missionBindings) as MissionAction[]).map((name) => [
    actions[missionBindings[name]],
    name,
  ]),
)

/** Resolve a stable input ID after physical key remapping. */
export function missionAction(key: string) {
  return missionInputs.get(key)
}
