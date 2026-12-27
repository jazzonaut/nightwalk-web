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
  overclock: 'KeyB',
  drive: 'KeyG',
  motorway: 'KeyM',
  gravity_well: 'KeyZ',
  spectral: 'KeyU',
  fold: 'KeyI',
  weather: 'KeyO',
  wall_run: 'KeyP',
  ability_labels: 'AltLeft',
  courier: 'KeyC',
  lift: 'KeyL',
  floor: 'KeyK',
  grounded: 'KeyV',
  previous_preset: 'ArrowUp',
  next_preset: 'ArrowDown',
  race: 'KeyR',
} as const satisfies Record<Action, string>

/** Contextual names reuse existing binding slots so saved key swaps apply in every mode. */
export const rifleBindings = {
  restart: 'race',
  thread: 'board',
  steering: 'transit',
  returnToRoof: 'jump',
} as const satisfies Record<string, Action>

type RifleAction = keyof typeof rifleBindings
const rifleInputs = new Map<string, RifleAction>(
  (Object.keys(rifleBindings) as RifleAction[]).map((name) => [actions[rifleBindings[name]], name]),
)

/** Resolve a stable input ID after physical key remapping. */
export function rifleAction(key: string) {
  return rifleInputs.get(key)
}
