/**
 * The covered market on a skywalk's upper hall: a noodle counter on one side, a record stall on
 * the other, benches opposite, and the stallholders, browsers and neighbours who animate it.
 */
import { MathUtils, Color, Quaternion, Vector3 as V } from 'three'

import { fraction } from '../core/seed.ts'
import { scenery } from '../core/config.ts'
import { arcade, hall, rise, type Station } from '../core/skywalks.ts'
import type { Pedestrians } from './pedestrians.ts'
import { iron, wood, type StreetKit } from './street-kit.ts'

const red = new Color('#982d34')
const indigo = new Color('#39436e')
const bronze = new Color('#b27046')

// Emissive (HDR) colours for lamps, diffusers and the record stall's neon.
const lamp = new Color(1.62, 0.52, 0.13)
const milk = new Color(1.35, 0.94, 0.57)
const violet = new Color(0.66, 0.42, 1.05)

/** Bowl and record-sleeve colours, cycled across the shelves. */
const sleeves = [red, indigo, bronze, new Color('#25817c'), new Color('#bab298')]

/** Floor height of the market hall in metres (two storeys up). */
const floorY = 2 * rise

const up = new V(0, 1, 0)

/**
 * Add both market stalls and their benches to the street kit for one station. `mid` is the shop
 * bay's centre along z in metres; local x offsets are measured outward from the bridge axis.
 * Keep the centre lane and the escalator approach clear. Both counters face inwards. The narrow
 * blade signs face pedestrians approaching from either end.
 */
