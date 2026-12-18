import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Box3, Matrix4, Vector3, Scene, ShaderMaterial } from 'three'
import { scenery, worldgen } from '../src/core/config.ts'
import {
  profileSizes,
  windowSizes,
  frameModel,
  frameRange,
  windowBox,
} from '../src/render/facade-models.ts'
import { visitWindows, FacadeParts } from '../src/render/facade-parts.ts'

const f = worldgen.facades
const block = { seed: 0, box: new Box3(new Vector3(-6, 0, -4), new Vector3(6, 28, 4)) }
const plan = { front: 2, service: 3, area: 0 }
const eye = new Vector3(0, 9, 10)
function frames(b, fixtures = [], origin = eye, range = 80) {
  const out = []
  visitWindows(b, plan, fixtures, origin, range, (...a) => out.push(a))
  return out
}

test('all four frame meshes fit their window cells and stand clear of the glass', () => {
  for (const [i, [w, h]] of windowSizes.entries()) {
    const g = frameModel(i)
    g.computeBoundingBox()
    const size = g.boundingBox.getSize(new Vector3())
    assert.ok(size.x > w && size.x < f.window_spacing)
    assert.ok(size.y > h && size.y < f.floor_height)
    assert.ok(g.boundingBox.max.z > f.facade_inset)
    for (const attr of Object.values(g.attributes)) assert.ok(attr.array.every(Number.isFinite))
  }
  assert.deepEqual(windowBox().attributes.position.array, windowBox().attributes.position.array)
  for (const patch of [
    { window_spacing: 0 },
    { floor_height: Infinity },
    { window_width: NaN },
    { window_size_fractions: [] },
    {
      window_size_fractions: [
        [0.99, 1],
        [0.3, 0.6],
        [0.2, 0.4],
      ],
    },
  ]) {
    assert.throws(() => profileSizes({ ...f, ...patch }), RangeError)
  }
})

test('surrounds use centred bays and skip the shop, sign, balcony door and painted band', () => {
  const y = f.ground_floor_height + 1.5 * f.floor_height
  const row = (b) =>
    frames(b)
      .filter((p) => p[1] === y && p[2] === 4)
      .map((p) => p[0])
  assert.deepEqual(row(block), [-4, -2, 0, 2, 4])
  assert.ok(frames(block).every((p) => p[1] >= y))
  assert.deepEqual(row({ ...block, panels: [{ angle: 0, x: 0, y, w: 1, h: 2 }] }), [-4, -2, 2, 4])
  const balcony = { blade: 7, x: 0, y: y - 1.3, z: 5.5 }
  assert.ok(!frames(block, [balcony]).some((p) => p[1] === y && p[2] === 4 && p[0] === 0))
  assert.ok(!frames({ ...block, seed: 3 }).some((p) => p[1] === y && p[2] === -4))
  const upper = { ...block, box: block.box.clone().translate(new Vector3(0, 25, 0)) }
  assert.equal(frames(upper)[0][1], 25 + f.floor_height / 2)
})

test('paged detail retains the full fade band after an upload and clears stale instances', () => {
  const scene = new Scene(),
    parts = new FacadeParts(scene, new ShaderMaterial())
  const view = { intersects: () => true }
  const many = { seed: 0, box: new Box3(new Vector3(-30, 0, -30), new Vector3(30, 70, 30)) }
  const start = new Vector3(0, 32, 0)
  parts.reset(start)
  parts.add(many, plan, [])
  parts.capture()
  const moved = start.clone().add(new Vector3(scenery.visibility.architecture_step, 0, 0))
  parts.filter(view, moved)
  const meshes = scene.children.filter((b) => b.name.startsWith('Window surrounds'))
  assert.ok(meshes.length > 1)
  const total = () => meshes.reduce((n, m) => n + m.count, 0)
  assert.ok(total() >= frames(many, [], moved, frameRange()).length)
  parts.reset(eye)
  parts.capture()
  parts.filter(view, eye)
  assert.equal(total(), 0)
})

test('district trim covers the frontage and never places notices on service walls', () => {
  const scene = new Scene(),
    parts = new FacadeParts(scene, new ShaderMaterial())
  const old = scenery.street.clutter_chance
  try {
    for (const area of [0, 1, 2]) {
      for (const chance of [1, 0]) {
        scenery.street.clutter_chance = chance
        parts.reset(eye)
        parts.add(block, { ...plan, area, streetMask: 15 }, [])
        parts.capture()
        parts.filter({ intersects: () => true }, eye)
        const count = (name) =>
          scene.children
            .filter((m) => m.name === name + ' ' + area)
            .reduce((n, m) => n + m.count, 0)
        assert.equal(count('Street notices'), chance * 6)
        assert.equal(count('Shop brackets'), 6)
        assert.equal(count('Shop eaves'), 7)
      }
    }
    for (const m of scene.children)
      for (const a of Object.values(m.geometry.attributes))
        assert.ok(a.array.every(Number.isFinite))
  } finally {
    scenery.street.clutter_chance = old
  }
})

test('the middle of a cafe frontage stays clear of notices, brackets and delivery crates', () => {
  const scene = new Scene()
  const parts = new FacadeParts(scene, new ShaderMaterial())
  const old = scenery.street.clutter_chance
  try {
    scenery.street.clutter_chance = 1
    parts.reset(eye)
    const w = scenery.shops.bay_width
    parts.add(
      { seed: 5, box: new Box3(new Vector3(-w, 0, -4), new Vector3(w, 28, 4)) },
      { ...plan, streetMask: 1 << 2 },
      [],
    )
    parts.capture()
    parts.filter({ intersects: () => true }, eye)
    const notices = scene.getObjectByName('Street notices 0')
    assert.equal(notices.count, 2)
    const transform = new Matrix4()
    for (let i = 0; i < notices.count; i++) {
      notices.getMatrixAt(i, transform)
      assert.equal(Math.abs(new Vector3().setFromMatrixPosition(transform).x), w)
    }
    // The open divider behind the booth door carries no bracket or downpipe.
    const brackets = scene.getObjectByName('Shop brackets 0')
    for (let i = 0; i < brackets.count; i++) {
      brackets.getMatrixAt(i, transform)
      const at = new Vector3().setFromMatrixPosition(transform)
      assert.ok(!(Math.abs(at.x) < 1e-6 && at.z > 3.9), 'bracket at ' + at.toArray())
    }
  } finally {
    scenery.street.clutter_chance = old
  }
})
