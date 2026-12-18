// Tool identity, mode boundaries and handoff between the wheel and raised optics.
import { opening } from '../src/core/contracts.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { actions } from '../src/core/actions.ts'
import { clickAction, interactions } from '../src/core/interactions.ts'
import { sessionChoices } from '../src/ui/session-actions.ts'
import { Game } from '../src/core/game.ts'
import { loadouts, toolRegistry } from '../src/core/tool-registry.ts'

test('city tool order and empty hands survive registry selection in both directions', () => {
  const g = new Game(1)
  const expected = ['', 'Spotlight', 'Prism', 'Rifle', 'Zipline']
  g.tool = 'Decoy'
  assert.equal(g.tool, '')
  assert.deepEqual(g.availableTools, expected)
  g.tool = 'Rifle'
  assert.equal(g.tool, 'Rifle')
  g.tool = ''
  for (const tool of expected) {
    assert.equal(g.tool, tool)
    g.wheel(1)
  }
  assert.equal(g.tool, '')
  g.wheel(-1)
  assert.equal(g.tool, expected.at(-1))
  assert.deepEqual(new Set(Object.values(loadouts).flat()), new Set(Object.keys(toolRegistry)))
})

test('the fixed watch and practice retain their one tool and direct zoom', () => {
  const g = new Game(0)
  g.startSurveillance()
  g.tool = 'Rifle'
  assert.equal(g.tool, 'Binoculars')
  g.click()
  assert.equal(g.range.state, 'ready')
  g.startRange()
  g.wheel(-1)
  assert.equal(g.tool, 'Rifle')
  assert.ok(g.range.scoped)
})

test('lower to switch, raise to zoom, preserve the sighting across tool changes', () => {
  const g = new Game(0)
  g.startDeployment(opening())
  const range = g.range,
    run = range.deployment
  assert.equal(g.tool, 'Rifle')
  g.wheel(1)
  assert.equal(g.tool, 'Binoculars')
  assert.equal(range.scoped, false)
  g.click(true)
  const initial = range.power
  g.wheel(-1)
  assert.ok(range.power > initial)
  assert.equal(g.tool, 'Binoculars')
  const offset = run.watch.principal.position.clone().sub(g.eye)
  offset.y += 1.2
  g.yaw = Math.atan2(-offset.x, -offset.z)
  g.pitch = Math.asin(offset.y / offset.length())
  g.click()
  assert.equal(run.shots, 0)
  assert.equal(run.watch.principal.identified, true)
  const power = range.power
  g.click(true)
  g.wheel(-1)
  assert.equal(g.tool, 'Rifle')
  assert.equal(range.power, power)
  assert.equal(run.watch.principal.identified, true)
  g.click()
  g.wheel(1)
  assert.equal(g.tool, 'Rifle')
  assert.equal(run.shots, 1)
  g.key('KeyR')
  assert.equal(g.tool, 'Rifle')
  assert.equal(g.range.watch.principal.identified, false)
})

test('the deployment starts with no cables or boarding actions', () => {
  const game = new Game(0, 'deployment', { fixed: opening() })
  assert.equal(game.cables.length, 0)
  assert.equal(clickAction(game, false), 'tool')
  assert.ok(interactions(game).every((entry) => !entry.available?.(game)))
  game.tool = 'Zipline'
  assert.equal(clickAction(game, false), 'tool')
  assert.equal(clickAction(game, true), 'tool')
  game.pitch = -1
  game.click()
  assert.ok(game.anchor)
  game.click(true)
  assert.equal(game.anchor, undefined)
})

test('context commands use registered actions and respect selected city tools', () => {
  const game = new Game(1)
  game.tick(1 / 60)
  for (const entry of interactions(game)) assert.ok(entry.command in actions)
  game.tool = 'Prism'
  assert.equal(clickAction(game, false), 'tool')
  assert.equal(clickAction(game, true), 'tool')
  game.tool = ''
  game.resting = game.position.clone()
  assert.equal(clickAction(game, false), 'rest')
  assert.equal(clickAction(game, true), undefined)
  const stand = sessionChoices(game).items.find((item) => item.command === 'rest')
  assert.equal(stand.label, 'Stand')
  stand.run()
  assert.equal(game.resting, undefined)
})
