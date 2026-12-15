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
  for (const part of parts) {
    const tint =
      part === tube
        ? new T.Color('#272937')
        : lampColor.clone().multiplyScalar(c.light_energy * 0.72)
    const colors = new T.BufferAttribute(new Float32Array(part.attributes.position.count * 3), 3)
    for (let i = 0; i < colors.count; i++) colors.setXYZ(i, tint.r, tint.g, tint.b)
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
  pools: T.InstancedMesh
  halos: T.InstancedMesh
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
    const glow = { transparent: true, depthWrite: false, blending: T.AdditiveBlending }
    this.halos = new T.InstancedMesh(
      new T.PlaneGeometry(),
      new T.ShaderMaterial({
        ...glow,
        vertexShader: `
 varying vec2 offset;
 varying float fade;
 void main(){
 vec4 center=viewMatrix*vec4(instanceMatrix[3].xyz+vec3(0.,${(h - 0.45).toFixed(3)},0.),1.);
 fade=smoothstep(1.,9.,length(center.xyz))*(1.-smoothstep(20.,135.,length(center.xyz)));
 offset=position.xy*2.;
 center.xy+=position.xy*31.;
 gl_Position=projectionMatrix*center;
 }`,
        fragmentShader: `
 varying vec2 offset;
 varying float fade;
 void main(){
 float r=length(offset);
 float glow=(1.-smoothstep(.1,1.,r))/(1.+19.*r*r);
 gl_FragColor=vec4(.083,.070,.069,fade*glow);
 }`,
      }),
      1024,
    )
    // Project each real lamp onto the wet surface. No synthetic midpoint lights.
    this.pools = new T.InstancedMesh(
      new T.PlaneGeometry(c.light_range * 2, c.light_range * 2).rotateX(-Math.PI / 2),
      new T.ShaderMaterial({
        ...glow,
        uniforms,
        vertexShader,
        fragmentShader:
          shared +
          `
 uniform float wet;
 varying vec2 originXZ;
 void main(){
 vec2 lamp=originXZ;
 vec2 view=P.xz-cameraPosition.xz;
 vec2 dir=normalize(view+vec2(.0001));
 vec2 delta=lamp-P.xz-view*(${h.toFixed(1)}/max(cameraPosition.y,.25));
 float d=length(lamp-cameraPosition.xz);
 float lateral=dot(delta,vec2(dir.y,-dir.x))/(.65+d*.057);
 float depth=dot(delta,dir)/(2.5+d*.39);
 float spec=exp(-lateral*lateral-depth*depth)/(1.+d*d*.0014);
 float grain=.45*noise(P.xz*6.)+.3*noise(P.xz*2.)+.25*noise(P.xz*18.);
 float pool=exp(-length(P.xz-lamp)*.19);
 vec3 col=vec3(.026,.021,.021)*pool*(.28+grain*.5)+vec3(.41,.305,.215)*spec*wet*(.16+grain*grain);
 gl_FragColor=vec4(col,1.-smoothstep(60.,140.,d));
 }`,
      }),
      1024,
    )
    for (const mesh of [this.pools, this.halos]) mesh.instanceMatrix = this.lamps.instanceMatrix
    for (const mesh of [this.lamps, this.covers, this.pools, this.halos]) {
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
          this.lamps.setMatrixAt(lights++, m.makeTranslation(x, 0.005, z))
      for (const { x, z } of street.covers)
        if (Math.hypot(x - cx, z - cz) < 165)
          this.covers.setMatrixAt(covers++, m.makeTranslation(x, cover.cover_depth, z))
    }
    this.pools.count = this.halos.count = this.lamps.count = lights
    this.covers.count = covers
    this.lamps.instanceMatrix.needsUpdate = this.covers.instanceMatrix.needsUpdate = true
  }
}
