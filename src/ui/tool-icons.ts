// Shared equipment silhouettes for the pause panel and action wheel.
import type { Tool } from '../core/tool-registry.ts'

const paths: Record<Exclude<Tool, ''>, string> = {
  Kinesis: 'M12 5l6 7-6 7-6-7zM6 3a11 11 0 0 0 0 18M18 3a11 11 0 0 1 0 18M12 10v4',
  Rifle: 'M2 12h20M3 12v5l5-3h7v-2M10 12l1 5h3l-1-3M9 7h6l2-1v3l-2-1H9zM12 8v4M20 12v-2',
  Spotlight: 'M3 10h7l4-3v10l-4-3H3zM18 9l3-2m-3 5h4m-4 3 3 2',
  Zipline: 'M2 8 22 3M9 7l1 4 5-1-1-4M12 11v4a3 3 0 1 1-3 3M6 13l12-3',
}

/** Decorative 24-unit line icon. The adjacent label supplies the accessible name. */
export function toolIcon(tool: Tool) {
  if (!tool) return ''
  return '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="' + paths[tool] + '"/></svg>'
}
