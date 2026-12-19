// Suspended street gateways, ribbed festival lights and the market-level garden walk.
import { Color } from 'three'
import { district } from '../core/rail.ts'
import { hall, rise, type Station } from '../core/skywalks.ts'
import { type StreetKit, V, iron, wood, teal } from './street-kit.ts'

const lacquer = new Color('#8d3225'),
  brass = new Color('#c3894d'),
  jade = new Color('#388475')
const silk = [new Color(2.6, 0.33, 0.064), new Color(0.11, 1.15, 1.75), new Color(1.42, 0.32, 1.19)]
const pearl = new Color(1.65, 1.04, 0.48)

/** A hanging ribbed silk lamp with lacquer end rings, in metres from the centre. */
export function lantern(k: StreetKit, x: number, y: number, z: number, size: number, color: Color) {
  k.cylinder(x, y, z, size, size * 1.29, color, 'y', 35)
  for (const s of [-1, 1]) k.cylinder(x, y + s * size * 0.635, z, size * 0.85, size * 0.13, lacquer)
  k.cylinder(x, y - size * 0.89, z, size * 0.085, size * 0.46, brass)
}

function trailing(k: StreetKit, x: number, y: number, z: number, w: number) {
  k.box(x, y, z, w, 0.32, 0.38, wood)
  k.box(x, y + 0.15, z, w + 0.06, 0.045, 0.42, brass)
  k.box(x, y + 0.48, z, w, 0.88, 0.024, jade, 25)
  k.box(x, y + 0.31, z + 0.1, w * 0.75, 0.82, 0.026, jade, 25)
}

/** Local station architecture above pedestrian headroom, anchored to the landing girders. */
export function stationPortal(k: StreetKit, s: Station) {
  const { x, z } = s,
    area = district(x, z),
    color = silk[area]
  const h = rise - 0.55
  for (const side of [-1, 1]) {
    const post = x + side * 7.55
    const at = z + hall.back
    if (area === 1) {
      // Paired enamel ribs with a stepped, illuminated haunch over the concourse.
      for (let bay = 0; bay < 4; bay++) {
        const p = at + bay * 1.19
        k.bar(new V(post, 2.9, p), new V(post - side * 3.8, h, p), 0.28, iron)
        k.bar(new V(post - side * 0.19, 2.9, p), new V(post - side * 3.99, h, p), 0.048, color)
        k.box(x, h, p, 15, 0.28, 0.28, iron)
        k.box(x, h - 0.16, p, 6, 0.04, 0.12, teal)
      }
      for (let i = 0; i < 6; i++)
        k.box(
          post - side * (0.42 + i * 0.43),
          h - 0.63,
          at - 0.23,
          0.16,
          1.09,
          0.18,
          i === 0 ? pearl : teal,
        )
    } else if (area === 2) {
      for (let i = 0; i < 5; i++) {
        const px = post - side * (i * 0.91 + 0.48)
        const y = h - 0.38 - Math.sin(i * 0.72) * 0.33
        k.cylinder(px, h - 0.48, at, 0.035, 0.98, brass)
        trailing(k, px, y - 0.52, at, 0.89)
        k.cylinder(px, y - 1.12, at, 0.18, 0.72, i % 2 ? pearl : color)
      }
    } else {
      for (let i = 0; i < 8; i++) {
        const px = post - side * (0.45 + i * 0.55)
        k.box(
          px,
          h - 0.87,
          at - 0.08,
          0.51,
          1.35 + 0.22 * Math.cos(i),
          0.046,
          i % 3 ? lacquer : wood,
          11,
        )
        k.box(px, h - 0.12, at, 0.085, 0.64, 0.52, brass)
      }
      k.box(post - side * 2.36, h - 0.25, at - 0.08, 4.68, 0.14, 0.19, wood)
    }
  }
  if (area === 1) return
  for (const offset of [-7.7, -4.35]) {
    let last = new V(x - 7.55, h - 0.64, z + offset)
    for (let i = 1; i <= 16; i++) {
      const p = new V(
        x + ((i - 8) * 7.55) / 8,
        h - 0.64 - 1.86 * Math.sin((Math.PI * i) / 16),
        z + offset,
      )
      k.bar(last, p, 0.041, iron)
      if (i < 16 && (area === 0 || i % 2)) {
        const drop = 0.16 + 0.14 * (i % 2)
        k.cylinder(p.x, p.y - drop / 2, p.z, 0.024, drop, iron)
        lantern(k, p.x, p.y - drop - 0.25, p.z, i % 2 ? 0.39 : 0.3, i % 3 ? color : pearl)
      }
      last = p
    }
  }
}

