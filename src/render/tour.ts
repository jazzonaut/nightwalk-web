/** The title-screen flight: a seeded random walk over the road grid. */

import { CatmullRomCurve3, PerspectiveCamera, Vector3 as V } from 'three'

import { gameplay } from '../core/config.ts'
import { nearestRoad, nextRoad } from '../core/roads.ts'
import { dryJunction, east, junction, north, south, west } from '../core/street-plan.ts'
import { random } from '../core/world.ts'

const settings = gameplay.screensaver

/** Initial cruising height in metres. */
const startHeight = 18

/** The camera aims this far in metres above the look-ahead point. */
const aimLift = 1.5

/** Advance a short spline window through intersections so the tour can run indefinitely. */
export class Tour {
  curve = new CatmullRomCurve3()
  random = random(17, 82)

  /** Unit travel direction along a road axis. */
  direction = new V(0, 0, -1)

  /** Position along `curve` from 0 to 1. */
  progress = 0

  constructor() {
    this.curve.points = [new V(0, startHeight, nextRoad(0, 1)), new V(0, startHeight, 0)]
    while (this.curve.points.length < settings.waypoints_ahead) this.extend()
    this.progress = 1 / (this.curve.points.length - 1)
  }

  /** Append the next intersection, turning or changing height at random. */
  extend() {
    const p = this.curve.points.at(-1)!.clone()
    const column = nearestRoad(p.x),
      row = nearestRoad(p.z)
    // Direction bitmasks: roads open to traffic, and dry links closed as pedestrian streets.
    const open = junction(column, row)
    const closed = dryJunction(column, row) & ~open
    const turn = this.random() < settings.turn_chance
    const sign = turn && this.random() < 0.5 ? -1 : 1
    const { x, z } = this.direction
    const forward = x ? (x > 0 ? east : west) : z > 0 ? south : north
    const side = x ? (sign * x > 0 ? north : south) : sign * z > 0 ? east : west
    // Only pedestrian links are avoided, so the tour may still fly over water.
    // At a pedestrian link take the through road or an open turn without doubling back.
    if (turn && !(closed & side)) this.direction.set(sign * z, 0, -sign * x)
    else if (closed & forward) {
      const turnSign = open & side ? sign : -sign
      this.direction.set(turnSign * z, 0, -turnSign * x)
    }
    if (this.direction.x) p.x = nextRoad(p.x, this.direction.x)
    else p.z = nextRoad(p.z, this.direction.z)
    if (this.random() < settings.altitude_change_chance)
      p.y =
        settings.low_altitude_min +
        this.random() * (settings.low_altitude_max - settings.low_altitude_min)
    this.curve.points.push(p)
  }

  /** Advance by `dt` seconds and place `camera` on the curve, looking ahead. */
  move(camera: PerspectiveCamera, dt: number) {
    const span = 1 / (this.curve.points.length - 1)
    this.progress +=
      (dt * settings.base_speed * span) / this.curve.points[1].distanceTo(this.curve.points[2])
    if (this.progress >= span * 2) {
      this.progress -= span
      this.curve.points.shift()
      this.extend()
    }
    camera.position.copy(this.curve.getPoint(this.progress))
    const aim = this.curve.getPoint(this.progress + settings.look_ahead_t * 0.6)
    aim.y += aimLift
    camera.lookAt(aim)
  }
}
