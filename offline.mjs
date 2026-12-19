// Package the final Vite output, including public files and lazy imports.
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'

/** Vite build plugin. Every change to the worker or its payload gets a fresh cache. */
export function offline() {
  return {
    name: 'nightwalk-offline',
    apply: 'build',
    writeBundle({ dir }) {
      const worker = readFileSync(new URL('./src/offline-worker.js', import.meta.url), 'utf8')
      const files = readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile() && entry.name !== 'sw.js')
        .map((entry) => join(entry.parentPath, entry.name))
      files.sort()
      const paths = files.map((file) => relative(dir, file).replaceAll('\\', '/'))
      const hash = createHash('sha256').update(worker).update(JSON.stringify(paths))
      for (const file of files) hash.update(readFileSync(file))
      writeFileSync(
        join(dir, 'sw.js'),
        'const version=' +
          JSON.stringify(hash.digest('hex')) +
          ', files=' +
          JSON.stringify(paths) +
          ';\n' +
          worker,
      )
    },
  }
}
