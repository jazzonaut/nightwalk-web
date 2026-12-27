// Session weather overrides shared by the pause menu, keyboard and renderer.

/** Ordered cycle. Auto follows the user's dynamic weather preference. */
export const weatherModes = ['Auto', 'Clear', 'Cloudy', 'Rain', 'Storm', 'Fog'] as const

/** Selected weather for this game, independent of the visual preset. */
export type WeatherMode = (typeof weatherModes)[number]
