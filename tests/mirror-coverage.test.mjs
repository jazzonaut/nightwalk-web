// Mirror row selection must include every possible filtered receiver sample.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera } from 'three'
import { MirrorCoverage } from '../src/render/mirror-coverage.ts'

function cameraAt(pitch, height = 2) {
  const camera = new PerspectiveCamera(75, 16 / 9, 0.07, 1400)
  camera.position.y = height
  camera.rotation.x = pitch
  camera.updateMatrixWorld()
  return camera
}

test('reflection bounds retain the horizon, mip footprints and rain displacement', () => {
  const coverage = new MirrorCoverage()
  const camera = cameraAt(0)
  const dry = coverage.firstRow(camera, 1024, 0, 0)
  assert.ok(dry > 0 && dry < 512)
  assert.ok(coverage.firstRow(camera, 1024, 1, 0) < dry)
  assert.ok(coverage.firstRow(camera, 1024, 0, 0.2) < dry)
  assert.equal(coverage.firstRow(camera, 16, 0, 0), 0)
  assert.equal(coverage.firstRow(cameraAt(-1), 1024, 0, 0), 0)
  assert.equal(coverage.firstRow(cameraAt(0, 0), 1024, 0, 0), 0)
})

test('inclined and newly streamed walks prevent unsafe mirror skips', () => {
  const coverage = new MirrorCoverage()
  const camera = cameraAt(0.73)
  assert.equal(coverage.firstRow(camera, 1024, 0, 0), 1024)
  coverage.tile(-1, -10, 1, 0, 0, 1.6)
  assert.equal(coverage.firstRow(camera, 1024, 0, 0), 0)
  assert.equal(coverage.firstRow(cameraAt(1.35), 1024, 0, 0), 1024)
  coverage.reset()
  assert.equal(coverage.firstRow(camera, 1024, 0, 0), 1024)
})

test('off-centre projections and roll change the visible reflection region', () => {
  const coverage = new MirrorCoverage()
  const camera = cameraAt(0)
  const level = coverage.firstRow(camera, 1024, 0, 0)
  camera.projectionMatrix.elements[9] = 0.1
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
  assert.ok(coverage.firstRow(camera, 1024, 0, 0) < level)
  const tilted = cameraAt(0.9)
  tilted.rotateZ(Math.PI / 2)
  tilted.updateMatrixWorld()
  assert.ok(coverage.firstRow(tilted, 1024, 0, 0) < 1024)
})
