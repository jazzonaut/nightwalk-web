// Close-range fittings baked once into each imported street model, in GLB effect coordinates.
import { BoxGeometry, BufferGeometry, Float32BufferAttribute, CylinderGeometry } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { labels, printSize } from '../textures/street-print.ts'

// Finish indices go to the street hardware shader. Zero preserves the original GLB maps.
const iron = 1,
  trim = 2,
  timber = 3,
  brass = 4,
  diffuser = 5,
  panel = 6,
  indicator = 7
const sides = [-1, 1]
type Label = keyof typeof labels

class Fittings {
  parts: BufferGeometry[] = []
  add(mesh: BufferGeometry, finish: number) {
    mesh.setAttribute(
      'fitting',
      new Float32BufferAttribute(new Float32Array(mesh.attributes.position.count).fill(finish), 1),
    )
    this.parts.push(mesh)
  }
  box(x: number, y: number, z: number, w: number, h: number, d: number, finish: number, angle = 0) {
    this.add(new BoxGeometry(w, h, d).rotateX(angle).translate(x, y, z), finish)
  }
  sign(label: Label, x: number, y: number, z: number, w: number, h: number) {
    const [u, v, width, height] = labels[label]
    const mesh = new BoxGeometry(w, h, 0.012).translate(x, y, z)
    const uv = mesh.attributes.uv
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(
        i,
        (u + 2 + uv.getX(i) * (width - 4)) / printSize,
        1 - (v + 2 + (1 - uv.getY(i)) * (height - 4)) / printSize,
      )
    }
    this.add(mesh, panel)
  }
  pin(x: number, y: number, z: number, r: number, finish = trim) {
    this.add(new CylinderGeometry(r, r, 0.017, 10).rotateX(Math.PI / 2).translate(x, y, z), finish)
  }
}

function shelter(f: Fittings) {
  // The poster case sits between the two rear stanchions.
  f.box(0, 2, -0.587, 2.54, 1.52, 0.13, iron)
  f.sign('network', 0, 2, -0.519, 2.436, 1.37)
  for (const s of sides) {
    f.box(0, 2 + s * 0.715, -0.505, 2.53, 0.036, 0.058, trim)
    f.box(s * 1.245, 2, -0.506, 0.04, 1.42, 0.054, trim)
    f.box(s * 1.389, 1.6, -0.483, 0.078, 2.95, 0.047, iron)
    f.box(s * 1.389, 0.24, -0.49, 0.177, 0.254, 0.1, trim)
    for (const y of [0.29, 1.32, 2.68]) f.pin(s * 1.389, y, -0.454, 0.027)
    // Half-depth armrests, with uprights bolted through the front apron.
    f.box(s * 1.155, 1.086, -0.043, 0.056, 0.44, 0.066, iron)
    f.box(s * 1.155, 1.273, -0.266, 0.072, 0.062, 0.5, timber)
    f.box(s * 1.155, 0.86, -0.265, 0.074, 0.112, 0.639, iron)
    f.box(s * 1.155, 0.64, -0.326, 0.075, 0.782, 0.074, trim, 0.88)
    f.box(s * 1.37, 3.133, 0.425, 0.099, 0.098, 1.78, iron)
    f.box(s * 1.37, 2.91, -0.098, 0.088, 0.9, 0.09, trim, 0.94)
  }
  for (let i = 0; i < 6; i++) f.box(0, 0.965, -0.534 + i * 0.103, 2.611, 0.052, 0.09, timber)
  for (let i = 0; i < 3; i++) f.box(0, 1.03 + i * 0.105, -0.534, 2.6, 0.092, 0.125, timber)
  f.box(0, 0.881, 0.053, 2.65, 0.126, 0.026, iron)
  for (let i = -5; i <= 5; i++) f.pin(i * 0.23, 0.884, 0.071, 0.016)
  // Slim underside ribs, conduit and recessed light housings.
  for (let i = -3; i <= 3; i++) f.box(i * 0.412, 3.258, 0.033, 0.031, 0.083, 2.69, trim)
  for (const z of [-0.27, 0.982]) {
    f.box(0, 3.187, z, 2.61, 0.081, 0.174, iron)
    f.box(0, 3.14, z, 2.42, 0.023, 0.082, diffuser)
  }
  f.box(0, 3.344, 1.468, 4.114, 0.061, 0.031, iron)
}