/** Light wells and planted railing around the lower return stair. */
export function stationGarden(k: StreetKit, s: Station) {
  const { x, z } = s,
    area = district(x, z)
  const end = z + hall.gardenEnd
  k.box(x, rise * 2 - 1.15, z + hall.front, 3.32, 0.83, 0.1, iron, 38)
  for (const dx of [-1.3, 1.3])
    k.cylinder(x + dx, rise * 2 - 0.51, z + hall.front, 0.04, 0.52, iron)
  for (let i = -1; i <= 3; i++) trailing(k, x + i, rise + 0.72, end + 0.16, 0.97)
  for (let i = 0; i < 7; i++) {
    const p = z + hall.front + 1 + i * 2.73
    const h = rise * 2 - 0.44
    k.box(x, h, p, hall.link * 2, 0.15, 0.21, wood)
    k.box(x, h - 0.095, p, 1.68, 0.04, 0.18, pearl)
    for (const side of [-1, 1]) {
      const a = x + side * 1.56
      k.cylinder(a, rise * 1.5, p, 0.086, rise - 0.6, brass)
      k.cylinder(a, rise + 1.56, p, 0.13, 0.84, i % 2 ? pearl : silk[area])
      k.box(a, rise + 1.14, p, 0.19, 0.066, 0.2, wood)
      k.box(a, rise + 1.98, p, 0.19, 0.066, 0.2, wood)
      k.bar(new V(a, h - 1, p), new V(x + side * 0.59, h, p), 0.09, wood)
    }
  }
  for (let i = 0; i < 8; i++) {
    const px = x - 1.46 + i * 0.42
    k.box(px, rise - 0.5, end, 0.39, 0.64, 0.046, i % 2 ? wood : lacquer, 11)
  }
  for (let i = 0; i < 3; i++) {
    const p = z + hall.front + 2 + i * 6
    k.box(x, rise - 0.46, p, 3.62, 0.16, 0.18, iron)
    for (const side of [-1, 1]) lantern(k, x + side * 1.35, rise - 0.95, p, 0.51, silk[area])
  }
}

/** Ribbed trellises, potted trees and hanging lights on the pedestrian roof crossing. */
export function roofOrchard(k: StreetKit, s: Station, next: Station) {
  const y = 3 * rise,
    x = s.x,
    start = s.z + hall.front,
    end = next.z + hall.back,
    mid = (start + end) / 2
  const copper = new Color('#926452')
  const gold = new Color(1.26, 0.59, 0.21)
  const rose = new Color(1.23, 0.32, 0.31)
  // Arches spring from the rail posts, leaving the central view open to the sky.
  for (const sign of [-1, 1]) {
    for (let j = 0; j < 4; j++) {
      const p = mid + sign * (4.3 + (j * ((end - start) / 2 - 4.7)) / 3)
      for (const side of [-1, 1]) {
        const a = x + side * hall.link
        k.cylinder(a, y + 1.14, p, 0.12, 2.28, copper)
        k.cylinder(a, y + 1.86, p, 0.17, 0.46, gold)
        let previous = new V(a, y + 2.28, p)
        for (let step = 1; step <= 5; step++) {
          const angle = (step * Math.PI) / 10
          const point = new V(x + side * hall.link * Math.cos(angle), y + 2.28 + Math.sin(angle), p)
          k.tube(previous, point, 0.12, copper)
          previous = point
        }
      }
      if (j % 2 === 0) lantern(k, x, y + 2.92, p, 0.37, sign < 0 ? rose : pearl)
      else k.cylinder(x, y + 3.11, p, 0.04, 0.28, copper)
    }
    for (let j = -2; j <= 2; j++) {
      const p = mid + j * 1.56,
        px = x + sign * (hall.link + 2.4)
      k.box(px, y + 0.39, p, 0.54, 0.78, 1.52, wood)
      k.box(px, y + 0.78, p, 0.62, 0.065, 1.56, brass)
      if (j % 2 === 0) {
        k.cylinder(px, y + 1.4, p, 0.15, 1.54, wood)
        for (let i = -1; i <= 1; i++) {
          const tip = new V(px + i * 0.51, y + 2.42 - 0.29 * Math.abs(i), p + 0.25 * i)
          k.tube(new V(px, y + 1.38, p), tip, 0.084, wood)
          k.box(tip.x, tip.y, tip.z, 1.28, 1.55, 0.03, jade, 25)
          k.box(tip.x, tip.y - 0.2, tip.z, 0.028, 1.46, 1.46, jade, 25)
          k.cylinder(tip.x, tip.y - 0.59, tip.z, 0.11, 0.14, gold)
        }
      } else {
        k.cylinder(px, y + 1.28, p, 0.08, 1.1, copper)
        lantern(k, px, y + 1.83, p, 0.45, rose)
      }
    }
  }
  k.box(x - 5.6, rise * 2 + 2.85, start - 0.13, 3.5, 0.86, 0.08, iron, 39)
  for (const d of [-1.35, 1.35])
    k.cylinder(x - 5.6 + d, rise * 2 + 3.18, start - 0.13, 0.045, 0.36, iron)
}
