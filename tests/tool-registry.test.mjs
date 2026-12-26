// Tool identity, mode boundaries and handoff between the wheel and raised optics.
import assert from 'node:assert/strict'
import test from 'node:test'
import { actions } from '../src/core/actions.ts'
import { clickAction, interactions } from '../src/core/interactions.ts'
import { sessionChoices } from '../src/ui/session-actions.ts'
import { Game } from '../src/core/game.ts'
import { cityTools, toolRegistry } from '../src/core/tool-registry.ts'

test('city tool order and empty hands survive registry selection in both directions', () => {
  const g = new Game(1)
  const expected = ['', 'Kinesis', 'Zipline', 'Spotlight', 'Rifle']
  g.tool = 'Unknown'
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
  assert.deepEqual(new Set(cityTools), new Set(Object.keys(toolRegistry)))
})

test('context commands use registered actions and respect selected city tools', () => {
  const game = new Game(1)
  game.tick(1 / 60)
  for (const entry of interactions(game)) assert.ok(entry.command in actions)
  game.tool = 'Zipline'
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
