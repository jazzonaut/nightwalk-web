// Wider default-seed survey. Exercise surface transfers and the longest through trip.
import assert from 'node:assert/strict'
import { courtAt } from '../src/core/sky-courts.ts'
import { skyLinksNear, connection } from '../src/core/sky-links.ts'
import { worldgen } from '../src/core/config.ts'
import { Game } from '../src/core/game.ts'
import { portHint } from '../src/core/port-transit.ts'

const game = new Game(0)
const counts = { both: 0, one: 0, neither: 0 }
let longest, nearestSlope
function entrance(c) {
  const car = c.lines.find((l) => l.kind === 'Street lift')
  game.position.set(car.x, car.y, car.z - car.length / 2 - 1.5)
  game.world.update(game.position)
  game.ground = true
  for (let n = 0; n < 10; n++) game.tick(1 / 60)
  const stop = game.street.traffic.transit.closest(game.position)
  assert.ok(stop, 'No surface transfer at ' + c.x + ', ' + c.z)
  const distance = stop.kerb.distanceTo(game.position)
  console.log(c.name, c.x, c.z, stop.line, distance.toFixed(1) + ' m')
}
for (let i = -16; i <= 16; i++)
  for (let j = -32; j < 32; j++) {
    const c = courtAt(i, j)
    if (!c) continue
    const links = skyLinksNear(c.x, c.z)
    const n = connection(links, c, -1),
      s = connection(links, c, 1)
    if (n && s) counts.both++
    else if (n || s) counts.one++
    else {
      counts.neither++
      entrance(c)
    }
    if (!s) continue
    const l = s.lines[0]
    assert.ok(l.run > 0)
    if (!longest || l.run > longest.run) longest = l
    if (
      l.rise &&
      (!nearestSlope || Math.hypot(l.x, l.z) < Math.hypot(nearestSlope.x, nearestSlope.z))
    )
      nearestSlope = l
  }
console.log(counts)

function ride(line) {
  const { x, y, z, run, rise, length, ride, phase } = line
  const dwell = worldgen.moonport.dwell_s
  game.position.set(x, y, z - length / 2 - 2)
  game.world.update(game.position)
  game.ground = true
  game.time = 2 * (ride + dwell) - phase
  game.yaw = Math.PI
  assert.match(portHint(game), /Sky liner.*Walk aboard/)
  for (let i = 0; i < 60 * (ride + dwell + 3); i++) {
    const target = i < (ride + dwell) * 60 ? z : z + run + length / 2 + 2
    if (game.position.z < target - 0.5) game.keys.add('KeyW')
    else game.keys.clear()
    game.tick(1 / 60)
    assert.ok(game.ground, 'Floor lost at ' + game.position.toArray())
  }
  assert.ok(Math.abs(game.position.y - y - rise) < 0.1 && game.position.z > z + run + length / 2)
  console.log('Arrived', run.toFixed(1) + ' m', game.position.toArray())
}
ride(nearestSlope)
ride(longest)