function vending(f: Fittings) {
  f.box(0, 2.801, 0.489, 1.067, 0.187, 0.026, iron)
  f.sign('drinks', 0, 2.801, 0.506, 1.03, 0.15)
  // Leave the raised controls on the original reader exposed between the labels.
  f.sign('terminal', 0.386, 1.978, 0.511, 0.285, 0.123)
  f.sign('payment', 0.386, 1.594, 0.511, 0.256, 0.066)
  f.box(0.386, 1.47, 0.502, 0.221, 0.112, 0.021, iron)
  f.pin(0.386, 1.47, 0.509, 0.032, indicator)
  for (const s of sides) {
    f.box(s * 0.581, 2.12, 0.486, 0.023, 1.462, 0.022, trim)
    f.box(s * 0.565, 0.459, 0.492, 0.038, 0.413, 0.023, iron)
    for (const y of [0.281, 0.619, 2.916]) f.pin(s * 0.565, y, 0.493, 0.014)
  }
  // Each illuminated key belongs to a physical can on the existing shelf.
  for (const [row, y] of [1.507, 2.164].entries()) {
    const count = row ? 7 : 6
    const middle = row ? -0.105 : -0.153
    f.box(middle, y, 0.439, 0.118 * count, 0.085, 0.067, iron)
    for (let i = 0; i < count; i++) {
      const x = middle + (i - (count - 1) / 2) * 0.116
      f.box(x, y, 0.477, 0.086, 0.041, 0.018, trim)
      f.box(x, y + 0.005, 0.489, 0.05, 0.009, 0.009, indicator)
    }
  }
  f.sign('collect', -0.116, 0.897, 0.49, 0.617, 0.076)
  for (let i = 0; i < 6; i++) f.box(-0.055, 0.217 + i * 0.028, 0.49, 0.792, 0.016, 0.028, iron)
}

function cabinet(f: Fittings) {
  for (const s of sides) {
    f.box(-0.02 + s * 0.421, 1.146, 0.422, 0.024, 1.743, 0.024, trim)
    for (const y of [0.52, 1.76]) {
      f.box(-0.02 + s * 0.427, y, 0.436, 0.06, 0.163, 0.042, iron)
      for (const dy of [-0.052, 0.052]) f.pin(-0.02 + s * 0.427, y + dy, 0.462, 0.013)
    }
  }
  f.box(-0.02, 2.039, 0.021, 0.971, 0.052, 0.908, iron)
  f.box(-0.02, 2.008, 0.444, 0.959, 0.029, 0.049, trim)
  f.sign('equipment', -0.083, 1.25, 0.445, 0.475, 0.134)
  f.box(0.321, 0.976, 0.46, 0.045, 0.268, 0.067, trim)
  for (const y of [0.873, 1.078]) f.box(0.321, y, 0.428, 0.056, 0.046, 0.069, iron)
  for (let i = 0; i < 7; i++) f.box(-0.07, 0.444 + 0.041 * i, 0.46, 0.544, 0.018, 0.08, trim, -0.32)
}

function bin(f: Fittings) {
  f.box(0, 0.573, 0.427, 0.967, 0.306, 0.018, iron)
  f.sign('recycle', 0, 0.573, 0.436, 0.923, 0.235)
  for (const s of sides) {
    f.box(s * 0.531, 0.511, 0.406, 0.022, 0.744, 0.052, trim)
    for (const y of [0.202, 0.827]) f.pin(s * 0.531, y, 0.433, 0.017)
    f.box(s * 0.432, 0.179, 0.425, 0.123, 0.028, 0.022, brass)
  }
}

function kiosk(f: Fittings) {
  f.box(0, 2.019, 0.178, 0.727, 1.14, 0.044, iron)
  f.sign('directory', 0, 2.019, 0.203, 0.683, 1.038)
  for (const s of sides) {
    f.box(s * 0.384, 2.02, 0.191, 0.032, 1.193, 0.046, trim)
    for (const y of [1.463, 2.565]) f.pin(s * 0.384, y, 0.22, 0.011)
  }
  for (let i = 0; i < 6; i++) f.box(0, 0.544 + i * 0.044, 0.286, 0.59, 0.018, 0.109, iron)
}

const builders = { shelter, vending, cabinet, bin, kiosk }

/** Bake hardware into the same instanced draw. Preserve existing feet, canopy extents and placements. */
export function addStreetHardware(name: string, geometry: BufferGeometry) {
  if (!Object.hasOwn(builders, name)) return geometry
  const parts = new Fittings()
  parts.add(geometry, 0)
  builders[name as keyof typeof builders](parts)
  const merged = mergeGeometries(parts.parts)
  merged.computeBoundingBox()
  merged.computeBoundingSphere()
  return merged
}
