import { MathUtils, Color, Quaternion, Vector3 as V } from 'three'
import { arcade, hall, rise, type Station } from '../core/skywalks.ts'
import { scenery } from '../core/config.ts'
import { iron, wood, type StreetKit } from './streetKit.ts'
import type { Pedestrians } from './pedestrians.ts'

const red = new Color('#982d34'),
  indigo = new Color('#39436e'),
  bronze = new Color('#b27046')
const lamp = new Color(1.62, 0.52, 0.13),
  milk = new Color(1.35, 0.94, 0.57),
  violet = new Color(0.66, 0.42, 1.05)
const sleeves = [red, indigo, bronze, new Color('#25817c'), new Color('#bab298')]
const y = 2 * rise
// Keep the centre lane and the escalator approach clear. Both counters face
// inwards. The narrow blade signs face pedestrians approaching from either end.
export function shopfronts(k: StreetKit, s: Station, mid: number) {
  for (const side of [-1, 1]) {
    const food = side < 0,
      z = mid + side * arcade.stall,
      paint = food ? red : indigo,
      light = food ? lamp : violet
    const x = (offset: number) => s.x + side * offset
    const box = (
      a: number,
      b: number,
      d: number,
      w: number,
      h: number,
      l: number,
      c: Color,
      tag = 0,
    ) => k.box(x(a), y + b, z + d, w, h, l, c, tag)
    const counter = arcade.counter,
      back = arcade.edge - 0.24
    for (const edge of [-1, 1]) {
      const end = mid + edge * arcade.half
      k.box(x(arcade.edge), y + hall.ceiling / 2, end, 0.16, hall.ceiling, 0.16, iron)
      k.bar(new V(x(hall.link), y - 1.19, end), new V(x(arcade.edge), y - 0.23, end), 0.19, iron)
      k.box(
        x((arcade.edge + hall.link) / 2),
        y + 3.18,
        end,
        arcade.edge - hall.link,
        0.21,
        0.12,
        iron,
      )
      box(counter, 1.6, edge * 2.23, 0.12, 3.2, 0.12, bronze)
      box(3.32, 2.67, edge * 2.22, 2.25, 0.69, 0.12, iron)
      box(3.32, 2.67, edge * 2.22, 2.14, 0.58, 0.135, light, food ? 26 : 27)
      box(3.32, 3.14, edge * 2.22, 0.055, 0.42, 0.055, iron)
    }
    box(counter, 1.07, 0, 0.94, 0.1, 4.74, wood)
    box(counter - 0.4, 0.83, 0, 0.06, 0.33, 4.58, paint)
    box(counter - 0.43, 0.99, 0, 0.04, 0.027, 4.56, light)
    for (let i = -8; i <= 8; i++) box(counter - 0.41, 0.36, i * 0.26, 0.05, 0.65, 0.052, bronze)
    box(counter, 2.94, 0, 1.03, 0.15, 4.74, wood)
    box(counter - 0.5, 2.97, 0, 0.05, 0.07, 4.74, light)
    box(counter, 2.83, 0, 0.41, 0.05, 4.46, milk)
    box(back, 1.89, 0, 0.05, 1.6, 1.6, iron, food ? 7 : 9)
    for (const edge of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const h = 1.15 + i * 0.55
        box(back - 0.12, h, edge * 1.5, 0.35, 0.065, 1.22, wood)
        for (let j = -1; j <= 1; j++) {
          const a = edge * 1.5 + j * 0.36
          if (food) {
            k.cylinder(x(back - 0.13), y + h + 0.19, z + a, 0.17, 0.3, sleeves[(i + j + 2) % 5])
            k.cylinder(x(back - 0.13), y + h + 0.37, z + a, 0.08, 0.11, bronze)
          } else {
            box(back - 0.14, h + 0.25, a, 0.1, 0.35, 0.34, sleeves[(i + j + 2) % 5])
            k.cylinder(x(back - 0.2), y + h + 0.25, z + a, 0.24, 0.025, iron, 'x')
            k.cylinder(x(back - 0.22), y + h + 0.25, z + a, 0.08, 0.022, light, 'x')
          }
        }
      }
      if (food) {
        for (const n of [0, 1]) {
          const a = z + edge * (1.91 - n * 0.46)
          k.cylinder(x(counter - 0.29), y + 2.45, a, 0.34, 0.54, lamp)
          for (const h of [2.17, 2.73]) k.cylinder(x(counter - 0.29), y + h, a, 0.26, 0.07, iron)
          for (const h of [2.26, 2.64]) k.cylinder(x(counter - 0.29), y + h, a, 0.35, 0.025, red)
        }
        for (let j = 0; j < 4; j++)
          k.cylinder(
            x(counter),
            y + 1.16 + j * 0.052,
            z + edge * 1.72,
            0.32,
            0.066,
            j % 2 ? red : milk,
          )
        k.cylinder(x(counter - 0.12), y + 1.21, z + edge * 0.95, 0.38, 0.17, iron)
        k.cylinder(x(counter - 0.12), y + 1.29, z + edge * 0.95, 0.33, 0.025, lamp)
        box(counter - 0.12, 1.32, edge * 0.95, 0.5, 0.02, 0.034, bronze)
      } else {
        for (let j = 0; j < 4; j++) {
          const a = edge * (0.68 + j * 0.39)
          for (let i = 0; i < 4; i++)
            box(
              counter - 0.16 + i * 0.12,
              1.31 + i * 0.035,
              a,
              0.08,
              0.39,
              0.37,
              sleeves[(j + i) % 5],
            )
          box(counter - 0.23, 1.18, a, 0.07, 0.12, 0.39, wood)
        }
        box(counter, 2.28, edge * 1.65, 0.54, 0.82, 0.57, iron)
        for (const [h, r] of [
          [2.15, 0.39],
          [2.55, 0.2],
        ])
          k.cylinder(x(counter - 0.28), y + h, z + edge * 1.65, r, 0.06, indigo, 'x')
      }
    }
    if (!food) {
      box(counter, 1.16, 0, 0.61, 0.08, 0.84, iron)
      k.cylinder(x(counter), y + 1.22, z, 0.53, 0.05, indigo)
      k.cylinder(x(counter), y + 1.25, z, 0.15, 0.012, violet)
      box(counter, 1.3, 0.2, 0.44, 0.02, 0.034, bronze)
    }
    const seatZ = mid - side * arcade.seat
    for (let i = 0; i < 4; i++) {
      k.box(x(arcade.bench + 0.31), y + 0.63 + i * 0.14, seatZ, 0.09, 0.11, 2.34, wood)
      k.box(x(arcade.bench - 0.23 + i * 0.15), y + 0.56, seatZ, 0.132, 0.055, 2.34, wood)
    }
    k.box(x(arcade.bench), y + 0.29, seatZ, 0.62, 0.36, 2.31, paint)
    k.box(x(arcade.bench + 0.22), y + 2.65, seatZ, 0.18, 0.075, 1.86, milk)
    for (const end of [-1, 1])
      k.box(x(arcade.bench + 0.22), y + 2.98, seatZ + end * 0.84, 0.04, 0.63, 0.04, iron)
  }
}

