// Geometry witnesses and reproducibility of the planning baseline.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Box3, Vector3 } from 'three'
import { validateAudit, wallFindings } from '../src/core/city-audit.ts'
import { worldgen } from '../src/core/config.ts'
import { generate } from '../src/core/buildings.ts'
import { planBuildings } from '../src/core/building-plan.ts'
import { structureAudit } from './structure-audit.mjs'
import { auditCity } from './city-report.mjs'

const section = (id, x, y, z) => ({
  id,
  box: new Box3(new Vector3(x, y, z), new Vector3(x + 10, y + 20, z + 10)),
})

test('wall scan ignores contact and same-site overlaps and reports one 3D witness per pair', () => {
  const a = section('a', 0, 0, 0)
  for (const b of [
    section('b', 10, 0, 0),
    section('b', 0, 20, 0),
    section('b', 0, 0, 10),
    section('a', 1, 1, 1),
  ])
    assert.deepEqual(wallFindings([a, b]), [])
  const b = section('b', 9, 15, 2)
  assert.deepEqual(wallFindings([b, a, b]), [
    { rule: 'overlap', ids: ['a', 'b'], x: 9.5, y: 17.5, z: 6, extent: [1, 5, 8] },
  ])
})

test('qualifying walls must face across a chunk boundary on either axis', () => {
  const margin = worldgen.planner.alley_m / 2,
    edge = -worldgen.chunks.size
  const a = section('a', edge - 10 - margin, 0, 0),
    b = section('b', edge + margin, 0, 0)
  assert.equal(wallFindings([a, b])[0].x, edge)
  assert.equal(wallFindings([section('c', 0, 0, -10 - margin), section('d', 0, 0, margin)])[0].z, 0)
  assert.deepEqual(wallFindings([a, section('b', b.box.min.x, 19, 0)]), [])
  assert.deepEqual(wallFindings([a, section('b', b.box.min.x, 0, 9)]), [])
  for (const part of [a, b]) part.box.translate(new Vector3(1, 0, 0))
  assert.deepEqual(wallFindings([a, b]), [])
})

test('reject invalid dimensions, unsafe positions and unbounded scans', () => {
  for (const r of [0, -1, 1.5, NaN, Infinity, worldgen.audit.max_radius_chunks + 1])
    assert.throws(() => validateAudit(r), RangeError)
  assert.throws(() => validateAudit(1, { ...worldgen.audit, facing_height_m: 0 }), RangeError)
  assert.throws(() => auditCity(Infinity, 0, 1), RangeError)
})

test('signed sample reproduces the baseline alley and survives a remote scan', () => {
  const sample = auditCity(-2, -1, 2)
  assert.equal(sample.summary.gapPairs, 0)
  assert.equal(sample.summary.overlaps, 0)
  assert.equal(sample.summary.brokenLinks, 0)
  const remote = auditCity(-8, -2, 3)
  assert.ok(remote.stations.some((s) => s.x === -480 && s.landing))
  assert.deepEqual(auditCity(-2, -1, 2), sample)
})

test('structure audit catches close wings and west arcades on the raw parcels, then clears both on the fitted plan', () => {
  const bounds = { left: -64, right: 64, top: 320, bottom: 512 }
  function sample(make) {
    const blocks = []
    for (const i of [-1, 0]) for (const j of [5, 6, 7]) blocks.push(...make(i, j, true).blocks)
    return blocks
  }
  const raw = sample(planBuildings)
  const issues = structureAudit(raw, bounds)
  for (const role of ['wing', 'arcade'])
    assert.ok(issues.some((row) => row.ids[1].endsWith(role) && row.clearance < 1))
  const fitted = sample(generate)
  assert.deepEqual(structureAudit(fitted, bounds), [])
  const hosts = fitted.filter((b) => b.stationFace)
  assert.equal(hosts.length, 4)
  for (const b of hosts)
    assert.ok(
      b.panels.every(
        (p) => p.angle !== (b.stationFace * Math.PI) / 2 || p.y - p.h / 2 >= b.box.max.y,
      ),
    )
})

test('the free pier at the rear of a signed lot leaves space beyond a balcony', () => {
  const cell = generate(-5, 19)
  const bounds = { left: -320, right: -256, top: 1216, bottom: 1280 }
  assert.deepEqual(structureAudit(cell.blocks, bounds), [])
  const b = cell.blocks.find((b) => b.id === '-5/19/r2/-288/1200/0')
  assert.ok(b)
  const wall = b.box.clone()
  wall.max.x = -268.01
  const findings = structureAudit([{ ...b, box: wall }], bounds)
  assert.ok(findings.some((f) => f.ids[1].startsWith('M1 ') && f.clearance < 1.2))
})

test('baseline service counts come from unique positions and actual lanes', () => {
  const report = auditCity(0, 0, 25)
  assert.deepEqual(report.summary, {
    buildings: 6206,
    sections: 18445,
    clearanceFailures: 0,
    overlaps: 0,
    gapBuildings: 0,
    gapPairs: 0,
    brokenLinks: 0,
    scheduled: 71,
    missingLandings: 0,
    avenueSpans: 400,
    connectedEastbound: 260,
    potentialShuttles: 200,
  })
  assert.equal(new Set(report.shuttles.map((s) => s.join(','))).size, report.shuttles.length)
})
