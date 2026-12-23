// The Last Stop tabby, modelled in metres facing local +Z, resting on y=0.
import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

/** Peak vertical displacement of the chest rig, in metres. */
export const chestRise = 0.005

const V = T.Vector3
const fur = 0xfff8ef,
  cream = 0xffecd4,
  ginger = 0xde813e,
  brown = 0x5c2a22
const { abs, exp, sin, cos, PI } = Math

/** The face and back occupy the upper and lower halves of the coat atlas.
 * Small parts borrow an unmarked patch of belly fur, tinted per vertex. */
class Tabby {
  parts: T.BufferGeometry[] = []
  head = new T.Matrix4()
    .makeRotationFromEuler(new T.Euler(0.055, -0.36, 0.125, 'YXZ'))
    .setPosition(-0.116, 0.16, 0.108)
  face = false

  add(g: T.BufferGeometry, paint: number, patch: 'head' | 'back' | 'plain' = 'plain') {
    const { position, uv } = g.attributes
    const color = new T.Color(paint)
    const colors = new T.BufferAttribute(new Float32Array(position.count * 3), 3)
    for (let i = 0; i < position.count; i++) {
      const u = uv.getX(i),
        v = uv.getY(i)
      if (patch === 'plain') uv.setXY(i, 0.25 + 0.5 * u, 0.03 + 0.09 * v)
      // SphereGeometry offsets pole UVs by half a segment beyond the seam.
      else uv.setXY(i, T.MathUtils.clamp(u, 0, 1), (patch === 'head' ? 0.502 : 0.002) + v * 0.496)
    }
    if (this.face) g.applyMatrix4(this.head)
    // Bake the shadow under the chin and the crease where the tail meets the flank.
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i),
        y = position.getY(i),
        z = position.getZ(i)
      const chin =
        1 -
        T.MathUtils.smoothstep(
          Math.hypot(
            x - this.head.elements[12],
            y - this.head.elements[13],
            z - this.head.elements[14],
          ),
          0.105,
          0.18,
        )
      const crease = 1 - T.MathUtils.smoothstep(Math.hypot(y - 0.04, z - 0.21), 0.045, 0.115)
      const ao = 1 - (this.face ? 0 : 0.58 * chin) - (patch === 'back' ? 0.45 * crease : 0)
      colors.setXYZ(i, color.r * ao, color.g * ao, color.b * ao)
    }
    g.setAttribute('color', colors)
    this.parts.push(g)
    return g
  }

  oval(x: number, y: number, z: number, a: number, b: number, c: number, paint: number) {
    return this.add(
      new T.SphereGeometry(1, a < 0.005 ? 8 : 20, a < 0.005 ? 5 : 12)
        .rotateY(-PI / 2)
        .scale(a, b, c)
        .translate(x, y, z),
      paint,
    )
  }

  // Taper along a smooth centreline. A zero tip tapers both ends of a closed eyelid.
  stroke(points: T.Vector3[], width: number, paint: number, tip = 1, segments = 12, sides = 5) {
    const path = new T.CatmullRomCurve3(points)
    const geometry = new T.TubeGeometry(path, segments, width, sides)
    const { position } = geometry.attributes
    const centre = new V(),
      point = new V()
    for (let row = 0; row <= segments; row++) {
      const t = row / segments
      path.getPointAt(t, centre)
      for (let j = 0; j <= sides; j++) {
        const i = row * (sides + 1) + j
        point
          .fromBufferAttribute(position, i)
          .lerp(centre, tip === 0 ? 1 - sin(PI * t) ** 0.6 : (1 - tip) * t)
        position.setXYZ(i, point.x, point.y, point.z)
      }
    }
    return this.add(geometry, paint)
  }

  body() {
    const back = new T.SphereGeometry(1, 64, 40).rotateY(-PI / 2)
    const p = back.attributes.position
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        y = p.getY(i),
        z = p.getZ(i)
      // Fuller hindquarters, a dip between hip and shoulder, and a flattened underside.
      const hip = 1 + 0.14 * x - 0.07 * exp(-30 * x * x)
      p.setXYZ(
        i,
        0.046 + 0.259 * x,
        Math.max(0.006, 0.137 + 0.151 * y * hip),
        -0.023 + 0.23 * z * hip + 0.081 * x * x,
      )
    }
    back.computeVertexNormals()
    this.add(back, fur, 'back')
    for (const x of [-0.173, -0.084]) {
      this.oval(x, 0.047, 0.141, 0.053, 0.046, 0.09, cream)
      for (const toe of [-1, 0, 1])
        this.oval(x + 0.027 * toe, 0.032, 0.208 - 0.008 * abs(toe), 0.019, 0.03, 0.031, cream)
    }
    const tail = this.stroke(
      [
        new V(0.212, 0.104, -0.055),
        new V(0.316, 0.074, 0.028),
        new V(0.278, 0.057, 0.154),
        new V(0.151, 0.054, 0.213),
        new V(0.038, 0.042, 0.202),
        new V(-0.016, 0.052, 0.175),
      ],
      0.054,
      ginger,
      0.61,
      64,
      18,
    )
    const { color, uv } = tail.attributes
    for (let i = 0; i < color.count; i++) {
      const t = (uv.getX(i) - 0.25) * 2
      const band =
        0.45 + 0.55 * T.MathUtils.smoothstep(cos(t * 38 + sin(uv.getY(i) * 72) * 0.32), -0.56, 0.22)
      const white = T.MathUtils.smoothstep(t, 0.82, 0.86)
      color.setXYZ(
        i,
        T.MathUtils.lerp(0.82 * band, 1, white),
        T.MathUtils.lerp(0.29 * band, 0.87, white),
        T.MathUtils.lerp(0.067 * band, 0.68, white),
      )
    }
    this.oval(-0.016, 0.052, 0.175, 0.033, 0.033, 0.033, cream)
  }

  // Recesses under the brow and soft whisker pads are part of the continuous face.
  depth(x: number, y: number, z: number) {
    const cheek = exp(-(((abs(x) - 0.024) / 0.033) ** 2 + ((y + 0.039) / 0.031) ** 2))
    const socket = exp(-(((abs(x) - 0.048) / 0.031) ** 2 + ((y - 0.002) / 0.018) ** 2))
    return z + (0.029 * cheek - 0.006 * socket) * T.MathUtils.smoothstep(z, 0, 0.074)
  }

  surface(x: number, y: number) {
    return this.depth(x, y, 0.111 * Math.sqrt(Math.max(0, 1 - (x / 0.126) ** 2 - (y / 0.109) ** 2)))
  }

  ear(side: number) {
    // A folded triangular shell. Its front rolls back into a pink, fur-lined cup.
    const rows = 16,
      cols = 28
    const g = new T.SphereGeometry(1, cols, rows)
    const p = g.attributes.position
    const inside: number[] = []
    for (let i = 0; i < p.count; i++) {
      const t = 1 - Math.floor(i / (cols + 1)) / rows
      const angle = (2 * PI * (i % (cols + 1))) / cols
      const w = (1 - t) ** 0.74
      const a = -cos(angle),
        b = sin(angle)
      const hollow = Math.max(0, b) ** 4
      p.setXYZ(
        i,
        side * (0.067 + 0.048 * t) + 0.055 * w * a,
        0.032 + 0.124 * t,
        0.018 - 0.041 * t + w * (0.042 * b - 0.034 * hollow),
      )
      inside.push(
        T.MathUtils.smoothstep(b, 0.45, 0.82) *
          T.MathUtils.smoothstep(t, 0.05, 0.35) *
          (1 - T.MathUtils.smoothstep(t, 0.75, 0.98)),
      )
    }
    g.computeVertexNormals()
    const colors = this.add(g, ginger).attributes.color
    const c = new T.Color(),
      rimFur = new T.Color(0xffdfaa),
      skin = new T.Color(0xbd6254)
    for (let i = 0; i < p.count; i++) {
      const rim = inside[i]
      c.set(ginger)
        .lerp(rimFur, sin(rim * PI))
        .lerp(skin, rim)
      colors.setXYZ(i, c.r, c.g, c.b)
    }
  }

  features() {
    this.face = true
    const skull = new T.SphereGeometry(1, 80, 56).rotateY(-PI / 2).scale(0.126, 0.109, 0.111)
    const p = skull.attributes.position
    for (let i = 0; i < p.count; i++) p.setZ(i, this.depth(p.getX(i), p.getY(i), p.getZ(i)))
    skull.computeVertexNormals()
    this.add(skull, fur, 'head')
    // White bib tucked under the cheeks.
    this.oval(0, -0.071, 0.068, 0.063, 0.034, 0.044, cream)
    const nose = new T.SphereGeometry(1, 24, 16)
      .scale(0.016, 0.01, 0.009)
      .translate(0, -0.026, 0.129)
    const pos = nose.attributes.position
    for (let i = 0; i < pos.count; i++) {
      pos.setX(i, pos.getX(i) * (1 + 45 * (pos.getY(i) + 0.026)))
    }
    nose.computeVertexNormals()
    this.add(nose, 0xd87865)
    this.stroke(
      [new V(0, -0.033, 0.13), new V(0, -0.04, 0.126), new V(0, -0.049, 0.121)],
      0.0011,
      brown,
    )
    for (const side of [-1, 1]) {
      this.ear(side)
      // Fine pale tufts along the inner fold.
      for (let j = 0; j < 7; j++) {
        const x = side * (0.064 + 0.004 * j)
        this.stroke(
          [
            new V(x, 0.061, 0.041),
            new V(x + side * 0.009, 0.079, 0.039),
            new V(x + side * (0.017 + 0.007 * sin(j * 3)), 0.092 + 0.015 * cos(j * 2), 0.027),
          ],
          0.00125,
          cream,
          0.04,
          6,
          3,
        )
      }
      this.oval(0.009 * side, -0.027, 0.135, 0.0035, 0.0019, 0.0017, brown)
      const lid = []
      for (let j = 0; j <= 8; j++) {
        const t = j / 8,
          x = side * (0.021 + 0.058 * t),
          y = 0.006 + 0.005 * t - 0.009 * sin(PI * t)
        lid.push(new V(x, y, this.surface(x, y) + 0.001))
      }
      this.stroke(lid, 0.0028, 0x33191a, 0, 18)
      const mouth = []
      for (let j = 0; j <= 6; j++) {
        const t = j / 6,
          x = side * 0.032 * t,
          y = -0.048 - 0.009 * sin(PI * t)
        mouth.push(new V(x, y, this.surface(x, y) + 0.001))
      }
      this.stroke(mouth, 0.0011, brown, 0.3)
      for (let j = 0; j < 9; j++) {
        const x = side * (0.021 + 0.009 * (j % 3)),
          y = -0.032 - 0.008 * Math.floor(j / 3) + 0.002 * (j % 3)
        const z = this.surface(x, y)
        this.oval(x, y, z, 0.0015, 0.0014, 0.0016, 0xa87252)
        if (j % 3 === 0) continue
        this.stroke(
          [
            new V(x, y, z),
            new V(side * 0.063, y + 0.006, z + 0.016),
            new V(side * 0.105, y + 0.023 - j * 0.004, z + 0.026),
            new V(side * (0.15 + 0.016 * sin(j * 4)), y + 0.033 - j * 0.009, z + 0.019),
          ],
          0.00093,
          0xffefd6,
          0.09,
        )
      }
    }
  }
}

/** A single indexed mesh in local metres. The nose points towards the pavement. */
export function sleepingCat() {
  const cat = new Tabby()
  cat.body()
  cat.features()
  return mergeGeometries(cat.parts)
}
