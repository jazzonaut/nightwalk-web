// Shared equipment silhouettes for the pause panel and action wheel.
import type { Tool } from '../core/tool-registry.ts'

const paths: Record<Exclude<Tool, ''>, string> = {
  Rifle: 'M2 12h20M3 12v5l5-3h7v-2M10 12l1 5h3l-1-3M9 7h6l2-1v3l-2-1H9zM12 8v4M20 12v-2',
  Binoculars:
    'M2 15a4 4 0 1 0 8 0 4 4 0 1 0-8 0M14 15a4 4 0 1 0 8 0 4 4 0 1 0-8 0M2 15l3-9h4l1 9m4 0 1-9h4l3 9M10 11h4',
  Spotlight: 'M3 10h7l4-3v10l-4-3H3zM18 9l3-2m-3 5h4m-4 3 3 2',
  Prism: 'M3 18 12 4l9 14H3zM12 4v10l9 4M12 14l-9 4',
  Zipline: 'M2 8 22 3M9 7l1 4 5-1-1-4M12 11v4a3 3 0 1 1-3 3M6 13l12-3',
  Decoy: 'M10 9h4v9l-2 2-2-2zM12 9V5M7 7q-4 4 0 8M17 7q4 4 0 8M4 4q-7 7 0 14M20 4q7 7 0 14',
}

/** Decorative 24-unit line icon. The adjacent label supplies the accessible name. */
export function toolIcon(tool: Tool) {
  if (!tool) return ''
  return '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="' + paths[tool] + '"/></svg>'
}
