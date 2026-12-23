// Persistence of player preferences in localStorage, including migration of
// older saves. Storage can be unavailable; then changes last for the page.

import { restoreLevels } from '../audio/levels.ts'
import { presets } from '../core/config.ts'
import { bindings, restoreBindings } from './controls.ts'
import { defaults, normalizeSettings, type Preferences } from './preferences.ts'

/** localStorage key for the saved preferences. */
const storageKey = 'nightwalk'

/** Save format version. Saves without it use the old audio level curves. */
const audioVersion = 2

/**
 * Load saved preferences over the defaults, migrate older saves and replace
 * invalid values. Saved key bindings are applied to the shared `bindings`
 * object, which the returned preferences then reference.
 */
export function loadPreferences(initial = defaults): Preferences {
  const prefs = { ...initial, bindings }
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? '{}')
    // Only carry active settings forward when a previous release saved additional fields.
    for (const key of Object.keys(initial)) {
      if (Object.hasOwn(saved, key)) Object.assign(prefs, { [key]: saved[key] })
    }
    // Older builds saved Neon Wash automatically even on the first launch.
    // Once migrated, an explicit choice of Neon Wash persists like any other.
    if (!saved.visualVersion && presets[saved.preset]?.name === 'Neon Wash')
      prefs.preset = initial.preset
    Object.assign(prefs, restoreLevels(saved))
    // Older saves used SFX for both movement and environmental sounds.
    if (saved.ambienceVolume === undefined) prefs.ambienceVolume = prefs.sfxEnabled ? prefs.sfx : 0
  } catch {}
  normalizeSettings(prefs)
  if (!Number.isInteger(prefs.preset) || !presets[prefs.preset]) prefs.preset = initial.preset
  restoreBindings(prefs.bindings)
  prefs.bindings = bindings
  return prefs
}

/** Save preferences, ignoring storage that is full or unavailable. */
export function savePreferences(prefs: Preferences) {
  try {
    localStorage.setItem(storageKey, JSON.stringify({ ...prefs, audioVersion, visualVersion: 1 }))
  } catch {}
}
