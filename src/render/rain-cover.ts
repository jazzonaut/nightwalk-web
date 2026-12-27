// Index small roofs by tile without quantising their edges to the weather grid.
import * as T from 'three'
import { core } from '../core/config.ts'
import { streetElevation } from '../core/street-elevation.ts'

/** Axis-aligned footprints in metres with absolute top elevations. */
export class RoofSet {
  readonly boxes: T.Box3[] = []
  revision = 0

  reset() {
    this.boxes.length = 0
    this.revision++
  }

  add(x: number, z: number, width: number, depth: number, top: number) {
    this.boxes.push(
      new T.Box3(
        new T.Vector3(x - width / 2, 0, z - depth / 2),
        new T.Vector3(x + width / 2, top, z + depth / 2),
      ),
    )
  }

  /** Register the horizontal footprint of a solid overhead contact. */
  deck({ min, max }: T.Box3) {
    const x = (min.x + max.x) / 2,
      z = (min.z + max.z) / 2
    this.add(x, z, max.x - min.x, max.z - min.z, max.y + streetElevation(x, z))
  }

  /** All static shelter models are placed at quarter turns. */
  model(bounds: T.Box3, matrix: T.Matrix4, scale = 1) {
    const box = bounds.clone()
    box.min.multiplyScalar(scale)
    box.max.multiplyScalar(scale)
    box.applyMatrix4(matrix)
    box.max.y += streetElevation(matrix.elements[12], matrix.elements[14])
    this.boxes.push(box)
  }
}

const size = 32
const tile = Math.ceil((2 * core.weather.rain_coverage_radius) / (size - 2))
const stride = 256

/** Headers point to pairs of texels containing the exact rectangle and roof height. */
export class RainCover {
  private bins = Array.from({ length: size * size }, () => [] as T.Box3[])
  private versions: number[] = []
  private sources: RoofSet[] = []
  private origin = new T.Vector4(Infinity, Infinity, tile, size)
  private texture = new T.DataTexture(
    new Float32Array(stride * 4),
    stride,
    1,
    T.RGBAFormat,
    T.FloatType,
  )
  readonly uniforms = { roofMap: { value: this.texture }, roofGrid: { value: this.origin } }

  /** Rebuild only on placement changes or when the eye passes a tile boundary. */
  update(eye: T.Vector3, sets: RoofSet[]) {
    const x = (Math.floor(eye.x / tile) - size / 2) * tile,
      z = (Math.floor(eye.z / tile) - size / 2) * tile
    if (
      this.origin.x === x &&
      this.origin.y === z &&
      sets.length === this.sources.length &&
      sets.every((s, i) => s === this.sources[i] && s.revision === this.versions[i])
    )
      return
    this.origin.set(x, z, tile, size)
    for (const bin of this.bins) bin.length = 0
    let total = this.bins.length
    this.sources.length = sets.length
    for (const [index, set] of sets.entries()) {
      this.sources[index] = set
      this.versions[index] = set.revision
      for (const box of set.boxes) {
        const { min, max } = box
        const left = Math.max(0, Math.floor((min.x - x) / tile)),
          right = Math.min(size - 1, Math.floor((max.x - x) / tile))
        const first = Math.max(0, Math.floor((min.z - z) / tile)),
          last = Math.min(size - 1, Math.floor((max.z - z) / tile))
        if (left > right) continue
        for (let j = first; j <= last; j++)
          for (let i = left; i <= right; i++) {
            this.bins[j * size + i].push(box)
            total += 2
          }
      }
    }
    if (total > this.texture.image.width * this.texture.image.height) {
      const height = 2 * Math.ceil(total / stride)
      this.texture.dispose()
      this.uniforms.roofMap.value = this.texture = new T.DataTexture(
        new Float32Array(stride * height * 4),
        stride,
        height,
        T.RGBAFormat,
        T.FloatType,
      )
    }
    const pixels = this.texture.image.data as Float32Array
    let offset = this.bins.length * 4
    for (let i = 0; i < this.bins.length; i++) {
      const bin = this.bins[i]
      pixels[i * 4] = offset / 4
      pixels[i * 4 + 1] = bin.length
      for (const { min, max } of bin) {
        pixels[offset] = min.x
        pixels[offset + 1] = min.z
        pixels[offset + 2] = max.x
        pixels[offset + 3] = max.z
        pixels[offset + 4] = max.y
        offset += 8
      }
    }
    this.texture.needsUpdate = true
  }

  /** Test the listener against the same roofs as the rain quads. */
  covered(eye: T.Vector3, datum: number) {
    const i = Math.floor((eye.x - this.origin.x) / tile),
      j = Math.floor((eye.z - this.origin.y) / tile)
    if (i < 0 || j < 0 || i >= size || j >= size) return false
    for (const { min, max } of this.bins[j * size + i])
      if (
        eye.x >= min.x &&
        eye.x <= max.x &&
        eye.z >= min.z &&
        eye.z <= max.z &&
        eye.y + datum < max.y
      )
        return true
    return false
  }
}

/** Shared lookup in world XZ metres. A negative result means open sky. */
export const roofLookup = `
uniform highp sampler2D roofMap;
uniform vec4 roofGrid;
vec4 roofRecord(int index){
 int width=textureSize(roofMap,0).x;
 return texelFetch(roofMap,ivec2(index%width,index/width),0);
}
float roofAt(vec2 p){
 ivec2 cell=ivec2(floor((p-roofGrid.xy)/roofGrid.z));
 if(any(lessThan(cell,ivec2(0)))||any(greaterThanEqual(cell,ivec2(roofGrid.w))))return -1.;
 vec2 head=roofRecord(cell.y*int(roofGrid.w)+cell.x).xy;
 float top=-1.;
 for(int i=0;i<int(head.y);i++){
 int record=int(head.x)+2*i;
 vec4 b=roofRecord(record);
 if(all(greaterThanEqual(p,b.xy))&&all(lessThanEqual(p,b.zw)))top=max(top,roofRecord(record+1).x);
 }
 return top;
}
`