export function buildMarketStalls(kit: StreetKit, station: Station, mid: number) {
  for (const side of [-1, 1]) {
    const food = side < 0
    const z = mid + side * arcade.stall
    const paint = food ? red : indigo
    const light = food ? lamp : violet
    const x = (offset: number) => station.x + side * offset
    /** Box in stall-local coordinates: outward offset, height above floor, z from the stall. */
    const box = (
      outward: number,
      height: number,
      along: number,
      width: number,
      tall: number,
      length: number,
      color: Color,
      tag = 0,
    ) => kit.box(x(outward), floorY + height, z + along, width, tall, length, color, tag)
    const counter = arcade.counter
    const back = arcade.edge - 0.24

    // Frame at each end: post, brace and lintel, then the counter post and blade sign.
    for (const edge of [-1, 1]) {
      const end = mid + edge * arcade.half
      kit.box(x(arcade.edge), floorY + hall.ceiling / 2, end, 0.16, hall.ceiling, 0.16, iron)
      kit.bar(
        new V(x(hall.link), floorY - 1.19, end),
        new V(x(arcade.edge), floorY - 0.23, end),
        0.19,
        iron,
      )
      kit.box(
        x((arcade.edge + hall.link) / 2),
        floorY + 3.18,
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

    // Counter top, painted front, light strip and slatted base; canopy and back panel.
    box(counter, 1.07, 0, 0.94, 0.1, 4.74, wood)
    box(counter - 0.4, 0.83, 0, 0.06, 0.33, 4.58, paint)
    box(counter - 0.43, 0.99, 0, 0.04, 0.027, 4.56, light)
    for (let i = -8; i <= 8; i++) box(counter - 0.41, 0.36, i * 0.26, 0.05, 0.65, 0.052, bronze)
    box(counter, 2.94, 0, 1.03, 0.15, 4.74, wood)
    box(counter - 0.5, 2.97, 0, 0.05, 0.07, 4.74, light)
    box(counter, 2.83, 0, 0.41, 0.05, 4.46, milk)
    box(back, 1.89, 0, 0.05, 1.6, 1.6, iron, food ? 7 : 9)

    for (const edge of [-1, 1]) {
      // Three back shelves of bowls (food) or records with display discs.
      for (let i = 0; i < 3; i++) {
        const shelfY = 1.15 + i * 0.55
        box(back - 0.12, shelfY, edge * 1.5, 0.35, 0.065, 1.22, wood)
        for (let j = -1; j <= 1; j++) {
          const along = edge * 1.5 + j * 0.36
          if (food) {
            kit.cylinder(
              x(back - 0.13),
              floorY + shelfY + 0.19,
              z + along,
              0.17,
              0.3,
              sleeves[(i + j + 2) % 5],
            )
            kit.cylinder(x(back - 0.13), floorY + shelfY + 0.37, z + along, 0.08, 0.11, bronze)
          } else {
            box(back - 0.14, shelfY + 0.25, along, 0.1, 0.35, 0.34, sleeves[(i + j + 2) % 5])
            kit.cylinder(x(back - 0.2), floorY + shelfY + 0.25, z + along, 0.24, 0.025, iron, 'x')
            kit.cylinder(x(back - 0.22), floorY + shelfY + 0.25, z + along, 0.08, 0.022, light, 'x')
          }
        }
      }

      if (food) {
        // Paper lanterns with iron and red bands.
        for (const n of [0, 1]) {
          const lanternZ = z + edge * (1.91 - n * 0.46)
          kit.cylinder(x(counter - 0.29), floorY + 2.45, lanternZ, 0.34, 0.54, lamp)
          for (const bandY of [2.17, 2.73])
            kit.cylinder(x(counter - 0.29), floorY + bandY, lanternZ, 0.26, 0.07, iron)
          for (const bandY of [2.26, 2.64])
            kit.cylinder(x(counter - 0.29), floorY + bandY, lanternZ, 0.35, 0.025, red)
        }
        // Stacked bowls, then a steaming pot with chopsticks.
        for (let j = 0; j < 4; j++)
          kit.cylinder(
            x(counter),
            floorY + 1.16 + j * 0.052,
            z + edge * 1.72,
            0.32,
            0.066,
            j % 2 ? red : milk,
          )
        kit.cylinder(x(counter - 0.12), floorY + 1.21, z + edge * 0.95, 0.38, 0.17, iron)
        kit.cylinder(x(counter - 0.12), floorY + 1.29, z + edge * 0.95, 0.33, 0.025, lamp)
        box(counter - 0.12, 1.32, edge * 0.95, 0.5, 0.02, 0.034, bronze)
      } else {
        // Record crates: four rows of leaning sleeves in a wooden tray.
        for (let j = 0; j < 4; j++) {
          const along = edge * (0.68 + j * 0.39)
          for (let i = 0; i < 4; i++)
            box(
              counter - 0.16 + i * 0.12,
              1.31 + i * 0.035,
              along,
              0.08,
              0.39,
              0.37,
              sleeves[(j + i) % 5],
            )
          box(counter - 0.23, 1.18, along, 0.07, 0.12, 0.39, wood)
        }
        // Speaker cabinet with woofer and tweeter.
        box(counter, 2.28, edge * 1.65, 0.54, 0.82, 0.57, iron)
        for (const [coneY, diameter] of [
          [2.15, 0.39],
          [2.55, 0.2],
        ])
          kit.cylinder(
            x(counter - 0.28),
            floorY + coneY,
            z + edge * 1.65,
            diameter,
            0.06,
            indigo,
            'x',
          )
      }
    }

    // Turntable deck with platter, label and tone arm.
    if (!food) {
      box(counter, 1.16, 0, 0.61, 0.08, 0.84, iron)
      kit.cylinder(x(counter), floorY + 1.22, z, 0.53, 0.05, indigo)
      kit.cylinder(x(counter), floorY + 1.25, z, 0.15, 0.012, violet)
      box(counter, 1.3, 0.2, 0.44, 0.02, 0.034, bronze)
    }

    // Slatted bench on the opposite side of the hall, with a hanging light above it.
    const seatZ = mid - side * arcade.seat
    for (let i = 0; i < 4; i++) {
      kit.box(x(arcade.bench + 0.31), floorY + 0.63 + i * 0.14, seatZ, 0.09, 0.11, 2.34, wood)
      kit.box(x(arcade.bench - 0.23 + i * 0.15), floorY + 0.56, seatZ, 0.132, 0.055, 2.34, wood)
    }
    kit.box(x(arcade.bench), floorY + 0.29, seatZ, 0.62, 0.36, 2.31, paint)
    kit.box(x(arcade.bench + 0.22), floorY + 2.65, seatZ, 0.18, 0.075, 1.86, milk)
    for (const end of [-1, 1])
      kit.box(x(arcade.bench + 0.22), floorY + 2.98, seatZ + end * 0.84, 0.04, 0.63, 0.04, iron)
  }
}

/** Place one sheltered walker at hall floor height. */
function placePerson(
  people: Pedestrians,
  point: V,
  rotation: Quaternion,
  x: number,
  z: number,
  yaw: number,
  variant: number,
  look: number,
  time: number,
  reach: number,
  lift: number,
  gesture: number,
) {
  point.set(x, floorY, z)
  rotation.setFromAxisAngle(up, yaw)
  people.walk(point, rotation, reach, lift, variant, look, time, true, gesture)
}

/**
 * Animate the market's people for one frame. `time` is in seconds; `point` and `rotation` are
 * caller-owned scratch values. The counter staff turn between the stock and the customer. A pair
 * of neighbours pause beside the rail, taking turns to look down the street.
 */
export function animateMarketCrowd(
  people: Pedestrians,
  station: Station,
  mid: number,
  time: number,
  point: V,
  rotation: Quaternion,
) {
  const phase = time * scenery.interiors.activity_speed + (station.seed % 37)
  for (const side of [-1, 1]) {
    const theta = phase + side * 4
    const z = mid + side * arcade.stall

    // A companion on the upper balcony follows the passing crowd, then turns back to the stall.
    const glance = Math.sin(theta * 0.47)
    point.set(station.x + side * arcade.bench, floorY, mid - side * arcade.seat)
    rotation.setFromAxisAngle(up, (-side * Math.PI) / 2)
    people.resident(
      point,
      rotation,
      fraction(station.seed, side * 103),
      0.46 * glance,
      time,
      0.74 + 0.21 * Math.max(0, glance),
      0.5875,
    )

    // Stallholder turning between stock and customer.
    const serving = Math.sin(theta)
    placePerson(
      people,
      point,
      rotation,
      station.x + side * 5.31,
      z + 0.07 * serving,
      (-side * Math.PI) / 2 + 0.33 * serving,
      side < 0 ? 0.54 : 0.19,
      0.36 * Math.cos(theta),
      time,
      0,
      0.8 * serving,
      0.15 + 0.91 * Math.max(0, serving),
    )

    // Customer at the counter, reaching while the stallholder turns away.
    placePerson(
      people,
      point,
      rotation,
      station.x + side * 3.33,
      z + side * 0.88,
      (side * Math.PI) / 2 + side * 0.24,
      side < 0 ? 0.41 : 0.61,
      0.23 * Math.sin(theta * 0.65),
      time,
      0,
      0,
      0.67 * Math.max(0, -serving),
    )

    // Browser: round the corner and turn in place at the counter before walking back.
    const speed = scenery.street.walking_speed
    const path = 6.4
    const pause = scenery.street.browsing_seconds
    const oneWay = path / speed
    const cycle = 2 * oneWay + pause
    const t = (time + (side < 0 ? 0.49 : 0.79) * cycle) % cycle
    const distance = Math.min(t * speed, path, (2 * oneWay + pause - t) * speed)
    const stopped = t >= oneWay && t < oneWay + pause
    const angle = (side * Math.PI) / 2
    const startAngle = side < 0 ? -Math.PI : 0
    const yaw =
      MathUtils.lerp(startAngle, angle, MathUtils.smoothstep(distance, 3.45, 4.55)) +
      Math.PI * MathUtils.smoothstep(t, oneWay + pause - 0.7, oneWay + pause) +
      Math.PI * MathUtils.smoothstep(t, cycle - 0.6, cycle)
    const stride = distance * 4.5
    placePerson(
      people,
      point,
      rotation,
      station.x + side * (1 + Math.max(0, distance - 4)),
      z + side * (Math.min(distance, 4) - 4 - 0.62),
      yaw,
      side < 0 ? 0.37 : 0.48,
      stopped ? 0.32 * Math.sin(theta) : 0,
      time,
      stopped ? 0 : 0.3 * Math.sin(stride) * Math.min(1, distance * 3, (path - distance) * 3),
      stopped ? 0 : Math.cos(stride),
      0,
    )
  }

  // Two neighbours leaning on the rail.
  for (const side of [-1, 1]) {
    point.set(station.x - 3.48 + side * 0.25, floorY, mid + 3.6 + side * 0.64)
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
