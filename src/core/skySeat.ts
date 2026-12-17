import { MathUtils } from 'three'
import { physics, roadTraffic, skycraft } from './config.ts'
import type { Game } from './game.ts'
import type { Craft } from './traffic.ts'
import { groundHeight } from './terrain.ts'

// Use the same yaw-expanded footprint as the player collision pass.
// Reserve headroom for leaving the controls onto the roof.
function blocked(g: Game, c: Craft, previousY = c.p.y) {
  const { x, y, z } = c.p
  const sin = Math.abs(Math.sin(c.yaw)),
    cos = Math.abs(Math.cos(c.yaw))
  const dx = (sin * c.length + cos * c.width) / 2
  const dz = (cos * c.length + sin * c.width) / 2
  const bottom = y - c.height / 2,
    top = c.roof + physics.body.height
  if (bottom < groundHeight(x, z, true) && y <= previousY) return true
  // A moving vehicle or a pad can already overlap the envelope on takeover.
  // Allow vertical motion out of that overlap without crossing a new face.
  function overlaps(low: number, high: number) {
    if (bottom >= high || top <= low) return false
    if (
      y > previousY &&
      previousY + c.height / 2 + physics.body.height > low &&
      previousY >= (low + high) / 2
    )
      return false
    if (y < previousY && previousY - c.height / 2 < high && previousY < (low + high) / 2)
      return false
    return true
  }
  for (const group of [g.world.near, g.world.obstacles, ...g.world.skywalks.map((s) => s.parts)])
    for (const {
      box: { min, max },
    } of group) {
      if (
        x + dx > min.x &&
        x - dx < max.x &&
        z + dz > min.z &&
        z - dz < max.z &&
        overlaps(min.y, max.y)
      )
        return true
    }
  const traffic = g.street.traffic
  for (const fleet of [
    traffic.cars,
    traffic.parked,
    traffic.express.cars,
    traffic.transit.shuttles,
    g.aircraft.pool,
  ])
    for (const v of fleet) {
      if (v === c || Math.abs(x - v.p.x) > dx + v.length || Math.abs(z - v.p.z) > dz + v.length)
        continue
      const low = 'shuttle' in v ? v.p.y - v.width / 2 : 'profile' in v ? v.roof - v.height : v.p.y
      if (!overlaps(low, v.roof)) continue
      const s = Math.abs(Math.sin(v.yaw)),
        k = Math.abs(Math.cos(v.yaw))
      if (
        Math.abs(x - v.p.x) < dx + (s * v.length + k * v.width) / 2 &&
        Math.abs(z - v.p.z) < dz + (k * v.length + s * v.width) / 2
      )
        return true
    }
  return false
}

export class SkySeat {
  craft: Craft
  piloting = false
  private forward = 0
  private vertical = 0

  constructor(craft: Craft) {
    this.craft = craft
  }
  toggle() {
    this.piloting = !this.piloting
    this.forward = this.piloting ? this.craft.speed : 0
    this.vertical = 0
    this.craft.hover()
  }
  private fly(g: Game, dt: number) {
    const c = this.craft,
      cfg = skycraft.pilot
    const axis = (a: string, b: string) => Number(g.keys.has(a)) - Number(g.keys.has(b))
    const thrust = cfg.acceleration_mps2 * dt
    const speed = skycraft[c.profile].speed * (g.keys.has('ShiftLeft') ? cfg.boost_multiplier : 1)
    this.forward += MathUtils.clamp(axis('KeyW', 'KeyS') * speed - this.forward, -thrust, thrust)
    this.vertical += MathUtils.clamp(
      axis('Space', 'KeyQ') * cfg.vertical_speed_mps - this.vertical,
      -thrust,
      thrust,
    )
    const turn = axis('KeyA', 'KeyD') * cfg.turn_radians_per_second * dt
    if (turn) {
      c.yaw += turn
      if (blocked(g, c)) c.yaw = c.lastYaw
    }
    const move = (axis: 'x' | 'y' | 'z', distance: number) => {
      if (!distance) return false
      const before = c.p[axis]
      c.p[axis] += distance
      if (!blocked(g, c, axis === 'y' ? before : c.p.y)) return c.p[axis] !== before
      c.p[axis] = before
      return false
    }
    const x = move('x', Math.sin(c.yaw) * this.forward * dt)
    const z = move('z', Math.cos(c.yaw) * this.forward * dt)
    if (!x && !z) this.forward = 0
    if (!move('y', this.vertical * dt)) this.vertical = 0
    c.speed = Math.abs(this.forward)
  }
  advance(g: Game, dt: number) {
    if (this.piloting) this.fly(g, dt)
    const c = this.craft
    g.p.copy(c.p).setY(c.roof)
    g.yaw = c.yaw + Math.PI
    g.pitch = -roadTraffic.driver_pitch_radians
    g.velocity.setScalar(0)
    g.ground = true
  }
}
