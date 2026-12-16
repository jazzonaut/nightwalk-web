import { CatmullRomCurve3, Vector3 as V, PerspectiveCamera } from 'three'
import { dryJunction, junction, north, east, south, west } from '../core/streetPlan.ts'
import { nearestRoad, nextRoad } from '../core/roads.ts'
import { random } from '../core/world.ts'
import { gameplay } from '../core/config.ts'
const cfg = gameplay.screensaver

/** Advance a short spline window through intersections so the tour can run indefinitely. */
export class Tour {
  curve = new CatmullRomCurve3()
  rand = random(17, 82)
  dir = new V(0, 0, -1)
  progress = 0
  constructor() {
    this.curve.points = [new V(0, 18, nextRoad(0, 1)), new V(0, 18, 0)]
    while (this.curve.points.length < cfg.waypoints_ahead) this.extend()
    this.progress = 1 / (this.curve.points.length - 1)
  }
  extend() {
    const p = this.curve.points.at(-1)!.clone()
    const col = nearestRoad(p.x),
      row = nearestRoad(p.z)
    const mask = junction(col, row)
    const closed = dryJunction(col, row) & ~mask
    const turn = this.rand() < cfg.turn_chance
    const sign = turn && this.rand() < 0.5 ? -1 : 1
    const { x, z } = this.dir
    const forward = x ? (x > 0 ? east : west) : z > 0 ? south : north
    const side = x ? (sign * x > 0 ? north : south) : sign * z > 0 ? east : west
    // Keep the tour's flights over water. At a new pedestrian link take
    // the through road or an open turn without doubling back.
    if (turn && !(closed & side)) this.dir.set(sign * z, 0, -sign * x)
    else if (closed & forward) {
      const s = mask & side ? sign : -sign
      this.dir.set(s * z, 0, -s * x)
    }
    if (this.dir.x) p.x = nextRoad(p.x, this.dir.x)
    else p.z = nextRoad(p.z, this.dir.z)
    if (this.rand() < cfg.altitude_change_chance)
      p.y = cfg.low_altitude_min + this.rand() * (cfg.low_altitude_max - cfg.low_altitude_min)
    this.curve.points.push(p)
  }
  move(c: PerspectiveCamera, dt: number) {
    const span = 1 / (this.curve.points.length - 1)
    this.progress +=
      (dt * cfg.base_speed * span) / this.curve.points[1].distanceTo(this.curve.points[2])
    if (this.progress >= span * 2) {
      this.progress -= span
      this.curve.points.shift()
      this.extend()
    }
    c.position.copy(this.curve.getPoint(this.progress))
    const aim = this.curve.getPoint(this.progress + cfg.look_ahead_t * 0.6)
    aim.y += 1.5
    c.lookAt(aim)
  }
}
