import { Game, timestep } from '../src/core/game.ts'

// Hold the number of fixed ticks constant, independent of Chrome's frame
// pacing. Include world updates so the tail covers chunk crossings.
const game = new Game(0)
function run(ticks, travel) {
  const times = []
  for (let i = 0; i < ticks; i++) {
    const start = performance.now()
    game.flight = true
    game.p.set(1, travel ? 258 : 1, 8 - (travel ? i : 0))
    game.velocity.setScalar(0)
    game.world.update(game.p)
    game.advance(timestep)
    times.push(performance.now() - start)
  }
  times.sort((a, b) => a - b)
  const ms = (value) => Number(value.toFixed(3))
  const percentile = (p) => ms(times[Math.floor(ticks * p)])
  return {
    mean: ms(times.reduce((a, b) => a + b, 0) / ticks),
    median: percentile(0.5),
    p95: percentile(0.95),
    p99: percentile(0.99),
    max: ms(times.at(-1)),
  }
}
run(600, false)
console.log('Simulation milliseconds per tick, 3600 ticks per route')
console.table({ stationary: run(3600, false), traversal: run(3600, true) })
