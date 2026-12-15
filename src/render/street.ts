import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { worldgen as cfg } from '../core/config.ts'
import type { streetFurniture } from '../core/street.ts'

const c = cfg.street_lights,
  cover = cfg.manholes
const h = c.light_height
const lampColor = new T.Color(c.light_color)
function lampGeometry() {
  const tube = new T.CylinderGeometry(0.08, 0.12, h - 0.5, 10).translate(0, (h - 0.5) / 2, 0)
  const ring = (radius: number, thickness: number, y: number) =>
    new T.TorusGeometry(radius, thickness, 6, 16).rotateX(Math.PI / 2).translate(0, y, 0)
  const parts = [
    tube,
    ring(0.425, 0.175, h - 0.45),
    ...[0.25, 0.5, 0.75].map((t) => ring(0.16, 0.02, h * t)),
  ]
  // The bulb stays fixed relative to each ring. Bake its diffuse contribution
  // into the shared mesh once, alongside the material's own emission.
  const albedoLight = lampColor.clone().multiply(lampColor)
  const bulb = new T.Vector3(0, h, 0)
  const direction = new T.Vector3(),
    normal = new T.Vector3(),
    reflected = new T.Color()
  for (const part of parts) {
    const tint =
      part === tube
        ? new T.Color(0.15, 0.15, 0.18).convertSRGBToLinear().multiplyScalar(0.18)
        : lampColor.clone().multiplyScalar(2)
    const colors = new T.BufferAttribute(new Float32Array(part.attributes.position.count * 3), 3)
    for (let i = 0; i < colors.count; i++) {
      reflected.copy(tint)
      if (part !== tube) {
        direction.fromBufferAttribute(part.attributes.position, i).sub(bulb).negate()
        normal.fromBufferAttribute(part.attributes.normal, i)
        const distance = direction.length()
        const cosine = Math.max(0, normal.dot(direction.normalize()))
        const falloff = Math.max(0, 1 - (distance / c.light_range) ** 4) ** 2
        const power =
          (c.light_energy * cosine * falloff) / Math.max(1, distance) ** c.omni_attenuation
        reflected.copy(albedoLight).multiplyScalar(power).add(tint)
      }
      colors.setXYZ(i, reflected.r, reflected.g, reflected.b)
    }
    part.setAttribute('color', colors)
  }
  return mergeGeometries(parts)
}
const vertexShader = `
varying vec3 P,tint;
varying vec2 originXZ;
void main(){
 originXZ=instanceMatrix[3].xz;
 P=(instanceMatrix*vec4(position,1.)).xyz;
 #ifdef USE_COLOR
 tint=color;
 #endif
 gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
}`
export class Street {
  lamps: T.InstancedMesh
  covers: T.InstancedMesh
  constructor(scene: T.Scene, uniforms: Record<string, T.IUniform>, shared: string) {
    this.lamps = new T.InstancedMesh(
      lampGeometry(),
      new T.ShaderMaterial({
        uniforms,
        vertexColors: true,
        vertexShader,
        fragmentShader: shared + 'varying vec3 tint;void main(){gl_FragColor=vec4(fog(tint),1.);}',
      }),
      1024,
    )
    this.covers = new T.InstancedMesh(
      new T.CircleGeometry(cover.cover_diameter / 2, 20).rotateX(-Math.PI / 2),
      new T.ShaderMaterial({
        uniforms,
        vertexShader,
        fragmentShader:
          shared +
          `
 varying vec2 originXZ;
 void main(){
 vec2 p=P.xz-originXZ;
 vec2 cell=abs(fract(p/${((cover.grid_spacing * cover.cover_diameter) / 2).toFixed(4)})-.5);
 float width=${(cover.grid_bar_width / (cover.grid_spacing * cover.cover_diameter)).toFixed(4)};
 float bars=1.-smoothstep(width*.7,width*1.5,min(cell.x,cell.y));
 float rim=step(${(cover.cover_diameter / 2 - cover.rim_width).toFixed(3)},length(p));
 gl_FragColor=vec4(fog(vec3(${new T.Color(cover.material_color).toArray().join(',')})*(.12+.88*max(bars,rim))),1.);
 }`,
      }),
      1024,
    )
    for (const mesh of [this.lamps, this.covers]) {
      mesh.frustumCulled = false
      scene.add(mesh)
    }
  }
  update(cells: Iterable<{ street?: ReturnType<typeof streetFurniture> }>, cx: number, cz: number) {
    let lights = 0,
      covers = 0
    const m = new T.Matrix4()
    for (const { street } of cells) {
      if (!street) continue
      for (const { x, z } of street.lamps)
        if (Math.hypot(x - cx, z - cz) < c.lod_light_distance + 64)
          this.lamps.setMatrixAt(lights++, m.makeTranslation(x, 0, z))
      for (const { x, z } of street.covers)
        if (Math.hypot(x - cx, z - cz) < 165)
          this.covers.setMatrixAt(
            covers++,
            m.makeTranslation(x, cfg.roads.road_height + cover.cover_depth, z),
          )
    }
    this.lamps.count = lights
    this.covers.count = covers
    this.lamps.instanceMatrix.needsUpdate = this.covers.instanceMatrix.needsUpdate = true
  }
}