const up = new V(0, 1, 0)
// The counter staff turn between the stock and the customer. A pair of
// neighbours pause beside the rail, taking turns to look down the street.
export function marketCrowd(
  people: Pedestrians,
  s: Station,
  mid: number,
  time: number,
  point: V,
  rotation: Quaternion,
) {
  const phase = time * scenery.interiors.activity_speed + (s.seed % 37)
  for (const side of [-1, 1]) {
    const theta = phase + side * 4
    const z = mid + side * arcade.stall
    function person(
      x: number,
      d: number,
      yaw: number,
      variant: number,
      look: number,
      reach = 0,
      lift = 0,
      gesture = 0,
    ) {
      point.set(s.x + side * x, y, d)
      rotation.setFromAxisAngle(up, yaw)
      people.walk(point, rotation, reach, lift, variant, look, time, true, gesture)
    }
    const serving = Math.sin(theta)
    person(
      5.31,
      z + 0.07 * serving,
      (-side * Math.PI) / 2 + 0.33 * serving,
      side < 0 ? 0.54 : 0.19,
      0.36 * Math.cos(theta),
      0,
      0.8 * serving,
      0.15 + 0.91 * Math.max(0, serving),
    )
    person(
      3.33,
      z + side * 0.88,
      (side * Math.PI) / 2 + side * 0.24,
      side < 0 ? 0.41 : 0.61,
      0.23 * Math.sin(theta * 0.65),
      0.0,
      0.0,
      0.67 * Math.max(0, -serving),
    )
    // Round the corner and turn in place at the counter before walking back.
    const speed = scenery.street.walking_speed
    const path = 6.4,
      pause = scenery.street.browsing_seconds,
      one = path / speed
    const cycle = 2 * one + pause
    const t = (time + (side < 0 ? 0.49 : 0.79) * cycle) % cycle
    const distance = Math.min(t * speed, path, (2 * one + pause - t) * speed)
    const stop = t >= one && t < one + pause
    const angle = (side * Math.PI) / 2
    const startAngle = side < 0 ? -Math.PI : 0
    const yaw =
      MathUtils.lerp(startAngle, angle, MathUtils.smoothstep(distance, 3.45, 4.55)) +
      Math.PI * MathUtils.smoothstep(t, one + pause - 0.7, one + pause) +
      Math.PI * MathUtils.smoothstep(t, cycle - 0.6, cycle)
    const stride = distance * 4.5
    person(
      1 + Math.max(0, distance - 4),
      z + side * (Math.min(distance, 4) - 4 - 0.62),
      yaw,
      side < 0 ? 0.37 : 0.48,
      stop ? 0.32 * Math.sin(theta) : 0,
      stop ? 0 : 0.3 * Math.sin(stride) * Math.min(1, distance * 3, (path - distance) * 3),
      stop ? 0 : Math.cos(stride),
    )
  }
  for (const side of [-1, 1]) {
    point.set(s.x - 3.48 + side * 0.25, y, mid + 3.6 + side * 0.64)
    rotation.setFromAxisAngle(up, side < 0 ? 0.39 : Math.PI + 0.39)
    people.walk(
      point,
      rotation,
      0,
      0.55 * Math.sin(phase + side),
      side < 0 ? 0.39 : 0.83,
      0.17 * side + 0.32 * Math.sin(phase * 0.72 + side),
      time,
      true,
      0.82 * Math.max(0, side * Math.sin(phase * 1.26)),
    )
  }
}
