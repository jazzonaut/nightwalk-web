import test from 'node:test'
import assert from 'node:assert/strict'
import { controlSettings, validateControls, scenery, sceneryEditor } from '../src/core/config.ts'
import { actions, rifleAction } from '../src/core/actions.ts'
import { action, bindings, drivingHint, restoreBindings } from '../src/ui/controls.ts'

test('control defaults and remapped hints use the same physical keys', () => {
  const initial = controlSettings.bindings.board.key
  assert.equal(action(initial), 'KeyF')
  try {
    bindings.Tab = 'KeyY'
    assert.match(drivingHint('race_land'), /^Y Stop flying to count gates/)
    bindings.KeyF = 'KeyJ'
    assert.equal(action('KeyJ'), 'KeyF')
    assert.equal(rifleAction(action('KeyJ')), 'thread')
    assert.equal(drivingHint('range_thread'), 'J Thread')
    assert.match(drivingHint('board', { vehicle: 'coupe' }), /^J +Board coupe/)
    assert.equal(controlSettings.bindings.board.key, initial)
  } finally {
    bindings.Tab = controlSettings.bindings.flight.key
    bindings.KeyF = initial
  }
})

test('legacy defaults split Overclock from overhead while custom keys survive', () => {
  const original = { ...bindings }
  try {
    restoreBindings({ KeyQ: 'KeyQ' })
    assert.equal(action('KeyQ'), actions.overclock)
    assert.equal(action('KeyB'), actions.overhead)
    assert.equal(drivingHint('range_focus'), 'Q Overclock')
    restoreBindings({ KeyQ: 'KeyJ', [actions.ability_labels]: 'KeyY' })
    assert.equal(drivingHint('ability_labels'), 'Hold Y to expand')
    assert.equal(action('KeyJ'), actions.overhead)
    assert.equal(action('KeyQ'), actions.overclock)
  } finally {
    Object.assign(bindings, original)
  }
})

test('older custom controls keep their physical keys when rest is introduced', () => {
  const original = { ...bindings }
  try {
    restoreBindings({ KeyF: 'KeyX' })
    assert.equal(action('KeyX'), 'KeyF')
    assert.equal(action('KeyF'), 'KeyX')
    assert.equal(new Set(Object.values(bindings)).size, Object.keys(bindings).length)
  } finally {
    Object.assign(bindings, original)
  }
})

test('control data rejects duplicate defaults, reserved keys and invalid placeholders', () => {
  for (const code of ['Escape', 'Digit4', 'F2', '', controlSettings.bindings.drive.key]) {
    const bad = structuredClone(controlSettings)
    bad.bindings.board.key = code
    assert.throws(() => validateControls(bad), RangeError)
  }
  const bad = structuredClone(controlSettings)
  bad.help[0].text = '{not_an_action}'
  assert.throws(() => validateControls(bad), RangeError)
  const prompt = structuredClone(controlSettings)
  prompt.hints.drive = '{vehicle}'
  assert.throws(() => validateControls(prompt), RangeError)
})

test('fleet animation defaults fit the live editor', () => {
  for (const [name, value] of Object.entries(scenery.fleet)) {
    if (typeof value !== 'number') continue
    const [min, max, step] = sceneryEditor.ranges[name]
    assert.ok(value >= min && value <= max && step > 0, name)
  }
  assert.ok(sceneryEditor.ranges.door_seconds[0] > 0)
})
