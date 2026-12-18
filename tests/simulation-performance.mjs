import { Game, timestep } from '../src/core/game.ts'

import { roadTraffic } from '../src/core/config.ts'
import { performanceLevels } from '../src/ui/preferences.ts'

// Hold the number of fixed ticks constant, independent of Chrome's frame
// pacing. Include world updates so the tail covers chunk crossings.
function run(game, ticks, travel) {
  const times = []
  for (let i = 0; i < ticks; i++) {
    const start = performance.now()
    game.flight = true
    game.position.set(1, travel ? 258 : 1, 8 - (travel ? i : 0))
    game.velocity.setScalar(0)
    game.world.update(game.position)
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
const game = new Game(0)
run(game, 600, false)
if (process.env.LEVELS) {
  // Warm the JIT before comparing fresh traffic populations in both orders.
  run(game, 6000, false)
  const densities = [...new Set(performanceLevels([0]).map((l) => l.values.roadDensity))]
  const results = []
  for (const density of [...densities, ...densities.toReversed()]) {
    roadTraffic.density_scale = density
    const district = new Game(0)
    run(district, 600, false)
    const timing = run(district, 2400, false)
    results.push({ density, cars: district.street.traffic.cars.length, ...timing })
  }
  console.log('Simulation milliseconds per tick, 2400 ticks at the starting junction')
  console.table(results)
} else {
  console.log('Simulation milliseconds per tick, 3600 ticks per route')
  console.table({ stationary: run(game, 3600, false), traversal: run(game, 3600, true) })
}
