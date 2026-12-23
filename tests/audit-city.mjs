// Run in a fresh process so seeded module caches always belong to a single city.
import { parseArgs } from 'node:util'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { worldgen } from '../src/core/config.ts'

const { values } = parseArgs({
  options: {
    seed: { type: 'string' },
    i: { type: 'string' },
    j: { type: 'string' },
    radius: { type: 'string' },
    strict: { type: 'boolean' },
    help: { type: 'boolean' },
  },
})
if (values.help) {
  console.log('pnpm audit:city [--seed 12345] [--i 0 --j 0] [--radius 25] [--strict]')
  process.exit(0)
}
const seed = Number(values.seed ?? worldgen.seed)
if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff)
  throw new RangeError('Expected unsigned 32-bit seed')
worldgen.seed = seed
const { auditCity } = await import('./city-report.mjs')
const i = Number(values.i ?? 0),
  j = Number(values.j ?? 0),
  radius = Number(values.radius ?? worldgen.audit.radius_chunks)
const report = auditCity(i, j, radius)
const dir = 'artifacts/city-audit/' + [seed, i, j, radius].join('_') + '_regional'
await mkdir(dir, { recursive: true })
const json = JSON.stringify(report)
const template = await readFile(new URL('./city-map.html', import.meta.url), 'utf8')
await writeFile(dir + '/report.json', json)
await writeFile(
  dir + '/index.html',
  template.replace('/*REPORT*/', () => json.replaceAll('<', '\\u003c')),
)
console.table(report.summary)
{
  console.log(
    'Civic centres',
    report.centres.length,
    'beside R03',
    report.centres.filter((c) => c.station).length,
  )
  const counts = (items, key) =>
    Object.fromEntries(Object.entries(Object.groupBy(items, key)).map(([k, v]) => [k, v.length]))
  console.table(counts(report.buildings, (b) => b.use))
  console.table(counts(report.roads, (r) => r[5]))
  console.table(counts(report.stops, (s) => s.line + ' ' + s.heading))
  const walks = report.centres.map((c) => c.walk?.distance ?? Infinity).sort((a, b) => a - b)
  console.log(
    'Centre corners within',
    worldgen.planner.centre_reach_m,
    'm of a bus',
    walks.filter((d) => d <= worldgen.planner.centre_reach_m).length,
    'of',
    walks.length,
    'Longest walk (m)',
    walks.at(-1),
  )
  console.log(
    'Extended R03 concourses',
    report.stations.filter((s) => s.landing && s.platformZ !== s.landing[1]).length,
  )
}
console.log('Ground footprint (m²)', Math.round(report.footprintM2))

console.log('Planned parcels', report.parcels.length, 'Alley segments', report.alleys.length)
console.log(dir + '/index.html', dir + '/report.json')
if (
  report.summary.overlaps ||
  report.summary.clearanceFailures ||
  report.summary.brokenLinks ||
  (values.strict && report.summary.missingLandings)
)
  process.exitCode = 1
